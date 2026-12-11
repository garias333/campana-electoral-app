/**
 * Orden 187 — «EL MENÚ SE VEÍA VIEJO». LA VERSIÓN DE LOS ARCHIVOS VA EN LA PÁGINA.
 *
 * Los .js y .css de public/ se editan con el mismo nombre (no hay nombres con hash). Con `max-age` en esos archivos, el navegador no preguntaba al servidor durante
 * 10 minutos, y una recarga normal solo revalida la PÁGINA, no sus scripts: se podía ver un common.js viejo (y con él el menú viejo, que además se pinta desde la copia
 * guardada en localStorage) aunque el servidor ya sirviera el nuevo. Dos piezas, que se refuerzan:
 *
 *   1. Los .js/.css/.html se sirven con `Cache-Control: no-cache` (app.js): el navegador los guarda pero PREGUNTA cada vez (ETag → 304).
 *   2. ESTE MÓDULO: al entregar una pantalla .html, cada <script src="/…js"> y <link href="/…css"> de la propia campaña lleva `?v=<versión>`. La versión es una huella del
 *      CONTENIDO de todos los .js y .css de public/ (se calcula al arrancar y cada vez que cambia la fecha o el tamaño de alguno; no depende de que alguien se acuerde de subirla).
 *      Cambia el código → cambia la versión → cambia la dirección de cada archivo → una recarga normal (que sí revalida la página) trae TODO nuevo, incluso en un navegador que
 *      todavía guardaba la copia vieja con su `max-age`.
 *
 * Solo toca GET/HEAD de archivos .html que existen dentro de public/ (nada de salir de la carpeta). Va en app.js DESPUÉS de las puertas de sesión y de complementos
 * y justo ANTES de express.static, que atiende todo lo demás. Las pantallas que no existen pasan de largo.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const versionApp = require('../lib/versionApp');

const PUBLICO = path.join(__dirname, '..', 'public');
const CARPETAS = ['js', 'css', 'app'];
const REVISAR_CADA_MS = 5000;

let version = null, firma = '', revisadaEn = 0;
const paginas = new Map();      // ruta absoluta → { mtimeMs, size, version, cuerpo }

function archivosDeCodigo() {
  const lista = [];
  const recorrer = (dir) => {
    let nombres = [];
    try { nombres = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const d of nombres) {
      const ruta = path.join(dir, d.name);
      if (d.isDirectory()) recorrer(ruta);
      else if (/\.(?:js|css)$/i.test(d.name)) lista.push(ruta);
    }
  };
  CARPETAS.forEach((c) => recorrer(path.join(PUBLICO, c)));
  try { lista.push(path.join(PUBLICO, 'service-worker.js')); } catch (_) { /* sin SW */ }
  return lista.sort();
}

/** La versión vigente: huella del contenido de todos los .js y .css. Se vuelve a mirar como máximo cada 5 s y solo se re-lee lo que cambió de fecha o tamaño. */
function versionActual() {
  const ahora = Date.now();
  if (version && ahora - revisadaEn < REVISAR_CADA_MS) return version;
  revisadaEn = ahora;
  const archivos = archivosDeCodigo();
  const marcas = [];
  for (const f of archivos) { try { const s = fs.statSync(f); marcas.push(`${f}|${s.size}|${s.mtimeMs}`); } catch (_) { /* desapareció */ } }
  const nuevaFirma = marcas.join('\n');
  if (version && nuevaFirma === firma) return version;
  const h = crypto.createHash('sha1');
  for (const f of archivos) { try { h.update(path.relative(PUBLICO, f)); h.update(fs.readFileSync(f)); } catch (_) { /* desapareció */ } }
  firma = nuevaFirma; version = h.digest('hex').slice(0, 10);
  return version;
}

/** Agrega ?v= a los scripts y hojas de estilo locales (dirección absoluta que empieza por «/» y no por «//»). Lo que ya trae «?» no se toca. */
function conVersion(html, v) {
  return html.replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*)(["'])(\/(?!\/)[^"'?#]+\.(?:js|css))\2/gi, (_t, ini, comilla, ruta) => `${ini}${comilla}${ruta}?v=${v}${comilla}`);
}

function paginasConVersion(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  let ruta;
  try { ruta = decodeURIComponent(String(req.path || '')); } catch (_) { return next(); }
  if (!/\.html$/i.test(ruta)) return next();
  const archivo = path.normalize(path.join(PUBLICO, ruta));
  if (archivo !== PUBLICO && !archivo.startsWith(PUBLICO + path.sep)) return next();
  let st;
  try { st = fs.statSync(archivo); } catch (_) { return next(); }
  if (!st.isFile()) return next();
  const v = versionActual();
  const marca = versionApp.marca();      // orden 207: la pantalla dice con qué versión se entregó
  let p = paginas.get(archivo);
  if (!p || p.mtimeMs !== st.mtimeMs || p.size !== st.size || p.version !== v || p.marca !== marca) {
    let texto;
    try { texto = fs.readFileSync(archivo, 'utf8'); } catch (_) { return next(); }
    p = { mtimeMs: st.mtimeMs, size: st.size, version: v, marca, cuerpo: conVersion(texto, v).replace(/<head[^>]*>/i, (h) => `${h}\n<meta name="app-version" content="${marca}">`) };
    paginas.set(archivo, p);
  }
  // `private` si la puerta de sesión ya lo marcó así; si no, solo `no-cache` (se guarda pero se revalida SIEMPRE). `res.send` pone el ETag y contesta 304.
  if (!res.get('Cache-Control')) res.set('Cache-Control', 'no-cache');
  res.type('html');
  return res.send(p.cuerpo);
}

module.exports = { paginasConVersion, versionActual, conVersion };
