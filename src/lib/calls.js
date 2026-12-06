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
import { startRing, stopRing, wakeAudio, playRingback } from './chime.js';
import { missedAfter } from './missed.js';
import { logProblem } from './sync.js';

const RING_MS = 60000;      // unanswered after this → missed (time to unlock the phone and open the app)
const FRESH_MS = 75000;     // an incoming call older than this is not shown
const RE_RING_MS = 10000;   // the ring notification is sent again this often while ringing

// Keep the screen awake during a call (a locked phone freezes a web app and cuts the call).
let wakeLock = null;
async function stayAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener?.('release', () => { wakeLock = null; });
    }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; /* not supported: the screen may lock */ }
}
// Coming back to the app during a call: keep it awake again.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (state.call && state.call.status !== 'ended') stayAwake(true); });
let reRing = null;
const callsCol = () => collection(db, 'households', HOUSEHOLD_ID, 'calls');
const FREE_STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

// ---------- one shared state, read by the call screens (useCalls) ----------
// call: { id, role: 'caller'|'callee', other: { id, name }, video, status:
//         'ringing'|'connecting'|'connected'|'ended', reason, startedAt }
// camOn: my camera is sending; facing: 'user' (front) / 'environment' (back);
// remoteVideo: the other person's camera is on; swapped: my picture big, theirs small.
let state = { call: null, incoming: null, local: null, remote: null, muted: false, camOn: false, facing: 'user', remoteVideo: false, swapped: false, error: '', ringNote: '' };
// ringNote: '' | 'no-phones' (their phone has no notifications on) | 'failed' (could not reach their phone)
const subs = new Set();
const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f(state)); };
export function useCalls() {
  const [s, setS] = useState(state);
  useEffect(() => { subs.add(setS); return () => subs.delete(setS); }, []);
  return s;
}

// ---------- the pieces of one call ----------
let pc = null, unsubs = [], ringTimer = null, pending = [], callRef = null, ringLoop = null, ringbackLoop = null;
// The caller hears ringing until the other phone answers (or the call ends).
const ringback = (on) => {
  if (on && !ringbackLoop) { playRingback(); ringbackLoop = setInterval(playRingback, 3000); }
  if (!on && ringbackLoop) { clearInterval(ringbackLoop); ringbackLoop = null; }
};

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

const camera = (facing) => ({ facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 } });
async function openMedia(video) {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? camera('user') : false });
}
// The video channel (there is one in every call, so video can be turned on later).
const videoSender = () => pc?.getTransceivers().find((t) => t.receiver.track?.kind === 'video')?.sender;
// Tell the other phone whether my camera is on.
const myVideoKey = () => (state.call?.role === 'caller' ? 'fromVideo' : 'toVideo');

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
  clearInterval(reRing); reRing = null;
  ringback(false);
  stayAwake(false);
  unsubs.forEach((u) => u()); unsubs = [];
  state.local?.getTracks().forEach((t) => t.stop());
  try { pc?.close(); } catch { /* already closed */ }
  pc = null; callRef = null; pending = [];
  if (state.call) set({ call: { ...state.call, status: 'ended', reason }, local: null, remote: null, muted: false, camOn: false, facing: 'user', remoteVideo: false, swapped: false, ringNote: '' });
  setTimeout(() => { if (state.call?.status === 'ended') set({ call: null, error: '' }); }, 2500);
}

