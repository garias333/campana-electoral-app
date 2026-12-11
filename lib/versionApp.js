'use strict';
/**
 * La versión publicada (orden 207): el número de parche (`.version-parche`) y el nombre de la caché del service worker. La usan GET /api/version y la etiqueta
 * <meta name="app-version"> que el servidor escribe en cada pantalla: si difieren, la app ofrece «Actualizar».
 */
const fs = require('fs');
const path = require('path');

const PROYECTO = path.join(__dirname, '..');

function leer(ruta) {
  try { return fs.readFileSync(path.join(PROYECTO, ruta), 'utf8'); } catch (_) { return ''; }
}

function versionApp() {
  const version = leer('.version-parche').replace(/[^0-9A-Za-z._-]/g, '').slice(0, 20);
  const sw = /const CACHE_NAME = '([A-Za-z0-9._-]+)'/.exec(leer('public/service-worker.js'));
  return { version, sw: sw ? sw[1] : '' };
}

const marca = () => { const v = versionApp(); return `${v.version}|${v.sw}`; };

module.exports = { versionApp, marca };
