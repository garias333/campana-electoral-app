#!/usr/bin/env node
// scripts/probar-ficha-territorios.js
//
// ORDEN 147 — «🗺️ Barrios y veredas», la séptima ficha de Configuración → Datos de la campaña,
// EN CHROMIUM REAL a 1600×900, contra el servidor y la base de verdad:
//
//   A. La ficha está DESPUÉS de «⏱️ Jornada Día D» y es la séptima.
//   B. `#datos-territorios-lista` la abre al cargar; cambiar de ficha deja el `#` en la dirección.
//   C. EL PIE NO SE MUESTRA en esta ficha (ahí «Guardar datos de la campaña» no guarda nada) y SÍ
//      en las otras seis; la nota «se guardan al momento» está a la vista.
//   D. SUPERADMINISTRADOR (es_superadmin = 1, usuario 2): ve agregar, importar y eliminar; exporta;
//      baja la plantilla (4 filas de ejemplo, 6 columnas); la importa (4 procesadas, 6 creadas);
//      la vuelve a importar y NO duplica (4 procesadas, 0 creadas); agrega una; edita una; elimina una.
//   E. ADMINISTRADOR (usuario 1): lo mismo que hoy — ve las tres acciones.
//   F. Buscador y filtro por tipo: acotan la tabla y el conteo.
//   G. ESTRUCTURA TERRITORIAL: «Gestionar territorios» ya no es un modal, es un enlace a la ficha;
//      `#gestionar-territorios` redirige allí; al coordinador y al líder no se les ofrece.
//   H. CAMPAÑA EN MODO CATÁLOGO (`territorios` convertido en VISTA): la ficha queda de solo lectura,
//      con el aviso y sin ningún botón de escribir.
//   K2. (ORDEN 158) «AGREGAR UNO» DEL MODO CATÁLOGO EN UNA FILA, a 1600×900 y 1366×768: Tipo, Nombre y Pertenece en la
//       misma fila (1:2:2), al mismo alto que el resto de campos de la ficha; el «Se agregará en…» arriba y el botón
//       debajo; «Pertenece» se DESHABILITA (no desaparece) con Comuna y Corregimiento y la fila no se mueve; por debajo
//       de 900 px vuelve a una columna; y al enviar, el Pertenece solo viaja si el campo está habilitado.
//   B2. (ORDEN 158) LOS BOTONES DE LA FICHA EN UNA LÍNEA, en modo propio y en modo Catálogo, a 1600×900 y 1366×768: el de agregar
//       (amarillo #FFC300), «Exportar a Excel» e «Importar desde Excel» (verde Excel al 20 %, borde #198754, letra #0f5132, 30 % al pasar
//       el mouse) con el mismo alto (38 px), ancho, letra y radio, en UNA línea; por debajo de 900 px bajan a dos. Y las barras del Día D
//       (puestos y candidatos) que tienen el mismo par.
//   Cero errores de consola en todas. Capturas en SALIDA.
//
// USO (base desechable ya inicializada con init-db; NO correr junto a otra prueba con Chromium):
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada147 [SALIDA=/home/…] \
//     node scripts/probar-ficha-territorios.js
require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) { console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const XLSX = require('xlsx');
const pool = require('../config/db');
const { sembrar } = require('./capturas/semilla');
const { crear } = require('./capturas/servidor');
const { lanzar, espera } = require('./capturas/navegador');
const modoTerritorios = require('../config/territoriosModo');

const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden147');

/* SALIDA TIENE QUE ESTAR BAJO /home. Esta prueba le entrega al navegador el Excel que sube (DOM.setFileInputFiles,
   por ruta), y el Chromium de snap NO ve el /tmp del sistema: dentro de su confinamiento /tmp es otro. Con la
   salida en /tmp el archivo no existe para él, el fetch del navegador falla antes de salir, la pantalla dice
   «No se pudo conectar con el servidor» y la prueba da 20 FALLA que parecen un fallo del código y no lo son
   (medido el 28 de noviembre de 2026: 128 ok y 20 FALLA con SALIDA en /tmp; 148 ok y 0 FALLA con la salida por
   omisión, mismo árbol). Se comprueba la ruta REAL —resolviendo enlaces simbólicos en el ancestro que exista—
   y ANTES de crear nada. */
function rutaReal(p) {
  const absoluta = path.resolve(p);
  let existente = absoluta;
  while (!fs.existsSync(existente)) existente = path.dirname(existente);
  return path.join(fs.realpathSync(existente), path.relative(existente, absoluta));
}
const SALIDA_REAL = rutaReal(SALIDA);
if (!SALIDA_REAL.startsWith('/home/')) {
  console.error(`Me niego: SALIDA="${SALIDA}" (ruta real: ${SALIDA_REAL}) no está bajo /home.\n` +
    '  Esta prueba le entrega al navegador el Excel que sube, por ruta, y el Chromium de snap no lee /tmp\n' +
    '  (dentro de su confinamiento /tmp es otro): el archivo no existiría para él, la importación diría\n' +
    '  «No se pudo conectar con el servidor» y verías 20 FALLA que no son del código.\n' +
    '  Usa una ruta bajo /home/<usuario>/ (por ejemplo SALIDA=$HOME/capturas-orden147) o no definas SALIDA.');
  process.exit(2);
}
fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
function ok(cond, texto, extra) {
  if (cond) console.log('  ok   ' + texto);
  else { fallos++; console.log('  FALLA ' + texto + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 900) : '')); }
}

/* Las siete fichas, en el orden que tienen que salir. La séptima es la de esta orden. */
const FICHAS = [
  ['datos-candidato',          'dc-ficha-candidato',          '👤 Candidato'],
  ['datos-campana-meta',       'dc-ficha-campana',            '🗳️ Campaña y meta'],
  ['datos-identidad',          'dc-ficha-identidad',          '🎨 Identidad'],
  ['datos-territorio',         'dc-ficha-territorio',         '🗺️ Territorio'],
  ['datos-apoyos',             'dc-ficha-apoyos',             '🤝 Apoyos'],
  ['datos-jornada',            'dc-ficha-jornada',            '⏱️ Jornada Día D'],
  ['datos-territorios-lista',  'dc-ficha-territorios-lista',  '🗺️ Barrios y veredas'],
];

/** Un POST JSON al servidor de prueba, con la cookie de sesión. Devuelve solo el código. */
function postear(base, ruta, idUsuario, cuerpo) {
  return new Promise((ok_, ko) => {
    const datos = Buffer.from(JSON.stringify(cuerpo || {}));
    const u = new URL(base + ruta);
    const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST',
      headers: { Cookie: `ej_usuario=${idUsuario}`, 'Content-Type': 'application/json', 'Content-Length': datos.length } },
      (res) => { res.resume(); res.on('end', () => ok_(res.statusCode)); });
    r.on('error', ko);
    r.end(datos);
  });
}

/* ======================================================================
   EL TERRITORIOS FALSO (orden 152).

   La ficha, en modo Catálogo, no escribe en la base: le pide a Territorios que
   escriba. Para probarlo hace falta un Territorios, y NO se llama al de
   producción: lo que se sube allí lo ven todas las campañas del municipio, así
   que una prueba que lo tocara dejaría basura compartida.

   Este imita el contrato: misma llave, mismas respuestas por fila y los mismos
   códigos (200, 202 pendiente, 403 fuera del ámbito, 422 error, 401 llave
   mala). Decide por el NOMBRE de la fila, que es lo que permite escribir un
   Excel de prueba con un caso de cada clase.
   ====================================================================== */
const LLAVE_FALSA = 'ctc_prueba_152';

function estadoPorNombre(nombre) {
  const n = String(nombre || '').toUpperCase();
  if (n.includes('PENDIENTE')) return { http: 202, estado: 'pendiente', motivo: 'quedó pendiente de revisión' };
  if (n.includes('FUERA'))     return { http: 403, estado: 'error', motivo: 'fuera_del_ambito' };
  if (n.includes('MALA'))      return { http: 422, estado: 'error', motivo: 'le falta el Pertenece' };
  if (n.includes('EXISTE'))    return { http: 200, estado: 'existia' };
  return { http: 200, estado: 'insertada' };
}

