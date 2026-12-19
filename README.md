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
