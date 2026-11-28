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
//   K4. (ORDEN 160) «CORREGIR NOMBRE» EN MODO CATÁLOGO, contra el Territorios falso (PATCH y GET /solicitudes): administrador y
//       superadministrador ven el botón en comunas, corregimientos, barrios y veredas (no en departamento ni municipio); el coordinador
//       no (403 en el servidor); revisar (simula) → enviar → etiqueta «Corrección pendiente»; 403/404/409/422 con su texto en la
//       misma caja y sin `alert`; sin variables, sin botón y 503; en modo propio, sin cambios (Editar sigue) y 409; si el GET de
//       solicitudes falla, la tabla sale igual sin etiquetas; la llave no sale al navegador; las fechas, en hora de Colombia.
//   K5. (ORDEN 163) «ELIMINAR DUPLICADO» EN MODO CATÁLOGO, contra el Territorios falso (DELETE, GET /solicitudes con eliminar_duplicado y
//       rechazadas): administrador y superadministrador ven el botón, el coordinador no; el buscador ofrece solo los del MISMO tipo y
//       municipio; la caja cuenta los registros de la campaña por módulo; sin «Es duplicado de» no deja enviar; revisar (simula) →
//       enviar → «Eliminación pendiente»; «Eliminación rechazada» con su motivo; errores 403/404/409/422 con su texto en la misma caja y
//       sin `alert`; sin variables (503) y modo propio (409); la llave no sale al navegador.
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