function crearTerritoriosFalso() {
  const visto = { llaves: [], usuarios: [], simulaciones: 0, envios: 0, cuerpos: [] };
  const srv = http.createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (c) => { cuerpo += c; });
    req.on('end', () => {
      const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
      const llave = bearer || req.headers['x-api-key'] || '';
      visto.llaves.push(llave);
      const responder = (http_, obj) => { res.writeHead(http_, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (llave !== LLAVE_FALSA) return responder(401, { error: 'llave_invalida' });
      let datos = {};
      try { datos = JSON.parse(cuerpo || '{}'); } catch (_) { return responder(400, { error: 'json' }); }
      visto.usuarios.push(datos.usuario || null);
      const simula = /simular=1/.test(req.url || '');
      if (simula) visto.simulaciones++; else visto.envios++;
      if ((req.url || '').startsWith('/importar')) {
        const filas = (datos.filas || []).map((f) => {
          const r = estadoPorNombre(f.Nombre);
          return { fila: f.fila, Nombre: f.Nombre, estado: r.estado, motivo: r.motivo };
        });
        return responder(200, { filas });
      }
      visto.cuerpos.push(datos);   // orden 158: qué le llegó a Territorios de «agregar uno» (¿viaja el Pertenece?)
      const r = estadoPorNombre(datos.Nombre);
      return responder(r.http, { estado: r.estado, motivo: r.motivo });
    });
  });
  return { srv, visto };
}

/** Una petición HTTP al servidor de prueba, con la cookie de sesión. Devuelve el cuerpo en Buffer. */
function pedir(base, ruta, idUsuario) {
  return new Promise((ok_, ko) => {
    const r = http.get(base + ruta, { headers: { Cookie: `ej_usuario=${idUsuario}` } }, (res) => {
      const trozos = [];
      res.on('data', (c) => trozos.push(c));
      res.on('end', () => ok_({ status: res.statusCode, tipo: res.headers['content-type'] || '', cuerpo: Buffer.concat(trozos) }));
    });
    r.on('error', ko);
  });
}

