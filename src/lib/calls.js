// =====================================================================
// calls.js — voice and video calls inside the app (WebRTC).
//
// How a call works:
//  1. The caller's phone opens the microphone (and camera for video),
//     creates a call record (households/main/calls/<id>, status "ringing")
//     and a connection offer. The relay sends the person called a phone
//     notification ("📞 Chetra is calling"), in case the app is closed.
//  2. The person called sees the ringing screen and taps Accept: their
//     phone answers the offer. Both phones swap "connection details"
//     (ICE candidates) through two small lists under the call record.
//  3. The voice and picture then go phone to phone, encrypted (WebRTC).
//     The database only carried the ringing and the connection details.
//     When the phones cannot reach each other directly (often on mobile
//     data), Cloudflare's relay server (TURN) passes the call along; the
//     relay hands out short-lived passes for it (/turn).
//  4. Either side hangs up: status "ended". Unanswered for 45 seconds:
//     "missed". Declined: "declined". Already on another call: "busy".
// =====================================================================
import { useEffect, useState } from 'react';
import { doc, collection, setDoc, updateDoc, getDoc, addDoc, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, HOUSEHOLD_ID } from './firebase.js';
import { RELAY_URL } from './receiptAI.js';
import { notifyAssigned } from './push.js';
import { playChime } from './chime.js';
import { logProblem } from './sync.js';

const RING_MS = 45000;      // unanswered after this → missed
const FRESH_MS = 60000;     // an incoming call older than this is not shown
const callsCol = () => collection(db, 'households', HOUSEHOLD_ID, 'calls');
const FREE_STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

// ---------- one shared state, read by the call screens (useCalls) ----------
// call: { id, role: 'caller'|'callee', other: { id, name }, video, status:
//         'ringing'|'connecting'|'connected'|'ended', reason, startedAt }
let state = { call: null, incoming: null, local: null, remote: null, muted: false, camOff: false, error: '' };
const subs = new Set();
const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f(state)); };
export function useCalls() {
  const [s, setS] = useState(state);
  useEffect(() => { subs.add(setS); return () => subs.delete(setS); }, []);
  return s;
}

// ---------- the pieces of one call ----------
let pc = null, unsubs = [], ringTimer = null, pending = [], callRef = null, ringLoop = null;

// Passes for Cloudflare's call relay (TURN), from our relay; free STUN only if unavailable.
let ice = { at: 0, servers: null };
let usingTurn = false; // was Cloudflare's call relay available for this call?
async function iceServers() {
  if (ice.servers && Date.now() - ice.at < 6 * 3600000) return ice.servers;
  try {
    const token = await auth.currentUser?.getIdToken();
    const res = await fetch(RELAY_URL.replace(/\/$/, '') + '/turn', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: '{}'
    });
    const body = await res.json();
    if (res.ok && Array.isArray(body.iceServers) && body.iceServers.length) { ice = { at: Date.now(), servers: body.iceServers }; usingTurn = !!body.turn; return ice.servers; }
  } catch { /* no relay or no signal: free STUN only */ }
  return FREE_STUN;
}

async function openMedia(video) {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false });
}

function newConnection(servers, stream, side) {
  const conn = new RTCPeerConnection({ iceServers: servers });
  const remote = new MediaStream();
  set({ remote, local: stream });
  stream.getTracks().forEach((t) => conn.addTrack(t, stream));
  // the other person's sound / picture: hand the screen a fresh stream each time (Safari
  // does not show tracks added later to a stream it is already playing)
  conn.ontrack = (e) => {
    if (e.streams[0]) set({ remote: e.streams[0] });
    else { remote.addTrack(e.track); set({ remote: new MediaStream(remote.getTracks()) }); }
  };
  conn.onicecandidate = (e) => { if (e.candidate && callRef) addDoc(collection(callRef, side), e.candidate.toJSON()).catch(() => {}); };
  conn.onconnectionstatechange = () => {
    if (conn.connectionState === 'connected' && state.call?.status !== 'connected') set({ call: { ...state.call, status: 'connected', startedAt: Date.now() } });
    if (conn.connectionState === 'failed') {
      // to the problem log: why (helps tell Wi-Fi / mobile data / relay problems apart)
      logProblem('call failed: ice ' + conn.iceConnectionState + ', relay ' + (usingTurn ? 'on' : 'off') + ', ' + (state.call?.video ? 'video' : 'voice'));
      set({ error: 'no-connection' }); hangUp();
    }
  };
  return conn;
}

