// =====================================================================
// CallLayer.jsx — the call screens, over everything else in the app:
//  - ringing: "{name} is calling…" with Accept / Decline
//  - on a call: the other person (video, or their initial for voice),
//    my own small picture, the timer, and Mute / Camera / End buttons
// The work is done in lib/calls.js; this only shows it.
// =====================================================================
import React, { useEffect, useRef, useState } from 'react';
import { Phone, PhoneOff, Mic, MicOff, Video, VideoOff, SwitchCamera } from 'lucide-react';
import { t } from '../lib/i18n.js';
import { telHref } from '../lib/phone.js';
import { useCalls, watchIncoming, acceptCall, declineCall, hangUp, toggleMute, toggleCamera, switchCamera, swapViews, callClock } from '../lib/calls.js';

// A <video> showing a live stream (the browser needs it set in code).
// Phones may refuse to start sound/picture on their own: then onBlocked() and
// the screen shows a "Tap for sound and video" button (which plays them).
const players = new Set();
export const playAll = () => players.forEach((el) => el.play?.().catch(() => {}));
function usePlayer(stream, onBlocked) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    players.add(el);
    el.play?.().catch(() => onBlocked?.());
    return () => players.delete(el);
  }, [stream]);
  return ref;
}
function Live({ stream, mirror, muted, className, onBlocked }) {
  const ref = usePlayer(stream, muted ? null : onBlocked);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className + (mirror ? ' -scale-x-100' : '')} />;
}
// For voice calls: play the other person's sound.
function LiveAudio({ stream, onBlocked }) {
  const ref = usePlayer(stream, onBlocked);
  return <audio ref={ref} autoPlay playsInline />;
}

const Big = ({ name }) => (
  <div className="h-28 w-28 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center text-5xl font-semibold text-emerald-200">
    {(name || '?').trim().charAt(0).toUpperCase()}
  </div>
);

const ERRORS = {
  'no-mic': 'The microphone is blocked. Allow it for this app in the phone settings.',
  'no-camera': 'The camera or microphone is blocked. Allow them for this app in the phone settings.',
  'no-connection': 'Could not connect the call. Check the internet on both phones and try again.'
};

