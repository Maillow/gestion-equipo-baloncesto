export { initializeApp, getApp } from 'firebase/app';
export { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signInWithCredential, onAuthStateChanged, signOut, connectAuthEmulator } from 'firebase/auth';
export { initializeFirestore, persistentLocalCache, doc, getDoc, getDocs, setDoc, deleteDoc, collection, onSnapshot, connectFirestoreEmulator } from 'firebase/firestore';