// Connection details from the other phone (kept until their offer/answer is in).
function listenCandidates(side) {
  unsubs.push(onSnapshot(collection(callRef, side), (snap) => snap.docChanges().forEach((c) => {
    if (c.type !== 'added') return;
    const cand = c.doc.data();
    if (pc?.remoteDescription) pc.addIceCandidate(cand).catch(() => {}); else pending.push(cand);
  })));
}
const flushPending = () => { pending.forEach((c) => pc?.addIceCandidate(c).catch(() => {})); pending = []; };

// Close everything; show "ended" for a moment.
function finish(reason) {
  clearTimeout(ringTimer); ringTimer = null;
  unsubs.forEach((u) => u()); unsubs = [];
  state.local?.getTracks().forEach((t) => t.stop());
  try { pc?.close(); } catch { /* already closed */ }
  pc = null; callRef = null; pending = [];
  if (state.call) set({ call: { ...state.call, status: 'ended', reason }, local: null, remote: null, muted: false, camOff: false });
  setTimeout(() => { if (state.call?.status === 'ended') set({ call: null, error: '' }); }, 2500);
}

// ---------- calling someone ----------
export async function startCall(me, other, video) {
  if (state.call || state.incoming) return;
  set({ error: '', call: { id: '', role: 'caller', other, video, status: 'ringing' } });
  let stream;
  try { stream = await openMedia(video); } catch { set({ call: null, error: video ? 'no-camera' : 'no-mic' }); return; }
  try {
    callRef = doc(callsCol());
    await setDoc(callRef, { fromId: me.id, fromName: me.name, toId: other.id, toName: other.name, video, status: 'ringing', createdAt: Date.now() });
    set({ call: { ...state.call, id: callRef.id } });
    pc = newConnection(await iceServers(), stream, 'fromCandidates');
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await updateDoc(callRef, { offer: { type: offer.type, sdp: offer.sdp } });
    notifyAssigned(callRef.id, 'call'); // their phone rings even if the app is closed
    listenCandidates('toCandidates');
    unsubs.push(onSnapshot(callRef, async (snap) => {
      const d = snap.data() || {};
      if (d.answer && pc && !pc.currentRemoteDescription) {
        await pc.setRemoteDescription(d.answer).catch(() => {});
        flushPending();
        set({ call: { ...state.call, status: 'connecting' } });
      }
      if (['declined', 'ended', 'missed', 'busy'].includes(d.status)) finish(d.status);
    }));
    ringTimer = setTimeout(() => {
      if (state.call?.status === 'ringing' && callRef) updateDoc(callRef, { status: 'missed', endedAt: Date.now() }).catch(() => {});
      if (state.call?.status === 'ringing') finish('missed');
    }, RING_MS);
  } catch {
    set({ error: 'no-connection' });
    finish('ended');
  }
}

// ---------- being called ----------
// Runs while the app is open: shows the ringing screen for a new call to me.
export function watchIncoming(me) {
  if (!me?.id) return () => {};
  const q = query(callsCol(), where('toId', '==', me.id), where('status', '==', 'ringing'));
  return onSnapshot(q, (snap) => {
    const fresh = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => Date.now() - (c.createdAt || 0) < FRESH_MS)
      .sort((a, b) => b.createdAt - a.createdAt)[0] || null;
    if (fresh && state.call && state.call.id !== fresh.id) { // already on a call
      updateDoc(doc(callsCol(), fresh.id), { status: 'busy', endedAt: Date.now() }).catch(() => {});
      return;
    }
    if (fresh?.id !== state.incoming?.id) set({ incoming: fresh });
    ringing(!!fresh);
  }, () => {});
}