export function CallLayer({ currentUser, users }) {
  const s = useCalls();
  const [, tick] = useState(0);
  const [blocked, setBlocked] = useState(false); // the phone would not start sound / picture
  useEffect(() => watchIncoming(currentUser), [currentUser?.id]);
  // the call timer
  useEffect(() => {
    if (s.call?.status !== 'connected') return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [s.call?.status]);

  const phoneOf = (id) => telHref((users || []).find((u) => u.id === id)?.phone);
  const btn = 'h-14 w-14 rounded-full flex items-center justify-center';

  // ---------- someone is calling me ----------
  if (s.incoming && !s.call) {
    const c = s.incoming;
    return (
      <div className="fixed inset-0 z-[60] bg-slate-950/95 flex flex-col items-center justify-center gap-6 p-6" role="dialog" aria-label={t('Incoming call')}>
        <Big name={c.fromName} />
        <div className="text-center">
          <p className="text-2xl font-semibold">{c.fromName}</p>
          <p className="text-sm text-slate-400 mt-1">{c.video ? t('Video call…') : t('Voice call…')}</p>
        </div>
        <div className="flex gap-12 mt-6">
          <div className="flex flex-col items-center gap-2">
            <button type="button" onClick={declineCall} className={btn + ' bg-rose-500 text-white'} aria-label={t('Decline')}><PhoneOff className="w-6 h-6" /></button>
            <span className="text-xs text-slate-300">{t('Decline')}</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <button type="button" onClick={acceptCall} className={btn + ' bg-emerald-500 text-slate-950'} aria-label={t('Accept call')}>{c.video ? <Video className="w-6 h-6" /> : <Phone className="w-6 h-6" />}</button>
            <span className="text-xs text-slate-300">{t('Accept call')}</span>
          </div>
        </div>
      </div>
    );
  }

  // a problem before any call started (e.g. microphone blocked)
  if (!s.call && s.error) {
    return (
      <div className="fixed bottom-24 inset-x-4 z-[60] bg-rose-500/15 border border-rose-500/40 text-rose-100 rounded-2xl p-3 text-sm" role="alert">{t(ERRORS[s.error] || s.error)}</div>
    );
  }
  if (!s.call) return null;

  // ---------- on a call ----------
  const c = s.call;
  const status = c.status === 'ringing' ? t('Calling…') : c.status === 'connecting' ? t('Connecting…')
    : c.status === 'connected' ? callClock(Date.now() - (c.startedAt || Date.now()))
    : c.reason === 'declined' ? t('Declined') : c.reason === 'missed' ? t('No answer') : c.reason === 'busy' ? t('On another call') : t('Call ended');
  const phone = phoneOf(c.other.id);
  // their picture shows only when their camera is on; mine only when mine is on
  const theirs = s.remoteVideo && s.remote?.getVideoTracks().length ? s.remote : null;
  const mine = s.camOn && s.local?.getVideoTracks().length ? s.local : null;
  const bigIsMine = s.swapped ? !!mine : !theirs && !!mine;
  const bigStream = bigIsMine ? mine : theirs;
  const smallStream = bigIsMine ? theirs : mine;
  return (
    <div className="fixed inset-0 z-[60] bg-slate-950 flex flex-col" role="dialog" aria-label={t('Call')}>
      {/* the other person's sound always plays here; pictures below are silent */}
      {s.remote ? <LiveAudio stream={s.remote} onBlocked={() => setBlocked(true)} /> : null}
      {/* big picture: theirs (or mine when swapped); small picture: the other one — tap it to swap */}
      {bigStream && <Live stream={bigStream} muted mirror={bigIsMine && s.facing === 'user'} onBlocked={() => setBlocked(true)} className="absolute inset-0 w-full h-full object-cover" />}
      {blocked && c.status !== 'ended' && (
        <button type="button" onClick={() => { playAll(); setBlocked(false); }}
          className="absolute inset-x-6 top-1/3 z-10 bg-emerald-500 text-slate-950 font-semibold rounded-2xl py-4 text-base shadow-lg">{t('Tap for sound and video')}</button>
      )}
      <div className="relative flex-1 flex flex-col items-center justify-center gap-3 p-6">
        {!bigStream && <Big name={c.other.name} />}
        <p className="text-2xl font-semibold drop-shadow">{c.other.name}</p>
        <p className="text-sm text-slate-200 drop-shadow" role="status">{status}</p>
        {c.status === 'ringing' && s.ringNote && (
          // their phone cannot ring (locked or app closed): say why, and offer the phone number
          <div className="text-xs text-amber-100 bg-amber-500/15 border border-amber-500/40 rounded-xl p-3 text-center max-w-xs" role="note">
            {s.ringNote === 'no-phones'
              ? t("{name}'s phone can't ring — notifications are off on their phone. They will see the call only if the app is open.", { name: c.other.name })
              : t("Couldn't reach {name}'s phone. They will see the call only if the app is open.", { name: c.other.name })}
            {phone && <a href={phone} className="block mt-2 underline text-emerald-300">{t('Call {name} by phone instead', { name: c.other.name })}</a>}
          </div>
        )}
        {s.error && <p className="text-xs text-rose-200 text-center max-w-xs">{t(ERRORS[s.error] || s.error)}</p>}
        {c.status === 'ended' && phone && (
          <a href={phone} className="text-xs underline text-emerald-300">{t('Call {name} by phone instead', { name: c.other.name })}</a>
        )}
      </div>
      {smallStream && (
        <button type="button" onClick={swapViews} className="absolute top-4 right-4 w-28 h-40 rounded-xl overflow-hidden border border-slate-600 bg-black z-10" aria-label={t('Swap views')} title={t('Swap views')}>
          <Live stream={smallStream} muted mirror={!bigIsMine && s.facing === 'user'} className="w-full h-full object-cover" />
        </button>
      )}
      {c.status !== 'ended' && (
        <div className="relative flex justify-center gap-5 pb-10">
          <button type="button" onClick={toggleMute} className={btn + (s.muted ? ' bg-white text-slate-950' : ' bg-slate-800 text-white')} aria-label={s.muted ? t('Unmute') : t('Mute')}>
            {s.muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
          </button>
          {/* any call: turn my video on / off */}
          <button type="button" onClick={toggleCamera} className={btn + (s.camOn ? ' bg-slate-800 text-white' : ' bg-white text-slate-950')} aria-label={s.camOn ? t('Turn off video') : t('Turn on video')}>
            {s.camOn ? <Video className="w-6 h-6" /> : <VideoOff className="w-6 h-6" />}
          </button>
          {s.camOn && (
            <button type="button" onClick={switchCamera} className={btn + ' bg-slate-800 text-white'} aria-label={t('Switch camera')}>
              <SwitchCamera className="w-6 h-6" />
            </button>
          )}
          <button type="button" onClick={hangUp} className={btn + ' bg-rose-500 text-white'} aria-label={t('End call')}><PhoneOff className="w-6 h-6" /></button>
        </div>
      )}
    </div>
  );
}
