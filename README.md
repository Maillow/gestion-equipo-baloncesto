# 🏀 Mi equipo · Baloncesto

App sencilla para llevar el seguimiento de las jugadoras en cada entrenamiento.

**Cómo usarla:** abre `index.html` en el navegador (móvil u ordenador). No necesita instalar nada.

- **Jugadoras:** añade a cada jugadora (nombre y dorsal) y sus objetivos individuales.
- **Entrenos:** crea un entreno y, para cada jugadora, marca si asiste, valora el entreno (1-10), la actitud (1-10) y si ha cumplido cada objetivo (✓ / ✗). Pulsar otra vez un valor lo quita.
- **Resumen:** medias de valoración y actitud, % de objetivos cumplidos y asistencia, por jugadora y del equipo.
- **Ajustes:** nombre del equipo, copia de seguridad (descargar / cargar) y borrar datos.

Los datos se guardan solo en el navegador del dispositivo (localStorage). Usa la copia de seguridad para no perderlos o para pasarlos a otro dispositivo.

## Versión de una sola página

`python3 tools/inline.py . salida.html` junta `index.html`, `style.css` y `app.js` en un único archivo HTML. Esa es la versión que se usa como página de Claude, donde los datos se guardan también en la nube y se ven desde cualquier dispositivo.

## Firebase: dades al núvol i enllaç de cada jugadora

Si `firebase-config.js` té la configuració del projecte (`basquet-equip`), l'app es connecta a Firebase:

- L'entrenadora inicia la sessió amb Google. Només el compte indicat a `firestore.rules` pot llegir i canviar les dades.
- A la fitxa de cada jugadora hi ha **Comparteix l'enllaç**: crea un enllaç secret (`jugadora.html#codi`) que no necessita cap compte.
- La jugadora veu les seves dades, les mitjanes de l'equip i els objectius d'equip, i pot posar la seva valoració de cada entrenament. Les autovaloracions surten al perfil de la jugadora a l'app de l'entrenadora.
- `vendor/firebase.js` és el SDK de Firebase empaquetat (vegeu `tools/firebase-entry.js`): `npx esbuild tools/firebase-entry.js --bundle --format=esm --minify --outfile=vendor/firebase.js` amb el paquet `firebase` instal·lat.
- Per provar-ho en local amb els emuladors, afegeix `?emu` a l'adreça.