// The ring: a chime every 2.5 seconds while a call is waiting.
function ringing(on) {
  if (on && !ringLoop) { playChime(); ringLoop = setInterval(playChime, 2500); ringNotice(true); }
  if (!on && ringLoop) { clearInterval(ringLoop); ringLoop = null; ringNotice(false); }
}
// The phone's own notification sound for an incoming call (works even when
// the app's own sound is still locked). Removed when answered or declined.
async function ringNotice(on) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return;
    if (on && state.incoming) {
      await reg.showNotification('📞 ' + (state.incoming.fromName || ''), {
        body: state.incoming.video ? 'Video call' : 'Voice call', tag: 'ring', renotify: true, silent: false,
        requireInteraction: true, vibrate: [400, 200, 400, 200, 400], icon: '/icon-192.png', data: { go: 'home' }
      });
    } else {
      (await reg.getNotifications({ tag: 'ring' })).forEach((n) => n.close());
    }
  } catch { /* no notification — the screen still rings */ }
}

export async function acceptCall() {
  const inc = state.incoming;
  if (!inc) return;
  ringing(false);
  set({ incoming: null, error: '', call: { id: inc.id, role: 'callee', other: { id: inc.fromId, name: inc.fromName }, video: !!inc.video, status: 'connecting' } });
  let stream;
  try { stream = await openMedia(!!inc.video); } catch {
    set({ error: inc.video ? 'no-camera' : 'no-mic' });
    updateDoc(doc(callsCol(), inc.id), { status: 'declined', endedAt: Date.now() }).catch(() => {});
    finish('declined');
    return;
  }
  try {
    callRef = doc(callsCol(), inc.id);
    pc = newConnection(await iceServers(), stream, 'toCandidates');
    // the caller's offer (it may arrive a moment after the ringing starts)
    let offer = (await getDoc(callRef)).data()?.offer;
    for (let i = 0; !offer && i < 20; i++) { await new Promise((r) => setTimeout(r, 250)); offer = (await getDoc(callRef)).data()?.offer; }
    if (!offer) throw new Error('no offer');
    await pc.setRemoteDescription(offer);
    listenCandidates('fromCandidates');
    flushPending();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await updateDoc(callRef, { answer: { type: answer.type, sdp: answer.sdp }, status: 'accepted', acceptedAt: Date.now() });
    setTimeout(() => { if (pc && state.call?.status === 'connecting') logProblem('call still connecting after 20 s: ice ' + pc.iceConnectionState + ', relay ' + (usingTurn ? 'on' : 'off')); }, 20000);
    unsubs.push(onSnapshot(callRef, (snap) => { if (['ended', 'missed'].includes(snap.data()?.status)) finish('ended'); }));
  } catch {
    set({ error: 'no-connection' });
    finish('ended');
  }
}

export function declineCall() {
  const inc = state.incoming;
  if (!inc) return;
  ringing(false);
  set({ incoming: null });
  updateDoc(doc(callsCol(), inc.id), { status: 'declined', endedAt: Date.now() }).catch(() => {});
}

export function hangUp() {
  if (callRef) updateDoc(callRef, { status: 'ended', endedAt: Date.now() }).catch(() => {});
  finish('ended');
}

export function toggleMute() {
  const on = !state.muted;
  state.local?.getAudioTracks().forEach((t) => { t.enabled = !on; });
  set({ muted: on });
}
export function toggleCamera() {
  const off = !state.camOff;
  state.local?.getVideoTracks().forEach((t) => { t.enabled = !off; });
  set({ camOff: off });
}

// "m:ss" for the call timer.
export const callClock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
