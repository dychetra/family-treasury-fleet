// =====================================================================
// firebase.js — connects the app to your Firebase project.
// The settings come from .env.local (VITE_FIREBASE_*). They are public by
// design (every Firebase web app ships them); the security rules are what
// protect the data.
// =====================================================================
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager
} from 'firebase/firestore';

const env = import.meta.env;

export const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID
});

export const auth = getAuth(app);

// Firestore keeps a copy on the phone, so the app still opens and saves
// with a weak signal; changes upload when the connection comes back.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  ignoreUndefinedProperties: true
});

// The family's single household. All data lives under households/<id>.
export const HOUSEHOLD_ID = env.VITE_HOUSEHOLD_ID || 'main';

// For testing on this computer only: `npm run dev:emulators` points the app
// at local fake Firebase servers instead of the real project.
if (env.VITE_USE_EMULATORS === '1') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
