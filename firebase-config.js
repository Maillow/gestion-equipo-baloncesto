// Configuració web de Firebase. No és secreta: la seguretat la donen les regles de firestore.rules.
// Si és null, l'app principal funciona sense Firebase (només en aquest navegador o amb l'espai de Claude).
window.FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCXN2LJXmlEIroXW3OCvskmGD6VL_G4PHo',
  authDomain: 'basquet-equip.firebaseapp.com',
  projectId: 'basquet-equip',
  storageBucket: 'basquet-equip.firebasestorage.app',
  messagingSenderId: '189517029524',
  appId: '1:189517029524:web:71d7f788027636e2661481'
};
