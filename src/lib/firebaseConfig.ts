export const FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAsGbmUHclmtQB9GB9adbV6C66LRNPrTfU',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'desktop-93918.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'desktop-93918',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'desktop-93918.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '136373385411',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:136373385411:web:06d13d406f02094d660a76',
};

export const AUTH_BRIDGE_URL = 'https://hemvar.pages.dev/glint-auth';

export const isFirebaseConfigured = () =>
  Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId && FIREBASE_CONFIG.authDomain);