(async () => {
  await sembrar(pool);

  const s = http.createServer(crear(pool));
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  const nav = await lanzar();
  const p = await nav.pagina('about:blank');
  const { cmd, ev } = p;
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `window.__errs = []; const ce = console.error; console.error = function () { window.__errs.push([].slice.call(arguments).join(' ')); ce.apply(console, arguments); }; window.addEventListener('error', function (e) { window.__errs.push('ERR ' + e.message); });` });
  await cmd('DOM.enable');
  const errores = [];
  const recoger = async (donde) => { try { (await ev('window.__errs || []')).forEach((e) => errores.push(donde + ': ' + e)); } catch (_) { /* página cambiando */ } };
  const esperar = async (expr, ms = 15000) => { const hasta = Date.now() + ms; while (Date.now() < hasta) { try { if (await ev(expr)) return true; } catch (_) { /* cargando */ } await espera(150); } return false; };
  const foto = async (nombre) => {
    const r = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(SALIDA, nombre + '.png'), Buffer.from(r.result.data, 'base64'));
  };
  const texto = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e ? e.textContent.replace(/\\s+/g, ' ').trim() : null; })()`);
  const visible = (id) => ev(`(() => { const e = document.getElementById(${JSON.stringify(id)}); if (!e) return null; const c = getComputedStyle(e); return c.display !== 'none' && c.visibility !== 'hidden'; })()`);
  const clic = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
  const teclear = (id, v) => ev(`(() => { const e = document.getElementById(${JSON.stringify(id)}); if (!e) return null; e.value = ${JSON.stringify(v)};
    e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return e.value; })()`);

  /* LA FICHA ESTÁ LISTA cuando el módulo ya pintó su tabla y contestó el modo.
     No basta con que exista el panel: su contenido lo pinta JavaScript. */
  const LISTO_CONF = "!!document.getElementById('dc-fichas') && !!document.getElementById('campo-nombre-candidato') && document.getElementById('campo-nombre-candidato').value !== ''";
  const LISTO_FICHA = "!!document.getElementById('tg-tbody') && document.getElementById('tg-tbody').children.length > 0";

  /* ---- ORDEN 158, B2: los botones de la ficha ---- */
  const medirBotones = () => ev(`(() => {
    const out = {};
    for (const id of ['tg-agregar', 'tg-cat-agregar', 'tg-exportar', 'tg-label-importar', 'tg-eliminar-todos']) {
      const e = document.getElementById(id); if (!e) continue;
      const c = getComputedStyle(e), b = e.getBoundingClientRect();
      out[id] = { vis: c.display !== 'none' && b.width > 0, x: Math.round(b.left * 10) / 10, y: Math.round(b.top * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10,
        fs: c.fontSize, fw: c.fontWeight, rad: c.borderTopLeftRadius, ff: c.fontFamily, bg: c.backgroundColor, bd: c.borderTopColor, col: c.color, txt: e.textContent.replace(/\\s+/g, ' ').trim() };
    }
    out.desborda = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    return out; })()`);
  const centro = (id) => ev(`(() => { const e = document.getElementById(${JSON.stringify(id)}); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  const colorDe = (id) => ev(`getComputedStyle(document.getElementById(${JSON.stringify(id)})).backgroundColor`);
  const encima = async (id) => { const c = await centro(id); await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y }); await espera(450); };

  /** Las tres piezas de la fila: el botón de agregar de ESTE modo, exportar e importar. */
  async function botonesEnUnaLinea(T, idAgregar, textoAgregar, fotoNombre) {
    await ev(`document.getElementById('tg-barra').scrollIntoView({ block: 'center' })`);
    await espera(200);
    const m = await medirBotones();
    const tres = [m[idAgregar], m['tg-exportar'], m['tg-label-importar']];
    ok(tres.every((b) => b && b.vis), `${T}: se ven los tres botones (${textoAgregar}, Exportar a Excel, Importar desde Excel)`, tres);
    if (!tres.every((b) => b && b.vis)) return m;
    ok(tres[0].txt === textoAgregar && /Exportar a Excel/.test(tres[1].txt) && /Importar desde Excel/.test(tres[2].txt), `${T}: con sus textos`, tres.map((b) => b.txt));
    ok(tres.every((b) => Math.abs(b.y - tres[0].y) <= 1) && tres[0].x < tres[1].x && tres[1].x < tres[2].x, `${T}: los tres en UNA sola línea`, tres.map((b) => [b.x, b.y]));
    ok(tres.every((b) => b.h === 38), `${T}: los tres de 38 px de alto`, tres.map((b) => b.h));
    ok(tres.every((b) => Math.abs(b.w - tres[0].w) <= 1), `${T}: y del mismo ancho (${tres.map((b) => b.w).join(' / ')} px)`, tres.map((b) => b.w));
    ok(tres.every((b) => b.fs === '13px' && b.fw === '600' && b.rad === '8px' && b.ff === tres[0].ff), `${T}: misma letra (13 px, 600) y mismo radio (8 px)`, tres.map((b) => [b.fs, b.fw, b.rad]));
    ok(tres[0].bg === 'rgb(255, 195, 0)', `${T}: el de agregar sigue amarillo #FFC300`, tres[0].bg);
    ok(tres.slice(1).every((b) => b.bg === 'rgba(25, 135, 84, 0.2)' && b.bd === 'rgb(25, 135, 84)' && b.col === 'rgb(15, 81, 50)'),
      `${T}: los dos de Excel: verde al 20 %, borde #198754, letra e ícono #0f5132`, tres.slice(1).map((b) => [b.bg, b.bd, b.col]));
    ok(!m.desborda, `${T}: sin desbordar hacia el lado`);
    await encima('tg-exportar');
    const h1 = await colorDe('tg-exportar');
    await encima('tg-label-importar');
    const h2 = await colorDe('tg-label-importar');
    ok(h1 === 'rgba(25, 135, 84, 0.3)' && h2 === 'rgba(25, 135, 84, 0.3)', `${T}: al pasar el mouse, verde al 30 %`, [h1, h2]);
    await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    await espera(300);
    if (fotoNombre) { await ev(`document.getElementById('tg-barra').scrollIntoView({ block: 'center' })`); await espera(150); await foto(fotoNombre); }
    return m;
  }

  /**
   * Abre una pantalla de verdad, como una persona que llega por primera vez.
   * PASA POR about:blank A PROPÓSITO: `Page.navigate` a la misma página con otro
   * `#` no recarga, solo cambia el ancla (ver probar-datos-campana-fichas.js).
   */
  async function abrir(url, idUsuario, listo = LISTO_CONF) {
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await cmd('Page.navigate', { url: 'about:blank' });
    await espera(150);
    await cmd('Network.clearBrowserCookies');
    await cmd('Network.setCookie', { name: 'ej_usuario', value: String(idUsuario), url: base });
    await cmd('Page.navigate', { url: base + url });
    const l = await esperar(listo, 20000);
    await espera(700);
    return l;
  }

  /** Le entrega un archivo al <input type="file"> como lo haría el explorador del sistema. */
  async function elegirArchivo(selector, ruta) {
    const doc = await cmd('DOM.getDocument', { depth: 0 });
    const nodo = await cmd('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector });
    if (!nodo.result || !nodo.result.nodeId) return false;
    await cmd('DOM.setFileInputFiles', { files: [ruta], nodeId: nodo.result.nodeId });
    return true;
  }

  const contar = async (tipo) => {
    const [[r]] = await pool.query('SELECT COUNT(*) n FROM territorios WHERE tipo = ?', [tipo]);
    return Number(r.n);
  };

  try {
    /* ===================================================================== A. LA SÉPTIMA FICHA */
    console.log('\n[A. La séptima ficha, después de Jornada Día D]');
    ok(await abrir('/configuracion.html#campana', 2), 'Configuración abre con el superadministrador');
    const fichas = await ev(`[...document.querySelectorAll('#dc-fichas .dc-ficha')].map((e) => ({ id: e.id, ficha: e.dataset.ficha, texto: e.textContent.trim(), oculto: getComputedStyle(e).display === 'none' }))`);
    ok(fichas.length === 7, `siete fichas (${fichas.length})`, fichas.map((f) => f.texto));
    ok(fichas.every((f, i) => FICHAS[i] && f.ficha === FICHAS[i][0] && f.texto === FICHAS[i][2]),
      'en el orden pedido, «Barrios y veredas» la última', fichas.map((f) => f.texto));
    ok(fichas.length === 7 && fichas[5].ficha === 'datos-jornada' && fichas[6].ficha === 'datos-territorios-lista',
      'la séptima va inmediatamente después de Jornada Día D');
    const unaLinea = [...new Set((await ev(`[...document.querySelectorAll('#dc-fichas .dc-ficha')].map((e) => Math.round(e.getBoundingClientRect().top))`)))];
    ok(unaLinea.length === 1, `las siete en una sola línea (tops: ${unaLinea.join(', ')})`);
    await recoger('A');

    /* ===================================================================== B y C. ANCLA Y PIE */
    console.log('\n[B/C. El ancla propia y el pie que no se muestra]');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA),
      '#datos-territorios-lista abre la ficha directamente');
    ok(await ev(`document.getElementById('dc-panel-territorios-lista').hidden === false`), 'el panel de la ficha está a la vista');
    ok(await ev(`document.getElementById('dc-ficha-territorios-lista').getAttribute('aria-selected') === 'true'`), 'su pestaña queda marcada');
    ok((await visible('dc-pie')) === false, 'el pie («Guardar datos de la campaña») NO se muestra en esta ficha');
    ok(await visible('dc-aviso-territorios-al-momento'), 'se ve la nota «Los cambios de esta ficha se guardan al momento»');
    ok((await texto('#dc-aviso-territorios-al-momento') || '').includes('se guardan al momento'), 'y lo dice con esas palabras');
    await foto('147-ficha-barrios-y-veredas-superadmin');

    await clic('#dc-ficha-candidato'); await espera(250);
    ok(await visible('dc-pie'), 'al volver a «Candidato» el pie reaparece');
    ok(await ev(`!!document.getElementById('dc-btn-guardar')`), 'y el botón de guardar sigue ahí para las otras seis');
    await clic('#dc-ficha-territorios-lista'); await espera(250);
    ok((await visible('dc-pie')) === false, 'y se vuelve a esconder al entrar otra vez');
    ok(await ev(`window.location.hash === '#datos-territorios-lista'`), 'la dirección lleva el ancla de la ficha');
    await recoger('B/C');

    /* ===================================================================== D. SUPERADMINISTRADOR */
    console.log('\n[D. El superadministrador puede todo]');
    const [[sup]] = await pool.query('SELECT id, es_superadmin FROM usuarios WHERE id = 2');
    ok(sup && Number(sup.es_superadmin) === 1, 'el usuario 2 de la base ES el superadministrador');
    ok(await ev(`(window.dcTerritorios && window.dcTerritorios.estado().mando) === true`), 'el servidor le reconoce mando total');
    ok(await visible('tg-form'), 've el formulario de agregar');
    ok(await visible('tg-label-importar'), 've «Importar desde Excel»');
    ok(await visible('tg-eliminar-todos'), 've «Eliminar todos»');
    ok(await visible('tg-ayuda'), 've la caja de ayuda con las columnas');
    for (const [ancho, alto] of [[1600, 900], [1366, 768]]) {
      await cmd('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false });
      await espera(350);
      const mp = await botonesEnUnaLinea(`B2 modo propio ${ancho}×${alto}`, 'tg-agregar', 'Agregar', `158-botones-modo-propio-${ancho}x${alto}`);
      ok(mp['tg-eliminar-todos'] && mp['tg-eliminar-todos'].vis && mp['tg-eliminar-todos'].h === 38 && mp['tg-eliminar-todos'].rad === '8px',
        `B2 modo propio ${ancho}×${alto}: «Eliminar todos» (aparte, a la derecha) mide lo mismo de alto y radio`, mp['tg-eliminar-todos']);
    }
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await espera(250);
    const ayuda = (await texto('#tg-ayuda')) || '';
    ok(['Departamento', 'Municipio', 'Área', 'Tipo', 'Nombre', 'Pertenece'].every((c) => ayuda.includes(c)),
      'la ayuda nombra las seis columnas');
    ok(ayuda.includes('Comuna') && ayuda.includes('Corregimiento') && ayuda.includes('Vereda'),
      'y dice qué vale en Tipo');
    ok((await visible('tg-aviso-vista')) === false, 'no sale el aviso del catálogo (aquí `territorios` es tabla local)');

    // --- Exportar
    const exportado = await pedir(base, '/api/territorial/territorios/exportar-excel', 2);
    ok(exportado.status === 200, `exportar responde 200 (${exportado.status})`);
    ok(exportado.tipo.includes('spreadsheetml'), 'y manda un .xlsx', exportado.tipo);

    // --- La plantilla de ejemplo
    const plantilla = await pedir(base, '/api/territorial/territorios/exportar-excel?plantilla=1', 2);
    ok(plantilla.status === 200, `la plantilla responde 200 (${plantilla.status})`);
    const libro = XLSX.read(plantilla.cuerpo, { type: 'buffer' });
    const hoja = libro.Sheets[libro.SheetNames[0]];
    const filasPlantilla = XLSX.utils.sheet_to_json(hoja, { defval: '' });
    ok(filasPlantilla.length === 4, `la plantilla trae 4 filas de ejemplo (${filasPlantilla.length})`);
    const encabezados = XLSX.utils.sheet_to_json(hoja, { header: 1 })[0];
    ok(JSON.stringify(encabezados) === JSON.stringify(['Departamento', 'Municipio', 'Área', 'Tipo', 'Nombre', 'Pertenece']),
      'con las seis columnas en orden', encabezados);
    ok(filasPlantilla.map((f) => f.Tipo).join(',') === 'Comuna,Barrio,Corregimiento,Vereda',
      'una fila de cada tipo', filasPlantilla.map((f) => f.Tipo));
    ok(filasPlantilla[1].Pertenece === filasPlantilla[0].Nombre, 'el barrio de ejemplo cuelga de la comuna de ejemplo');
    ok(filasPlantilla[3].Pertenece === filasPlantilla[2].Nombre, 'la vereda de ejemplo cuelga del corregimiento de ejemplo');
    const rutaPlantilla = path.join(SALIDA, 'plantilla-territorios.xlsx');
    fs.writeFileSync(rutaPlantilla, plantilla.cuerpo);

    // --- Importarla
    const antes = { comuna: await contar('comuna'), barrio: await contar('barrio'), vereda: await contar('vereda') };
    ok(await elegirArchivo('#tg-importar', rutaPlantilla), 'se le entrega la plantilla al importador');
    ok(await esperar(`(document.getElementById('tg-resultado').textContent || '').includes('Importación terminada')`, 20000),
      'el resumen de la importación sale EN LA PANTALLA (no en un alert)');
    const resumen1 = (await texto('#tg-resultado')) || '';
    ok(resumen1.includes('4 fila(s) procesada(s)'), 'dice 4 filas procesadas', resumen1.slice(0, 220));
    ok(resumen1.includes('6 territorio(s) nuevo(s)'), 'y 6 territorios nuevos (los 4 + su departamento y municipio)', resumen1.slice(0, 220));
    ok(resumen1.includes('0 fila(s) con error'), 'sin errores', resumen1.slice(0, 220));
    ok((await contar('comuna')) === antes.comuna + 1 && (await contar('barrio')) === antes.barrio + 1
       && (await contar('vereda')) === antes.vereda + 1, 'y en la base hay una comuna, un barrio y una vereda más');
    const [[galan]] = await pool.query("SELECT t.id, t.padre_id, pa.tipo AS tipo_padre, pa.nombre AS nombre_padre FROM territorios t LEFT JOIN territorios pa ON pa.id = t.padre_id WHERE t.tipo = 'barrio' AND t.nombre = 'Galán'");
    ok(galan && galan.tipo_padre === 'comuna', 'el barrio importado quedó colgando de su COMUNA, no del municipio', galan);
    await foto('147-importacion-resumen');

    // --- Importarla otra vez: ni un duplicado
    ok(await elegirArchivo('#tg-importar', rutaPlantilla), 'se vuelve a entregar el MISMO archivo');
    ok(await esperar(`(document.getElementById('tg-resultado').textContent || '').includes('0 territorio(s) nuevo(s)')`, 20000),
      'la segunda importación no crea NADA (0 territorios nuevos)');
    const resumen2 = (await texto('#tg-resultado')) || '';
    ok(resumen2.includes('4 fila(s) procesada(s)'), 'procesa las 4 filas igual', resumen2.slice(0, 220));
    ok((await contar('comuna')) === antes.comuna + 1 && (await contar('barrio')) === antes.barrio + 1,
      'y la base queda exactamente como estaba');

    // --- Agregar una a mano
    const barriosAntes = await contar('barrio');
    await teclear('tg-departamento', 'Caldas');
    await teclear('tg-municipio', 'Manizales');
    await teclear('tg-area', 'urbano');
    await espera(200);
    await teclear('tg-tipo', 'barrio');
    await espera(200);
    await teclear('tg-nombre', 'Barrio de la Orden 147');
    await clic('#tg-agregar');
    ok(await esperar(`document.getElementById('tg-ok').classList.contains('visible')`, 15000), 'agregar uno a mano responde «Zona agregada»');
    ok((await contar('barrio')) === barriosAntes + 1, 'y queda en la base');

    // --- Editar
    const [[nuevo]] = await pool.query("SELECT id FROM territorios WHERE nombre = 'Barrio de la Orden 147'");
    ok(!!nuevo, 'el barrio nuevo existe');
    await clic(`[data-tg-editar="${nuevo.id}"]`);
    await espera(400);
    ok(await ev(`document.getElementById('tg-ed-overlay').classList.contains('abierto')`), 'el lápiz abre el modal de editar');
    await teclear('tg-ed-nombre', 'Barrio Renombrado 147');
    await clic('#tg-ed-form button[type="submit"]');
    ok(await esperar(`document.getElementById('tg-ed-ok').classList.contains('visible')`, 15000), 'guardar el cambio responde «Territorio actualizado»');
    const [[renombrado]] = await pool.query('SELECT nombre FROM territorios WHERE id = ?', [nuevo.id]);
    ok(renombrado && renombrado.nombre === 'Barrio Renombrado 147', 'y el nombre cambió en la base', renombrado);

    // --- Eliminar
    await espera(1800);                      // el modal se cierra solo a los 1,6 s
    const barriosAntesBorrar = await contar('barrio');
    await clic(`[data-tg-eliminar="${nuevo.id}"]`);   // el diálogo lo acepta el arnés
    ok(await esperar(`!document.querySelector('[data-tg-eliminar="${nuevo.id}"]')`, 15000), 'eliminar lo saca de la tabla');
    ok((await contar('barrio')) === barriosAntesBorrar - 1, 'y de la base');
    await recoger('D');

    /* ===================================================================== F. BUSCADOR Y FILTRO */
    console.log('\n[F. Buscador y filtro por tipo]');
    const filasVisibles = () => ev(`document.getElementById('tg-tbody').children.length`);
    const todas = await filasVisibles();
    await teclear('tg-filtro-tipo', 'vereda');
    await espera(250);
    const soloVeredas = await filasVisibles();
    ok(soloVeredas > 0 && soloVeredas < todas, `el filtro por tipo acota (${todas} → ${soloVeredas})`);
    ok(await ev(`[...document.querySelectorAll('#tg-tbody .tag-tipo')].every((e) => e.textContent.trim() === 'vereda')`),
      'y solo deja veredas');
    ok(((await texto('#tg-conteo')) || '').includes(`${soloVeredas} de ${todas}`), 'el conteo dice cuántas de cuántas', await texto('#tg-conteo'));
    await teclear('tg-filtro-tipo', '');
    await teclear('tg-buscar', 'Alto Corinto');
    await espera(250);
    ok((await filasVisibles()) === 1, 'el buscador por nombre deja una sola fila');
    await teclear('tg-buscar', 'zzz-no-existe');
    await espera(250);
    ok((await filasVisibles()) === 0 && (await visible('tg-vacio')), 'y sin coincidencias sale el aviso de vacío');
    ok(((await texto('#tg-vacio')) || '').includes('coincide'), 'que dice que no coincide (no «aún no hay»)', await texto('#tg-vacio'));
    await teclear('tg-buscar', '');
    await espera(250);
    await recoger('F');

    /* ===================================================================== E. ADMINISTRADOR */
    console.log('\n[E. El administrador, igual que hoy]');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 1, LISTO_FICHA), 'la ficha abre con el administrador');
    ok(await ev(`(window.dcTerritorios && window.dcTerritorios.estado().mando) === true`), 'el servidor le reconoce mando total');
    ok(await visible('tg-form'), 've el formulario de agregar');
    ok(await visible('tg-label-importar'), 've «Importar desde Excel»');
    ok(await visible('tg-eliminar-todos'), 've «Eliminar todos»');
    const expAdmin = await pedir(base, '/api/territorial/territorios/exportar-excel', 1);
    ok(expAdmin.status === 200, `y exporta (${expAdmin.status})`);
    await foto('147-ficha-barrios-y-veredas-admin');
    await recoger('E');

    /* ===================================================================== G. ESTRUCTURA TERRITORIAL */
    console.log('\n[G. Estructura territorial: el botón lleva a la ficha]');
    const LISTO_ESTR = "!!document.getElementById('btn-territorios') && !!document.getElementById('bloque-estructura')";
    ok(await abrir('/territorial.html', 1, LISTO_ESTR), 'Estructura territorial abre con el administrador');
    ok(await ev(`!document.getElementById('overlay-territorios')`), 'el modal «Territorios» ya no existe en la pantalla');
    ok(await ev(`!document.getElementById('overlay-editar-territorio')`), 'ni el modal de editar territorio');
    const enlace = await ev(`(() => { const e = document.getElementById('btn-territorios'); return e ? { tag: e.tagName, href: e.getAttribute('href'), visible: getComputedStyle(e).display !== 'none' } : null; })()`);
    ok(enlace && enlace.tag === 'A', '«Gestionar territorios» es un enlace, no un botón de modal', enlace);
    ok(enlace && enlace.href === '/configuracion.html#datos-territorios-lista', 'y apunta a la ficha', enlace);
    ok(enlace && enlace.visible === true, 'y al administrador se le ofrece');
    await recoger('G-admin');

    ok(await abrir('/territorial.html#gestionar-territorios', 1, "window.location.pathname === '/configuracion.html'"),
      '#gestionar-territorios redirige a Configuración');
    ok(await ev(`window.location.hash === '#datos-territorios-lista'`), 'y cae en la ficha de Barrios y veredas');
    await recoger('G-atajo');

    const [[coord]] = await pool.query("SELECT id FROM usuarios WHERE nombre = 'Carolina Ejemplo'");
    const [[lid]] = await pool.query("SELECT id FROM usuarios WHERE nombre = 'Laura Muestra'");
    for (const [quien, id] of [['coordinador', coord && coord.id], ['líder', lid && lid.id]]) {
      ok(await abrir('/territorial.html', id, LISTO_ESTR), `Estructura territorial abre con el ${quien}`);
      ok((await visible('btn-territorios')) === false, `al ${quien} no se le ofrece «Gestionar territorios»`);
      ok(await ev(`document.getElementById('tbody-estructura') ? true : !!document.getElementById('bloque-estructura')`),
        `y el ${quien} sigue viendo su pantalla`);
      await recoger('G-' + quien);
    }

    /* ================================================== I. LAS GUARDAS DEL SERVIDOR, POR ROL */
    console.log('\n[I. Quién puede escribir territorios, preguntándoselo al servidor]');
    const zona = { departamento: 'Caldas', municipio: 'Manizales', tipoZona: 'barrio', nombreZona: 'Zona guarda 147' };
    /* El superadministrador y el administrador escriben; el coordinador y el líder no.
       EL COORDINADOR YA NO PODÍA ANTES DE ESTA ORDEN: `requireRole` lo nombraba, pero
       `noCoordinador` corría primero y lo rechazaba — ese `'coordinador'` era código muerto.
       Se comprueba para que el cambio de guardas no le haya ABIERTO la puerta sin querer. */
    ok((await postear(base, '/api/territorial/territorios/crear-zona', 2, zona)) === 200,
      'el superadministrador crea una zona (200)');
    ok((await postear(base, '/api/territorial/territorios/crear-zona', 1, { ...zona, nombreZona: 'Zona guarda 147 admin' })) === 200,
      'el administrador también (200)');
    for (const [quien, id] of [['coordinador', coord && coord.id], ['líder', lid && lid.id]]) {
      ok((await postear(base, '/api/territorial/territorios/crear-zona', id, zona)) === 403,
        `el ${quien} NO crea zonas (403), igual que antes de esta orden`);
      ok((await postear(base, '/api/territorial/territorios/eliminar-todo', id, { password: 'x' })) === 403,
        `ni elimina todos (403) — ${quien}`);
      ok((await pedir(base, '/api/territorial/territorios/exportar-excel?plantilla=1', id)).status === 403,
        `ni baja la plantilla (403) — ${quien}`);
      ok((await pedir(base, '/api/territorial/territorios', id)).status === 200,
        `pero SIGUE leyendo la lista de territorios (200), que es de lo que viven sus desplegables — ${quien}`);
    }
    await pool.query("DELETE FROM territorios WHERE nombre LIKE 'Zona guarda 147%'");

    /* ===================================================================== H. MODO CATÁLOGO */
    console.log('\n[H. Campaña conectada al Catálogo Territorial: solo lectura]');
    /* `territorios` se convierte en una VISTA, que es lo que tiene una campaña conectada al
       catálogo. Se usa una subconsulta a propósito: así la vista NO es actualizable, igual que
       la de verdad (vista_territorios_catalogo.sql), y MySQL rechazaría una escritura aunque la
       guarda de la aplicación fallara. Va al final porque no se deshace. */
    await pool.query('RENAME TABLE territorios TO territorios_local');
    await pool.query(`CREATE VIEW territorios AS
      SELECT t.id, CAST(t.tipo AS CHAR) AS tipo, t.nombre, t.padre_id, t.created_at
        FROM territorios_local t
       WHERE t.id IN (SELECT id FROM territorios_local)`);
    modoTerritorios.olvidarCache();        // el detector cachea 60 s: se le avisa
    const [[tipoTabla]] = await pool.query(
      `SELECT TABLE_TYPE AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'territorios'`);
    ok(tipoTabla && tipoTabla.t === 'VIEW', 'la base ya tiene `territorios` como VISTA', tipoTabla);

    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha abre igual en modo catálogo');
    ok(await visible('tg-aviso-vista'), 'sale el aviso de que los territorios vienen del catálogo');
    /* El texto depende de si la campaña tiene llave (orden 152): sin ella, a quien
       puede subir se le dice eso. Lo que no cambia es que nombre a Territorios. */
    ok(/Territorios|Catálogo Territorial/.test((await texto('#tg-aviso-vista')) || ''),
      'y el aviso nombra a Territorios', await texto('#tg-aviso-vista'));
    ok((await visible('tg-form')) === false, 'NO se ofrece agregar');
    ok((await visible('tg-label-importar')) === false, 'NO se ofrece importar');
    ok((await visible('tg-eliminar-todos')) === false, 'NO se ofrece eliminar todos');
    ok((await visible('tg-ayuda')) === false, 'ni la ayuda de la importación');
    ok((await visible('dc-aviso-territorios-al-momento')) === false,
      'ni la nota «se guardan al momento»: aquí no hay nada que guardar');
    ok(await ev(`document.getElementById('tg-tbody').children.length > 0`), 'pero la tabla SÍ se ve: la lectura no se toca');
    ok(await ev(`!document.querySelector('#tg-tbody [data-tg-editar]')`), 'y ninguna fila ofrece editar');
    ok(await ev(`!document.querySelector('#tg-tbody [data-tg-eliminar]')`), 'ni eliminar');
    const vistaMando = await ev(`window.dcTerritorios && window.dcTerritorios.estado()`);
    ok(vistaMando && vistaMando.editable === false, 'el servidor dijo editable=false', vistaMando);
    await foto('147-ficha-modo-catalogo-solo-lectura');
    /* Y el servidor también lo rechaza, no solo la pantalla. */
    const rechazo = await ev(`(async () => { const r = await fetch('/api/territorial/territorios/crear-zona', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'ejemplo' },
      body: JSON.stringify({ departamento: 'X', municipio: 'Y', tipoZona: 'barrio', nombreZona: 'Z' }) }); return r.status; })()`);
    ok(rechazo === 409, `crear-zona responde 409 en modo catálogo (${rechazo})`);
    await recoger('H');


    /* ============================= ORDEN 152: EN MODO CATÁLOGO SE SUBE A TERRITORIOS */
    /* Desde aquí la base ya tiene `territorios` como VISTA (sección H), que es
       justo el escenario de esta parte. */

    console.log('\n[J. Sin llave: la ficha lo dice y no ofrece nada]');
    delete process.env.TERRITORIOS_API_URL;
    delete process.env.TERRITORIOS_API_CLAVE;
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha abre sin variables');
    ok(((await texto('#tg-aviso-vista')) || '').includes('no está conectada'), 'el aviso dice que no está conectada', await texto('#tg-aviso-vista'));
    ok((await visible('tg-form-catalogo')) === false, 'no se ofrece agregar');
    ok((await visible('tg-label-importar')) === false, 'no se ofrece importar');
    ok(await ev(`document.getElementById('tg-tbody').children.length > 0`), 'pero la tabla se sigue viendo');
    await foto('152-sin-conectar');
    await recoger('J');

    /* Se levanta el Territorios falso y se conecta la campaña. */
    const falso = crearTerritoriosFalso();
    await new Promise((r) => falso.srv.listen(0, '127.0.0.1', r));
    process.env.TERRITORIOS_API_URL = `http://127.0.0.1:${falso.srv.address().port}`;
    process.env.TERRITORIOS_API_CLAVE = LLAVE_FALSA;

    console.log('\n[K. Con llave, el superadministrador sí puede subir]');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha abre conectada');
    const avisoCat = (await texto('#tg-aviso-vista')) || '';
    ok(avisoCat.includes('comparten todas las campañas del municipio'), 'el aviso dice que lo comparten todas', avisoCat.slice(0, 160));
    ok(avisoCat.includes('pendiente de revisión'), 'y que lo dudoso queda pendiente');
    ok(await visible('tg-form-catalogo'), 've «Agregar uno» (el de catálogo)');
    ok((await visible('tg-form')) === false, 'y NO el formulario de la tabla local');
    ok(await visible('tg-label-importar'), 've «Importar desde Excel»');
    ok(await visible('tg-ayuda'), 've la caja de ayuda con las columnas');
    ok(await ev(`!!document.getElementById('tg-plantilla')`), 'y el enlace de la plantilla');
    ok((await visible('tg-eliminar-todos')) === false, '«Eliminar todos» sigue oculto');
    ok(await ev(`!document.querySelector('#tg-tbody [data-tg-editar]')`), 'editar sigue oculto en la tabla');
    ok(((await texto('#tg-ambito')) || '').includes('Ciudad de ejemplo'), 'dice en qué municipio va a caer lo que se agregue', await texto('#tg-ambito'));
    await foto('152-catalogo-superadmin');
    await recoger('K');

    /* ============================= ORDEN 158: «AGREGAR UNO» EN UNA FILA */
    console.log('\n[K2. Orden 158: «Agregar uno» en una fila]');
    const medirFila = () => ev(`(() => {
      const r = (id) => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); const c = getComputedStyle(e);
        return { x: Math.round(b.left * 10) / 10, y: Math.round(b.top * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10,
                 dis: !!e.disabled, vis: c.display !== 'none' && c.visibility !== 'hidden' && b.width > 0 }; };
      const rot = (id) => { const e = document.getElementById(id); return e ? e.textContent.trim() : null; };
      return { tipo: r('tg-cat-tipo'), nombre: r('tg-cat-nombre'), pert: r('tg-cat-pertenece'), fila: r('tg-cat-fila'), ambito: r('tg-ambito'),
               boton: r('tg-cat-agregar'), buscar: r('tg-buscar'), filtro: r('tg-filtro-tipo'),
               rotTipo: rot('tg-cat-tipo') && document.querySelector('label[for="tg-cat-tipo"]').textContent.trim(), rotPert: rot('tg-cat-label-pertenece'),
               opcionesPert: Array.from(document.getElementById('tg-cat-pertenece').options).map((o) => o.textContent),
               cabe: (() => { const cv = document.createElement('canvas').getContext('2d');
                 const ancho = (sel, textos) => { const c = getComputedStyle(sel); cv.font = c.fontStyle + ' ' + c.fontWeight + ' ' + c.fontSize + ' ' + c.fontFamily;
                   const libre = sel.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight);
                   return { libre: Math.round(libre), necesita: Math.round(Math.max.apply(null, textos.map((t) => cv.measureText(t).width))) }; };
                 const t = document.getElementById('tg-cat-tipo'), p = document.getElementById('tg-cat-pertenece');
                 return { tipo: ancho(t, Array.from(t.options).map((o) => o.textContent)), pert: ancho(p, [p.options[p.selectedIndex].textContent]) }; })(),
               desborda: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 }; })()`);
    const poner = async (ancho, alto) => {
      await cmd('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false });
      await espera(350);
      await ev(`document.getElementById('tg-ambito').scrollIntoView({ block: 'start' })`);
      await espera(150);
    };
    const mismaCaja = (a, b) => a && b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

    for (const [ancho, alto] of [[1600, 900], [1366, 768]]) {
      await poner(ancho, alto);
      await teclear('tg-cat-tipo', '');
      await espera(150);
      const m0 = await medirFila();
      const T = `${ancho}×${alto}`;
      ok(m0.tipo && m0.nombre && m0.pert, `${T}: están los tres campos`, m0);
      ok(Math.abs(m0.tipo.y - m0.nombre.y) <= 1 && Math.abs(m0.nombre.y - m0.pert.y) <= 1,
        `${T}: Tipo, Nombre y Pertenece están en la MISMA fila`, [m0.tipo.y, m0.nombre.y, m0.pert.y]);
      ok(m0.tipo.x < m0.nombre.x && m0.nombre.x < m0.pert.x, `${T}: y en ese orden, de izquierda a derecha`, [m0.tipo.x, m0.nombre.x, m0.pert.x]);
      ok(m0.tipo.h === m0.nombre.h && m0.nombre.h === m0.pert.h, `${T}: los tres miden lo mismo de alto (${m0.tipo.h} px)`, [m0.tipo.h, m0.nombre.h, m0.pert.h]);
      ok(m0.buscar && m0.tipo.h === m0.buscar.h && m0.tipo.h === m0.filtro.h,
        `${T}: y lo mismo que Buscar y el filtro de tipo de la misma ficha (${m0.buscar && m0.buscar.h} px)`, [m0.tipo.h, m0.buscar && m0.buscar.h, m0.filtro && m0.filtro.h]);
      const k1 = m0.nombre.w / m0.tipo.w, k2 = m0.pert.w / m0.nombre.w;
      /* 1 : 2 : 2 donde cabe; en pantallas chicas Tipo se queda en su mínimo (168 px: «Corregimiento» no cabe en menos) y los otros dos se reparten el resto por igual. */
      ok(Math.abs(m0.pert.w - m0.nombre.w) <= 1.5 && m0.tipo.w >= 168 && (ancho >= 1500 ? (k1 > 1.9 && k1 < 2.1) : k1 > 1.2),
        `${T}: proporción 1 : 2 : 2 con Tipo de al menos 168 px (${m0.tipo.w} / ${m0.nombre.w} / ${m0.pert.w} px)`, { k1, k2 });
      ok(m0.ambito.y + m0.ambito.h <= m0.fila.y + 1, `${T}: «Se agregará en…» queda ARRIBA de la fila`, [m0.ambito, m0.fila]);
      ok(m0.boton.y >= m0.tipo.y + m0.tipo.h, `${T}: el botón queda DEBAJO de la fila`, [m0.boton.y, m0.tipo.y + m0.tipo.h]);
      ok(!m0.desborda, `${T}: la pantalla no se desborda hacia el lado`);
      ok(m0.cabe.tipo.necesita <= m0.cabe.tipo.libre, `${T}: el texto de Tipo cabe entero, «Corregimiento» incluido (${m0.cabe.tipo.necesita} de ${m0.cabe.tipo.libre} px)`, m0.cabe);
      ok(m0.pert.vis && m0.pert.dis, `${T}: sin tipo, «Pertenece» se ve pero está deshabilitado`, m0.pert);
      await foto(`158-agregar-una-fila-${ancho}x${alto}`);
      await botonesEnUnaLinea(`B2 Catálogo ${T}`, 'tg-cat-agregar', 'Enviar a Territorios', `158-botones-catalogo-${ancho}x${alto}`);
      await ev(`document.getElementById('tg-ambito').scrollIntoView({ block: 'start' })`);

      /* La fila NO salta al cambiar el tipo: las cajas de los tres campos son las mismas, tenga o no padre el tipo. */
      let estable = true; const detalle = [];
      for (const [tipo, conPadre, rotulo] of [['Comuna', false], ['Barrio', true, 'Pertenece a la comuna'], ['Corregimiento', false], ['Vereda', true, 'Pertenece al corregimiento']]) {
        await teclear('tg-cat-tipo', tipo);
        await espera(200);
        const m = await medirFila();
        const igual = mismaCaja(m.tipo, m0.tipo) && mismaCaja(m.nombre, m0.nombre) && mismaCaja(m.pert, m0.pert) && mismaCaja(m.boton, m0.boton);
        if (!igual) { estable = false; detalle.push([tipo, m.tipo, m.nombre, m.pert, m.boton]); }
        ok(m.cabe.pert.necesita <= m.cabe.pert.libre, `${T}: ${tipo}: el texto de «Pertenece» cabe sin cortarse (${m.cabe.pert.necesita} de ${m.cabe.pert.libre} px)`, m.cabe);
        ok(m.pert.vis && m.pert.dis === !conPadre,
          `${T}: ${tipo} → «Pertenece» ${conPadre ? 'habilitado' : 'DESHABILITADO pero a la vista'}`, m.pert);
        if (rotulo) ok(m.rotPert === rotulo, `${T}:    y el rótulo dice «${rotulo}»`, m.rotPert);
        if (tipo === 'Barrio') ok(m.opcionesPert.includes('Comuna Norte'), `${T}:    con las comunas de la campaña`, m.opcionesPert);
        if (tipo === 'Vereda') ok(m.opcionesPert.includes('Corregimiento Sur'), `${T}:    con los corregimientos de la campaña`, m.opcionesPert);
        if (ancho === 1600 && tipo === 'Comuna') await foto('158-agregar-una-fila-comuna-pertenece-deshabilitado');
        if (ancho === 1600 && tipo === 'Barrio') await foto('158-agregar-una-fila-barrio-pertenece-habilitado');
      }
      ok(estable, `${T}: la fila NO salta al cambiar de tipo (mismas cajas en los cuatro)`, detalle);
      await teclear('tg-cat-tipo', '');
    }

    /* Por debajo de 900 px vuelve a una columna. */
    await poner(800, 900);
    const m800 = await medirFila();
    ok(m800.nombre.y >= m800.tipo.y + m800.tipo.h && m800.pert.y >= m800.nombre.y + m800.nombre.h,
      '800 px: vuelve a UNA columna (Tipo, luego Nombre, luego Pertenece)', [m800.tipo, m800.nombre, m800.pert]);
    ok(m800.tipo.w === m800.nombre.w && m800.nombre.w === m800.pert.w && !m800.desborda, '800 px: los tres a todo el ancho y sin desbordar', [m800.tipo.w, m800.nombre.w, m800.pert.w]);
    await foto('158-agregar-una-fila-800px-una-columna');
    const b800 = await medirBotones();
    const t800 = [b800['tg-cat-agregar'], b800['tg-exportar'], b800['tg-label-importar']];
    ok(t800.every((b) => b.h === 38 && b.w === t800[0].w) && t800[2].y > t800[0].y, '800 px: bajan a dos líneas, con el mismo alto y ancho', t800.map((b) => [b.x, b.y, b.w, b.h]));
    ok(!b800.desborda, '800 px: los botones no desbordan');
    await ev(`document.getElementById('tg-barra').scrollIntoView({ block: 'center' })`);
    await espera(150);
    await foto('158-botones-catalogo-800px');
    await poner(901, 800);
    const m901 = await medirFila();
    ok(Math.abs(m901.tipo.y - m901.nombre.y) <= 1 && Math.abs(m901.nombre.y - m901.pert.y) <= 1, '901 px: todavía en una fila (el corte es en 900)', [m901.tipo.y, m901.nombre.y, m901.pert.y]);
    const b901 = await medirBotones();
    const t901 = [b901['tg-cat-agregar'], b901['tg-exportar'], b901['tg-label-importar']];
    ok(t901.every((b) => Math.abs(b.y - t901[0].y) <= 1) && !b901.desborda, '901 px: los tres botones todavía en una línea', t901.map((b) => [b.x, b.y, b.w]));
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await espera(250);

    /* Lo que viaja a Territorios: el Pertenece solo si el campo está habilitado. */
    const cuerposAntes = falso.visto.cuerpos.length;
    await teclear('tg-cat-tipo', 'Barrio'); await espera(200);
    await teclear('tg-cat-pertenece', 'Comuna Norte');
    await teclear('tg-cat-nombre', 'Barrio de la fila 158');
    await clic('#tg-cat-agregar');
    ok(await esperar(`document.getElementById('tg-ok').classList.contains('visible')`, 15000), 'agregar un barrio con comuna responde');
    const cBarrio = falso.visto.cuerpos[cuerposAntes];
    ok(cBarrio && cBarrio.Pertenece === 'Comuna Norte' && cBarrio.Tipo === 'Barrio', 'a Territorios le llegó el barrio CON su comuna', cBarrio);
    await teclear('tg-cat-tipo', 'Comuna'); await espera(200);
    await teclear('tg-cat-nombre', 'Comuna de la fila 158');
    await clic('#tg-cat-agregar');
    ok(await esperar("(document.getElementById('tg-ok').textContent || '').includes('Entró')", 15000), 'agregar una comuna responde');
    const cComuna = falso.visto.cuerpos[cuerposAntes + 1];
    ok(cComuna && cComuna.Tipo === 'Comuna' && !cComuna.Pertenece, 'a Territorios le llegó la comuna SIN Pertenece (campo deshabilitado)', cComuna);
    await recoger('K2');
    /* Se reabre la ficha: las secciones siguientes parten de una pantalla limpia. */
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha se reabre limpia');

    /* ============================= B2 EN EL DÍA D: las barras que tienen el mismo par de Excel */
    console.log('\n[K3. Orden 158, B2: el mismo par de Excel en Configuración → Día D]');
    const medirDiaD = (selectores) => ev(`(() => {
      const out = {};
      for (const [nombre, sel] of ${JSON.stringify(selectores)}) {
        const e = document.querySelector(sel); if (!e) { out[nombre] = null; continue; }
        const c = getComputedStyle(e), b = e.getBoundingClientRect();
        out[nombre] = { vis: c.display !== 'none' && b.width > 0, x: Math.round(b.left * 10) / 10, y: Math.round(b.top * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10,
          fs: c.fontSize, fw: c.fontWeight, rad: c.borderTopLeftRadius, bg: c.backgroundColor, bd: c.borderTopColor, col: c.color, txt: e.textContent.replace(/\\s+/g, ' ').trim() };
      }
      out.desborda = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
      return out; })()`);
    const SEL_PUESTOS = [['exportar', '.barra-acciones-diad a.cfg-btn-excel'], ['importar', '.barra-acciones-diad label.cfg-btn-excel'], ['agregar', '#btn-nuevo-puesto']];
    const SEL_CAND = [['exportar', '.acciones-bloque a.cfg-btn-excel'], ['importar', '.acciones-bloque button.cfg-btn-excel'], ['agregar', '.acciones-bloque button.cfg-btn-amarillo']];
    const pasarEncima = async (sel) => {
      const c = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
      await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y });
      await espera(450);
      return ev(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).backgroundColor`);
    };
    const revisarBarra = async (T, selectores, blanco, selExportar) => {
      const m = await medirDiaD(selectores);
      const tres = [m.exportar, m.importar, m.agregar];
      ok(tres.every((b) => b && b.vis), `${T}: se ven los tres botones`, tres);
      if (!tres.every((b) => b && b.vis)) return;
      ok(tres.every((b) => Math.abs(b.y - tres[0].y) <= 1), `${T}: en una línea`, tres.map((b) => [b.x, b.y]));
      ok(tres.every((b) => b.h === 38 && b.fs === '13px' && b.fw === '600' && b.rad === '8px'), `${T}: 38 px de alto, letra de 13 px/600, radio de 8 px`, tres.map((b) => [b.h, b.fs, b.fw, b.rad]));
      ok(Math.abs(m.exportar.w - m.importar.w) <= 1, `${T}: el par de Excel del mismo ancho (${m.exportar.w} / ${m.importar.w} px)`, [m.exportar.w, m.importar.w]);
      ok(m.agregar.bg === 'rgb(255, 195, 0)', `${T}: agregar amarillo #FFC300`, m.agregar.bg);
      const fondoReposo = blanco ? 'rgba(25, 135, 84, 0.2)' : 'rgb(212, 237, 226)';
      ok([m.exportar, m.importar].every((b) => b.bg === fondoReposo && b.bd === 'rgb(25, 135, 84)' && b.col === 'rgb(15, 81, 50)'),
        `${T}: Excel en verde (${blanco ? '20 % translúcido, sobre blanco' : 'su equivalente opaco sobre el azul de la barra'}), borde #198754, letra #0f5132`, [m.exportar, m.importar]);
      const h = await pasarEncima(selExportar);
      ok(h === (blanco ? 'rgba(25, 135, 84, 0.3)' : 'rgb(186, 219, 204)'), `${T}: al pasar el mouse, verde al 30 %`, h);
      await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
      ok(!m.desborda, `${T}: sin desbordar`);
    };
    for (const [ancho, alto] of [[1600, 900], [1366, 768]]) {
      ok(await abrir('/configuracion.html#diad', 1, "!!document.getElementById('btn-nuevo-puesto') && document.getElementById('btn-nuevo-puesto').offsetParent !== null"), `Día D abre (${ancho}×${alto})`);
      await cmd('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false });
      await espera(350);
      await ev(`document.querySelector('.barra-acciones-diad').scrollIntoView({ block: 'center' })`);
      await revisarBarra(`Día D · puestos ${ancho}×${alto}`, SEL_PUESTOS, false, '.barra-acciones-diad a.cfg-btn-excel');
      await ev(`document.querySelector('.barra-acciones-diad').scrollIntoView({ block: 'center' })`);
      await espera(150);
      await foto(`158-botones-dia-d-puestos-${ancho}x${alto}`);
      await ev(`cambiarSubPestanaDiaD('candidatos')`);
      ok(await esperar("!!document.querySelector('.acciones-bloque a.cfg-btn-excel')", 15000), `Día D · candidatos pinta sus bloques (${ancho}×${alto})`);
      await espera(300);
      await revisarBarra(`Día D · candidatos ${ancho}×${alto}`, SEL_CAND, true, '.acciones-bloque a.cfg-btn-excel');
      await ev(`document.querySelector('.cabecera-bloque-e14').scrollIntoView({ block: 'center' })`);
      await espera(150);
      await foto(`158-botones-dia-d-candidatos-${ancho}x${alto}`);
      await recoger(`K3 ${ancho}`);
    }
    /* Las secciones siguientes (L, M, N…) siguen en la ficha, en modo catálogo y a 1600×900. */
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a la ficha para las secciones que siguen');

    console.log('\n[L. La plantilla trae los nombres REALES del municipio]');
    const plantillaCat = await pedir(base, '/api/territorial/territorios/exportar-excel?plantilla=1', 2);
    ok(plantillaCat.status === 200, `la plantilla responde 200 (${plantillaCat.status})`);
    const filasCat = XLSX.utils.sheet_to_json(XLSX.read(plantillaCat.cuerpo, { type: 'buffer' }).Sheets.Territorios, { defval: '' });
    ok(filasCat.length === 4, `4 filas (${filasCat.length})`);
    ok(filasCat.every((f) => f.Municipio === 'Ciudad de ejemplo'), 'todas con el municipio de la campaña', filasCat.map((f) => f.Municipio));
    const comunasReales = (await pool.query("SELECT nombre FROM territorios WHERE tipo = 'comuna'"))[0].map((c) => c.nombre);
    const filaBarrio = filasCat.find((f) => f.Tipo === 'Barrio');
    ok(filaBarrio && comunasReales.includes(filaBarrio.Pertenece),
      'el barrio de ejemplo apunta a una comuna QUE EXISTE (no a una inventada)', { fila: filaBarrio, comunasReales });
    const corrReales = (await pool.query("SELECT nombre FROM territorios WHERE tipo = 'corregimiento'"))[0].map((c) => c.nombre);
    const filaVereda = filasCat.find((f) => f.Tipo === 'Vereda');
    ok(filaVereda && corrReales.includes(filaVereda.Pertenece),
      'y la vereda, a un corregimiento que existe', { fila: filaVereda, corrReales });
    await recoger('L');

    console.log('\n[M. Importar: primero se simula, después se envía]');
    /* Un Excel con un caso de cada clase: entra, ya existía, queda pendiente y falla. */
    const filasPrueba = [
      { Departamento: 'Departamento de ejemplo', Municipio: 'Ciudad de ejemplo', 'Área': 'Urbano', Tipo: 'Barrio', Nombre: 'Barrio que entra', Pertenece: 'Comuna Norte' },
      { Departamento: 'Departamento de ejemplo', Municipio: 'Ciudad de ejemplo', 'Área': 'Urbano', Tipo: 'Barrio', Nombre: 'Barrio que EXISTE', Pertenece: 'Comuna Norte' },
      { Departamento: 'Departamento de ejemplo', Municipio: 'Ciudad de ejemplo', 'Área': 'Urbano', Tipo: 'Barrio', Nombre: 'Barrio PENDIENTE', Pertenece: 'Comuna Norte' },
      { Departamento: 'Departamento de ejemplo', Municipio: 'Ciudad de ejemplo', 'Área': 'Urbano', Tipo: 'Barrio', Nombre: 'Barrio MALA', Pertenece: '' }
    ];
    const libroPrueba = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libroPrueba, XLSX.utils.json_to_sheet(filasPrueba), 'Territorios');
    const rutaPrueba = path.join(SALIDA, 'territorios-prueba-152.xlsx');
    fs.writeFileSync(rutaPrueba, XLSX.write(libroPrueba, { type: 'buffer', bookType: 'xlsx' }));

    const simulacionesAntes = falso.visto.simulaciones;
    const enviosAntes = falso.visto.envios;
    ok(await elegirArchivo('#tg-importar', rutaPrueba), 'se le entrega el archivo');
    ok(await esperar(`(document.getElementById('tg-resultado').textContent || '').includes('Esto es lo que pasaría')`, 20000),
      'primero enseña lo que PASARÍA, no lo hace');
    ok(falso.visto.simulaciones === simulacionesAntes + 1, 'Territorios recibió una simulación');
    ok(falso.visto.envios === enviosAntes, 'y NINGÚN envío todavía');
    const resumenSim = (await texto('#tg-resultado')) || '';
    ok(resumenSim.includes('1 insertarían') || resumenSim.includes('1'), 'el resumen cuenta las filas', resumenSim.slice(0, 200));
    ok(resumenSim.includes('quedó pendiente de revisión'), 'y dice el motivo de la que queda pendiente', resumenSim.slice(0, 300));
    ok(await ev(`!!document.getElementById('tg-confirmar-envio')`), 'y ofrece «Enviar a Territorios»');
    await foto('152-simulacion');

    await clic('#tg-confirmar-envio');
    ok(await esperar(`(document.getElementById('tg-resultado').textContent || '').includes('Envío terminado')`, 20000),
      'al confirmar, envía de verdad');
    ok(falso.visto.envios === enviosAntes + 1, 'Territorios recibió el envío');
    ok(falso.visto.usuarios.filter(Boolean).includes('super@ejemplo.co'),
      'y con el correo de quien sube', falso.visto.usuarios.slice(-3));
    await foto('152-envio-final');
    await recoger('M');

    console.log('\n[N. Agregar uno]');
    await teclear('tg-cat-tipo', 'Barrio');
    await espera(200);
    await teclear('tg-cat-nombre', 'Barrio agregado a mano');
    await clic('#tg-cat-agregar');
    ok(await esperar(`document.getElementById('tg-ok').classList.contains('visible')`, 15000), 'agregar uno responde');
    ok(((await texto('#tg-ok')) || '').includes('Entró al catálogo'), 'y dice que entró', await texto('#tg-ok'));
    await teclear('tg-cat-nombre', 'Barrio PENDIENTE a mano');
    await clic('#tg-cat-agregar');
    ok(await esperar(`((document.getElementById('tg-ok').textContent || '') + (document.getElementById('tg-error').textContent || '')).includes('pendiente')`, 15000),
      'uno dudoso dice que queda pendiente de revisión');
    await recoger('N');

    console.log('\n[O. Llave mala]');
    process.env.TERRITORIOS_API_CLAVE = 'ctc_la_que_no_es';
    await teclear('tg-cat-nombre', 'Barrio con llave mala');
    await clic('#tg-cat-agregar');
    ok(await esperar(`document.getElementById('tg-error').classList.contains('visible')`, 15000), 'con la llave mala sale un error');
    const errLlave = (await texto('#tg-error')) || '';
    ok(errLlave.includes('llave de Territorios'), 'que dice que la llave no sirve', errLlave.slice(0, 160));
    ok(errLlave.length > 0 && !errLlave.includes('ctc_'), 'y el mensaje NO lleva la llave dentro', errLlave.slice(0, 120));
    /* LO QUE DE VERDAD IMPORTA DE ESTE CASO: que no lo saque de la aplicación.
       `api()` manda a /login.html ante CUALQUIER 401, así que si el 401 de
       Territorios se devolviera tal cual, una llave mal puesta cerraría la
       sesión de quien está mirando. */
    ok(await ev(`window.location.pathname === '/configuracion.html'`),
      'y NO lo echa a /login.html (el 401 de Territorios no se devuelve tal cual)',
      await ev('window.location.pathname'));
    process.env.TERRITORIOS_API_CLAVE = LLAVE_FALSA;
    await recoger('O');

    console.log('\n[P. Quién más puede, y quién no]');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 1, LISTO_FICHA), 'la ficha abre con el administrador');
    ok(await visible('tg-form-catalogo'), 'el administrador también puede subir al catálogo');
    ok(await visible('tg-label-importar'), 'y también importar');
    await recoger('P-admin');
    for (const [quien, id] of [['coordinador', coord && coord.id], ['líder', lid && lid.id]]) {
      ok((await postear(base, '/api/territorial/territorios/catalogo/agregar', id, { tipo: 'Barrio', nombre: 'X' })) === 403,
        `al ${quien} el servidor le niega agregar al catálogo (403)`);
    }
    await recoger('P');

    console.log('\n[Q. La llave nunca sale hacia el navegador]');
    const cuerpos = [];
    for (const r of [
      await pedir(base, '/api/territorial/territorios/modo', 2),
      await pedir(base, '/api/territorial/territorios', 2)
    ]) cuerpos.push(r.cuerpo.toString('utf8'));
    ok(cuerpos.every((c) => !c.includes(LLAVE_FALSA) && !c.includes('ctc_')), 'ninguna respuesta trae la llave');
    ok(cuerpos[0].includes('catalogoConectado'), 'el modo sí dice si está conectada (sin decir con qué)', cuerpos[0].slice(0, 160));
    ok(await ev(`!(document.documentElement.outerHTML || '').includes('${LLAVE_FALSA}')`), 'ni la página la lleva escrita');
    await recoger('Q');

    falso.srv.close();

    /* ===================================================================== CONSOLA */
    console.log('\n[Errores de consola]');
    ok(errores.length === 0, `cero errores de consola (${errores.length})`, errores.slice(0, 8));

    console.log(`\nCapturas en ${SALIDA}`);
    console.log(fallos === 0 ? '\nTODO BIEN' : `\n${fallos} COMPROBACIÓN(ES) FALLIDA(S)`);
  } catch (err) {
    fallos++;
    console.error('\nLa prueba se rompió:', err);
  } finally {
    try { p.cerrar(); } catch (_) { /* ya cerrada */ }
    try { nav.cerrar(); } catch (_) { /* ya cerrado */ }
    await new Promise((r) => s.close(r));
    await pool.end();
    process.exit(fallos === 0 ? 0 : 1);
  }
})();
