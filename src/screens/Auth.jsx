// =====================================================================
// Auth.jsx — Sign-in, first-time household set-up, and asking to join.
// (Moved out of App.jsx unchanged; see App.jsx for how the screens fit.)
// =====================================================================
import React, { useState } from 'react';
import { Mail } from 'lucide-react';
import { GoogleAuthProvider, signInWithPopup, signInWithRedirect, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '../lib/firebase.js';
import { actions } from '../lib/sync.js';
import { t } from '../lib/i18n.js';
import { Centered, Logo, Notice, Panel, input, signOut } from '../ui/shared.jsx';

// =====================================================================
// Sign in with Google (easiest on Android) or with email + password.
// =====================================================================
export function AuthScreen() {
  const [mode, setMode] = useState('signin'); // 'signin' | 'create'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // Firebase error codes -> plain English. Anything not listed falls back to a
  // general message (with the code, so the Admin can look it up).
  const friendly = (e) =>
    ({
      'auth/invalid-credential': t('Wrong email or password.'),
      'auth/wrong-password': t('Wrong email or password.'),
      'auth/user-not-found': t('No account with that email — tap "New here? Create an account".'),
      'auth/email-already-in-use': t('That email already has an account — sign in instead.'),
      'auth/weak-password': t('Password must be at least 6 characters.'),
      'auth/invalid-email': t('That email address is not valid.'),
      'auth/missing-password': t('Type your password.'),
      'auth/too-many-requests': t('Too many attempts. Wait a few minutes and try again.'),
      'auth/network-request-failed': t('No internet connection. Check your signal and try again.'),
      'auth/user-disabled': t('This account has been switched off. Ask the family Admin.'),
      'auth/operation-not-allowed': t('This sign-in method is not switched on yet. Try "Continue with Google", or ask the Admin to turn it on.'),
      'auth/configuration-not-found': t('Sign-in is not set up yet. The Admin needs to turn it on in Firebase.'),
      'auth/unauthorized-domain': t('This web address is not yet allowed to sign in. The Admin needs to add it in Firebase.'),
      'auth/popup-closed-by-user': t('The Google window was closed before signing in. Try again.'),
      'auth/cancelled-popup-request': t('Sign-in was interrupted. Try again.'),
      'auth/account-exists-with-different-credential': t('This email already signs in another way — try the other button.')
    })[e.code] || t('Sign-in did not work{code}. Please try again.', { code: e.code ? ' (' + e.code.replace('auth/', '') + ')' : '' });

  const google = async () => {
    setMsg('');
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (e) {
      // Some phones (installed home-screen apps) block pop-ups: use a full-page redirect instead.
      if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, new GoogleAuthProvider());
      } else if (e.code !== 'auth/popup-closed-by-user') setMsg(friendly(e));
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      if (mode === 'create') {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await sendEmailVerification(cred.user).catch(() => {});
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (ex) {
      setMsg(friendly(ex));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!email.trim()) return setMsg(t('Type your email first, then tap "Forgot password".'));
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setMsg(t('Password reset email sent to {email}.', { email: email.trim() }));
    } catch (ex) {
      setMsg(friendly(ex));
    }
  };

  return (
    <Centered>
      <Panel>
        <Logo />
        <button onClick={google} className="w-full bg-white text-slate-900 font-semibold py-3 rounded-xl text-sm">
          {t('Continue with Google')}
        </button>
        <div className="flex items-center gap-2 text-[11px] text-slate-500"><span className="flex-1 border-t border-slate-800" />{t('or')}<span className="flex-1 border-t border-slate-800" /></div>
        <form onSubmit={submit} className="space-y-3">
          <input className={input} type="email" autoComplete="email" placeholder={t('Email')} value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className={input} type="password" autoComplete={mode === 'create' ? 'new-password' : 'current-password'} placeholder={t('Password')} value={password} onChange={(e) => setPassword(e.target.value)} />
          <button disabled={busy} className="w-full bg-emerald-500 text-slate-950 font-semibold py-3 rounded-xl text-sm">
            {mode === 'create' ? t('Create account') : t('Sign in with email')}
          </button>
        </form>
        {msg && <Notice text={msg} />}
        <div className="flex justify-between text-[11px]">
          <button onClick={() => setMode(mode === 'create' ? 'signin' : 'create')} className="text-emerald-400 underline">
            {mode === 'create' ? t('I already have an account') : t('New here? Create an account')}
          </button>
          {mode === 'signin' && <button onClick={reset} className="text-slate-400 underline">{t('Forgot password')}</button>}
        </div>
        <p className="text-[11px] text-center text-slate-500">{t('After signing in for the first time, the family Admin must approve you.')}</p>
      </Panel>
    </Centered>
  );
}