// ---------- calling someone ----------
export async function startCall(me, other, video) {
  if (state.call || state.incoming) return;
  wakeAudio(); // straight from the tap, so the phone allows the ringing tone
  set({ error: '', ringNote: '', camOn: !!video, facing: 'user', remoteVideo: false, swapped: false, call: { id: '', role: 'caller', other, video, status: 'ringing' } });
  let stream;
  try { stream = await openMedia(video); } catch { set({ call: null, error: video ? 'no-camera' : 'no-mic' }); return; }
  try {
    callRef = doc(callsCol());
    await setDoc(callRef, { fromId: me.id, fromName: me.name, toId: other.id, toName: other.name, video, fromVideo: !!video, status: 'ringing', createdAt: Date.now() });
    set({ call: { ...state.call, id: callRef.id } });
    pc = newConnection(await iceServers(), stream, 'fromCandidates');
    if (!video) pc.addTransceiver('video', { direction: 'sendrecv' }); // so video can be turned on later
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await updateDoc(callRef, { offer: { type: offer.type, sdp: offer.sdp } });
    const ringId = callRef.id;
    // Each ring's answer says whether their phone could be reached; tell the caller if not
    // (otherwise a locked phone stays silent and nobody knows why).
    const ringResult = (r) => {
      if (state.call?.id !== ringId || state.call?.status !== 'ringing') return;
      const note = r?.status === 'no-phones' || r?.status === 'failed' ? r.status : '';
      if (note !== state.ringNote) set({ ringNote: note });
    };
    notifyAssigned(ringId, 'call', { n: 1 }).then(ringResult); // their phone rings even if the app is closed or locked
    // …and again every 10 seconds while it rings (each ring notification plays the phone's sound)
    let n = 1;
    reRing = setInterval(() => {
      if (state.call?.status !== 'ringing' || state.call?.id !== ringId || ++n > 6) { clearInterval(reRing); reRing = null; return; }
      notifyAssigned(ringId, 'call', { n }).then(ringResult);
    }, RE_RING_MS);
    stayAwake(true);
    ringback(true);                     // and I hear it ringing
    listenCandidates('toCandidates');
    unsubs.push(onSnapshot(callRef, async (snap) => {
      const d = snap.data() || {};
      if (d.answer && pc && !pc.currentRemoteDescription) {
        ringback(false); // answered
        await pc.setRemoteDescription(d.answer).catch(() => {});
        flushPending();
        set({ call: { ...state.call, status: 'connecting' } });
      }
      if (!!d.toVideo !== state.remoteVideo) set({ remoteVideo: !!d.toVideo });
      if (['declined', 'ended', 'missed', 'busy'].includes(d.status)) finish(d.status);
    }));
    ringTimer = setTimeout(() => {
      if (state.call?.status === 'ringing' && callRef) {
        const missedId = callRef.id;
        // tell them they missed it (a notification they will see when they pick the phone up)
        updateDoc(callRef, { status: 'missed', endedAt: Date.now() }).then(() => notifyAssigned(missedId, 'call-missed')).catch(() => {});
      }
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

// The ring: a loud "ring-ring" every 2.5 seconds while a call is waiting (lib/chime.js startRing).
function ringing(on) {
  if (on && !ringLoop) { ringLoop = true; startRing(); ringNotice(true); }
  if (!on && ringLoop) { ringLoop = null; stopRing(); ringNotice(false); }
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
  wakeAudio();
  ringing(false);
  stayAwake(true);
  set({ incoming: null, error: '', camOn: !!inc.video, facing: 'user', remoteVideo: !!inc.fromVideo, swapped: false, call: { id: inc.id, role: 'callee', other: { id: inc.fromId, name: inc.fromName }, video: !!inc.video, status: 'connecting' } });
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
    // the video channel can send too (turned on later in a voice call)
    pc.getTransceivers().forEach((t) => { if (t.receiver.track?.kind === 'video' && t.direction !== 'sendrecv') t.direction = 'sendrecv'; });
    listenCandidates('fromCandidates');
    flushPending();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await updateDoc(callRef, { answer: { type: answer.type, sdp: answer.sdp }, status: 'accepted', acceptedAt: Date.now(), toVideo: !!inc.video });
    setTimeout(() => { if (pc && state.call?.status === 'connecting') logProblem('call still connecting after 20 s: ice ' + pc.iceConnectionState + ', relay ' + (usingTurn ? 'on' : 'off')); }, 20000);
    unsubs.push(onSnapshot(callRef, (snap) => {
      const d = snap.data() || {};
      if (!!d.fromVideo !== state.remoteVideo) set({ remoteVideo: !!d.fromVideo });
      if (['ended', 'missed'].includes(d.status)) finish('ended');
    }));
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
// Turn my video on or off during the call (a voice call can become video).
export async function setVideo(on) {
  const sender = videoSender();
  if (!sender || !state.local) return;
  const audio = state.local.getAudioTracks();
  try {
    if (on) {
      const cam = await navigator.mediaDevices.getUserMedia({ video: camera(state.facing) });
      const track = cam.getVideoTracks()[0];
      await sender.replaceTrack(track);
      state.local.getVideoTracks().forEach((t) => t.stop());
      set({ local: new MediaStream([...audio, track]), camOn: true });
    } else {
      await sender.replaceTrack(null);
      state.local.getVideoTracks().forEach((t) => t.stop());
      set({ local: new MediaStream(audio), camOn: false, swapped: false });
    }
    if (callRef) updateDoc(callRef, { [myVideoKey()]: on }).catch(() => {});
  } catch { set({ error: 'no-camera' }); }
}
export const toggleCamera = () => setVideo(!state.camOn);

// Front ↔ back camera (while my video is on).
export async function switchCamera() {
  const sender = videoSender();
  if (!sender || !state.camOn) return;
  const facing = state.facing === 'user' ? 'environment' : 'user';
  try {
    const cam = await navigator.mediaDevices.getUserMedia({ video: camera(facing) });
    const track = cam.getVideoTracks()[0];
    await sender.replaceTrack(track);
    state.local.getVideoTracks().forEach((t) => t.stop());
    set({ local: new MediaStream([...state.local.getAudioTracks(), track]), facing });
  } catch { set({ error: 'no-camera' }); }
}

// My picture big and theirs small, or the other way round.
export const swapViews = () => set({ swapped: !state.swapped });

// "m:ss" for the call timer.
export const callClock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ---------- calls I missed ----------
// Calls to me that nobody answered in the last 3 days and that I have not cleared
// yet, newest first (lib/missed.js decides). "Cleared" is remembered on this phone only.
const MISSED_SEEN = 'family_1354_missed_seen'; // time (ms): missed calls up to here were cleared

export function useMissedCalls(me) {
  const [all, setAll] = useState([]);
  const [seenAt, setSeenAt] = useState(() => Number(localStorage.getItem(MISSED_SEEN)) || 0);
  useEffect(() => {
    if (!me?.id) return undefined;
    // every call made to me (a family makes few); missed.js picks the unanswered recent ones
    const q = query(callsCol(), where('toId', '==', me.id));
    return onSnapshot(q, (snap) => setAll(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), () => {});
  }, [me?.id]);
  const clear = () => { const now = Date.now(); localStorage.setItem(MISSED_SEEN, String(now)); setSeenAt(now); };
  return { missed: missedAfter(all, seenAt, Date.now()), clear };
}