/** Una petición JSON cualquiera al servidor de prueba, con la cookie de sesión. Devuelve `{ status, json, txt }`. */
function pedirJson(base, metodo, ruta, idUsuario, cuerpo) {
  return new Promise((ok_, ko) => {
    const datos = cuerpo === undefined ? null : Buffer.from(JSON.stringify(cuerpo));
    const u = new URL(base + ruta);
    const headers = { Cookie: `ej_usuario=${idUsuario}` };
    if (datos) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = datos.length; }
    const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: metodo, headers }, (res) => {
      const trozos = [];
      res.on('data', (c) => trozos.push(c));
      res.on('end', () => {
        const txt = Buffer.concat(trozos).toString('utf8');
        let json = null; try { json = JSON.parse(txt); } catch (_) { /* no era JSON */ }
        ok_({ status: res.statusCode, json, txt });
      });
    });
    r.on('error', ko);
    if (datos) r.write(datos);
    r.end();
  });
}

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
  const visto = { llaves: [], usuarios: [], simulaciones: 0, envios: 0, cuerpos: [],
    // ORDEN 160: lo que el falso sabe de las correcciones de nombre
    patches: [], consultas: [], solicitudes: [], seq: 100, fallarSolicitudes: false,
    // ORDEN 163
    deletes: [], fusiones: [], consultasFusiones: [], fallarFusiones: false };
  const srv = http.createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (c) => { cuerpo += c; });
    req.on('end', async () => {
      const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
      const llave = bearer || req.headers['x-api-key'] || '';
      visto.llaves.push(llave);
      const responder = (http_, obj) => { res.writeHead(http_, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (llave !== LLAVE_FALSA) return responder(401, { error: 'llave_invalida' });
      const rutaSola = (req.url || '').split('?')[0];

      /* ORDEN 160 — GET /solicitudes: las de ESTA llave, filtradas por estado y paginadas. */
      if (req.method === 'GET' && rutaSola === '/solicitudes') {
        visto.consultas.push(req.url);
        if (visto.fallarSolicitudes) return responder(500, { error: 'error_interno', mensaje: 'se cayó' });
        const q = new URL(req.url, 'http://x').searchParams;
        const estado = q.get('estado');
        const tipoPedido = q.get('tipo');
        const lista = visto.solicitudes.filter((x) => (!estado || x.estado === estado) && (!tipoPedido || x.tipo === tipoPedido));
        return responder(200, { campana: 'campana-prueba', usuario: null, total: lista.length, pagina: Number(q.get('pagina') || 1), limite: Number(q.get('limite') || 50), solicitudes: lista });
      }

      /* ORDEN 163 — GET /fusiones?desde=&limite=: los pares id_viejo → id_nuevo aprobados, en orden cronológico; `desde` es INCLUSIVO. */
      if (req.method === 'GET' && rutaSola === '/fusiones') {
        visto.consultasFusiones.push(req.url);
        if (visto.fallarFusiones) return responder(500, { error: 'error_interno', mensaje: 'se cayó' });
        const q = new URL(req.url, 'http://x').searchParams;
        const desde = Date.parse(q.get('desde') || '');
        if (!Number.isFinite(desde)) return responder(400, { error: 'fecha_invalida', mensaje: 'desde' });
        const limite = Math.min(Number(q.get('limite') || 1000), 1000);
        const todas = visto.fusiones.filter((x) => Date.parse(x.aprobada_en) >= desde).sort((a, b) => Date.parse(a.aprobada_en) - Date.parse(b.aprobada_en));
        return responder(200, { campana: 'campana-prueba', desde: q.get('desde'), total: todas.length, limite, fusiones: todas.slice(0, limite) });
      }

      /* ORDEN 163 — DELETE /{territorio_id}: pedir eliminar un duplicado. Decide por lo que trae `motivo` (no hay otro texto libre). */
      if (req.method === 'DELETE' && /^\/\d+$/.test(rutaSola)) {
        let d = {};
        try { d = JSON.parse(cuerpo || '{}'); } catch (_) { return responder(400, { error: 'cuerpo_invalido', mensaje: 'json' }); }
        const idT = Number(rutaSola.slice(1));
        const simula = /simular=1/.test(req.url || '');
        visto.deletes.push({ id: idT, simula, cuerpo: d, llave });
        const M = String(d.motivo || '').toUpperCase();
        if (!d.usuario) return responder(400, { error: 'usuario_requerido', mensaje: 'falta usuario' });
        if (!d.duplicado_de) return responder(422, { error: 'sin_duplicado', mensaje: 'falta duplicado_de' });
        if (M.includes('FUERA')) return responder(403, { error: 'fuera_del_ambito', mensaje: 'fuera' });
        if (M.includes('NOHALLADO')) return responder(404, { error: 'no_encontrado', mensaje: 'no está' });
        if (M.includes('ABIERTANOMBRE')) return responder(409, { error: 'solicitud_abierta', mensaje: 'ya hay una', solicitud_id: 79, tipo: 'cambio_nombre', es_de_esta_campana: true });
        if (M.includes('ABIERTA')) return responder(409, { error: 'solicitud_abierta', mensaje: 'ya hay una', solicitud_id: 77, tipo: 'eliminar_duplicado', es_de_esta_campana: true });
        if (M.includes('AJENA')) return responder(409, { error: 'solicitud_abierta', mensaje: 'ya hay una', solicitud_id: 78, tipo: 'eliminar_duplicado', es_de_esta_campana: false });
        if (M.includes('TIPODIST')) return responder(422, { error: 'tipo_distinto', mensaje: 'tipo' });
        if (M.includes('MUNIDIST')) return responder(422, { error: 'municipio_distinto', mensaje: 'municipio' });
        if (M.includes('INACTIVODUP')) return responder(422, { error: 'territorio_inactivo', cual: 'duplicado_de', mensaje: 'inactivo' });
        if (M.includes('INACTIVO')) return responder(422, { error: 'territorio_inactivo', mensaje: 'inactivo' });
        if (M.includes('NOELIM')) return responder(422, { error: 'tipo_no_eliminable', mensaje: 'tipo' });
        if (M.includes('CAIDO')) return responder(500, { error: 'error_interno', mensaje: 'se cayó' });
        const [[actual]] = await pool.query('SELECT nombre, tipo FROM territorios WHERE id = ?', [idT]);
        const [[queSeQueda]] = await pool.query('SELECT nombre FROM territorios WHERE id = ?', [Number(d.duplicado_de)]);
        const [[{ h }]] = await pool.query('SELECT COUNT(*) AS h FROM territorios WHERE padre_id = ?', [idT]);
        const solicitud = { id: simula ? null : ++visto.seq, tipo: 'eliminar_duplicado', estado: 'pendiente', territorio_id: idT, territorio_tipo: actual ? actual.tipo : null,
          municipio: 'Ciudad de ejemplo', municipio_dane: '99999', nombre_actual: actual ? actual.nombre : null, nombre_nuevo: null, nombre_final: null,
          duplicado_de: { id: Number(d.duplicado_de), nombre: queSeQueda ? queSeQueda.nombre : null }, motivo: d.motivo || null, usuario: d.usuario,
          motivo_rechazo: null, creada_en: new Date().toISOString(), resuelta_en: null };
        if (!simula) visto.solicitudes.push(solicitud);
        return responder(202, { simulacion: simula, campana: 'campana-prueba', usuario: d.usuario, estado: simula ? 'quedaria_pendiente' : 'pendiente', hijos_a_mover: Number(h),
          mensaje: simula ? 'Quedaría pendiente de revisión.' : 'Quedó pendiente de revisión.', solicitud });
      }

      /* ORDEN 160 — PATCH /{territorio_id}: pedir la corrección de un nombre. Decide por lo que trae `nombre_nuevo`, que es lo que
         permite probar un caso de cada clase. 202 = quedó (o quedaría) pendiente. */
      if (req.method === 'PATCH' && /^\/\d+$/.test(rutaSola)) {
        let d = {};
        try { d = JSON.parse(cuerpo || '{}'); } catch (_) { return responder(400, { error: 'cuerpo_invalido', mensaje: 'json' }); }
        const idT = Number(rutaSola.slice(1));
        const simula = /simular=1/.test(req.url || '');
        visto.patches.push({ id: idT, simula, cuerpo: d, llave });
        const nuevo = String(d.nombre_nuevo || '');
        const N = nuevo.toUpperCase();
        if (!d.usuario) return responder(400, { error: 'usuario_requerido', mensaje: 'falta usuario' });
        if (!nuevo.trim()) return responder(422, { error: 'nombre_vacio', mensaje: 'vacío' });
        if (N.includes('FUERA')) return responder(403, { error: 'fuera_del_ambito', mensaje: 'fuera' });
        if (N.includes('SCOPE')) return responder(403, { error: 'scope_insuficiente', mensaje: 'sin scope' });
        if (N.includes('NOHALLADO')) return responder(404, { error: 'no_encontrado', mensaje: 'no está' });
        if (N.includes('ABIERTA')) return responder(409, { error: 'solicitud_abierta', mensaje: 'ya hay una', solicitud_id: 77, es_de_esta_campana: true });
        if (N.includes('AJENA')) return responder(409, { error: 'solicitud_abierta', mensaje: 'ya hay una', solicitud_id: 78, es_de_esta_campana: false });
        if (N.includes('EXISTE')) return responder(422, { error: 'ya_existe', mensaje: 'ya existe', existente: { id: 999, nombre: 'Barrio Ya Existente' } });
        if (N.includes('SINCAMBIO')) return responder(422, { error: 'sin_cambio', mensaje: 'igual' });
        if (N.includes('LARGO')) return responder(422, { error: 'nombre_largo', mensaje: 'largo' });
        if (N.includes('INACTIVO')) return responder(422, { error: 'territorio_inactivo', mensaje: 'inactivo' });
        if (N.includes('CAIDO')) return responder(500, { error: 'error_interno', mensaje: 'se cayó' });
        const [[actual]] = await pool.query('SELECT nombre, tipo FROM territorios WHERE id = ?', [idT]);
        const sinMarcas = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
        const soloForma = actual && sinMarcas(actual.nombre) === sinMarcas(nuevo) && actual.nombre !== nuevo;
        const solicitud = { id: simula ? null : ++visto.seq, tipo: 'cambio_nombre', estado: 'pendiente', territorio_id: idT, territorio_tipo: actual ? actual.tipo : null,
          municipio: 'Ciudad de ejemplo', municipio_dane: '99999', nombre_actual: actual ? actual.nombre : null, nombre_nuevo: nuevo, nombre_final: nuevo,
          motivo: d.motivo || null, usuario: d.usuario, motivo_rechazo: null, creada_en: new Date().toISOString(), resuelta_en: null };
        if (!simula) visto.solicitudes.push(solicitud);
        return responder(202, { simulacion: simula, campana: 'campana-prueba', usuario: d.usuario, estado: simula ? 'quedaria_pendiente' : 'pendiente',
          mensaje: simula ? 'Quedaría pendiente de revisión.' : 'Quedó pendiente de revisión.',
          aviso: soloForma ? 'Solo cambian tildes, mayúsculas o signos: Territorios lo revisará con más cuidado.' : undefined, solicitud });
      }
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

  /* ¿El elemento está ENTERO dentro de la pantalla, sin tener que desplazar nada? (orden 163: el resultado y el botón no pueden quedar fuera de vista.) */
  const enVista = (id) => ev(`(() => { const e = document.getElementById(${JSON.stringify(id)}); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= window.innerHeight; })()`);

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
    ok(await ev(`!document.querySelector('[data-tg-corregir]') && !document.querySelector('.tg-tag-pendiente')`), 'orden 160, modo propio: no hay «Corregir nombre» ni etiquetas');
    ok(await ev(`!!document.querySelector('#tg-tbody [data-tg-editar]') && !!document.querySelector('#tg-tbody [data-tg-eliminar]')`), 'orden 160, modo propio: Editar y Eliminar siguen como hoy');
    const propio1 = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/1/corregir-nombre', 2, { nombre_nuevo: 'X' });
    const propio2 = await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/solicitudes', 2);
    ok(propio1.status === 409 && propio2.status === 409, 'orden 160, modo propio: el servidor responde 409 a corregir-nombre y a solicitudes', [propio1.status, propio2.status]);
    ok(await ev(`!document.querySelector('[data-tg-duplicado]')`), 'orden 163, modo propio: no hay «Eliminar duplicado»');
    const propio3 = [await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/1/eliminar-duplicado', 2, { duplicado_de: 2 }),
      await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/1/uso', 2), await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/reapuntar', 2, {})];
    ok(propio3.every((x) => x.status === 409), 'orden 163, modo propio: eliminar-duplicado, uso y reapuntar responden 409', propio3.map((x) => x.status));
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
    ok(await ev(`!document.querySelector('[data-tg-corregir]')`), 'orden 160: sin variables no hay botón «Corregir nombre»');
    const sinVar1 = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/1/corregir-nombre', 2, { nombre_nuevo: 'X' });
    const sinVar2 = await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/solicitudes', 2);
    ok(sinVar1.status === 503 && sinVar2.status === 503, 'orden 160: y el servidor responde 503 (corregir-nombre y solicitudes) sin variables', [sinVar1.status, sinVar2.status]);
    ok(await ev(`!document.querySelector('[data-tg-duplicado]')`), 'orden 163: sin variables no hay botón «Eliminar duplicado»');
    const sinVar3 = [await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/1/eliminar-duplicado', 2, { duplicado_de: 2 }),
      await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/1/uso', 2), await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/reapuntar', 2, {})];
    ok(sinVar3.every((x) => x.status === 503), 'orden 163: y eliminar-duplicado, uso y reapuntar responden 503 sin variables', sinVar3.map((x) => x.status));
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

    /* ============================= ORDEN 160: CORREGIR NOMBRE EN MODO CATÁLOGO */
    console.log('\n[K4. Orden 160: «Corregir nombre» en modo Catálogo]');
    const idDe = async (nombre) => (await pool.query('SELECT id FROM territorios WHERE nombre = ?', [nombre]))[0][0].id;
    const idPlaza = await idDe('Barrio Plaza Nueva');
    const idMuestra = await idDe('Barrio La Muestra');
    const idEjemplos = await idDe('Barrio Los Ejemplos');
    const solicitudBase = { tipo: 'cambio_nombre', territorio_tipo: 'barrio', municipio: 'Ciudad de ejemplo', municipio_dane: '99999', motivo: null, motivo_rechazo: null, resuelta_en: null };
    /* Una pendiente de OTRA persona (la que debe mostrar la etiqueta), con la hora en UTC, y una ya aprobada (que NO debe etiquetar). */
    falso.visto.solicitudes.push({ ...solicitudBase, id: 55, estado: 'pendiente', territorio_id: idPlaza, nombre_actual: 'Barrio Plaza Nueva',
      nombre_nuevo: 'Barrio Plaza Nueva (corregido)', nombre_final: 'Barrio Plaza Nueva (corregido)', usuario: 'otro@ejemplo.co', creada_en: '2026-11-28T22:30:00.000Z' });
    falso.visto.solicitudes.push({ ...solicitudBase, id: 54, estado: 'aprobada', territorio_id: idEjemplos, nombre_actual: 'Barrio Los Ejemplos',
      nombre_nuevo: 'Barrio Los Ejemplos', nombre_final: 'Barrio Los Ejemplos', usuario: 'otro@ejemplo.co', creada_en: '2026-11-20T15:00:00.000Z', resuelta_en: '2026-11-21T15:00:00.000Z' });
    const consultasAntes = falso.visto.consultas.length;
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha abre (superadministrador)');
    await ev("window.__alertas = []; window.alert = function (m) { window.__alertas.push(String(m)); };");
    ok(await esperar("!!document.querySelector('.tg-tag-pendiente')", 15000), 'sale la etiqueta de la solicitud pendiente');

    const corregibles = (await pool.query("SELECT COUNT(*) n FROM territorios WHERE tipo IN ('comuna','corregimiento','barrio','vereda')"))[0][0].n;
    ok((await ev("document.querySelectorAll('[data-tg-corregir]').length")) === corregibles - 1,
      `«Corregir nombre» en las ${corregibles - 1} filas corregibles que no tienen una pendiente (de ${corregibles})`, await ev("document.querySelectorAll('[data-tg-corregir]').length"));
    ok(await ev(`[...document.querySelectorAll('#tg-tbody tr')].every((tr) => { const t = tr.querySelector('.tag-tipo').textContent.trim(); return (t === 'departamento' || t === 'municipio') ? !tr.querySelector('[data-tg-corregir]') : true; })`),
      'y en NINGUNA fila de departamento ni de municipio');
    ok(await ev("[...document.querySelectorAll('#tg-tbody tr')].some((tr) => /departamento|municipio/.test(tr.querySelector('.tag-tipo').textContent))"), '(y la tabla sí trae esas filas: la ausencia no es porque no estén)');
    const tag = await ev(`(() => { const e = document.querySelector('[data-tg-pendiente="${idPlaza}"]'); return e ? { texto: e.textContent.trim(), titulo: e.title, fila: e.closest('tr').textContent, boton: !!e.closest('tr').querySelector('[data-tg-corregir]') } : null; })()`);
    ok(tag && tag.texto === 'Corrección pendiente' && tag.fila.includes('Barrio Plaza Nueva') && tag.boton === false, 'la etiqueta «Corrección pendiente» está en SU fila, y esa fila no ofrece el botón', tag);
    ok(tag && /5:30/.test(tag.titulo) && !/22:30/.test(tag.titulo) && tag.titulo.includes('Barrio Plaza Nueva (corregido)'),
      'el aviso al pasar el mouse da el nombre pedido y la hora de COLOMBIA (5:30 p. m., no 22:30 UTC)', tag && tag.titulo);
    ok(await ev(`!document.querySelector('[data-tg-pendiente="${idEjemplos}"]')`), 'la solicitud ya aprobada NO etiqueta');
    ok(falso.visto.consultas.slice(consultasAntes).some((u) => /estado=pendiente/.test(u) && /limite=500/.test(u)), 'pidió a Territorios solo las pendientes, de a 500', falso.visto.consultas.slice(consultasAntes));
    ok((await ev("window.dcTerritorios.estado().pendientes")) === 1, 'estado(): una pendiente');
    await ev("document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })");
    await espera(200);
    await foto('160-tabla-corregir-nombre-y-etiqueta');

    /* ---- la caja: revisar (simula) → enviar ---- */
    console.log('  · la caja, en dos pasos');
    await clic(`[data-tg-corregir="${idMuestra}"]`);
    ok(await esperar("document.getElementById('tg-co-overlay').classList.contains('abierto')", 5000), 'el botón abre la caja');
    ok((await ev("document.getElementById('tg-co-actual').value")) === 'Barrio La Muestra' && (await ev("document.getElementById('tg-co-tipo').value")) === 'Barrio', 'con el tipo y el Nombre actual de la fila');
    ok(await ev("document.getElementById('tg-co-actual').disabled && document.getElementById('tg-co-tipo').disabled"), 'que no se pueden tocar: solo se corrige el nombre');
    ok(!(await visible('tg-co-enviar')), 'sin simular, no hay «Enviar a Territorios»');
    await foto('160-corregir-nombre-caja');
    const patchesAntes = falso.visto.patches.length;
    await clic('#tg-co-revisar');
    ok(await esperar("document.getElementById('tg-co-error').classList.contains('visible')", 5000) && ((await texto('#tg-co-error')) || '') === 'Escriba el nombre nuevo.', 'sin nombre nuevo: lo dice en la caja', await texto('#tg-co-error'));
    ok(falso.visto.patches.length === patchesAntes, 'y no le pregunta nada a Territorios');

    await teclear('tg-co-nuevo', 'Barrio La Muestra Alta');
    await teclear('tg-co-motivo', 'Error de digitación al cargar el barrio');
    await clic('#tg-co-revisar');
    ok(await esperar("document.getElementById('tg-co-resumen').style.display === 'block'", 15000), 'revisar: sale el resumen de lo que pasaría');
    const sim = falso.visto.patches[patchesAntes];
    ok(sim && sim.simula === true && sim.id === idMuestra && sim.cuerpo.nombre_nuevo === 'Barrio La Muestra Alta' && sim.cuerpo.motivo === 'Error de digitación al cargar el barrio' && sim.cuerpo.usuario === 'super@ejemplo.co',
      'Territorios recibió una SIMULACIÓN (?simular=1) con el nombre nuevo, el motivo y el correo de quien lo pide', sim);
    ok(sim && sim.llave === LLAVE_FALSA, 'con la llave de la campaña (la pone el servidor)');
    const resSim = (await texto('#tg-co-resumen')) || '';
    ok(/Esto es lo que pasaría/.test(resSim) && /Barrio La Muestra/.test(resSim) && /Barrio La Muestra Alta/.test(resSim) && /pendiente de revisión/.test(resSim), 'el resumen dice qué pasaría, con los dos nombres', resSim);
    ok(await visible('tg-co-enviar'), 'y ahora sí aparece «Enviar a Territorios»');
    ok(((await texto('#tg-co-revisar')) || '') === 'Revisar corrección' && (await ev("!document.getElementById('tg-co-revisar').disabled")), 'el botón «Revisar corrección» NO se queda en «Guardando…» (no es un submit)', await texto('#tg-co-revisar'));
    ok(falso.visto.solicitudes.filter((x) => x.territorio_id === idMuestra).length === 0, 'simular no creó ninguna solicitud');
    ok(await enVista('tg-co-resumen') && await enVista('tg-co-enviar'), 'orden 163: el resumen y «Enviar a Territorios» quedan a la vista a la vez (Corregir nombre)');
    await foto('160-corregir-nombre-simulacion');

    await teclear('tg-co-nuevo', 'Barrio La Muestra Alta 2');
    ok(!(await visible('tg-co-enviar')) && (await ev("document.getElementById('tg-co-resumen').style.display")) === 'none', 'tocar el texto después de revisar esconde «Enviar»: hay que revisar de nuevo');
    await teclear('tg-co-nuevo', 'Barrio La Muestra Alta');
    await ev("document.getElementById('tg-co-nuevo').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))");   // Enter revisa (no envía el formulario de la campaña)
    ok(await esperar("document.getElementById('tg-co-resumen').style.display === 'block'", 15000) && await visible('tg-co-enviar'), 'con Enter se vuelve a revisar y «Enviar» vuelve');

    await clic('#tg-co-enviar');
    ok(await esperar("(document.getElementById('tg-co-resumen').textContent || '').includes('quedó pendiente')", 15000), 'enviar: dice que quedó pendiente');
    const real = falso.visto.patches.find((x, i) => i > patchesAntes && x.simula === false);
    ok(real && real.id === idMuestra && real.cuerpo.nombre_nuevo === 'Barrio La Muestra Alta', 'Territorios recibió el envío de verdad (sin simular)', real);
    ok(((await texto('#tg-co-resumen')) || '').includes('La corrección quedó pendiente de revisión en Territorios. Cuando la aprueben, el nombre cambia solo en todas las campañas del municipio.'),
      'con el mensaje pedido, palabra por palabra', await texto('#tg-co-resumen'));
    ok(!(await visible('tg-co-enviar')) && !(await visible('tg-co-revisar')) && (await texto('#tg-co-cancelar')) === 'Cerrar', 'ya no hay nada más que enviar: queda «Cerrar»');
    await foto('160-corregir-nombre-enviada');
    await clic('#tg-co-cancelar');
    ok(await esperar("!document.getElementById('tg-co-overlay').classList.contains('abierto')", 5000), 'se cierra');
    ok(await esperar(`!!document.querySelector('[data-tg-pendiente="${idMuestra}"]')`, 15000), 'la fila ahora lleva «Corrección pendiente»…');
    ok(await ev(`!document.querySelector('[data-tg-corregir="${idMuestra}"]')`), '…y ya no ofrece el botón');
    ok((await ev("window.dcTerritorios.estado().pendientes")) === 2, 'estado(): dos pendientes');
    ok((await ev("window.__alertas.length")) === 0, 'nada salió en un alert');
    await ev("document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })");
    await espera(200);
    await foto('160-tabla-etiqueta-tras-enviar');

    /* ---- errores, con su texto, en la misma caja ---- */
    console.log('  · errores de Territorios, dichos en español');
    await clic(`[data-tg-corregir="${idEjemplos}"]`);
    ok(await esperar("document.getElementById('tg-co-overlay').classList.contains('abierto')", 5000), 'abre la caja de otra fila');
    for (const [clave, fragmento] of [['FUERA', /fuera del ámbito/], ['EXISTE', /Ya existe otro territorio con ese nombre.*Barrio Ya Existente/], ['ABIERTA', /pedida desde esta campaña/], ['AJENA', /pedida desde otra campaña del municipio/]]) {
      await teclear('tg-co-nuevo', 'Barrio de prueba ' + clave);
      await clic('#tg-co-revisar');
      ok(await esperar("document.getElementById('tg-co-error').classList.contains('visible')", 15000) && fragmento.test((await texto('#tg-co-error')) || ''),
        `${clave}: el error sale en la caja, en español`, await texto('#tg-co-error'));
      ok(!(await visible('tg-co-enviar')) && (await ev("document.getElementById('tg-co-resumen').style.display")) === 'none', `${clave}: y no ofrece enviar`);
      if (clave === 'EXISTE') await foto('160-corregir-nombre-error');
    }
    ok((await ev("window.__alertas.length")) === 0, 'ningún error salió en un alert');
    await clic('#tg-co-cancelar');

    console.log('  · cada código, por el servidor');
    const base_ = `/api/territorial/territorios/catalogo/${idEjemplos}/corregir-nombre`;
    for (const [palabra, status, fragmento] of [
      ['FUERA', 403, /fuera del ámbito/], ['SCOPE', 403, /no tiene permiso para pedir correcciones/], ['NOHALLADO', 404, /no encuentra ese territorio/],
      ['ABIERTA', 409, /pedida desde esta campaña/], ['AJENA', 409, /otra campaña del municipio/], ['EXISTE', 422, /Ya existe otro territorio con ese nombre/],
      ['SINCAMBIO', 422, /igual al actual/], ['LARGO', 422, /demasiado largo/], ['INACTIVO', 422, /ya no está activo/], ['CAIDO', 502, /tuvo un problema/]]) {
      const r = await pedirJson(base, 'POST', base_, 2, { nombre_nuevo: 'Barrio ' + palabra });
      ok(r.status === status && r.json && fragmento.test(r.json.error || ''), `${palabra}: ${status} con su texto`, r);
    }
    let r160 = await pedirJson(base, 'POST', base_ + '?simular=1', 2, { nombre_nuevo: 'Barrio Los Ejemplos Simulado' });
    ok(r160.status === 202 && r160.json && r160.json.simulacion === true && r160.json.estado === 'quedaria_pendiente' && falso.visto.patches[falso.visto.patches.length - 1].simula === true, '?simular=1 llega a Territorios como simulación (202, quedaria_pendiente)', r160);
    r160 = await pedirJson(base, 'POST', base_ + '?simular=1', 2, { nombre_nuevo: 'barrio los ejemplos' });
    ok(r160.status === 202 && /tildes, mayúsculas o signos/.test((r160.json || {}).aviso || ''), 'el aviso de Territorios (solo cambian mayúsculas/tildes) viaja a la pantalla', r160);
    r160 = await pedirJson(base, 'POST', base_, 2, { nombre_nuevo: '   ' });
    ok(r160.status === 400 && /obligatorio/.test((r160.json || {}).error || ''), 'nombre vacío: 400, sin llamar a Territorios', r160);
    r160 = await pedirJson(base, 'POST', base_, 2, { nombre_nuevo: 'X', motivo: 'm'.repeat(301) });
    ok(r160.status === 400 && /máximo es 300/.test((r160.json || {}).error || ''), 'motivo de más de 300: 400', r160);
    const idMunicipio = (await pool.query("SELECT id FROM territorios WHERE tipo = 'municipio' LIMIT 1"))[0][0].id;
    r160 = await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idMunicipio}/corregir-nombre`, 2, { nombre_nuevo: 'Otro municipio' });
    ok(r160.status === 400 && /Solo se corrigen comunas, corregimientos, barrios y veredas/.test((r160.json || {}).error || ''), 'un municipio no se corrige desde aquí (400)', r160);
    r160 = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/9999999/corregir-nombre', 2, { nombre_nuevo: 'Nada' });
    ok(r160.status === 404 && /no existe en esta campaña/.test((r160.json || {}).error || ''), 'un id que esta campaña no tiene: 404', r160);
    const sinMotivo = falso.visto.patches.length;
    await pedirJson(base, 'POST', base_ + '?simular=1', 2, { nombre_nuevo: 'Barrio Sin Motivo' });
    ok(!('motivo' in falso.visto.patches[sinMotivo].cuerpo), 'sin motivo, el cuerpo que viaja a Territorios no lleva la clave');

    /* ---- quién puede ---- */
    console.log('  · quién puede');
    for (const [quien, id] of [['coordinador', coord && coord.id], ['líder', lid && lid.id]]) {
      const a = await pedirJson(base, 'POST', base_, id, { nombre_nuevo: 'Barrio Intento' });
      const b = await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/solicitudes', id);
      ok(a.status === 403 && b.status === 403, `al ${quien} el servidor le niega corregir-nombre y solicitudes (403)`, [a.status, b.status]);
      const m = await pedirJson(base, 'GET', '/api/territorial/territorios/modo', id);
      ok(!m.json || m.json.mando !== true, `y el modo no le da mando al ${quien} (la pantalla no le pinta el botón)`, m.json);
    }
    ok(await abrir('/configuracion.html#datos-territorios-lista', 1, LISTO_FICHA), 'el administrador abre la ficha');
    ok(await esperar("document.querySelectorAll('[data-tg-corregir]').length > 0", 15000), 'el administrador también ve «Corregir nombre»');
    await recoger('K4-admin');

    /* ---- si el GET de solicitudes falla, la tabla sale igual ---- */
    console.log('  · Territorios no contesta las solicitudes');
    falso.visto.fallarSolicitudes = true;
    const caida = await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/solicitudes', 2);
    ok(caida.status === 200 && caida.json && caida.json.disponible === false && caida.json.pendientes.length === 0, 'el servidor contesta 200 con la lista vacía (no un error)', caida);
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha abre igual');
    await espera(800);
    ok(await ev("document.getElementById('tg-tbody').children.length > 0 && !document.querySelector('.tg-tag-pendiente')"), 'la tabla sale completa y sin etiquetas');
    ok((await ev("document.querySelectorAll('[data-tg-corregir]').length")) === corregibles, 'con «Corregir nombre» en todas las corregibles');
    await ev("document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })");
    await espera(200);
    await foto('160-solicitudes-caidas-tabla-sin-etiquetas');
    await recoger('K4-caida');
    falso.visto.fallarSolicitudes = false;

    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a la ficha para las secciones que siguen (otra vez)');

    /* ============================= ORDEN 163: ELIMINAR DUPLICADO EN MODO CATÁLOGO */
    console.log('\n[K5. Orden 163: «Eliminar duplicado» en modo Catálogo]');
    const idComunaCentro = await idDe('Comuna Centro');
    const idComunaNorte = await idDe('Comuna Norte');
    const idGalan = await idDe('Galán');

    /* Lo que usa «Barrio Los Ejemplos» en la campaña: la caja tiene que contarlo por módulo. FK apagadas en esta conexión: la prueba es del conteo. */
    const cxFix = await pool.getConnection();
    await cxFix.query('SET FOREIGN_KEY_CHECKS = 0');
    await cxFix.query("SET SESSION sql_mode = ''");
    await cxFix.query('INSERT INTO tareas (titulo, creada_por, asignada_a, territorio_id) VALUES ("Tarea 163 a", 1, 1, ?), ("Tarea 163 b", 1, 1, ?)', [idEjemplos, idEjemplos]);
    await cxFix.query('INSERT INTO solicitudes (cliente_uuid, categoria_id, descripcion, territorio_id) VALUES (UUID(), 1, "Solicitud 163", ?)', [idEjemplos]);
    cxFix.release();
    const votantesEjemplos = (await pool.query('SELECT COUNT(*) n FROM votantes WHERE territorio_id = ?', [idEjemplos]))[0][0].n;

    /* Una eliminación RECHAZADA hace poco (se ve, con su motivo) y otra vieja (no se ve). */
    const haceDias = (d) => new Date(Date.now() - d * 864e5).toISOString();
    falso.visto.solicitudes.push({ ...solicitudBase, id: 60, tipo: 'eliminar_duplicado', estado: 'rechazada', territorio_id: idComunaCentro, territorio_tipo: 'comuna', nombre_actual: 'Comuna Centro',
      nombre_nuevo: null, nombre_final: null, duplicado_de: { id: idComunaNorte, nombre: 'Comuna Norte' }, usuario: 'otro@ejemplo.co', creada_en: haceDias(3), resuelta_en: haceDias(2),
      motivo_rechazo: 'El duplicado tiene geometría propia' });
    falso.visto.solicitudes.push({ ...solicitudBase, id: 61, tipo: 'eliminar_duplicado', estado: 'rechazada', territorio_id: idComunaNorte, territorio_tipo: 'comuna', nombre_actual: 'Comuna Norte',
      nombre_nuevo: null, nombre_final: null, duplicado_de: { id: idComunaCentro, nombre: 'Comuna Centro' }, usuario: 'otro@ejemplo.co', creada_en: haceDias(61), resuelta_en: haceDias(60),
      motivo_rechazo: 'Una vieja' });

    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha abre (superadministrador)');
    await ev("window.__alertas = []; window.alert = function (m) { window.__alertas.push(String(m)); };");
    ok(await esperar("!!document.querySelector('.tg-tag-rechazada')", 15000), 'sale la etiqueta de la eliminación rechazada');
    const pendientesTabla = await ev("document.querySelectorAll('.tg-tag-pendiente').length");
    ok((await ev("document.querySelectorAll('[data-tg-duplicado]').length")) === corregibles - pendientesTabla,
      `«Eliminar duplicado» en las ${corregibles - pendientesTabla} filas corregibles sin solicitud pendiente (de ${corregibles}; ${pendientesTabla} tienen una)`, await ev("document.querySelectorAll('[data-tg-duplicado]').length"));
    ok((await ev("document.querySelectorAll('[data-tg-duplicado]').length")) === (await ev("document.querySelectorAll('[data-tg-corregir]').length")), 'junto a «Corregir nombre»: los mismos tipos y las mismas filas');
    ok(await ev(`[...document.querySelectorAll('#tg-tbody tr')].every((tr) => { const t = tr.querySelector('.tag-tipo').textContent.trim(); return (t === 'departamento' || t === 'municipio') ? !tr.querySelector('[data-tg-duplicado]') : true; })`),
      'y en NINGUNA fila de departamento ni de municipio');
    const rech = await ev(`(() => { const e = document.querySelector('[data-tg-rechazada="${idComunaCentro}"]'); return e ? { texto: e.textContent.trim(), titulo: e.title, boton: !!e.closest('tr').querySelector('[data-tg-duplicado]') } : null; })()`);
    ok(rech && rech.texto === 'Eliminación rechazada' && /geometría propia/.test(rech.titulo) && /Comuna Norte/.test(rech.titulo) && rech.boton === true,
      'la rechazada dice «Eliminación rechazada», el motivo de Territorios al pasar el mouse, y deja volver a pedirlo', rech);
    ok(await ev(`!document.querySelector('[data-tg-rechazada="${idComunaNorte}"]')`), 'la rechazada de hace 60 días NO sale');
    ok((await ev("window.dcTerritorios.estado().rechazadas")) === 1, 'estado(): una rechazada');
    ok(falso.visto.consultas.some((u) => /estado=rechazada/.test(u) && /tipo=eliminar_duplicado/.test(u)), 'pidió a Territorios solo las rechazadas de tipo eliminar_duplicado', falso.visto.consultas.slice(-4));
    await ev("document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })");
    await espera(200);
    await foto('163-tabla-eliminar-duplicado-y-rechazada');
    /* A 1366 px las dos acciones no caben en una línea: tienen que BAJAR, no cortarse por la derecha. */
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await espera(350);
    await ev("document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })");
    await espera(200);
    const cortados = await ev(`[...document.querySelectorAll('#tg-tbody [data-tg-corregir], #tg-tbody [data-tg-duplicado]')].filter((b) => { const r = b.getBoundingClientRect(); const c = b.closest('.tabla-contenedor').getBoundingClientRect(); return r.right > c.right + 1 || r.left < c.left - 1; }).length`);
    ok(cortados === 0, '1366×768: ningún botón de «Corregir nombre» ni de «Eliminar duplicado» se sale de la tabla (bajan de línea)', cortados);
    await foto('163-tabla-1366x768');
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await espera(250);

    /* ---- la caja ---- */
    console.log('  · la caja');
    await clic(`[data-tg-duplicado="${idEjemplos}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), 'el botón abre la caja');
    ok((await ev("document.getElementById('tg-el-tipo').value")) === 'Barrio' && /Barrio Los Ejemplos/.test(await ev("document.getElementById('tg-el-actual').value")), 'con el tipo y el que se elimina (fijo)');
    ok(await ev("document.getElementById('tg-el-actual').disabled && document.getElementById('tg-el-tipo').disabled"), 'que no se pueden tocar');
    /* Los candidatos: SOLO barrios del MISMO municipio (Galán es de Manizales: no). */
    const todos = (await pool.query('SELECT id, tipo, nombre, padre_id FROM territorios'))[0];
    const porIdT = new Map(todos.map((t) => [t.id, t]));
    const muniDe = (t) => { let a = t; for (let i = 0; i < 8 && a; i++) { if (a.tipo === 'municipio') return a.id; a = porIdT.get(a.padre_id); } return null; };
    const meT = porIdT.get(idEjemplos);
    const esperados = todos.filter((t) => t.tipo === 'barrio' && t.id !== idEjemplos && muniDe(t) === muniDe(meT)).map((t) => t.nombre).sort();
    const ofrecidos = await ev("Array.from(document.getElementById('tg-el-destino').options).map((o) => o.textContent.split(' — ')[0]).sort()");
    ok(JSON.stringify(ofrecidos) === JSON.stringify(esperados) && esperados.length >= 2 && !ofrecidos.includes('Galán'),
      `el buscador ofrece solo los barrios del mismo municipio (${esperados.length}): no ofrece a «Galán» (Manizales), ni al mismo`, { ofrecidos, esperados });
    ok(await esperar("(document.getElementById('tg-el-uso').textContent || '').includes('registro')", 10000), 'cuenta los registros de la campaña');
    const uso = (await texto('#tg-el-uso')) || '';
    ok(/2\s+tareas/.test(uso) && /1\s+solicitudes/.test(uso), 'por módulo: 2 tareas y 1 solicitud', uso);
    ok(votantesEjemplos === 0 || new RegExp(votantesEjemplos + '\\s+votantes').test(uso), `y los votantes (${votantesEjemplos}) como están en la base`, uso);
    ok(/Se pasarán al que se queda cuando Territorios apruebe la eliminación/.test(uso), 'avisa que se pasarán al que se queda cuando Territorios lo apruebe', uso);
    await foto('163-eliminar-duplicado-caja');

    const deletesAntes = falso.visto.deletes.length;
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-error').classList.contains('visible')", 5000) && ((await texto('#tg-el-error')) || '') === 'Elija de cuál territorio es duplicado.', 'sin «Es duplicado de» no deja revisar', await texto('#tg-el-error'));
    ok(falso.visto.deletes.length === deletesAntes && !(await visible('tg-el-enviar')), 'no le pregunta nada a Territorios y no ofrece enviar');
    await teclear('tg-el-buscar', 'muestra');
    ok(JSON.stringify(await ev("Array.from(document.getElementById('tg-el-destino').options).map((o) => o.textContent)")) === JSON.stringify(['Barrio La Muestra — Comuna Norte']), 'el buscador filtra por nombre («muestra» → Barrio La Muestra — Comuna Norte»)');
    await ev(`(() => { const s = document.getElementById('tg-el-destino'); s.value = '${idMuestra}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    ok(/Se pasarán a «Barrio La Muestra»/.test((await texto('#tg-el-uso')) || ''), 'al elegir el que se queda, el aviso lo nombra', await texto('#tg-el-uso'));
    await teclear('tg-el-motivo', 'Es el mismo barrio, cargado dos veces');
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-resumen').style.display === 'block'", 15000), 'revisar: sale el resumen de lo que pasaría');
    const simD = falso.visto.deletes[deletesAntes];
    ok(simD && simD.simula === true && simD.id === idEjemplos && simD.cuerpo.duplicado_de === idMuestra && simD.cuerpo.motivo === 'Es el mismo barrio, cargado dos veces' && simD.cuerpo.usuario === 'super@ejemplo.co',
      'Territorios recibió una SIMULACIÓN (?simular=1) con duplicado_de, el motivo y el correo de quien lo pide', simD);
    ok(simD && simD.llave === LLAVE_FALSA, 'con la llave de la campaña (la pone el servidor)');
    const resSimD = (await texto('#tg-el-resumen')) || '';
    ok(/Esto es lo que pasaría/.test(resSimD) && /Barrio Los Ejemplos/.test(resSimD) && /Barrio La Muestra/.test(resSimD) && /pendiente de revisión/.test(resSimD), 'el resumen dice qué pasaría, con los dos nombres', resSimD);
    ok(await visible('tg-el-enviar') && ((await texto('#tg-el-revisar')) || '') === 'Revisar' && (await ev("!document.getElementById('tg-el-revisar').disabled")), 'aparece «Enviar a Territorios» y «Revisar» no se queda en «Guardando…»');
    ok(falso.visto.solicitudes.filter((x) => x.territorio_id === idEjemplos && x.estado === 'pendiente').length === 0, 'simular no creó ninguna solicitud');
    ok(await enVista('tg-el-resumen') && await enVista('tg-el-enviar'), 'el resumen y «Enviar a Territorios» quedan A LA VISTA a la vez, sin desplazar la caja (1600×900)');
    await foto('163-eliminar-duplicado-simulacion');
    await teclear('tg-el-motivo', 'Es el mismo barrio, cargado dos veces (otra)');
    ok(!(await visible('tg-el-enviar')) && (await ev("document.getElementById('tg-el-resumen').style.display")) === 'none', 'tocar el motivo después de revisar esconde «Enviar»: hay que revisar de nuevo');
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-resumen').style.display === 'block'", 15000) && await visible('tg-el-enviar'), 'se vuelve a revisar y «Enviar» vuelve');
    await clic('#tg-el-enviar');
    ok(await esperar("(document.getElementById('tg-el-resumen').textContent || '').includes('quedó pendiente')", 15000), 'enviar: dice que quedó pendiente');
    const realD = falso.visto.deletes.find((x, i) => i > deletesAntes && x.simula === false);
    ok(realD && realD.id === idEjemplos && realD.cuerpo.duplicado_de === idMuestra, 'Territorios recibió el envío de verdad (sin simular)', realD);
    ok(((await texto('#tg-el-resumen')) || '').includes('La eliminación quedó pendiente de revisión en Territorios. Cuando la aprueben, desaparece en todas las campañas del municipio y sus registros pasan a "Barrio La Muestra".'),
      'con el mensaje pedido, palabra por palabra', await texto('#tg-el-resumen'));
    ok(!(await visible('tg-el-enviar')) && !(await visible('tg-el-revisar')) && (await texto('#tg-el-cancelar')) === 'Cerrar', 'ya no hay nada más que enviar: queda «Cerrar»');
    await foto('163-eliminar-duplicado-enviada');
    await clic('#tg-el-cancelar');
    ok(await esperar("!document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), 'se cierra');
    ok(await esperar(`!!document.querySelector('[data-tg-pendiente="${idEjemplos}"]')`, 15000), 'la fila lleva la etiqueta…');
    const etq = await ev(`(() => { const e = document.querySelector('[data-tg-pendiente="${idEjemplos}"]'); return { texto: e.textContent.trim(), titulo: e.title, botones: e.closest('tr').querySelectorAll('[data-tg-corregir], [data-tg-duplicado]').length }; })()`);
    ok(etq.texto === 'Eliminación pendiente' && /duplicado de «Barrio La Muestra»/.test(etq.titulo) && etq.botones === 0, '…«Eliminación pendiente», con el que se queda al pasar el mouse, y sin botones', etq);
    ok((await ev("window.__alertas.length")) === 0, 'nada salió en un alert');
    await ev("document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })");
    await espera(200);
    await foto('163-tabla-eliminacion-pendiente');

    /* ---- errores, con su texto, en la misma caja ---- */
    console.log('  · errores de Territorios, dichos en español');
    await clic(`[data-tg-duplicado="${idComunaNorte}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), 'abre la caja de una comuna');
    await ev(`(() => { const s = document.getElementById('tg-el-destino'); s.value = '${idComunaCentro}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    for (const [clave, fragmento] of [['FUERA', /fuera del ámbito/], ['TIPODIST', /mismo tipo/], ['ABIERTA', /una eliminación de este territorio pendiente.*pedida desde esta campaña/]]) {
      await teclear('tg-el-motivo', 'motivo ' + clave);
      await clic('#tg-el-revisar');
      ok(await esperar("document.getElementById('tg-el-error').classList.contains('visible')", 15000) && fragmento.test((await texto('#tg-el-error')) || ''), `${clave}: el error sale en la caja, en español`, await texto('#tg-el-error'));
      ok(!(await visible('tg-el-enviar')) && (await ev("document.getElementById('tg-el-resumen').style.display")) === 'none', `${clave}: y no ofrece enviar`);
      if (clave === 'TIPODIST') await foto('163-eliminar-duplicado-error');
    }
    ok((await ev("window.__alertas.length")) === 0, 'ningún error salió en un alert');
    await clic('#tg-el-cancelar');

    /* A 1366×768 la caja es más alta que la pantalla: el error y el botón tienen que seguir juntos a la vista. */
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await espera(300);
    await clic(`[data-tg-duplicado="${idComunaNorte}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), '1366×768: abre la caja');
    await ev(`(() => { const s = document.getElementById('tg-el-destino'); s.value = '${idComunaCentro}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await teclear('tg-el-motivo', 'motivo TIPODIST');
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-error').classList.contains('visible')", 15000), '1366×768: el error sale');
    ok(await enVista('tg-el-error') && await enVista('tg-el-revisar'), '1366×768: el error y el botón «Revisar» están a la vista a la vez (no hay que subir ni bajar)');
    await foto('163-eliminar-duplicado-error-1366x768');
    await clic('#tg-el-cancelar');
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await espera(250);

    console.log('  · cada código, por el servidor');
    const rutaDup = `/api/territorial/territorios/catalogo/${idComunaNorte}/eliminar-duplicado`;
    for (const [palabra, status, fragmento] of [
      ['FUERA', 403, /fuera del ámbito/], ['NOHALLADO', 404, /no encuentra ese territorio/], ['ABIERTA', 409, /una eliminación de este territorio pendiente.*pedida desde esta campaña/],
      ['ABIERTANOMBRE', 409, /una corrección de este territorio pendiente.*pedida desde esta campaña/], ['AJENA', 409, /una eliminación de este territorio pendiente.*pedida desde otra campaña del municipio/],
      ['TIPODIST', 422, /mismo tipo/], ['MUNIDIST', 422, /mismo municipio/], ['INACTIVODUP', 422, /El territorio que se queda ya no está activo/],
      ['INACTIVO', 422, /ya no está activo en el catálogo, así que no se puede eliminar/], ['NOELIM', 422, /Solo se eliminan como duplicado/], ['CAIDO', 502, /tuvo un problema/]]) {
      const r = await pedirJson(base, 'POST', rutaDup, 2, { duplicado_de: idComunaCentro, motivo: palabra });
      ok(r.status === status && r.json && fragmento.test(r.json.error || ''), `${palabra}: ${status} con su texto`, r);
    }
    let r163 = await pedirJson(base, 'POST', rutaDup + '?simular=1', 2, { duplicado_de: idComunaCentro });
    ok(r163.status === 202 && r163.json && r163.json.simulacion === true && r163.json.estado === 'quedaria_pendiente' && r163.json.hijos_a_mover === 2 && falso.visto.deletes[falso.visto.deletes.length - 1].simula === true,
      '?simular=1 llega a Territorios como simulación (202, quedaria_pendiente) y trae hijos_a_mover (la comuna tiene 2 barrios)', r163);
    r163 = await pedirJson(base, 'POST', rutaDup, 2, { motivo: 'x' });
    ok(r163.status === 400 && r163.json.codigo === 'sin_duplicado' && /Elija de cuál/.test(r163.json.error), 'sin duplicado_de: 400, sin llamar a Territorios', r163);
    r163 = await pedirJson(base, 'POST', rutaDup, 2, { duplicado_de: idComunaNorte });
    ok(r163.status === 422 && r163.json.codigo === 'mismo_territorio' && /de sí mismo/.test(r163.json.error), 'duplicado de sí mismo: 422', r163);
    r163 = await pedirJson(base, 'POST', rutaDup, 2, { duplicado_de: 9999999 });
    ok(r163.status === 404 && /El territorio que se queda no existe/.test(r163.json.error), 'el que se queda no existe aquí: 404', r163);
    r163 = await pedirJson(base, 'POST', rutaDup, 2, { duplicado_de: idComunaCentro, motivo: 'm'.repeat(301) });
    ok(r163.status === 400 && /máximo es 300/.test(r163.json.error), 'motivo de más de 300: 400', r163);
    const idMunicipioT = (await pool.query("SELECT id FROM territorios WHERE tipo = 'municipio' LIMIT 1"))[0][0].id;
    r163 = await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idMunicipioT}/eliminar-duplicado`, 2, { duplicado_de: idComunaCentro });
    ok(r163.status === 400 && r163.json.codigo === 'tipo_no_eliminable', 'un municipio no se elimina como duplicado desde aquí (400)', r163);
    const sinMotivoN = falso.visto.deletes.length;
    await pedirJson(base, 'POST', rutaDup + '?simular=1', 2, { duplicado_de: idComunaCentro });
    ok(!('motivo' in falso.visto.deletes[sinMotivoN].cuerpo), 'sin motivo, el cuerpo que viaja a Territorios no lleva la clave');

    console.log('  · el conteo, por el servidor');
    const usoHttp = await pedirJson(base, 'GET', `/api/territorial/territorios/catalogo/${idEjemplos}/uso`, 2);
    ok(usoHttp.status === 200 && usoHttp.json.hijos === 0 && usoHttp.json.modulos.some((m) => m.clave === 'tareas' && m.cantidad === 2) && usoHttp.json.modulos.some((m) => m.clave === 'solicitudes' && m.cantidad === 1) && usoHttp.json.total >= 3,
      'GET /uso: 2 tareas y 1 solicitud (y lo demás que haya), sin hijos', usoHttp.json);
    const usoComuna = await pedirJson(base, 'GET', `/api/territorial/territorios/catalogo/${idComunaNorte}/uso`, 2);
    ok(usoComuna.json.hijos === 2, 'una comuna con 2 barrios dice hijos: 2', usoComuna.json);
    ok((await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/9999999/uso', 2)).status === 404, 'un id que no existe: 404');

    console.log('  · quién puede');
    for (const [quien, id] of [['coordinador', coord && coord.id], ['líder', lid && lid.id]]) {
      const x = [await pedirJson(base, 'POST', rutaDup, id, { duplicado_de: idComunaCentro }), await pedirJson(base, 'GET', `/api/territorial/territorios/catalogo/${idEjemplos}/uso`, id),
        await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/reapuntar', id, {})];
      ok(x.every((y) => y.status === 403), `al ${quien} el servidor le niega eliminar-duplicado, uso y reapuntar (403)`, x.map((y) => y.status));
    }
    ok(await abrir('/configuracion.html#datos-territorios-lista', 1, LISTO_FICHA), 'el administrador abre la ficha');
    ok(await esperar("document.querySelectorAll('[data-tg-duplicado]').length > 0", 15000), 'el administrador también ve «Eliminar duplicado»');
    await recoger('K5-admin');

    /* ---- reapuntar al abrir la ficha, de punta a punta ---- */
    console.log('  · al abrir la ficha, Territorios ya fusionó uno: se reapunta');
    const lib163 = require('../lib/reapuntarFusiones');
    const antesMoverV = (await pool.query('SELECT COUNT(*) n FROM votantes WHERE territorio_id = ?', [idEjemplos]))[0][0].n;
    falso.visto.fusiones.push({ id_viejo: idEjemplos, id_nuevo: idMuestra, aprobada_en: new Date(Date.now() - 600000).toISOString(), tipo: 'barrio', nombre_viejo: 'Barrio Los Ejemplos', nombre_nuevo: 'Barrio La Muestra' });
    lib163.olvidar();
    const consultasF0 = falso.visto.consultasFusiones.length;
    const muestraAntes = (await pool.query('SELECT COUNT(*) n FROM votantes WHERE territorio_id = ?', [idMuestra]))[0][0].n;
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha abre y dispara el reapuntado');
    let movido = false;
    for (let i = 0; i < 60 && !movido; i++) {
      movido = (await pool.query('SELECT COUNT(*) n FROM votantes WHERE territorio_id = ?', [idEjemplos]))[0][0].n === 0 && (await pool.query('SELECT COUNT(*) n FROM tareas WHERE territorio_id = ?', [idEjemplos]))[0][0].n === 0;
      if (!movido) await espera(250);
    }
    ok(movido, 'los votantes, las tareas y las solicitudes de «Los Ejemplos» pasaron a «La Muestra»');
    ok((await pool.query('SELECT COUNT(*) n FROM votantes WHERE territorio_id = ?', [idMuestra]))[0][0].n === muestraAntes + antesMoverV, `y los ${antesMoverV} votantes están ahora en «La Muestra»`);
    ok((await pool.query('SELECT COUNT(*) n FROM tareas WHERE territorio_id = ?', [idMuestra]))[0][0].n === 2 && (await pool.query('SELECT COUNT(*) n FROM solicitudes WHERE territorio_id = ?', [idMuestra]))[0][0].n === 1, '2 tareas y 1 solicitud en «La Muestra»');
    ok(falso.visto.consultasFusiones.length === consultasF0 + 1 && /desde=1970-01-01/.test(falso.visto.consultasFusiones[consultasF0]) && /limite=1000/.test(falso.visto.consultasFusiones[consultasF0]), 'pidió /fusiones desde el principio, de a 1000 (era la primera vez)', falso.visto.consultasFusiones.slice(consultasF0));
    ok((await pool.query('SELECT COUNT(*) n FROM territorios_fusiones_aplicadas WHERE id_viejo = ? AND id_nuevo = ?', [idEjemplos, idMuestra]))[0][0].n === 1, 'y quedó anotado en territorios_fusiones_aplicadas');
    /* Volver a abrir enseguida no repite: el mínimo de 30 s entre corridas. */
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a abrir la ficha enseguida');
    await espera(1200);
    ok(falso.visto.consultasFusiones.length === consultasF0 + 1, 'no le vuelve a preguntar a Territorios (menos de 30 s desde la última)');
    /* Y pasado ese mínimo, pregunta desde el último par: inclusivo, así que el par vuelve y se salta. */
    lib163.olvidar();
    const rr = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/reapuntar', 2, {});
    ok(rr.status === 200 && rr.json.estado === 'ok' && rr.json.aplicadas === 0 && rr.json.revisadas === 1, 'una corrida nueva revisa 1 par (el mismo) y aplica 0: no se repite', rr.json);
    ok(/desde=2026|desde=20\d\d/.test(falso.visto.consultasFusiones[falso.visto.consultasFusiones.length - 1]) && !/desde=1970/.test(falso.visto.consultasFusiones[falso.visto.consultasFusiones.length - 1]), 'esta vez pidió desde la fecha del último par aplicado (el cursor)', falso.visto.consultasFusiones.slice(-1));
    /* Territorios caído: no pasa nada. */
    falso.visto.fallarFusiones = true;
    lib163.olvidar();
    const caidoF = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/reapuntar', 2, {});
    ok(caidoF.status === 200 && caidoF.json.estado === 'sin_respuesta' && caidoF.json.aplicadas === 0, 'con Territorios caído (500) el servidor contesta 200 «sin_respuesta» y no pasa nada', caidoF.json);
    falso.visto.fallarFusiones = false;
    await recoger('K5-reapuntar');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a la ficha para las secciones que siguen (K5)');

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
      await pedir(base, '/api/territorial/territorios', 2),
      await pedir(base, '/api/territorial/territorios/catalogo/solicitudes', 2)
    ]) cuerpos.push(r.cuerpo.toString('utf8'));
    {
      /* orden 160: lo que contesta «corregir nombre», simulando y de verdad, y su error: tampoco llevan la llave */
      const idQ = (await pool.query("SELECT id FROM territorios WHERE nombre = 'Barrio Los Ejemplos'"))[0][0].id;
      for (const ruta of [`/api/territorial/territorios/catalogo/${idQ}/corregir-nombre?simular=1`]) {
        cuerpos.push((await pedirJson(base, 'POST', ruta, 2, { nombre_nuevo: 'Barrio Los Ejemplos Q' })).txt);
        cuerpos.push((await pedirJson(base, 'POST', ruta, 2, { nombre_nuevo: 'Barrio FUERA' })).txt);
      }
      /* orden 163: uso, reapuntar y eliminar-duplicado (simulando y con error) tampoco llevan la llave */
      const idMu = (await pool.query("SELECT id FROM territorios WHERE nombre = 'Barrio La Muestra'"))[0][0].id;
      cuerpos.push((await pedirJson(base, 'GET', `/api/territorial/territorios/catalogo/${idQ}/uso`, 2)).txt);
      cuerpos.push((await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/reapuntar', 2, {})).txt);
      cuerpos.push((await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idQ}/eliminar-duplicado?simular=1`, 2, { duplicado_de: idMu })).txt);
      cuerpos.push((await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idQ}/eliminar-duplicado`, 2, { duplicado_de: idMu, motivo: 'FUERA' })).txt);
    }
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