// =====================================================================
// First run, owner only: create the household and become its Admin.
// (The server only allows the owner's verified email to do this.)
// =====================================================================
export function CreateHousehold({ user }) {
  const [name, setName] = useState(user.displayName || '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setErr(t('Enter your name.'));
    setBusy(true);
    try {
      // Refresh the sign-in token so a just-confirmed email counts.
      await user.reload();
      await user.getIdToken(true);
      await actions.createHousehold(user, name.trim());
    } catch (ex) {
      setErr(
        ex.code !== 'permission-denied' ? ex.message
          : !auth.currentUser?.emailVerified ? t('Confirm your email first (we sent a link to {email}), then tap Create again.', { email: user.email })
          : t('Only the owner account can create the household.')
      );
      setBusy(false);
    }
  };
  return (
    <Centered>
      <Panel>
        <Logo />
        <p className="text-sm text-center text-slate-300">{t('Welcome. Set up the family household — you will be its Admin.')}</p>
        <form onSubmit={go} className="space-y-3">
          <input className={input} placeholder={t('Your name as the family sees it')} value={name} onChange={(e) => setName(e.target.value)} />
          <button disabled={busy} className="w-full bg-emerald-500 text-slate-950 font-semibold py-3 rounded-xl text-sm">{t('Create household')}</button>
        </form>
        {err && <Notice text={err} />}
        <SignOutLink email={user.email} />
      </Panel>
    </Centered>
  );
}

// =====================================================================
// Everyone else: ask to join, then wait for the Admin to approve.
// =====================================================================
export function JoinScreen({ user, request, recheck }) {
  const [name, setName] = useState(user.displayName || '');
  const [err, setErr] = useState('');
  const send = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setErr(t('Enter your name.'));
    try {
      await actions.requestJoin(user, name.trim());
    } catch (ex) {
      setErr(ex.message);
    }
  };
  return (
    <Centered>
      <Panel>
        <Logo />
        {request ? (
          <>
            <p className="text-sm text-center text-slate-300">
              {t('Request sent as {name}. Ask the family Admin to approve you in Users & Roles. This page opens the app by itself once you are approved.', { name: request.name })}
            </p>
            <button onClick={() => actions.cancelJoin(user)} className="w-full text-xs text-slate-400 underline">{t('Cancel request')}</button>
          </>
        ) : (
          <form onSubmit={send} className="space-y-3">
            <p className="text-sm text-center text-slate-300">{t('You are signed in but not yet part of the household.')}</p>
            <input className={input} placeholder={t('Your name as the family knows you')} value={name} onChange={(e) => setName(e.target.value)} />
            <button className="w-full bg-emerald-500 text-slate-950 font-semibold py-3 rounded-xl text-sm">{t('Ask to join')}</button>
          </form>
        )}
        {err && <Notice text={err} />}
        {!user.emailVerified && user.email && (
          <div className="space-y-1">
            <p className="text-[11px] text-amber-300 flex items-center gap-1"><Mail className="w-3.5 h-3.5" /> {t('Please confirm your email — we sent a link to {email}.', { email: user.email })}</p>
            <button onClick={recheck} className="text-[11px] text-emerald-400 underline">{t('I have confirmed my email')}</button>
          </div>
        )}
        <SignOutLink email={user.email} />
      </Panel>
    </Centered>
  );
}

export function SignOutLink({ email }) {
  return (
    <p className="text-[11px] text-center text-slate-500">
      {email ? t('Signed in as {email}', { email }) + ' · ' : ''}
      <button onClick={signOut} className="underline">{t('Sign out')}</button>
    </p>
  );
}
