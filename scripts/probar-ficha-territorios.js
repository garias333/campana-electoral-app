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
//   K6. (ORDEN 165) UN SOLO BOTÓN «ELIMINAR» (en vez de «Eliminar duplicado»), con las cuatro razones: «Está repetido» (la fusión de la 163, igual),
//       «No pertenece a este municipio», «No existe» y «Otro» (motivo obligatorio). Con registros de la campaña en uso, las tres últimas NO dejan
//       enviar y dicen cuáles hay que pasar a otro territorio; sin ellos: revisar → enviar → «Eliminación pendiente». Errores tiene_hijos y
//       motivo_requerido con su texto; «Eliminación rechazada» de los dos tipos, con el motivo; y el AVISO AMARILLO «N registros usan territorios
//       eliminados» (GET /eliminaciones) con enlace al detalle, sin mover ni borrar nada.
//   K7 (Orden 168): «Quitar aviso» de una solicitud RECHAZADA (corrección, eliminación, duplicado): botón solo en las rechazadas, caja propia,
//       la etiqueta se va sin recargar y SIGUE fuera al recargar; la solicitud sigue rechazada en Territorios (no se le manda nada); una pendiente
//       no lleva botón; el servidor lo comprueba contra Territorios (409), niega a coordinador y líder (403) y repetir no falla (200); una
//       solicitud NUEVA sobre el mismo territorio vuelve a mostrar su etiqueta; el aviso amarillo de eliminados baja a 0 sin reiniciar.
//   K8 (Orden 170): IMPORTAR «DEJANDO EL MUNICIPIO IGUAL A MI HOJA» (`modo=reorganizar`) y NOMBRES EN NOMBRE PROPIO, contra el Territorios falso ampliado (modo, PATCH de
//       padre, solicitudes de tipo «mover», lo que sobra): la casilla (desmarcada por omisión, debajo de los botones); sin ella, la importación es la de siempre; con ella
//       se simula y se enseña TODO el detalle (35 filas, no 20) agrupado —se crean, se mueven de → a, sin cambio plegado, pendientes, errores traducidos, sobran—; los que
//       sobran con su casilla «Pedir eliminarlo» (apagada si esta campaña los usa o ya tienen solicitud abierta); al enviar solo se pide eliminar lo marcado; «Movimiento
//       pendiente» / «Movimiento rechazado» con «Quitar aviso»; modo desconocido 400; coordinador y líder 403; y el nombre propio: lo que viaja a Territorios, «solo
//       cambian las mayúsculas» no es una corrección, cómo se ve lo viejo en mayúsculas y el Excel exportado.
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
const { nombrePropio } = require('../public/js/nombre-propio.js');   // orden 170: así se ven y así viajan los nombres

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

/* ORDEN 170 — lo que contesta el falso a `POST /importar?modo=reorganizar`. Decide por el NOMBRE de cada fila, igual que el resto del falso:
   ABIERTA / CONTRA / PADREMAL / CICLO → los cuatro errores por fila; SINCAMBIO, REPETIDA, PENDIENTE; MUEVO → mover (busca el territorio en la
   base de la campaña, de donde saca su padre actual); cualquier otro → crear. Lo que sobra lo pone la prueba en `visto.sobran`. */
async function reorganizarFalso(visto, datos, simula) {
  const lote = simula ? null : ++visto.loteSeq;
  const filas = [];
  for (const f of datos.filas || []) {
    const N = String(f.Nombre || '').toUpperCase();
    const base = { fila: f.fila, Nombre: f.Nombre, Tipo: f.Tipo, Pertenece: f.Pertenece };
    const error = (codigo, extra) => filas.push({ ...base, estado: 'error', accion: 'error', error: codigo, motivo: codigo, ...extra });
    if (N.includes('ABIERTA')) { error('solicitud_abierta', { solicitud_abierta: { id: 90, tipo: 'cambio_nombre' } }); continue; }
    if (N.includes('CONTRA'))  { error('fila_contradictoria'); continue; }
    if (N.includes('PADREMAL')) { error('padre_invalido'); continue; }
    if (N.includes('CICLO'))   { error('ciclo'); continue; }
    if (N.includes('SINCAMBIO')) { filas.push({ ...base, estado: 'existia', accion: 'sin_cambio' }); continue; }
    if (N.includes('REPETIDA')) { filas.push({ ...base, estado: 'repetida', accion: 'repetida' }); continue; }
    if (N.includes('PENDIENTE')) { filas.push({ ...base, estado: 'pendiente', accion: 'pendiente', depende_de: null, pendiente_id: simula ? undefined : ++visto.seq, motivo: 'quedó pendiente de revisión' }); continue; }
    if (N.includes('MUEVO')) {
      const [[t]] = await pool.query('SELECT t.id, t.padre_id, p.nombre AS padre FROM territorios t LEFT JOIN territorios p ON p.id = t.padre_id WHERE t.nombre = ?', [f.Nombre]);
      const [[np]] = await pool.query('SELECT id, nombre FROM territorios WHERE nombre = ? AND tipo IN ("comuna", "corregimiento")', [f.Pertenece || '']);
      const fila = { ...base, estado: simula ? 'quedaria_pendiente' : 'pendiente', accion: 'mover', id: t ? t.id : null,
        padre_actual: t ? { id: t.padre_id, nombre: t.padre } : null, padre_nuevo: np ? { id: np.id, nombre: np.nombre, nuevo: false } : { id: null, nombre: f.Pertenece, nuevo: true }, depende_de: null };
      if (!simula && t) {
        const ya = visto.solicitudes.find((x) => x.tipo === 'mover' && x.estado === 'pendiente' && x.territorio_id === t.id);
        if (ya) { fila.estado = 'ya_estaba_pendiente'; fila.pendiente_id = ya.id; }
        else {
          const sol = { id: ++visto.seq, tipo: 'mover', estado: 'pendiente', territorio_id: t.id, territorio_tipo: 'barrio', municipio: 'Ciudad de ejemplo', municipio_dane: '99999',
            nombre_actual: f.Nombre, nombre_nuevo: null, nombre_final: null, duplicado_de: null, motivo: null, motivo_rechazo: null, usuario: datos.usuario,
            padre_actual: fila.padre_actual, padre_nuevo: fila.padre_nuevo, depende_de: null, lote, creada_en: new Date().toISOString(), resuelta_en: null };
          visto.solicitudes.push(sol); fila.pendiente_id = sol.id;
        }
      }
      filas.push(fila); continue;
    }
    filas.push({ ...base, estado: 'insertada', accion: 'crear' });
  }
  const cuenta = (a) => filas.filter((x) => x.accion === a).length;
  return { simulacion: !!simula, modo: 'reorganizar', campana: 'campana-prueba', usuario: datos.usuario, carga_id: lote, lote,
    resumen: { leidas: filas.length, crear: cuenta('crear'), sin_cambio: cuenta('sin_cambio'), mover: cuenta('mover'), pendientes: cuenta('pendiente'), repetidas: cuenta('repetida'), errores: cuenta('error'), sobran: visto.sobran.length },
    filas, sobran: visto.sobran, advertencia: visto.advertencia || null };
}

function crearTerritoriosFalso() {
  const visto = { llaves: [], usuarios: [], simulaciones: 0, envios: 0, cuerpos: [],
    // ORDEN 160: lo que el falso sabe de las correcciones de nombre
    patches: [], consultas: [], solicitudes: [], seq: 100, fallarSolicitudes: false,
    // ORDEN 163
    deletes: [], fusiones: [], consultasFusiones: [], fallarFusiones: false,
    // ORDEN 165
    eliminaciones: [], consultasElim: [], fallarEliminaciones: false,
    // ORDEN 170: importar «dejando el municipio igual a mi hoja» (modo=reorganizar), los que sobran y los cambios de padre
    importaciones: [], sobran: [], advertencia: null, loteSeq: 30, patchesPadre: [] };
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

      /* ORDEN 165 — GET /eliminaciones?desde=&limite=: las eliminaciones aprobadas (sin duplicado), cronológicas; `desde` inclusivo. */
      if (req.method === 'GET' && rutaSola === '/eliminaciones') {
        visto.consultasElim.push(req.url);
        if (visto.fallarEliminaciones) return responder(500, { error: 'error_interno', mensaje: 'se cayó' });
        const q = new URL(req.url, 'http://x').searchParams;
        const desde = Date.parse(q.get('desde') || '');
        if (!Number.isFinite(desde)) return responder(400, { error: 'fecha_invalida', mensaje: 'desde' });
        const limite = Math.min(Number(q.get('limite') || 1000), 1000);
        const todas = visto.eliminaciones.filter((x) => Date.parse(x.aprobada_en) >= desde).sort((a, b) => Date.parse(a.aprobada_en) - Date.parse(b.aprobada_en));
        return responder(200, { campana: 'campana-prueba', desde: q.get('desde'), total: todas.length, limite, eliminaciones: todas.slice(0, limite) });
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
        /* ORDEN 165: sin duplicado_de, con motivo_eliminar, es una ELIMINACIÓN que no es fusión. */
        const eliminacion = !d.duplicado_de && d.motivo_eliminar !== undefined;
        if (d.duplicado_de && d.motivo_eliminar) return responder(422, { error: 'motivo_y_duplicado', mensaje: 'las dos cosas' });
        if (!d.duplicado_de && !eliminacion) return responder(422, { error: 'sin_duplicado', mensaje: 'falta duplicado_de' });
        if (eliminacion && !['no_corresponde', 'no_existe', 'otro'].includes(d.motivo_eliminar)) return responder(422, { error: 'motivo_requerido', mensaje: 'motivo', validos: ['no_corresponde', 'no_existe', 'otro'] });
        if (eliminacion && d.motivo_eliminar === 'otro' && !d.motivo) return responder(422, { error: 'motivo_requerido', mensaje: 'con otro', validos: ['no_corresponde', 'no_existe', 'otro'] });
        if (M.includes('MYD')) return responder(422, { error: 'motivo_y_duplicado', mensaje: 'las dos cosas' });
        if (M.includes('TIENEHIJOS')) return responder(422, { error: 'tiene_hijos', mensaje: 'hijos', hijos_activos: 2, hijos: [{ id: 1, nombre: 'Barrio Hijo Uno', tipo: 'barrio' }, 'Barrio Hijo Dos'] });
        if (M.includes('ABIERTAELIM')) return responder(409, { error: 'solicitud_abierta', mensaje: 'ya hay una', solicitud_id: 80, tipo: 'eliminar', es_de_esta_campana: true });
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
        if (eliminacion) {
          const [[act]] = await pool.query('SELECT nombre, tipo FROM territorios WHERE id = ?', [idT]);
          const datos = M.includes('DATOS');
          const sol = { id: simula ? null : ++visto.seq, tipo: 'eliminar', estado: 'pendiente', territorio_id: idT, territorio_tipo: act ? act.tipo : null, municipio: 'Ciudad de ejemplo', municipio_dane: '99999',
            nombre_actual: act ? act.nombre : null, nombre_nuevo: null, nombre_final: null, duplicado_de: null, motivo_eliminar: d.motivo_eliminar, motivo: d.motivo || null, usuario: d.usuario,
            motivo_rechazo: null, creada_en: new Date().toISOString(), resuelta_en: null };
          if (!simula) visto.solicitudes.push(sol);
          return responder(202, { simulacion: simula, campana: 'campana-prueba', usuario: d.usuario, estado: simula ? 'quedaria_pendiente' : 'pendiente', hijos_activos: 0,
            tiene_datos_propios: datos, datos_propios: datos ? { codigos: 2, geometria: true, resultados: 0 } : {}, aviso: datos ? 'Territorios podría negarse al aprobar.' : undefined,
            mensaje: simula ? 'Quedaría pendiente de revisión.' : 'Quedó pendiente de revisión.', solicitud: sol });
        }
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
        /* ORDEN 170 — PATCH /{id} con `padre_id`: cambio de padre de UN territorio (solicitud de tipo «mover»). Electoral NO lo usa: los movimientos los pide
           Territorios por sí solo al importar reorganizando. Está en el falso para que la prueba pueda decir que nadie lo llamó. */
        if (d.padre_id !== undefined) {
          visto.patchesPadre.push({ id: idT, simula, cuerpo: d });
          const sol = { id: simula ? null : ++visto.seq, tipo: 'mover', estado: 'pendiente', territorio_id: idT, padre_actual: null, padre_nuevo: { id: d.padre_id, nombre: null }, depende_de: null, lote: null, usuario: d.usuario };
          if (!simula) visto.solicitudes.push(sol);
          return responder(202, { simulacion: simula, campana: 'campana-prueba', usuario: d.usuario, estado: simula ? 'quedaria_pendiente' : 'pendiente', solicitud: sol, mensaje: 'Quedó pendiente.' });
        }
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
        const modo = new URL(req.url, 'http://x').searchParams.get('modo');
        visto.importaciones.push({ modo, simula, usuario: datos.usuario, filas: datos.filas || [], url: req.url });
        if (modo && modo !== 'reorganizar') return responder(400, { error: 'modo_invalido', mensaje: 'modo desconocido' });
        if (modo === 'reorganizar') return responder(200, await reorganizarFalso(visto, datos, simula));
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

  /** Elige una opción de «¿Por qué se elimina?» (orden 165): 'repetido' | 'no_corresponde' | 'no_existe' | 'otro'. */
  const elegirPor = (valor) => ev(`(() => { const r = document.querySelector('input[name="tg-el-por"][value="${valor}"]'); if (!r) return false; r.click(); return true; })()`);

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
    ok(await ev(`!document.querySelector('[data-tg-eliminar-cat]')`), 'orden 163, modo propio: no hay «Eliminar duplicado»');
    const propio3 = [await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/1/eliminar-duplicado', 2, { duplicado_de: 2 }),
      await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/1/uso', 2), await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/reapuntar', 2, {})];
    ok(propio3.every((x) => x.status === 409), 'orden 163, modo propio: eliminar-duplicado, uso y reapuntar responden 409', propio3.map((x) => x.status));
    const propio4 = [await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/1/eliminar', 2, { motivo_eliminar: 'no_existe' }), await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/eliminados-en-uso', 2)];
    ok(propio4.every((x) => x.status === 409) && await ev(`!document.querySelector('[data-tg-eliminar-cat]')`) && await visible('tg-eliminados') === false, 'orden 165, modo propio: eliminar y eliminados-en-uso responden 409, sin botón «Eliminar» catálogo ni aviso (Eliminar de siempre sigue)', propio4.map((x) => x.status));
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
    ok(await ev(`!document.querySelector('[data-tg-eliminar-cat]')`), 'orden 163: sin variables no hay botón «Eliminar duplicado»');
    const sinVar3 = [await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/1/eliminar-duplicado', 2, { duplicado_de: 2 }),
      await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/1/uso', 2), await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/reapuntar', 2, {})];
    ok(sinVar3.every((x) => x.status === 503), 'orden 163: y eliminar-duplicado, uso y reapuntar responden 503 sin variables', sinVar3.map((x) => x.status));
    const sinVar4 = [await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/1/eliminar', 2, { motivo_eliminar: 'no_existe' }), await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/eliminados-en-uso', 2)];
    ok(sinVar4.every((x) => x.status === 503) && await ev(`!document.querySelector('[data-tg-eliminar-cat]')`) && await visible('tg-eliminados') === false, 'orden 165: sin variables, eliminar y eliminados-en-uso responden 503, y no hay botón «Eliminar» ni aviso amarillo', sinVar4.map((x) => x.status));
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
    ok(((await texto('#tg-ambito')) || '').includes('Ciudad de Ejemplo'), 'dice en qué municipio va a caer lo que se agregue (orden 170: en nombre propio)', await texto('#tg-ambito'));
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
    ok(tag && /5:30/.test(tag.titulo) && !/22:30/.test(tag.titulo) && tag.titulo.includes('Barrio Plaza Nueva (Corregido)'),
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
    r160 = await pedirJson(base, 'POST', base_ + '?simular=1', 2, { nombre_nuevo: 'Barrio Los Éjemplos' });
    ok(r160.status === 202 && /tildes, mayúsculas o signos/.test((r160.json || {}).aviso || ''), 'el aviso de Territorios (solo cambian tildes o signos) viaja a la pantalla (orden 170: «solo mayúsculas» ya no llega: lo corta Electoral, ver K8)', r160);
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
    ok((await ev("document.querySelectorAll('[data-tg-eliminar-cat]').length")) === corregibles - pendientesTabla,
      `«Eliminar duplicado» en las ${corregibles - pendientesTabla} filas corregibles sin solicitud pendiente (de ${corregibles}; ${pendientesTabla} tienen una)`, await ev("document.querySelectorAll('[data-tg-eliminar-cat]').length"));
    ok((await ev("document.querySelectorAll('[data-tg-eliminar-cat]').length")) === (await ev("document.querySelectorAll('[data-tg-corregir]').length")), 'junto a «Corregir nombre»: los mismos tipos y las mismas filas');
    ok(await ev(`[...document.querySelectorAll('#tg-tbody tr')].every((tr) => { const t = tr.querySelector('.tag-tipo').textContent.trim(); return (t === 'departamento' || t === 'municipio') ? !tr.querySelector('[data-tg-eliminar-cat]') : true; })`),
      'y en NINGUNA fila de departamento ni de municipio');
    const rech = await ev(`(() => { const e = document.querySelector('[data-tg-rechazada="${idComunaCentro}"]'); return e ? { texto: e.textContent.trim(), titulo: e.title, boton: !!e.closest('tr').querySelector('[data-tg-eliminar-cat]') } : null; })()`);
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
    const cortados = await ev(`[...document.querySelectorAll('#tg-tbody [data-tg-corregir], #tg-tbody [data-tg-eliminar-cat]')].filter((b) => { const r = b.getBoundingClientRect(); const c = b.closest('.tabla-contenedor').getBoundingClientRect(); return r.right > c.right + 1 || r.left < c.left - 1; }).length`);
    ok(cortados === 0, '1366×768: ningún botón de «Corregir nombre» ni de «Eliminar duplicado» se sale de la tabla (bajan de línea)', cortados);
    await foto('163-tabla-1366x768');
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await espera(250);

    /* ---- la caja ---- */
    console.log('  · la caja');
    await clic(`[data-tg-eliminar-cat="${idEjemplos}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), 'el botón abre la caja');
    await elegirPor('repetido');
    ok((await ev("document.getElementById('tg-el-tipo').value")) === 'Barrio' && /Barrio Los Ejemplos/.test(await ev("document.getElementById('tg-el-actual').value")), 'con el tipo y el que se elimina (fijo)');
    ok(await ev("document.getElementById('tg-el-actual').disabled && document.getElementById('tg-el-tipo').disabled"), 'que no se pueden tocar');
    /* Los candidatos: SOLO barrios del MISMO municipio (Galán es de Manizales: no). */
    const todos = (await pool.query('SELECT id, tipo, nombre, padre_id FROM territorios'))[0];
    const porIdT = new Map(todos.map((t) => [t.id, t]));
    const muniDe = (t) => { let a = t; for (let i = 0; i < 8 && a; i++) { if (a.tipo === 'municipio') return a.id; a = porIdT.get(a.padre_id); } return null; };
    const meT = porIdT.get(idEjemplos);
    const esperados = todos.filter((t) => t.tipo === 'barrio' && t.id !== idEjemplos && muniDe(t) === muniDe(meT)).map((t) => nombrePropio(t.nombre)).sort();
    const ofrecidos = await ev("Array.from(document.getElementById('tg-el-destino').options).map((o) => o.textContent.split(' — ')[0]).sort()");
    ok(JSON.stringify(ofrecidos) === JSON.stringify(esperados) && esperados.length >= 2 && !ofrecidos.includes('Galán'),
      `el buscador ofrece solo los barrios del mismo municipio (${esperados.length}): no ofrece a «Galán» (Manizales), ni al mismo`, { ofrecidos, esperados });
    ok(await esperar("!/Contando/.test(document.getElementById('tg-el-uso').textContent || '')", 10000), 'cuenta los registros de la campaña');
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
    const etq = await ev(`(() => { const e = document.querySelector('[data-tg-pendiente="${idEjemplos}"]'); return { texto: e.textContent.trim(), titulo: e.title, botones: e.closest('tr').querySelectorAll('[data-tg-corregir], [data-tg-eliminar-cat]').length }; })()`);
    ok(etq.texto === 'Eliminación pendiente' && /duplicado de «Barrio La Muestra»/.test(etq.titulo) && etq.botones === 0, '…«Eliminación pendiente», con el que se queda al pasar el mouse, y sin botones', etq);
    ok((await ev("window.__alertas.length")) === 0, 'nada salió en un alert');
    await ev("document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })");
    await espera(200);
    await foto('163-tabla-eliminacion-pendiente');

    /* ---- errores, con su texto, en la misma caja ---- */
    console.log('  · errores de Territorios, dichos en español');
    await clic(`[data-tg-eliminar-cat="${idComunaNorte}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), 'abre la caja de una comuna');
    await elegirPor('repetido');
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
    await clic(`[data-tg-eliminar-cat="${idComunaNorte}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), '1366×768: abre la caja');
    await elegirPor('repetido');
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
    ok(await esperar("document.querySelectorAll('[data-tg-eliminar-cat]').length > 0", 15000), 'el administrador también ve «Eliminar duplicado»');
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

    /* ============================= ORDEN 165: UN SOLO BOTÓN «ELIMINAR» */
    console.log('\n[K6. Orden 165: «Eliminar» (no es un duplicado) en modo Catálogo]');
    /* Tres territorios nuevos: uno SIN nada (se puede eliminar), uno EN USO (tareas, un votante y una solicitud) y uno que Territorios ya eliminó,
       con registros de la campaña que todavía lo apuntan (el aviso amarillo). */
    /* `territorios` es una VISTA desde la sección H (no se puede escribir): se inserta en la tabla de debajo, `territorios_local`. */
    const mkBarrio = async (nombre) => (await pool.query("INSERT INTO territorios_local (tipo, nombre, padre_id) VALUES ('barrio', ?, ?)", [nombre, idComunaCentro]))[0].insertId;
    const idSobrante = await mkBarrio('Barrio Sobrante 165');
    const idEnUso = await mkBarrio('Barrio En Uso 165');
    const idEliminado = await mkBarrio('Barrio Eliminado 165');
    const cx165 = await pool.getConnection();
    await cx165.query('SET FOREIGN_KEY_CHECKS = 0');
    await cx165.query("SET SESSION sql_mode = ''");
    await cx165.query('INSERT INTO tareas (titulo, creada_por, asignada_a, territorio_id) VALUES ("Tarea 165 a", 1, 1, ?), ("Tarea 165 b", 1, 1, ?), ("Tarea 165 c", 1, 1, ?)', [idEnUso, idEnUso, idEnUso]);
    await cx165.query('INSERT INTO votantes (nombre, territorio_id) VALUES ("Votante 165", ?)', [idEnUso]);
    await cx165.query('INSERT INTO solicitudes (cliente_uuid, categoria_id, descripcion, territorio_id) VALUES (UUID(), 1, "Solicitud 165", ?)', [idEnUso]);
    await cx165.query('INSERT INTO votantes (nombre, territorio_id) VALUES ("Votante 165 e1", ?), ("Votante 165 e2", ?)', [idEliminado, idEliminado]);
    await cx165.query('INSERT INTO tareas (titulo, creada_por, asignada_a, territorio_id) VALUES ("Tarea 165 e", 1, 1, ?)', [idEliminado]);
    cx165.release();
    const idCorregSur = await idDe('Corregimiento Sur');
    const idCristalina = await idDe('La Cristalina');

    /* Una rechazada de la eliminación SIN duplicado (por datos propios) y una pendiente de OTRA campaña, que se ven en la tabla. */
    falso.visto.solicitudes.push({ ...solicitudBase, id: 62, tipo: 'eliminar', estado: 'rechazada', territorio_id: idCorregSur, territorio_tipo: 'corregimiento', nombre_actual: 'Corregimiento Sur',
      nombre_nuevo: null, nombre_final: null, duplicado_de: null, motivo_eliminar: 'no_existe', motivo: null, usuario: 'otro@ejemplo.co', creada_en: haceDias(4), resuelta_en: haceDias(3), motivo_rechazo: 'datos_propios' });
    falso.visto.solicitudes.push({ ...solicitudBase, id: 63, tipo: 'eliminar', estado: 'pendiente', territorio_id: idCristalina, territorio_tipo: 'corregimiento', nombre_actual: 'La Cristalina',
      nombre_nuevo: null, nombre_final: null, duplicado_de: null, motivo_eliminar: 'no_corresponde', motivo: null, usuario: 'otro@ejemplo.co', creada_en: haceDias(1), resuelta_en: null, motivo_rechazo: null });
    /* Territorios ya eliminó «Barrio Eliminado 165»: lo dice /eliminaciones (esta vista de prueba es la VIEJA, sin fusionado_en). */
    falso.visto.eliminaciones.push({ id: idEliminado, aprobada_en: haceDias(2), tipo: 'barrio', nombre: 'Barrio Eliminado 165', motivo_eliminar: 'no_existe' });

    /* El ciclo, por el servidor: pregunta /eliminaciones y deja en el log los eliminados que aún tienen registros. NO los mueve. */
    lib163.olvidar();
    lib163.olvidarEliminaciones();
    const antesElim = { v: (await pool.query('SELECT COUNT(*) n FROM votantes WHERE territorio_id = ?', [idEliminado]))[0][0].n, t: (await pool.query('SELECT COUNT(*) n FROM tareas WHERE territorio_id = ?', [idEliminado]))[0][0].n };
    const lineasElim = []; const logElim = console.log; console.log = (...a) => { lineasElim.push(a.join(' ')); };
    let cicloElim; try { cicloElim = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/reapuntar', 2, {}); } finally { console.log = logElim; }
    ok(cicloElim.status === 200 && cicloElim.json.eliminaciones && cicloElim.json.eliminaciones.estado === 'ok' && cicloElim.json.eliminaciones.conRegistros === 1 && cicloElim.json.eliminaciones.registros === 3,
      'el ciclo pregunta /eliminaciones y cuenta 1 eliminado con 3 registros de la campaña', cicloElim.json);
    ok(falso.visto.consultasElim.length >= 1 && /desde=1970-01-01T00:00:00.000Z/.test(decodeURIComponent(falso.visto.consultasElim[0])) && /limite=1000/.test(falso.visto.consultasElim[0]), 'la primera vez pidió desde 1970 (válido, lo confirmó Territorios), de a 1000', falso.visto.consultasElim.slice(0, 1));
    const lineaE = lineasElim.filter((l) => /^\[eliminaciones\]/.test(l));
    ok(lineaE.length === 1 && new RegExp('^\\[eliminaciones\\] ' + idEliminado + ' \\(barrio\\): 3 registro\\(s\\) aún lo usan \\[votantes 2, tareas 1\\]\\. No se tocan\\.$').test(lineaE[0]) && !/Votante|Tarea|165|@/.test(lineaE[0].replace(String(idEliminado), '')),
      'el log: UNA línea con el id, el tipo y los conteos por módulo; sin nombres ni datos de personas', lineasElim);
    ok((await pool.query('SELECT COUNT(*) n FROM votantes WHERE territorio_id = ?', [idEliminado]))[0][0].n === antesElim.v && (await pool.query('SELECT COUNT(*) n FROM tareas WHERE territorio_id = ?', [idEliminado]))[0][0].n === antesElim.t,
      'NO se movió ni se borró ningún registro');
    const eu = await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/eliminados-en-uso', 2);
    ok(eu.status === 200 && eu.json.total === 3 && eu.json.territorios.length === 1 && eu.json.territorios[0].id === idEliminado && eu.json.territorios[0].modulos.some((m) => m.clave === 'votantes' && m.cantidad === 2) && eu.json.territorios[0].modulos.some((m) => m.clave === 'tareas' && m.cantidad === 1),
      'GET /eliminados-en-uso: 3 registros, por módulo (2 votantes y 1 tarea)', eu.json);
    ok(eu.json.territorios[0].nombre === 'Barrio Eliminado 165', 'con el nombre del territorio (un eliminado se sigue resolviendo)');

    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha abre (superadministrador)');
    await ev("window.__alertas = []; window.alert = function (m) { window.__alertas.push(String(m)); };");
    ok(await esperar("document.getElementById('tg-eliminados').style.display === 'block'", 15000), 'sale el AVISO AMARILLO de registros que usan territorios eliminados');
    ok(/3 registros usan territorios eliminados\./.test((await texto('#tg-eliminados-texto')) || ''), 'dice «3 registros usan territorios eliminados.»', await texto('#tg-eliminados-texto'));
    ok((await ev("getComputedStyle(document.getElementById('tg-eliminados')).backgroundColor")) === 'rgb(255, 246, 230)' && await ev("getComputedStyle(document.getElementById('tg-eliminados')).borderLeftColor") === 'rgb(224, 161, 0)', 'y es AMARILLO (no rojo ni verde)');
    ok(!(await visible('tg-eliminados-detalle')), 'el detalle empieza cerrado');
    await ev("document.getElementById('tg-eliminados').scrollIntoView({ block: 'center' })");
    await espera(200);
    await foto('165-aviso-amarillo-eliminados');
    await clic('#tg-eliminados-ver');
    const detalle = (await texto('#tg-eliminados-detalle')) || '';
    ok(await visible('tg-eliminados-detalle') && /Barrio Eliminado 165/.test(detalle) && /2\s+votantes/.test(detalle) && /1\s+tareas/.test(detalle) && /no se borran ni se mueven/.test(detalle), 'el enlace abre el detalle: el territorio, sus registros por módulo y que NO se borran ni se mueven', detalle);
    ok((await ev("window.dcTerritorios.estado().eliminadosEnUso")) === 3, 'estado(): 3 registros en eliminados');
    await foto('165-aviso-amarillo-detalle');
    ok((await pool.query('SELECT COUNT(*) n FROM votantes WHERE territorio_id = ?', [idEliminado]))[0][0].n === antesElim.v, 'abrir la ficha tampoco los movió');

    /* ---- el botón ---- */
    console.log('  · un solo botón «Eliminar»');
    ok(await esperar("!!document.querySelector('[data-tg-eliminar-cat]')", 10000), 'cada fila corregible trae «Eliminar»');
    ok(await ev("![...document.querySelectorAll('#tg-tbody button')].some((b) => /Eliminar duplicado/.test(b.textContent))") && await ev("[...document.querySelectorAll('[data-tg-eliminar-cat]')].every((b) => b.textContent.trim().endsWith('Eliminar'))"), 'ya NO existe «Eliminar duplicado»: es «Eliminar»');
    ok((await ev("document.querySelectorAll('[data-tg-eliminar-cat]').length")) === (await ev("document.querySelectorAll('[data-tg-corregir]').length")), 'junto a «Corregir nombre»: dos botones por fila');
    const tagsDos = await ev(`(() => ({ rech: (document.querySelector('[data-tg-rechazada="${idCorregSur}"]') || {}).title || null, pend: (document.querySelector('[data-tg-pendiente="${idCristalina}"]') || {}).textContent || null,
      pendTitulo: (document.querySelector('[data-tg-pendiente="${idCristalina}"]') || {}).title || null, botonesCristalina: !!document.querySelector('[data-tg-pendiente="${idCristalina}"]').closest('tr').querySelector('[data-tg-eliminar-cat]') }))()`);
    ok(/No existe/.test(tagsDos.rech || '') && /datos propios/.test(tagsDos.rech || '') && /Puede volver a pedirlo/.test(tagsDos.rech || ''), '«Eliminación rechazada» (sin duplicado) con su motivo: «datos_propios» dicho en español', tagsDos.rech);
    ok(tagsDos.pend && tagsDos.pend.trim() === 'Eliminación pendiente' && /No pertenece a este municipio/.test(tagsDos.pendTitulo || '') && tagsDos.botonesCristalina === false, '«Eliminación pendiente» (de otra campaña, sin duplicado): con la razón al pasar el mouse y sin botones', tagsDos);

    /* ---- la caja: un territorio SIN registros ---- */
    console.log('  · la caja, con un territorio sin registros');
    const eliminacionesAntes = falso.visto.deletes.length;
    await clic(`[data-tg-eliminar-cat="${idSobrante}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), 'el botón abre la caja');
    const opciones = await ev("Array.from(document.querySelectorAll('#tg-el-form .tg-el-op span')).map((e) => e.textContent.trim())");
    ok(JSON.stringify(opciones) === JSON.stringify(['Está repetido', 'No pertenece a este municipio', 'No existe', 'Otro']), 'pregunta primero «¿Por qué se elimina?» con las cuatro opciones', opciones);
    ok(/¿Por qué se elimina\?/.test((await texto('#tg-el-form')) || ''), 'con esa pregunta');
    ok(!(await ev("[...document.getElementsByName('tg-el-por')].some((r) => r.checked)")) && !(await visible('tg-el-sec-dup')) && !(await visible('tg-el-sec-motivo')), 'sin elegir, no muestra ni el buscador ni el motivo');
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-error').classList.contains('visible')", 5000) && ((await texto('#tg-el-error')) || '') === 'Elija por qué se elimina.', 'sin motivo no deja revisar', await texto('#tg-el-error'));
    ok(falso.visto.deletes.length === eliminacionesAntes, 'y no le pregunta nada a Territorios');

    await elegirPor('repetido');
    ok(await visible('tg-el-sec-dup') && await visible('tg-el-sec-motivo'), '«Está repetido»: sale «Es duplicado de…» (la fusión de la 163)');
    await elegirPor('no_existe');
    await esperar("!/Contando/.test(document.getElementById('tg-el-uso').textContent || '')", 10000);
    ok(!(await visible('tg-el-sec-dup')) && await visible('tg-el-sec-motivo'), '«No existe»: se va el buscador del que se queda');
    ok(/no tiene registros que usen/.test((await texto('#tg-el-uso')) || '') && /se puede eliminar/.test((await texto('#tg-el-uso')) || ''), 'y dice que esta campaña no lo usa: se puede eliminar', await texto('#tg-el-uso'));
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-resumen').style.display === 'block'", 15000), 'revisar: sale el resumen');
    const simE = falso.visto.deletes[eliminacionesAntes];
    ok(simE && simE.simula === true && simE.id === idSobrante && simE.cuerpo.motivo_eliminar === 'no_existe' && !('duplicado_de' in simE.cuerpo) && !('motivo' in simE.cuerpo) && simE.cuerpo.usuario === 'super@ejemplo.co',
      'Territorios recibió una SIMULACIÓN con motivo_eliminar «no_existe», sin duplicado_de ni motivo', simE);
    ok(/se eliminaría \(No existe\)/.test((await texto('#tg-el-resumen')) || '') && await visible('tg-el-enviar'), 'dice qué pasaría y aparece «Enviar a Territorios»', await texto('#tg-el-resumen'));
    ok(await enVista('tg-el-resumen') && await enVista('tg-el-enviar'), 'el resumen y «Enviar» a la vista a la vez');
    await foto('165-eliminar-sin-registros-simulacion');

    /* «Otro»: el motivo es obligatorio. */
    await elegirPor('otro');
    ok(!(await visible('tg-el-enviar')) && /obligatorio/.test((await texto('#tg-el-rotulo-motivo')) || ''), 'cambiar el motivo esconde «Enviar» y el cuadro pasa a decir «obligatorio»');
    const sinTexto = falso.visto.deletes.length;
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-error').classList.contains('visible')", 5000) && /Con «Otro» el motivo es obligatorio/.test((await texto('#tg-el-error')) || ''), '«Otro» sin texto: no deja revisar', await texto('#tg-el-error'));
    ok(falso.visto.deletes.length === sinTexto, 'y no llama a Territorios');
    await teclear('tg-el-motivo', 'DATOS: el barrio no existe en el plano');
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-resumen').style.display === 'block'", 15000), '«Otro» con motivo: revisa');
    const simO = falso.visto.deletes[falso.visto.deletes.length - 1];
    ok(simO.simula === true && simO.cuerpo.motivo_eliminar === 'otro' && simO.cuerpo.motivo === 'DATOS: el barrio no existe en el plano', 'viaja el motivo de «Otro»', simO.cuerpo);
    const resDatos = (await texto('#tg-el-resumen')) || '';
    ok(/Territorios avisa que tiene datos propios \(codigos 2, geometria\)/.test(resDatos) && /podría negarse/.test(resDatos) && /Territorios podría negarse al aprobar\./.test(resDatos), 'si Territorios avisa de datos propios, SE MUESTRA (códigos, geometría) y que podría negarse', resDatos);
    await foto('165-eliminar-datos-propios');

    /* Enviar con «No pertenece»: el mensaje de la orden, sin lo de los registros. */
    await elegirPor('no_corresponde');
    await teclear('tg-el-motivo', '');
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-resumen').style.display === 'block'", 15000) && /No pertenece a este municipio/.test((await texto('#tg-el-resumen')) || ''), '«No pertenece a este municipio»: revisa');
    await clic('#tg-el-enviar');
    ok(await esperar("(document.getElementById('tg-el-resumen').textContent || '').includes('quedó pendiente')", 15000), 'enviar: dice que quedó pendiente');
    const realE = falso.visto.deletes[falso.visto.deletes.length - 1];
    ok(realE.simula === false && realE.id === idSobrante && realE.cuerpo.motivo_eliminar === 'no_corresponde', 'Territorios recibió el envío de verdad: motivo_eliminar «no_corresponde»', realE);
    const finalE = (await texto('#tg-el-resumen')) || '';
    ok(finalE.includes('La eliminación quedó pendiente de revisión en Territorios. Cuando la aprueben, desaparece en todas las campañas del municipio.') && !/registros pasan/.test(finalE), 'con el mensaje pedido, palabra por palabra (y sin lo de pasar registros: aquí no hay a dónde)', finalE);
    await clic('#tg-el-cancelar');
    ok(await esperar(`!!document.querySelector('[data-tg-pendiente="${idSobrante}"]')`, 15000), 'la fila lleva «Eliminación pendiente»');
    const etqS = await ev(`(() => { const e = document.querySelector('[data-tg-pendiente="${idSobrante}"]'); return { texto: e.textContent.trim(), titulo: e.title, botones: e.closest('tr').querySelectorAll('[data-tg-corregir], [data-tg-eliminar-cat]').length }; })()`);
    ok(etqS.texto === 'Eliminación pendiente' && /No pertenece a este municipio/.test(etqS.titulo) && etqS.botones === 0, '…con la razón al pasar el mouse y sin botones', etqS);
    ok((await ev("window.__alertas.length")) === 0, 'nada salió en un alert');
    await ev("document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })");
    await espera(200);
    await foto('165-tabla-eliminacion-pendiente-y-rechazada');

    /* ---- un territorio EN USO: no deja enviar ---- */
    console.log('  · un territorio con registros de la campaña: no deja enviar');
    const usoAntes = falso.visto.deletes.length;
    await clic(`[data-tg-eliminar-cat="${idEnUso}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), 'abre la caja del que está en uso');
    ok(await esperar("!/Contando/.test(document.getElementById('tg-el-uso').textContent || '')", 10000), 'cuenta los registros');
    await elegirPor('no_existe');
    const bloqueo = (await texto('#tg-el-uso')) || '';
    ok(/Antes de eliminarlo, pase estos 5 registros a otro territorio/.test(bloqueo) && /3\s+tareas/.test(bloqueo) && /1\s+votantes/.test(bloqueo) && /1\s+solicitudes/.test(bloqueo) && /«Está repetido»/.test(bloqueo),
      '«No existe» con 5 registros en uso: «Antes de eliminarlo, pase estos 5 registros a otro territorio», por módulo, y propone «Está repetido»', bloqueo);
    ok(await ev("document.getElementById('tg-el-revisar').disabled") && !(await visible('tg-el-enviar')), 'NO deja revisar ni enviar (el botón está deshabilitado)');
    ok(await ev("document.getElementById('tg-el-uso').classList.contains('tg-el-uso-bloquea')") && (await ev("getComputedStyle(document.getElementById('tg-el-uso')).backgroundColor")) === 'rgb(253, 236, 234)', 'y el cuadro se pone rojizo');
    ok(falso.visto.deletes.length === usoAntes, 'sin llamar a Territorios');
    await foto('165-eliminar-en-uso-bloqueado');
    await elegirPor('otro');
    ok(await ev("document.getElementById('tg-el-revisar').disabled"), '«Otro» también queda bloqueado');
    await elegirPor('no_corresponde');
    ok(await ev("document.getElementById('tg-el-revisar').disabled"), '«No pertenece» también');
    await elegirPor('repetido');
    ok(!(await ev("document.getElementById('tg-el-revisar').disabled")) && await visible('tg-el-sec-dup') && /Se pasarán al que se queda/.test((await texto('#tg-el-uso')) || ''), '«Está repetido» SÍ se puede: los registros se pasan solos al que se queda');
    ok(await ev("!document.getElementById('tg-el-uso').classList.contains('tg-el-uso-bloquea')"), '(y el cuadro deja de estar rojizo)');
    await clic('#tg-el-cancelar');
    /* El servidor lo impide aunque se salten la pantalla. */
    const rEnUso = await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idEnUso}/eliminar`, 2, { motivo_eliminar: 'no_existe' });
    ok(rEnUso.status === 422 && rEnUso.json.codigo === 'en_uso' && rEnUso.json.total === 5 && /Antes de eliminarlo, pase estos 5 registro\(s\) a otro territorio/.test(rEnUso.json.error) && falso.visto.deletes.length === usoAntes,
      'el SERVIDOR también lo niega (422 en_uso, con el detalle), aunque se salten la pantalla, y no llama a Territorios', rEnUso);
    const rEnUsoSim = await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idEnUso}/eliminar?simular=1`, 2, { motivo_eliminar: 'no_existe' });
    ok(rEnUsoSim.status === 422 && rEnUsoSim.json.codigo === 'en_uso', '(también al simular)');

    /* ---- «Está repetido» sigue igual que en la 163 ---- */
    console.log('  · «Está repetido» sigue igual que en la 163');
    const dupAntes = falso.visto.deletes.length;
    await clic(`[data-tg-eliminar-cat="${idEnUso}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), 'abre la caja');
    await elegirPor('repetido');
    await ev(`(() => { const s = document.getElementById('tg-el-destino'); const o = Array.from(s.options).find((x) => /Barrio Sobrante 165/.test(x.textContent)) || s.options[0]; s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-resumen').style.display === 'block'", 15000), 'revisar (con duplicado_de)');
    const dupSim = falso.visto.deletes[dupAntes];
    ok(dupSim && dupSim.simula === true && dupSim.id === idEnUso && dupSim.cuerpo.duplicado_de && !('motivo_eliminar' in dupSim.cuerpo), 'va por la FUSIÓN (duplicado_de), sin motivo_eliminar: igual que en la 163', dupSim);
    ok(/Sus 5 registro\(s\) de esta campaña pasarían al que se queda/.test((await texto('#tg-el-resumen')) || ''), 'y dice que sus 5 registros pasarían al que se queda', await texto('#tg-el-resumen'));
    await clic('#tg-el-cancelar');

    /* ---- errores ---- */
    console.log('  · errores de Territorios, dichos en español');
    const idLibre = await mkBarrio('Barrio Libre 165');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se reabre la ficha con un territorio libre más');
    await ev("window.__alertas = []; window.alert = function (m) { window.__alertas.push(String(m)); };");
    await clic(`[data-tg-eliminar-cat="${idLibre}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), 'abre la caja');
    await elegirPor('otro');
    await esperar("!/Contando/.test(document.getElementById('tg-el-uso').textContent || '') && !document.getElementById('tg-el-revisar').disabled", 10000);
    await teclear('tg-el-motivo', 'TIENEHIJOS');
    await clic('#tg-el-revisar');
    ok(await esperar("document.getElementById('tg-el-error').classList.contains('visible')", 15000), 'tiene_hijos: sale el error');
    const errH = (await texto('#tg-el-error')) || '';
    ok(/No se puede eliminar: tiene 2 territorio\(s\) activo\(s\) que cuelgan de él \(Barrio Hijo Uno, Barrio Hijo Dos\)\. Elimínelos o páselos a otro primero\./.test(errH), 'tiene_hijos: dice cuántos y MUESTRA los hijos (los dos formatos: objeto y texto)', errH);
    ok(!(await visible('tg-el-enviar')) && (await ev("document.getElementById('tg-el-resumen').style.display")) === 'none', 'y no ofrece enviar');
    await foto('165-eliminar-tiene-hijos');
    await teclear('tg-el-motivo', 'ABIERTAELIM');
    await clic('#tg-el-revisar');
    ok(await esperar("/una eliminación de este territorio pendiente/.test(document.getElementById('tg-el-error').textContent)", 15000), 'solicitud_abierta de tipo «eliminar»: dice «una eliminación»', await texto('#tg-el-error'));
    ok((await ev("window.__alertas.length")) === 0, 'ningún error salió en un alert');
    await clic('#tg-el-cancelar');

    console.log('  · cada código, por el servidor');
    const rutaEl = `/api/territorial/territorios/catalogo/${idLibre}/eliminar`;
    for (const [motivo, status, fragmento] of [
      ['TIENEHIJOS', 422, /tiene 2 territorio\(s\) activo\(s\).*Barrio Hijo Uno/], ['MYD', 422, /por un motivo O como duplicado/], ['FUERA', 403, /fuera del ámbito/], ['NOHALLADO', 404, /no encuentra ese territorio/],
      ['ABIERTAELIM', 409, /una eliminación de este territorio pendiente.*pedida desde esta campaña/], ['ABIERTA', 409, /una eliminación de este territorio pendiente/], ['INACTIVO', 422, /no se puede eliminar/], ['NOELIM', 422, /Solo se eliminan comunas, corregimientos, barrios y veredas/], ['CAIDO', 502, /tuvo un problema/]]) {
      const r = await pedirJson(base, 'POST', rutaEl, 2, { motivo_eliminar: 'otro', motivo });
      ok(r.status === status && r.json && fragmento.test(r.json.error || ''), `${motivo}: ${status} con su texto`, r);
    }
    const th = await pedirJson(base, 'POST', rutaEl, 2, { motivo_eliminar: 'otro', motivo: 'TIENEHIJOS' });
    ok(th.json.hijos_activos === 2 && JSON.stringify(th.json.hijos) === JSON.stringify(['Barrio Hijo Uno', 'Barrio Hijo Dos']), 'tiene_hijos devuelve los hijos ya normalizados a texto', th.json);
    let r165 = await pedirJson(base, 'POST', rutaEl, 2, { motivo: 'x' });
    ok(r165.status === 400 && r165.json.codigo === 'motivo_requerido' && JSON.stringify(r165.json.validos) === JSON.stringify(['no_corresponde', 'no_existe', 'otro']), 'sin motivo_eliminar: 400 motivo_requerido, con los válidos', r165);
    r165 = await pedirJson(base, 'POST', rutaEl, 2, { motivo_eliminar: 'porque_si' });
    ok(r165.status === 400 && r165.json.codigo === 'motivo_requerido', 'un motivo_eliminar que no existe: 400 motivo_requerido', r165);
    r165 = await pedirJson(base, 'POST', rutaEl, 2, { motivo_eliminar: 'otro' });
    ok(r165.status === 400 && r165.json.codigo === 'motivo_requerido' && /Con «Otro» el motivo es obligatorio/.test(r165.json.error), '«otro» sin motivo: 400, sin llamar a Territorios', r165);
    r165 = await pedirJson(base, 'POST', rutaEl, 2, { motivo_eliminar: 'no_existe', motivo: 'm'.repeat(301) });
    ok(r165.status === 400 && /máximo es 300/.test(r165.json.error), 'motivo de más de 300: 400', r165);
    r165 = await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idMunicipioT}/eliminar`, 2, { motivo_eliminar: 'no_existe' });
    ok(r165.status === 400 && r165.json.codigo === 'tipo_no_eliminable', 'un municipio no se elimina desde aquí (400)', r165);
    r165 = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/9999999/eliminar', 2, { motivo_eliminar: 'no_existe' });
    ok(r165.status === 404 && /no existe en esta campaña/.test(r165.json.error), 'un id que esta campaña no tiene: 404', r165);
    const simSin = falso.visto.deletes.length;
    await pedirJson(base, 'POST', rutaEl + '?simular=1', 2, { motivo_eliminar: 'no_corresponde' });
    ok(!('motivo' in falso.visto.deletes[simSin].cuerpo), 'sin motivo, el cuerpo que viaja a Territorios no lleva la clave');
    const mi = falso.visto.deletes.length;
    await pedirJson(base, 'POST', rutaEl + '?simular=1', 2, { motivo_eliminar: 'no_corresponde', duplicado_de: 123 });
    ok(!('duplicado_de' in falso.visto.deletes[mi].cuerpo), 'la ruta de eliminar NUNCA manda duplicado_de (eso es la fusión)');

    console.log('  · quién puede');
    for (const [quien, id] of [['coordinador', coord && coord.id], ['líder', lid && lid.id]]) {
      const x = [await pedirJson(base, 'POST', rutaEl, id, { motivo_eliminar: 'no_existe' }), await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/eliminados-en-uso', id)];
      ok(x.every((y) => y.status === 403), `al ${quien} el servidor le niega eliminar y eliminados-en-uso (403)`, x.map((y) => y.status));
    }

    /* ---- los eliminados no mueven nada y /eliminaciones caído no rompe ---- */
    console.log('  · Territorios no contesta /eliminaciones');
    falso.visto.fallarEliminaciones = true;
    lib163.olvidar();
    const caidoEl = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/reapuntar', 2, {});
    ok(caidoEl.status === 200 && caidoEl.json.eliminaciones && caidoEl.json.eliminaciones.estado === 'sin_respuesta', 'con /eliminaciones caído (500): el ciclo contesta 200, la parte de eliminaciones «sin_respuesta», y no lanza', caidoEl.json);
    ok((await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/eliminados-en-uso', 2)).json.total === 3, 'y el aviso sigue (lo que ya se sabía)');
    falso.visto.fallarEliminaciones = false;
    await recoger('K6');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a la ficha para las secciones que siguen (K6)');

    /* ---- 1366×768 ---- */
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await espera(350);
    await ev("document.getElementById('tg-eliminados').scrollIntoView({ block: 'start' })");
    await espera(250);
    await foto('165-aviso-amarillo-1366x768');
    await ev("document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })");
    await espera(250);
    const cortados165 = await ev(`[...document.querySelectorAll('#tg-tbody [data-tg-corregir], #tg-tbody [data-tg-eliminar-cat]')].filter((b) => { const r = b.getBoundingClientRect(); const c = b.closest('.tabla-contenedor').getBoundingClientRect(); return r.right > c.right + 1 || r.left < c.left - 1; }).length`);
    ok(cortados165 === 0, '1366×768: «Corregir nombre» y «Eliminar» no se salen de la tabla', cortados165);
    await clic(`[data-tg-eliminar-cat="${idEnUso}"]`);
    ok(await esperar("document.getElementById('tg-el-overlay').classList.contains('abierto')", 5000), '1366×768: abre la caja de uno en uso');
    await elegirPor('no_existe');
    await espera(200);
    ok(await enVista('tg-el-uso') && await enVista('tg-el-revisar'), '1366×768: el bloqueo y los botones están a la vista a la vez');
    await foto('165-eliminar-en-uso-bloqueado-1366x768');
    await clic('#tg-el-cancelar');
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await espera(250);
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a la ficha para las secciones que siguen (K6, otra vez)');

    /* ============================= ORDEN 168: QUITAR EL AVISO DE UNA SOLICITUD RECHAZADA */
    console.log('\n[K7. Orden 168: «Quitar aviso» de una solicitud rechazada]');
    /* Cinco barrios, cada uno con lo suyo: una corrección rechazada con otra MÁS VIEJA del mismo territorio (para probar que quitar la reciente no
       deja ver la vieja), una eliminación rechazada, una corrección pendiente (sin botón), otra que Territorios aprobará a media prueba (el 409)
       y uno sin nada. */
    const id168c = await mkBarrio('Barrio Corregido 168');
    const id168e = await mkBarrio('Barrio Eliminar 168');
    const id168p = await mkBarrio('Barrio Pendiente 168');
    const id168x = await mkBarrio('Barrio Cambia 168');
    const rechaz = (id, tipo, terr, nombre, extra) => falso.visto.solicitudes.push({ ...solicitudBase, id, tipo, estado: 'rechazada', territorio_id: terr, nombre_actual: nombre, nombre_nuevo: null, nombre_final: null,
      duplicado_de: null, motivo_eliminar: null, usuario: 'otro@ejemplo.co', creada_en: haceDias(3), resuelta_en: haceDias(1), motivo_rechazo: 'otro motivo', ...extra });
    rechaz(70, 'cambio_nombre', id168c, 'Barrio Corregido 168', { nombre_nuevo: 'Barrio Corregido Bien', motivo_rechazo: 'Ya existe uno con ese nombre en el municipio' });
    rechaz(73, 'cambio_nombre', id168c, 'Barrio Corregido 168', { nombre_nuevo: 'Barrio Viejo', creada_en: haceDias(6), resuelta_en: haceDias(5), motivo_rechazo: 'La vieja' });
    rechaz(71, 'eliminar', id168e, 'Barrio Eliminar 168', { motivo_eliminar: 'no_corresponde', motivo_rechazo: 'datos_propios' });
    rechaz(75, 'cambio_nombre', id168x, 'Barrio Cambia 168', { nombre_nuevo: 'Barrio Cambio Pedido' });
    falso.visto.solicitudes.push({ ...solicitudBase, id: 72, tipo: 'cambio_nombre', estado: 'pendiente', territorio_id: id168p, nombre_actual: 'Barrio Pendiente 168', nombre_nuevo: 'Barrio Pendiente Nuevo',
      nombre_final: null, duplicado_de: null, motivo_eliminar: null, usuario: 'otro@ejemplo.co', creada_en: haceDias(1), resuelta_en: null, motivo_rechazo: null });
    const descartadas = async () => (await pool.query('SELECT solicitud_id, territorio_id, tipo, descartada_por FROM territorios_solicitudes_descartadas ORDER BY solicitud_id'))[0];
    ok((await descartadas()).length === 0, 'la tabla de avisos quitados empieza vacía');

    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha abre (superadministrador)');
    await ev("window.__alertas = []; window.alert = function (m) { window.__alertas.push(String(m)); }; window.__confirms = []; window.confirm = function (m) { window.__confirms.push(String(m)); return true; }; window.__marca168 = 'sin recargar';");
    ok(await esperar(`!!document.querySelector('[data-tg-rechazada="${id168c}"]')`, 15000), 'salen las etiquetas de rechazo');

    /* ---- A. la etiqueta y su botón ---- */
    console.log('  · la etiqueta y su botón «Quitar aviso»');
    const fila = (idT) => `(() => { const e = document.querySelector('[data-tg-rechazada="${idT}"]'); if (!e) return null; const tr = e.closest('tr');
      const b = tr.querySelector('[data-tg-quitar-aviso]'); return { texto: e.textContent.trim(), boton: b ? b.getAttribute('data-tg-quitar-aviso') : null, botonTexto: b ? b.textContent.trim() : null, botonTitulo: b ? b.title : null,
      corregir: !!tr.querySelector('[data-tg-corregir]'), eliminar: !!tr.querySelector('[data-tg-eliminar-cat]'), titulo: e.title }; })()`;
    const fC = await ev(fila(id168c)); const fE = await ev(fila(id168e)); const fD = await ev(fila(idComunaCentro)); const fS = await ev(fila(idCorregSur));
    ok(fC && fC.texto === 'Corrección rechazada' && fC.boton === '70' && /Ya existe uno con ese nombre/.test(fC.titulo) && /Barrio Corregido Bien/.test(fC.titulo), '«Corrección rechazada» (con su motivo y el nombre pedido) lleva su botón, de la solicitud MÁS RECIENTE (70, no la vieja 73)', fC);
    ok(fE && fE.texto === 'Eliminación rechazada' && fE.boton === '71', '«Eliminación rechazada» (sin duplicado) lleva su botón', fE);
    ok(fD && fD.texto === 'Eliminación rechazada' && fD.boton === '60', 'la de DUPLICADO también', fD);
    ok(fS && fS.texto === 'Eliminación rechazada' && fS.boton === '62', 'y la de la 165 (corregimiento)', fS);
    ok([fC, fE, fD, fS].every((f) => /^✕\s*Quitar aviso$/.test(f.botonTexto) && /sigue rechazada en Territorios/.test(f.botonTitulo)), 'el botón dice «✕ Quitar aviso» y, al pasar el mouse, que la solicitud sigue rechazada en Territorios');
    ok([fC, fE, fD, fS].every((f) => f.corregir && f.eliminar), '«Corregir nombre» y «Eliminar» siguen en cada fila');
    ok((await ev("document.querySelectorAll('.tg-tag-rechazada').length")) === (await ev("document.querySelectorAll('[data-tg-quitar-aviso]').length")), 'hay un botón por cada etiqueta de rechazo (ni más ni menos)');
    const pend168 = await ev(`(() => { const e = document.querySelector('[data-tg-pendiente="${id168p}"]'); return e ? { texto: e.textContent.trim(), boton: !!e.closest('tr').querySelector('[data-tg-quitar-aviso]') } : null; })()`);
    ok(pend168 && pend168.texto === 'Corrección pendiente' && pend168.boton === false, 'la «Corrección pendiente» NO lleva «Quitar aviso»', pend168);
    ok((await ev("document.querySelectorAll('.tg-tag-pendiente [data-tg-quitar-aviso], [data-tg-pendiente] ~ [data-tg-quitar-aviso]').length")) === 0, 'ninguna pendiente lleva el botón (ni al lado)');
    const antes168 = await ev("window.dcTerritorios.estado().rechazadas");
    await ev("document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })");
    await espera(200);
    await foto('168-etiquetas-con-quitar-aviso');

    /* ---- B. la caja: cancelar no hace nada ---- */
    console.log('  · la caja de confirmación');
    const llamadasAntes = falso.visto.consultas.length;
    await clic(`[data-tg-quitar-aviso="70"]`);
    ok(await esperar("document.getElementById('tg-qa-overlay').classList.contains('abierto')", 5000), 'el botón abre la caja');
    ok((await texto('#tg-qa-texto')) === '¿Quitar el aviso de rechazo de "Barrio Corregido 168"? La solicitud sigue rechazada en Territorios; solo deja de verse en esta campaña.', 'la pregunta, palabra por palabra', await texto('#tg-qa-texto'));
    ok((await texto('#tg-qa-confirmar')) === 'Quitar aviso' && (await texto('#tg-qa-cancelar')) === 'Cancelar', 'con «Quitar aviso» y «Cancelar»');
    ok(await enVista('tg-qa-confirmar') && await enVista('tg-qa-cancelar') && await enVista('tg-qa-texto'), 'la caja y sus botones están a la vista');
    await foto('168-caja-quitar-aviso');
    await clic('#tg-qa-cancelar');
    ok(await esperar("!document.getElementById('tg-qa-overlay').classList.contains('abierto')", 5000), 'Cancelar cierra la caja');
    ok(!!(await ev(`document.querySelector('[data-tg-rechazada="${id168c}"]')`)) && (await descartadas()).length === 0, 'y no quitó nada: la etiqueta sigue y la tabla está vacía');
    await clic(`[data-tg-quitar-aviso="70"]`);
    ok(await esperar("document.getElementById('tg-qa-overlay').classList.contains('abierto')", 5000), 'se vuelve a abrir');
    await clic('#tg-qa-cerrar');
    ok(await esperar("!document.getElementById('tg-qa-overlay').classList.contains('abierto')", 5000) && (await descartadas()).length === 0, 'la × también cierra sin quitar');

    /* ---- C. confirmar: desaparece sin recargar ---- */
    console.log('  · confirmar: la etiqueta se va sin recargar');
    await clic(`[data-tg-quitar-aviso="70"]`);
    ok(await esperar("document.getElementById('tg-qa-overlay').classList.contains('abierto')", 5000), 'se abre otra vez');
    await clic('#tg-qa-confirmar');
    ok(await esperar(`!document.querySelector('[data-tg-rechazada="${id168c}"]') && !document.getElementById('tg-qa-overlay').classList.contains('abierto')`, 10000), 'la etiqueta desaparece y la caja se cierra');
    ok((await ev('window.__marca168')) === 'sin recargar', 'sin recargar la página (la marca puesta en window sigue ahí)');
    ok(!(await ev(`!!document.querySelector('[data-tg-quitar-aviso="70"]')`)) && !(await ev(`!!document.querySelector('[data-tg-quitar-aviso="73"]')`)), 'el botón también se va, y la solicitud VIEJA (73) del mismo barrio no aparece en su lugar');
    const filaC2 = await ev(`(() => { const b = document.querySelector('[data-tg-corregir="${id168c}"]'); return b ? { eliminar: !!b.closest('tr').querySelector('[data-tg-eliminar-cat]') } : null; })()`);
    ok(filaC2 && filaC2.eliminar === true, '«Corregir nombre» y «Eliminar» de esa fila siguen ahí', filaC2);
    ok((await ev("window.dcTerritorios.estado().rechazadas")) === antes168 - 1, 'estado(): una rechazada menos', antes168);
    ok((await ev("document.querySelectorAll('.tg-tag-rechazada').length")) === 4 && !!(await ev(`document.querySelector('[data-tg-rechazada="${id168e}"]')`)), 'las otras cuatro etiquetas siguen (la 60, la 62, la 71 y la 75)');
    const d1 = await descartadas();
    ok(d1.length === 1 && Number(d1[0].solicitud_id) === 70 && Number(d1[0].territorio_id) === id168c && d1[0].tipo === 'cambio_nombre' && Number(d1[0].descartada_por) === 2, 'en la tabla: la solicitud 70, su territorio, su tipo y quién la quitó (el superadministrador)', d1);
    const aud = (await pool.query("SELECT usuario_id, entidad, entidad_id, detalle FROM auditoria WHERE accion = 'quitar_aviso_rechazo' ORDER BY id"))[0];
    ok(aud.length === 1 && Number(aud[0].usuario_id) === 2 && aud[0].entidad === 'territorios' && Number(aud[0].entidad_id) === id168c && /#70/.test(aud[0].detalle) && /sigue rechazada/.test(aud[0].detalle), 'y quedó el apunte de auditoría (quién, qué solicitud, que sigue rechazada allá)', aud);
    ok(falso.visto.patches.every((x) => x.id !== id168c) && falso.visto.deletes.every((x) => x.id !== id168c), 'a Territorios NO se le mandó ninguna corrección ni eliminación: la solicitud sigue rechazada allá');
    ok((await ev("window.__alertas.length")) === 0 && (await ev("window.__confirms.length")) === 0, 'ni un alert ni un confirm del navegador');
    await foto('168-despues-de-quitar-aviso');

    /* ---- D. sigue desaparecida al recargar ---- */
    console.log('  · recargar');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a abrir la ficha (recarga)');
    ok(await esperar(`!!document.querySelector('[data-tg-rechazada="${id168e}"]')`, 15000), 'salen las etiquetas que quedaban');
    ok(await ev(`!document.querySelector('[data-tg-rechazada="${id168c}"]')`), 'la quitada SIGUE desaparecida (y la vieja 73 tampoco aparece)');
    ok((await ev("document.querySelectorAll('.tg-tag-rechazada').length")) === 4, 'quedan las otras cuatro');
    await ev("window.__alertas = []; window.alert = function (m) { window.__alertas.push(String(m)); };");

    /* La de eliminación, también desde la pantalla. */
    await clic(`[data-tg-quitar-aviso="71"]`);
    ok(await esperar("document.getElementById('tg-qa-overlay').classList.contains('abierto') && /Barrio Eliminar 168/.test(document.getElementById('tg-qa-texto').textContent)", 5000), 'la de «Eliminación rechazada»: abre su caja con su nombre');
    await clic('#tg-qa-confirmar');
    ok(await esperar(`!document.querySelector('[data-tg-rechazada="${id168e}"]')`, 10000), 'y también desaparece');
    ok((await descartadas()).map((x) => Number(x.solicitud_id)).join() === '70,71' && (await descartadas())[1].tipo === 'eliminar', 'la tabla tiene la 70 y la 71 (de tipo eliminar)', await descartadas());

    /* ---- E. el servidor ---- */
    console.log('  · el servidor');
    const ruta = (id) => `/api/territorial/territorios/catalogo/solicitudes/${id}/descartar`;
    const r60 = await pedirJson(base, 'POST', ruta(60), 2, {});
    ok(r60.status === 200 && r60.json.ok === true && r60.json.tipo === 'eliminar_duplicado' && Number(r60.json.territorio_id) === idComunaCentro, 'descartar la de DUPLICADO (60) por la ruta: 200', r60);
    const r60b = await pedirJson(base, 'POST', ruta(60), 2, {});
    ok(r60b.status === 200 && r60b.json.ok === true && r60b.json.yaDescartada === true, 'repetir el descarte NO falla: 200, «yaDescartada»', r60b);
    ok((await descartadas()).filter((x) => Number(x.solicitud_id) === 60).length === 1, 'y no se duplica la fila (solicitud_id es único)');
    ok((await pool.query("SELECT COUNT(*) n FROM auditoria WHERE accion = 'quitar_aviso_rechazo'"))[0][0].n === 3, 'la auditoría tiene 3 apuntes (70, 71 y 60); el repetido NO escribe otro');
    const antesNo = (await descartadas()).length;
    const rPend = await pedirJson(base, 'POST', ruta(72), 2, {});
    ok(rPend.status === 409 && rPend.json.codigo === 'no_rechazada' && /no figura como rechazada en Territorios/.test(rPend.json.error), 'una PENDIENTE (72): 409 con mensaje claro', rPend);
    const rApr = await pedirJson(base, 'POST', ruta(54), 2, {});
    ok(rApr.status === 409 && rApr.json.codigo === 'no_rechazada', 'una APROBADA (54): 409', rApr);
    const rNo = await pedirJson(base, 'POST', ruta(987654), 2, {});
    ok(rNo.status === 409 && rNo.json.codigo === 'no_rechazada', 'una que no existe: 409', rNo);
    const rMal = await pedirJson(base, 'POST', ruta('abc'), 2, {});
    ok(rMal.status === 400, 'un identificador que no es número: 400', rMal);
    ok((await descartadas()).length === antesNo, 'ninguna de las cuatro guardó nada');
    for (const [quien, id] of [['coordinador', coord && coord.id], ['líder', lid && lid.id]]) {
      const x = await pedirJson(base, 'POST', ruta(62), id, {});
      ok(x.status === 403, `al ${quien} el servidor le niega quitar el aviso (403)`, x);
    }
    const rAdmin = await pedirJson(base, 'POST', ruta(62), 1, {});
    ok(rAdmin.status === 200 && rAdmin.json.ok === true, 'el administrador SÍ puede (200)', rAdmin);
    ok(!JSON.stringify([r60, rPend, rApr, rNo, rAdmin]).includes(LLAVE_FALSA), 'ninguna respuesta lleva la llave de Territorios');
    await pool.query('DELETE FROM territorios_solicitudes_descartadas WHERE solicitud_id IN (60, 62)');   // se devuelven a la tabla de la prueba: 62 se necesita en la captura de 1366
    await pool.query("DELETE FROM auditoria WHERE accion = 'quitar_aviso_rechazo' AND entidad_id IN (?, ?)", [idComunaCentro, idCorregSur]);

    /* Territorios caído: no puede confirmar, no se quita nada. */
    falso.visto.fallarSolicitudes = true;
    const rCaido = await pedirJson(base, 'POST', ruta(62), 2, {});
    falso.visto.fallarSolicitudes = false;
    ok(rCaido.status === 502 && /Territorios no pudo confirmar que la solicitud esté rechazada/.test(rCaido.json.error) && (await descartadas()).filter((x) => Number(x.solicitud_id) === 62).length === 0, 'con Territorios caído: 502 con su texto, y no se quita nada (no se confía en el navegador)', rCaido);

    /* ---- F. una solicitud NUEVA sobre el mismo territorio vuelve a mostrar la etiqueta ---- */
    console.log('  · una solicitud nueva sobre el mismo territorio');
    rechaz(74, 'cambio_nombre', id168c, 'Barrio Corregido 168', { nombre_nuevo: 'Barrio Otra Vez', creada_en: haceDias(1), resuelta_en: new Date().toISOString(), motivo_rechazo: 'De nuevo' });
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se reabre la ficha');
    await ev("window.__alertas = []; window.alert = function (m) { window.__alertas.push(String(m)); }; window.__confirms = []; window.confirm = function (m) { window.__confirms.push(String(m)); return true; };");
    ok(await esperar(`!!document.querySelector('[data-tg-rechazada="${id168c}"]')`, 15000), 'la etiqueta de «Barrio Corregido 168» VUELVE: la solicitud nueva tiene otro id');
    const fN = await ev(fila(id168c));
    ok(fN && fN.boton === '74' && /Barrio Otra Vez/.test(fN.titulo), 'con su botón (de la 74) y el nombre que se pidió esta vez', fN);
    ok(await ev(`!document.querySelector('[data-tg-rechazada="${id168e}"]')`), 'mientras la de «Barrio Eliminar 168» (71) sigue quitada');
    await clic('[data-tg-quitar-aviso="74"]');
    await esperar("document.getElementById('tg-qa-overlay').classList.contains('abierto')", 5000);
    await clic('#tg-qa-confirmar');
    ok(await esperar(`!document.querySelector('[data-tg-rechazada="${id168c}"]')`, 10000), 'se quita la nueva y la etiqueta se va');
    ok((await descartadas()).map((x) => Number(x.solicitud_id)).join() === '70,71,74', 'la tabla guarda las tres: 70, 71 y 74 (cada solicitud por su id)', await descartadas());

    /* ---- G. si Territorios cambia la solicitud mientras la caja está abierta ---- */
    console.log('  · la solicitud cambió en Territorios');
    ok(await esperar(`!!document.querySelector('[data-tg-rechazada="${id168x}"]')`, 5000), 'sale la etiqueta de «Barrio Cambia 168» (75)');
    await clic('[data-tg-quitar-aviso="75"]');
    ok(await esperar("document.getElementById('tg-qa-overlay').classList.contains('abierto')", 5000), 'abre la caja');
    falso.visto.solicitudes.find((x) => x.id === 75).estado = 'pendiente';   // alguien la volvió a pedir / Territorios la reabrió
    await clic('#tg-qa-confirmar');
    ok(await esperar("document.getElementById('tg-qa-error').classList.contains('visible')", 10000), 'el error sale EN LA MISMA CAJA');
    ok(/no figura como rechazada en Territorios/.test((await texto('#tg-qa-error')) || ''), 'con el motivo dicho en español', await texto('#tg-qa-error'));
    ok(await ev("document.getElementById('tg-qa-overlay').classList.contains('abierto')") && !(await ev("document.getElementById('tg-qa-confirmar').disabled")), 'la caja sigue abierta y el botón se puede volver a pulsar');
    ok((await ev("window.__alertas.length")) === 0, 'sin alert');
    await foto('168-error-409-en-la-caja');
    await clic('#tg-qa-cancelar');
    ok(await esperar(`!document.querySelector('[data-tg-rechazada="${id168x}"]') && !!document.querySelector('[data-tg-pendiente="${id168x}"]')`, 10000), 'la fila se pone al día sola: ya no es «rechazada» sino «pendiente», sin botón');
    ok((await descartadas()).filter((x) => Number(x.solicitud_id) === 75).length === 0, 'y no se guardó nada');

    /* ---- H. el aviso amarillo de eliminados lo decide LA VISTA ---- */
    console.log('  · aviso amarillo: la vista manda y baja sin reiniciar');
    const fusionadosCfg = require('../config/territoriosFusionados');
    await pool.query('ALTER TABLE territorios_local ADD COLUMN fusionado_en INT NULL');
    const vista5 = `CREATE VIEW territorios AS
      SELECT t.id, CAST(t.tipo AS CHAR) AS tipo, t.nombre, t.padre_id, t.created_at
        FROM territorios_local t
       WHERE t.id IN (SELECT id FROM territorios_local)`;
    const vista6 = vista5.replace('t.created_at\n', 't.created_at, t.fusionado_en\n');
    ok(vista6 !== vista5, '(la vista de prueba trae la sexta columna)');
    await pool.query('DROP VIEW territorios'); await pool.query(vista6);
    await pool.query('UPDATE territorios_local SET fusionado_en = id WHERE id = ?', [idEliminado]);      // Territorios lo eliminó: apunta a SÍ MISMO
    modoTerritorios.olvidarCache(); fusionadosCfg.olvidarCache(); lib163.olvidar();
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se abre la ficha con la vista nueva y un territorio eliminado en uso');
    ok(await esperar("document.getElementById('tg-eliminados').style.display === 'block'", 15000) && /3 registros usan territorios eliminados\./.test((await texto('#tg-eliminados-texto')) || ''), 'sale el aviso amarillo: 3 registros', await texto('#tg-eliminados-texto'));
    /* «Reactivan» el territorio en Territorios: la vista lo suelta. NO se reinicia nada, NO se olvida lo que contestó /eliminaciones (lo sigue listando). */
    await pool.query('UPDATE territorios_local SET fusionado_en = NULL WHERE id = ?', [idEliminado]);
    ok(falso.visto.eliminaciones.some((x) => x.id === idEliminado), '(Territorios sigue listando ese id en /eliminaciones)');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a abrir la ficha');
    await espera(1200);
    ok((await ev("document.getElementById('tg-eliminados').style.display")) !== 'block' && (await ev("window.dcTerritorios.estado().eliminadosEnUso")) === 0, 'el aviso BAJA A 0 al abrir la ficha, sin reiniciar el servidor', await ev("window.dcTerritorios.estado().eliminadosEnUso"));
    ok((await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/eliminados-en-uso', 2)).json.total === 0, 'y el servidor también dice 0');
    await foto('168-aviso-amarillo-en-cero');
    await pool.query('UPDATE territorios_local SET fusionado_en = id WHERE id = ?', [idEliminado]);
    ok((await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/eliminados-en-uso', 2)).json.total === 3, 'si lo vuelven a eliminar, el aviso vuelve (3)');
    /* Se deja la vista como estaba para las secciones que siguen. */
    await pool.query('UPDATE territorios_local SET fusionado_en = NULL WHERE id = ?', [idEliminado]);
    await pool.query('DROP VIEW territorios'); await pool.query(vista5);
    await pool.query('ALTER TABLE territorios_local DROP COLUMN fusionado_en');
    modoTerritorios.olvidarCache(); fusionadosCfg.olvidarCache(); lib163.olvidar();

    /* ---- 1366×768 ---- */
    console.log('  · 1366×768');
    await recoger('K7');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se reabre la ficha');
    ok(await esperar(`!!document.querySelector('[data-tg-rechazada="${idCorregSur}"]')`, 15000), 'sale una etiqueta con «Quitar aviso» (la 62, que se devolvió a la prueba)');
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await espera(350);
    await ev(`document.querySelector('[data-tg-quitar-aviso="62"]').scrollIntoView({ block: 'center' })`);
    await espera(250);
    ok(await ev(`(() => { const b = document.querySelector('[data-tg-quitar-aviso="62"]'); const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth; })()`), '1366×768: la etiqueta de rechazo y su «Quitar aviso» están a la vista');
    const cortados168 = await ev(`[...document.querySelectorAll('#tg-tbody [data-tg-corregir], #tg-tbody [data-tg-eliminar-cat], #tg-tbody [data-tg-quitar-aviso]')].filter((b) => { const r = b.getBoundingClientRect(); const c = b.closest('.tabla-contenedor').getBoundingClientRect(); return r.right > c.right + 1 || r.left < c.left - 1; }).length`);
    ok(cortados168 === 0, '1366×768: «Quitar aviso», «Corregir nombre» y «Eliminar» no se salen de la tabla', cortados168);
    ok((await ev("document.documentElement.scrollWidth <= window.innerWidth + 1")), '1366×768: sin desbordar hacia el lado');
    await foto('168-etiquetas-1366x768');
    await clic(`[data-tg-quitar-aviso="62"]`);
    ok(await esperar("document.getElementById('tg-qa-overlay').classList.contains('abierto')", 5000), '1366×768: abre la caja');
    await espera(200);
    ok(await enVista('tg-qa-texto') && await enVista('tg-qa-confirmar') && await enVista('tg-qa-cancelar'), '1366×768: el texto y los dos botones están a la vista a la vez');
    await foto('168-caja-quitar-aviso-1366x768');
    await clic('#tg-qa-cancelar');
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await espera(250);
    await recoger('K7-1366');
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a la ficha para las secciones que siguen (K7)');

    /* ============================= ORDEN 170: IMPORTAR «DEJANDO EL MUNICIPIO IGUAL A MI HOJA» Y NOMBRES EN NOMBRE PROPIO */
    console.log('\n[K8. Orden 170: importar reorganizando y nombre propio]');
    const NOMBRES_CERO = falso.visto.cuerpos.length;
    const fila8 = (Nombre, Pertenece = 'Comuna Norte') => ({ Departamento: 'Departamento de ejemplo', Municipio: 'Ciudad de ejemplo', 'Área': 'Urbano', Tipo: 'Barrio', Nombre, Pertenece });
    const idMuevoA = await mkBarrio('Barrio Muevo 170 A');
    const idMuevoB = await mkBarrio('Barrio Muevo 170 B');
    const idMuevoC = await mkBarrio('Barrio Muevo 170 C');
    const idSobraLibre = await mkBarrio('Barrio Sobra Libre 170');
    const idSobraLibreB = await mkBarrio('Barrio Sobra Libre B 170');
    const idSobraUso = await mkBarrio('Barrio Sobra En Uso 170');
    const idSobraAbierta = await mkBarrio('Barrio Sobra Abierta 170');
    {
      const cx8 = await pool.getConnection();
      await cx8.query('SET FOREIGN_KEY_CHECKS = 0');
      await cx8.query("SET SESSION sql_mode = ''");
      await cx8.query('INSERT INTO tareas (titulo, creada_por, asignada_a, territorio_id) VALUES ("Tarea 170 a", 1, 1, ?), ("Tarea 170 b", 1, 1, ?)', [idSobraUso, idSobraUso]);
      cx8.release();
    }
    const sobra8 = (id, nombre, extra) => ({ id, tipo: 'barrio', nombre, municipio: 'Ciudad de ejemplo', padre: { id: idComunaCentro, nombre: 'Comuna Centro' }, oficial: true, datos_propios: false,
      hijos_activos: 0, solicitud_abierta: null, parecido_con: [], ...extra });
    falso.visto.sobran = [
      sobra8(idSobraLibre, 'Barrio Sobra Libre 170', { parecido_con: [{ fila: 12, nombre: 'Barrio Nuevo 170 12' }] }),
      sobra8(idSobraLibreB, 'BARRIO SOBRA LIBRE B 170', { oficial: false }),
      sobra8(idSobraUso, 'Barrio Sobra En Uso 170'),
      sobra8(idSobraAbierta, 'Barrio Sobra Abierta 170', { solicitud_abierta: { id: 91, tipo: 'cambio_nombre', es_de_esta_campana: true } })
    ];
    const filas8 = [];
    for (let i = 1; i <= 24; i++) filas8.push(fila8('BARRIO NUEVO 170 ' + String(i).padStart(2, '0')));   // en mayúscula: tienen que viajar en nombre propio
    filas8.push(fila8('EL PESCADO 170', 'COMUNA NORTE'));
    filas8.push(fila8('Barrio Muevo 170 A'), fila8('Barrio MUEVO 170 B'), fila8('barrio muevo 170 c'));
    filas8.push(fila8('Barrio SINCAMBIO 170'), fila8('Barrio PENDIENTE 170'), fila8('Barrio REPETIDA 170'));
    filas8.push(fila8('Barrio ABIERTA 170'), fila8('Barrio CONTRA 170'), fila8('Barrio PADREMAL 170'), fila8('Barrio CICLO 170'));
    const libro8 = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro8, XLSX.utils.json_to_sheet(filas8), 'Territorios');
    const ruta8 = path.join(SALIDA, 'territorios-prueba-170.xlsx');
    fs.writeFileSync(ruta8, XLSX.write(libro8, { type: 'buffer', bookType: 'xlsx' }));

    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'la ficha abre (superadministrador, con llave)');
    await ev("window.__alertas = []; window.alert = function (m) { window.__alertas.push(String(m)); }; window.__confirms = []; window.confirm = function (m) { window.__confirms.push(String(m)); return true; };");

    /* ---- A. la casilla ---- */
    console.log('  · la casilla');
    ok(await visible('tg-fila-reorganizar'), 'la casilla se ve (modo Catálogo con llave, quien tiene mando)');
    ok((await texto('#tg-fila-reorganizar label')) === 'Dejar el municipio igual a mi hoja (mover lo que esté en otro lugar)', 'con su texto, palabra por palabra', await texto('#tg-fila-reorganizar label'));
    ok((await ev("document.getElementById('tg-reorganizar').checked")) === false, 'y DESMARCADA por omisión');
    {
      const m = await medirBotones();
      const tres = [m['tg-cat-agregar'], m['tg-exportar'], m['tg-label-importar']];
      ok(tres.every((b) => b && b.vis && Math.abs(b.y - tres[0].y) <= 1 && b.h === 38), 'los tres botones de arriba siguen en una línea y de 38 px (la casilla va debajo y no los mueve)', tres.map((b) => [b.x, b.y, b.h]));
      const bar = await ev(`(() => { const b = document.getElementById('tg-barra').getBoundingClientRect(), c = document.getElementById('tg-fila-reorganizar').getBoundingClientRect(); return { barraAbajo: b.bottom, casillaArriba: c.top }; })()`);
      ok(bar.casillaArriba >= bar.barraAbajo - 1, 'la casilla queda DEBAJO de la barra de botones', bar);
    }

    /* ---- B. SIN la casilla: igual que hoy ---- */
    console.log('  · sin la casilla, la importación es la de siempre');
    const imp0 = falso.visto.importaciones.length;
    ok(await elegirArchivo('#tg-importar', ruta8), 'se le entrega el archivo');
    ok(await esperar(`(document.getElementById('tg-resultado').textContent || '').includes('Esto es lo que pasaría')`, 20000), 'enseña lo que pasaría');
    const sin = falso.visto.importaciones.slice(imp0);
    ok(sin.length === 1 && sin[0].simula === true && !sin[0].modo && !/modo=/.test(sin[0].url), 'a Territorios le llegó SIN modo (ni «modo=» en la dirección)', sin.map((x) => x.url));
    ok(await ev(`!document.querySelector('#tg-resultado .tg-r-cifras') && !document.querySelector('#tg-resultado .tg-r-grupo')`), 'y el resultado es el de siempre: sin cifras ni grupos nuevos');
    ok(await ev(`!!document.getElementById('tg-confirmar-envio') && !document.getElementById('tg-confirmar-reorganizar')`), 'con su «Enviar a Territorios» de siempre');
    await clic('#tg-cancelar-envio');

    /* ---- C. CON la casilla: se simula ---- */
    console.log('  · con la casilla, se simula y se enseña TODO');
    await clic('#tg-reorganizar');
    ok(await ev("document.getElementById('tg-reorganizar').checked"), 'se marca la casilla');
    const simsAntes = falso.visto.simulaciones, enviosAntes8 = falso.visto.envios, imp1 = falso.visto.importaciones.length;
    ok(await elegirArchivo('#tg-importar', ruta8), 'se le entrega el mismo archivo');
    ok(await esperar(`!!document.getElementById('tg-r-g-crear')`, 20000), 'sale el detalle agrupado');
    const llegada = falso.visto.importaciones.slice(imp1);
    ok(llegada.length === 1 && llegada[0].modo === 'reorganizar' && llegada[0].simula === true && /modo=reorganizar/.test(llegada[0].url) && /simular=1/.test(llegada[0].url), 'a Territorios le llegó `modo=reorganizar` y `simular=1`', llegada.map((x) => x.url));
    ok(falso.visto.simulaciones === simsAntes + 1 && falso.visto.envios === enviosAntes8, 'una simulación y NINGÚN envío todavía');
    ok(llegada[0].filas.length === 35, 'viajaron las 35 filas de la hoja', llegada[0].filas.length);
    const cifra = (c) => ev(`(() => { const e = document.querySelector('[data-tg-cifra="${c}"] b'); return e ? Number(e.textContent) : null; })()`);
    const cifras8 = { leidas: await cifra('leidas'), crear: await cifra('crear'), mover: await cifra('mover'), sin_cambio: await cifra('sin_cambio'), pendientes: await cifra('pendientes'), repetidas: await cifra('repetidas'), errores: await cifra('errores'), sobran: await cifra('sobran') };
    ok(JSON.stringify(cifras8) === JSON.stringify({ leidas: 35, crear: 25, mover: 3, sin_cambio: 1, pendientes: 1, repetidas: 1, errores: 4, sobran: 4 }), 'el resumen en cifras: 35 leídas, 25 se crean, 3 se mueven, 1 sin cambio, 1 pendiente, 1 repetida, 4 errores, 4 sobran', cifras8);
    const n8 = (clave) => ev(`document.querySelectorAll('#tg-r-g-${clave} .tg-r-lista > li').length`);
    ok((await n8('crear')) === 25, 'el detalle de «Se crean» trae las 25 filas, NO solo 20', await n8('crear'));
    ok((await n8('mover')) === 3 && (await n8('pendiente')) === 1 && (await n8('error')) === 4 && (await n8('repetida')) === 1 && (await n8('sin_cambio')) === 1 && (await n8('sobran')) === 4,
      'y cada grupo trae todas las suyas: 3 mueven, 1 pendiente, 4 errores, 1 repetida, 1 sin cambio, 4 sobran');
    const abiertos = await ev(`({ crear: document.getElementById('tg-r-g-crear').open, mover: document.getElementById('tg-r-g-mover').open, error: document.getElementById('tg-r-g-error').open, sobran: document.getElementById('tg-r-g-sobran').open,
      sin_cambio: document.getElementById('tg-r-g-sin_cambio').open, repetida: document.getElementById('tg-r-g-repetida').open })`);
    ok(abiertos.crear && abiertos.mover && abiertos.error && abiertos.sobran && !abiertos.sin_cambio && !abiertos.repetida, '«Sin cambio» (y las repetidas) vienen PLEGADOS; lo demás, abierto', abiertos);
    const titulos = await ev(`[...document.querySelectorAll('#tg-resultado .tg-r-g-titulo')].map((e) => e.textContent.trim())`);
    ok(titulos.join('|') === 'Se crean|Se mueven (de → a)|Pendientes de revisión|Errores|Repetidas en la hoja|Sin cambio|Sobran: están en el catálogo y no en su hoja', 'los grupos, en orden y con sus nombres', titulos);
    const mueve = await ev(`[...document.querySelectorAll('#tg-r-g-mover li')].map((e) => e.textContent.replace(/\\s+/g, ' ').trim())`);
    ok(mueve.length === 3 && mueve.every((t) => /de «Comuna Centro» → a «Comuna Norte»/.test(t)) && /Fila 27: Barrio «Barrio Muevo 170 A»/.test(mueve[0]), 'cada movimiento dice DE dónde A dónde («Comuna Centro» → «Comuna Norte») y su fila del Excel', mueve);
    const errs = await ev(`[...document.querySelectorAll('#tg-r-g-error li')].map((e) => e.textContent.replace(/\\s+/g, ' ').trim())`);
    ok(errs.some((t) => t.includes('Tiene la solicitud #90 abierta en Territorios; cuando se resuelva, suba la hoja otra vez.')), 'solicitud_abierta: «Tiene la solicitud #90 abierta en Territorios; cuando se resuelva, suba la hoja otra vez.»', errs);
    ok(errs.some((t) => /dos cosas distintas/.test(t)) && errs.some((t) => /un barrio va en una comuna o en el municipio/.test(t)) && errs.some((t) => /dentro de sí mismo/.test(t)), 'fila_contradictoria, padre_invalido y ciclo, TRADUCIDOS (ni un código crudo)', errs);
    ok(errs.every((t) => !/solicitud_abierta|fila_contradictoria|padre_invalido|\bciclo\b/.test(t.replace(/^.*?:\s/, ''))), 'ningún código crudo en el texto de los errores');
    const crear0 = await ev(`document.querySelector('#tg-r-g-crear li').textContent.replace(/\\s+/g, ' ').trim()`);
    ok(/^Fila 2: Barrio «Barrio Nuevo 170 01» — en «Comuna Norte»/.test(crear0), 'las filas que se crean salen con su fila y su «Pertenece», en nombre propio', crear0);

    /* ---- D. los que sobran ---- */
    console.log('  · los que sobran');
    const sob = await ev(`[...document.querySelectorAll('#tg-r-g-sobran .tg-r-sobra')].map((li) => { const c = li.querySelector('[data-tg-sobra-pedir]'); return { id: Number(li.getAttribute('data-tg-sobra')), texto: li.textContent.replace(/\\s+/g, ' ').trim(), hayCasilla: !!c, deshabilitada: c ? c.disabled : null, marcada: c ? c.checked : null }; })`);
    const sLibre = sob.find((x) => x.id === idSobraLibre), sLibreB = sob.find((x) => x.id === idSobraLibreB), sUso = sob.find((x) => x.id === idSobraUso), sAb = sob.find((x) => x.id === idSobraAbierta);
    ok(sob.length === 4 && sob.every((x) => x.hayCasilla && x.marcada === false), 'los cuatro llevan «Pedir eliminarlo» y NINGUNO viene marcado', sob);
    ok(sLibre && sLibre.deshabilitada === false && sLibreB && sLibreB.deshabilitada === false, 'los dos libres (sin uso ni solicitud) se pueden marcar', [sLibre, sLibreB]);
    ok(sUso && sUso.deshabilitada === true && /La usa esta campaña: 2 registros/.test(sUso.texto) && /pásenlos a otro territorio antes/.test(sUso.texto), 'el que esta campaña USA (2 tareas) no se puede marcar y dice por qué', sUso);
    ok(sAb && sAb.deshabilitada === true && /Solicitud #91 abierta/.test(sAb.texto) && /Ya tiene la solicitud #91 abierta en Territorios/.test(sAb.texto), 'el que ya tiene solicitud ABIERTA tampoco, y dice cuál', sAb);
    ok(sLibre && /barrio/.test(sLibre.texto) && /«Barrio Sobra Libre 170»/.test(sLibre.texto) && /en «Comuna Centro»/.test(sLibre.texto) && /Oficial/.test(sLibre.texto) && /Esta campaña no la usa/.test(sLibre.texto), 'cada uno dice su tipo, su nombre, su padre, si es oficial y si la campaña lo usa', sLibre);
    ok(sLibreB && /No oficial/.test(sLibreB.texto) && /«Barrio Sobra Libre B 170»/.test(sLibreB.texto), 'lo «no oficial» también se dice, y el nombre sale en nombre propio (llegó en mayúscula)', sLibreB);
    ok(sLibre && /Se parece a «Barrio Nuevo 170 12» \(fila 12\)/.test(sLibre.texto), 'si se parece a una fila de la hoja, lo dice (por si es solo un nombre mal escrito)', sLibre);
    ok(await ev(`!!document.querySelector('#tg-resultado .tg-res-acciones #tg-confirmar-reorganizar')`) && !(await ev("document.getElementById('tg-confirmar-reorganizar').disabled")), 'y ofrece «Enviar a Territorios» (hay qué crear y mover)');
    for (const [ancho, alto] of [[1600, 900], [1366, 768]]) {
      await cmd('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false });
      await espera(350);
      await ev(`document.getElementById('tg-resultado').scrollIntoView({ block: 'start' })`);
      await espera(200);
      ok(await ev(`document.documentElement.scrollWidth <= window.innerWidth + 1`), `${ancho}×${alto}: sin desbordar hacia el lado`);
      await foto(`170-reorganizar-simulacion-${ancho}x${alto}`);
      await ev(`document.getElementById('tg-r-g-sobran').scrollIntoView({ block: 'start' })`);
      await espera(200);
      ok(await ev(`(() => { const s = document.querySelector('#tg-r-g-sobran summary').getBoundingClientRect(), c = document.querySelector('[data-tg-sobra-pedir]').getBoundingClientRect();
        return s.top >= 0 && s.bottom <= window.innerHeight && c.top >= 0 && c.bottom <= window.innerHeight; })()`), `${ancho}×${alto}: el título de «Sobran» y la primera casilla «Pedir eliminarlo» están a la vista`);
      const letra = await ev(`(() => { const c = getComputedStyle(document.querySelector('[data-tg-sobra-pedir]').closest('label')); return { fs: parseFloat(c.fontSize), fw: c.fontWeight, col: c.color }; })()`);
      ok(letra.fs < 14 && letra.fw === '600' && letra.col === 'rgb(138, 28, 21)', `${ancho}×${alto}: «Pedir eliminarlo» tiene la letra y el color propios (rojo, ${letra.fs} px; no el azul de 15 px de los rótulos de la ficha)`, letra);
      await foto(`170-reorganizar-sobran-${ancho}x${alto}`);
    }
    await cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await espera(250);

    /* ---- E. enviar SIN marcar nada: no se pide eliminar nada ---- */
    console.log('  · enviar: nada se pide sin marcar');
    const delAntes = falso.visto.deletes.length, patchAntes = falso.visto.patchesPadre.length, imp2 = falso.visto.importaciones.length;
    await ev(`document.querySelector('[data-tg-sobra-pedir="${idSobraLibre}"]').click()`);
    ok(await ev(`document.querySelector('[data-tg-sobra-pedir="${idSobraLibre}"]').checked`), 'se marca SOLO «Barrio Sobra Libre 170»');
    ok(await ev(`document.querySelectorAll('[data-tg-sobra-pedir]:checked').length`) === 1, 'y es la única marcada');
    await clic('#tg-confirmar-reorganizar');
    ok(await esperar(`!!document.getElementById('tg-r-frase')`, 25000), 'al confirmar, sale el resultado');
    const envio8 = falso.visto.importaciones.slice(imp2);
    ok(envio8.length === 1 && envio8[0].modo === 'reorganizar' && envio8[0].simula === false && !/simular/.test(envio8[0].url), 'a Territorios le llegó el envío de verdad (`modo=reorganizar`, sin `simular`)', envio8.map((x) => x.url));
    ok(falso.visto.envios === enviosAntes8 + 1, 'un solo envío');
    const frase = (await texto('#tg-r-frase')) || '';
    ok(frase.startsWith('Los cambios quedaron en Territorios: 25 creados, 3 movimientos esperando aprobación (lote #31).'), 'el mensaje: «Los cambios quedaron en Territorios: 25 creados, 3 movimientos esperando aprobación (lote #31).»', frase);
    ok(/1 alta quedó pendiente de revisión/.test(frase) && /4 filas con error no se enviaron/.test(frase) && /Eliminaciones pedidas: 1\./.test(frase), 'y lo demás que pasó: la alta pendiente, los 4 errores que no se enviaron y 1 eliminación pedida', frase);
    const nuevos = falso.visto.deletes.slice(delAntes);
    ok(nuevos.length === 1 && nuevos[0].id === idSobraLibre && nuevos[0].cuerpo.motivo_eliminar === 'no_existe' && !('duplicado_de' in nuevos[0].cuerpo) && nuevos[0].simula === false,
      'se pidió eliminar EXACTAMENTE el marcado, con motivo «no_existe» y sin duplicado (el mismo DELETE de la 165)', nuevos);
    ok(!falso.visto.deletes.some((x) => [idSobraLibreB, idSobraUso, idSobraAbierta].includes(x.id)), 'y ninguno de los tres que NO se marcaron');
    ok(falso.visto.patchesPadre.length === patchAntes, 'Electoral no mandó ningún PATCH de padre: los movimientos los pide Territorios al importar');
    ok(await ev(`!document.querySelector('[data-tg-sobra-pedir]')`) && /Pedida: queda pendiente de revisión/.test((await texto(`[data-tg-sobra="${idSobraLibre}"]`)) || ''), 'tras enviar, el sobrante dice «Pedida…» y ya no ofrece casillas', await texto(`[data-tg-sobra="${idSobraLibre}"]`));
    const filasEnviadas = envio8[0].filas;
    ok(filasEnviadas[0].Nombre === 'Barrio Nuevo 170 01' && filasEnviadas[24].Nombre === 'El Pescado 170' && filasEnviadas[24].Pertenece === 'Comuna Norte',
      'lo que viajó a Territorios va en NOMBRE PROPIO («BARRIO NUEVO 170 01» → «Barrio Nuevo 170 01», «EL PESCADO 170» → «El Pescado 170», «COMUNA NORTE» → «Comuna Norte»)', [filasEnviadas[0], filasEnviadas[24]]);
    ok(filasEnviadas[27].Nombre === 'Barrio Sincambio 170' || filasEnviadas.some((f) => f.Nombre === 'Barrio Muevo 170 B') && filasEnviadas.some((f) => f.Nombre === 'Barrio Muevo 170 C'), '«Barrio MUEVO 170 B» y «barrio muevo 170 c» también salieron en nombre propio', filasEnviadas.slice(25, 28).map((f) => f.Nombre));
    ok(falso.visto.usuarios.filter(Boolean).slice(-1)[0] === 'super@ejemplo.co', 'y con el correo de quien sube');
    ok((await ev('window.__alertas.length')) === 0 && (await ev('window.__confirms.length')) === 0, 'sin un alert ni un confirm del navegador');
    await ev(`document.getElementById('tg-resultado').scrollIntoView({ block: 'start' })`);
    await espera(200);
    await foto('170-reorganizar-enviado');

    /* ---- F. las etiquetas de la tabla ---- */
    console.log('  · las etiquetas «Movimiento pendiente»');
    ok(await esperar(`!!document.querySelector('[data-tg-pendiente="${idMuevoA}"]')`, 15000), 'la tabla se repinta sola con las etiquetas, sin recargar');
    const etiq = await ev(`(() => { const r = {}; for (const id of [${idMuevoA}, ${idMuevoB}, ${idMuevoC}, ${idSobraLibre}]) { const e = document.querySelector('[data-tg-pendiente="' + id + '"]'); r[id] = e ? { texto: e.textContent.trim(), titulo: e.title, botones: !!e.closest('tr').querySelector('[data-tg-corregir], [data-tg-eliminar-cat]') } : null; } return r; })()`);
    ok([idMuevoA, idMuevoB, idMuevoC].every((id) => etiq[id] && etiq[id].texto === 'Movimiento pendiente'), 'los tres movidos dicen «Movimiento pendiente»', etiq);
    ok(etiq[idMuevoA] && /pasar «Barrio Muevo 170 A» de «Comuna Centro» a «Comuna Norte» \(lote #31\)/.test(etiq[idMuevoA].titulo), 'y al pasar el mouse, de dónde a dónde y de qué lote', etiq[idMuevoA] && etiq[idMuevoA].titulo);
    ok(etiq[idSobraLibre] && etiq[idSobraLibre].texto === 'Eliminación pendiente', 'el que se pidió eliminar dice «Eliminación pendiente»', etiq[idSobraLibre]);
    ok([idMuevoA, idMuevoB, idMuevoC].every((id) => etiq[id] && etiq[id].botones === false), 'mientras está pendiente no se ofrecen ni «Corregir nombre» ni «Eliminar» (sería un 409)');
    ok(falso.visto.solicitudes.filter((x) => x.tipo === 'mover' && x.estado === 'pendiente').length === 3, 'Territorios tiene 3 solicitudes de mover');
    ok(await ev(`!document.querySelector('[data-tg-quitar-aviso]') || [...document.querySelectorAll('[data-tg-quitar-aviso]')].every((b) => !b.closest('tr').querySelector('[data-tg-pendiente]'))`), 'y las pendientes no llevan «Quitar aviso»');

    /* repetir la hoja no duplica */
    ok(await elegirArchivo('#tg-importar', ruta8), 'se vuelve a subir la MISMA hoja');
    ok(await esperar(`!!document.getElementById('tg-confirmar-reorganizar')`, 20000), 'se simula otra vez');
    const solsAntes = falso.visto.solicitudes.filter((x) => x.tipo === 'mover').length;
    await clic('#tg-confirmar-reorganizar');
    ok(await esperar(`!!document.getElementById('tg-r-frase')`, 25000), 'y se envía otra vez');
    ok(falso.visto.solicitudes.filter((x) => x.tipo === 'mover').length === solsAntes, 'repetir la hoja NO duplica las solicitudes de mover');
    ok((await ev(`document.querySelectorAll('#tg-r-g-mover li').length`)) === 3 && /ya estaba pedido: no se duplica/.test((await texto('#tg-r-g-mover')) || ''), 'y el detalle lo dice: «ya estaba pedido: no se duplica»', await texto('#tg-r-g-mover'));
    await clic('#tg-reorganizar');
    ok((await ev("document.getElementById('tg-reorganizar').checked")) === false, '(se desmarca la casilla)');

    /* ---- G. «Movimiento rechazado» y «Quitar aviso» ---- */
    console.log('  · «Movimiento rechazado» y «Quitar aviso»');
    const idRechazado = await mkBarrio('Barrio Rechazado 170');
    falso.visto.solicitudes.push({ ...solicitudBase, id: 95, tipo: 'mover', estado: 'rechazada', territorio_id: idRechazado, nombre_actual: 'Barrio Rechazado 170', nombre_nuevo: null, nombre_final: null, duplicado_de: null,
      padre_actual: { id: idComunaCentro, nombre: 'Comuna Centro' }, padre_nuevo: { id: idComunaNorte, nombre: 'Comuna Norte' }, depende_de: null, lote: 29, usuario: 'otro@ejemplo.co',
      creada_en: haceDias(2), resuelta_en: haceDias(1), motivo_rechazo: 'ciclo' });
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a abrir la ficha');
    await ev("window.__alertas = []; window.alert = function (m) { window.__alertas.push(String(m)); };");
    ok(await esperar(`!!document.querySelector('[data-tg-rechazada="${idRechazado}"]')`, 15000), 'sale la etiqueta del movimiento rechazado');
    const rech8 = await ev(`(() => { const e = document.querySelector('[data-tg-rechazada="${idRechazado}"]'); const b = e.closest('tr').querySelector('[data-tg-quitar-aviso]'); return { texto: e.textContent.trim(), titulo: e.title, boton: b ? b.getAttribute('data-tg-quitar-aviso') : null }; })()`);
    ok(rech8.texto === 'Movimiento rechazado' && rech8.boton === '95' && /Territorios no aprobó pasar «Barrio Rechazado 170» de «Comuna Centro» a «Comuna Norte»/.test(rech8.titulo), '«Movimiento rechazado», con su «Quitar aviso» y, al pasar el mouse, qué no aprobó', rech8);
    await ev(`document.querySelector('[data-tg-rechazada="${idRechazado}"]').scrollIntoView({ block: 'center' })`);
    await espera(200);
    await foto('170-movimiento-rechazado');
    await clic('[data-tg-quitar-aviso="95"]');
    ok(await esperar("document.getElementById('tg-qa-overlay').classList.contains('abierto')", 5000), 'el botón abre la caja de siempre');
    await clic('#tg-qa-confirmar');
    ok(await esperar(`!document.querySelector('[data-tg-rechazada="${idRechazado}"]')`, 10000), 'y la etiqueta se va');
    const d8 = (await pool.query("SELECT solicitud_id, tipo FROM territorios_solicitudes_descartadas WHERE solicitud_id = 95"))[0];
    ok(d8.length === 1 && d8[0].tipo === 'mover', 'quedó en la tabla de avisos quitados, de tipo «mover»', d8);
    await recoger('K8-ui');

    /* ---- H. el servidor ---- */
    console.log('  · el servidor');
    const rMalo = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/importar-excel?modo=otro', 2, {});
    ok(rMalo.status === 400 && rMalo.json && rMalo.json.codigo === 'modo_invalido', 'un modo desconocido: 400 `modo_invalido`', rMalo);
    for (const [quien, id] of [['coordinador', coord && coord.id], ['líder', lid && lid.id]]) {
      ok((await postear(base, '/api/territorial/territorios/catalogo/importar-excel?modo=reorganizar', id, {})) === 403, `al ${quien} el servidor le niega importar reorganizando (403)`);
    }
    ok((await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/importar-excel?modo=reorganizar', 1, {})).status === 400, 'el administrador sí llega (400 por no traer archivo, no 403)');
    const sinLlave8 = JSON.stringify(falso.visto.importaciones.map((x) => [x.url, x.filas])) + JSON.stringify(falso.visto.deletes.slice(-2).map((x) => x.cuerpo));
    ok(!sinLlave8.includes(LLAVE_FALSA), 'ninguna dirección ni cuerpo lleva la llave');

    /* ---- I. NOMBRE PROPIO ---- */
    console.log('  · nombre propio, de punta a punta');
    /* 1. lo que se agrega a mano viaja en nombre propio */
    const antesCuerpos = falso.visto.cuerpos.length;
    const rAgr = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/agregar', 2, { tipo: 'Barrio', nombre: 'ALTO DEL ABISMO 170', pertenece: 'COMUNA NORTE', municipio: 'Ciudad de ejemplo' });
    ok(rAgr.status === 200 || rAgr.status === 202, 'agregar uno responde', rAgr);
    const cAgr = falso.visto.cuerpos[antesCuerpos];
    ok(cAgr && cAgr.Nombre === 'Alto del Abismo 170' && cAgr.Pertenece === 'Comuna Norte', 'agregar uno: «ALTO DEL ABISMO 170» / «COMUNA NORTE» viajan como «Alto del Abismo 170» / «Comuna Norte»', cAgr);
    const rAgr2 = await pedirJson(base, 'POST', '/api/territorial/territorios/catalogo/agregar', 2, { tipo: 'Barrio', nombre: '11 DE NOVIEMBRE', municipio: 'Ciudad de ejemplo' });
    ok(falso.visto.cuerpos[antesCuerpos + 1] && falso.visto.cuerpos[antesCuerpos + 1].Nombre === '11 de Noviembre', '«11 DE NOVIEMBRE» viaja como «11 de Noviembre»', falso.visto.cuerpos[antesCuerpos + 1]);

    /* 2. corregir el nombre: solo mayúsculas NO es una corrección */
    const idPesc = (await pool.query("INSERT INTO territorios_local (tipo, nombre, padre_id) VALUES ('barrio', 'EL PESCADO VIEJO', ?)", [idComunaCentro]))[0].insertId;
    const idCorr = await mkBarrio('Barrio Corrige 170');
    const pat0 = falso.visto.patches.length;
    const rSoloM = await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idPesc}/corregir-nombre`, 2, { nombre_nuevo: 'El Pescado Viejo' });
    ok(rSoloM.status === 422 && rSoloM.json.codigo === 'solo_mayusculas' && /Solo cambian las mayúsculas/.test(rSoloM.json.error) && /«El Pescado Viejo»/.test(rSoloM.json.error), '«EL PESCADO VIEJO» → «El Pescado Viejo»: 422 `solo_mayusculas`, y dice cómo ya se ve', rSoloM);
    const rSoloM2 = await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idCorr}/corregir-nombre?simular=1`, 2, { nombre_nuevo: 'BARRIO CORRIGE 170' });
    ok(rSoloM2.status === 422 && rSoloM2.json.codigo === 'solo_mayusculas', 'también simulando, y con la mayúscula cambiada al revés', rSoloM2);
    const rSoloM3 = await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idCorr}/corregir-nombre`, 2, { nombre_nuevo: '  barrio   corrige   170 ' });
    ok(rSoloM3.status === 422 && rSoloM3.json.codigo === 'solo_mayusculas', 'ni siquiera con espacios de más y en minúsculas', rSoloM3);
    ok(falso.visto.patches.length === pat0, 'a Territorios NO le llegó ninguna de las tres: no se genera una solicitud solo por mayúsculas', falso.visto.patches.length - pat0);
    const rTilde = await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idCorr}/corregir-nombre`, 2, { nombre_nuevo: 'BARRIO CÓRRIGE 170' });
    ok(rTilde.status === 202 && falso.visto.patches.length === pat0 + 1, 'pero una TILDE sí es una corrección: se envía', rTilde);
    ok(falso.visto.patches[pat0] && falso.visto.patches[pat0].cuerpo.nombre_nuevo === 'Barrio Córrige 170', 'y viaja en nombre propio («BARRIO CÓRRIGE 170» → «Barrio Córrige 170»)', falso.visto.patches[pat0] && falso.visto.patches[pat0].cuerpo);
    const rLetra = await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idPesc}/corregir-nombre`, 2, { nombre_nuevo: 'EL PECADO VIEJO' });
    ok(rLetra.status === 202 && falso.visto.patches[pat0 + 1] && falso.visto.patches[pat0 + 1].cuerpo.nombre_nuevo === 'El Pecado Viejo', 'y una letra distinta también («EL PECADO VIEJO» viaja como «El Pecado Viejo»)', rLetra);

    /* 3. lo que se MUESTRA: el catálogo viejo, en mayúsculas, se ve en nombre propio */
    await pool.query("INSERT INTO territorios_local (tipo, nombre, padre_id) VALUES ('barrio', 'ALTO DEL ABISMO SUR', ?), ('vereda', 'GUACIMAL - ALICANTE', ?)", [idComunaCentro, idComunaCentro]);
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se reabre la ficha para mirar cómo se ven los nombres');
    const vistos = await ev(`[...document.querySelectorAll('#tg-tbody td:nth-child(2) strong')].map((e) => e.textContent.trim())`);
    ok(vistos.includes('Alto del Abismo Sur') && vistos.includes('Guacimal - Alicante') && vistos.includes('El Pescado Viejo'), 'la tabla muestra «Alto del Abismo Sur», «Guacimal - Alicante» y «El Pescado Viejo» aunque el catálogo los traiga en mayúscula', vistos.filter((v) => /abismo|guacimal|pescado/i.test(v)));
    ok(!vistos.some((v) => v === v.toUpperCase() && /[A-Z]{3}/.test(v)), 'y ningún nombre queda en mayúscula sostenida', vistos.filter((v) => v === v.toUpperCase() && /[A-Z]{3}/.test(v)));
    const casos15 = [['EL PESCADO', 'El Pescado'], ['ALTO DEL ABISMO', 'Alto del Abismo'], ['11 DE NOVIEMBRE', '11 de Noviembre'], ['GUACIMAL - ALICANTE', 'Guacimal - Alicante'], ['PEÑA BLANCA', 'Peña Blanca'],
      ['SAN JOSÉ DE LA MONTAÑA', 'San José de la Montaña'], ['ETAPA III', 'Etapa III'], ['SIGLO XXI', 'Siglo XXI'], ['COMUNA 02 - SAN JOSE', 'Comuna 02 - San Jose'], ['LA ENEA', 'La Enea'],
      ['LOS PINOS', 'Los Pinos'], ['BRISAS DE LOS ANDES', 'Brisas de los Andes'], ['BOGOTÁ, D.C.', 'Bogotá, D.C.'], ['NUÑEZ Y CARDONA', 'Nuñez y Cardona'], ['SECTOR A', 'Sector A'],
      ['PORTÓN DE LA VEGA', 'Portón de la Vega'], ['BRASIL - LA CARLOTA', 'Brasil - La Carlota'], ['HONDURAS LA MOTILONA', 'Honduras La Motilona'], ['BARRIO LA MUESTRA', 'Barrio La Muestra']];   // las cuatro últimas, del parche 391: el artículo baja solo tras de/del
    const salida15 = await ev(`${JSON.stringify(casos15.map((c) => c[0]))}.map((t) => nombreLugar(t))`);
    ok(salida15.every((t, i) => t === casos15[i][1]), `en el navegador, nombreLugar() da lo esperado en los ${casos15.length} casos (tildes, ñ, guion, romanos, números, partículas al inicio)`, salida15.map((t, i) => t === casos15[i][1] ? null : [casos15[i][0], t]).filter(Boolean));
    ok(await ev(`typeof nombrePropio === 'function' && nombrePropio('EL PESCADO') === 'El Pescado' && typeof NombrePropio.mismoNombre === 'function'`), 'y `nombrePropio` y `NombrePropio` están disponibles en la pantalla (el mismo archivo que usa el servidor)');
    await ev(`document.getElementById('tg-conteo').scrollIntoView({ block: 'start' })`);
    await espera(200);
    await foto('170-nombres-en-nombre-propio');

    /* 4. el Excel que se descarga */
    const exp8 = await pedir(base, '/api/territorial/territorios/exportar-excel', 2);
    const filasExp8 = XLSX.utils.sheet_to_json(XLSX.read(exp8.cuerpo, { type: 'buffer' }).Sheets.Territorios, { defval: '' });
    ok(exp8.status === 200 && filasExp8.some((f) => f.Nombre === 'Alto del Abismo Sur') && filasExp8.some((f) => f.Nombre === 'Guacimal - Alicante'), 'el Excel exportado trae los nombres en nombre propio', filasExp8.filter((f) => /abismo|guacimal/i.test(f.Nombre)));
    ok(!filasExp8.some((f) => /^[A-ZÁÉÍÓÚÑ0-9 ,.\-]{6,}$/.test(String(f.Nombre)) && /[A-ZÁÉÍÓÚÑ]{3}/.test(String(f.Nombre))), 'ningún nombre del Excel queda en mayúscula sostenida', filasExp8.filter((f) => /^[A-ZÁÉÍÓÚÑ0-9 ,.\-]{6,}$/.test(String(f.Nombre))).map((f) => f.Nombre));
    await recoger('K8');
    falso.visto.sobran = [];
    ok(await abrir('/configuracion.html#datos-territorios-lista', 2, LISTO_FICHA), 'se vuelve a la ficha para las secciones que siguen (K8)');


    console.log('\n[L. La plantilla trae los nombres REALES del municipio]');
    const plantillaCat = await pedir(base, '/api/territorial/territorios/exportar-excel?plantilla=1', 2);
    ok(plantillaCat.status === 200, `la plantilla responde 200 (${plantillaCat.status})`);
    const filasCat = XLSX.utils.sheet_to_json(XLSX.read(plantillaCat.cuerpo, { type: 'buffer' }).Sheets.Territorios, { defval: '' });
    ok(filasCat.length === 4, `4 filas (${filasCat.length})`);
    ok(filasCat.every((f) => f.Municipio === 'Ciudad de Ejemplo'), 'todas con el municipio de la campaña (orden 170: en nombre propio)', filasCat.map((f) => f.Municipio));
    const comunasReales = (await pool.query("SELECT nombre FROM territorios WHERE tipo = 'comuna'"))[0].map((c) => c.nombre);
    const filaBarrio = filasCat.find((f) => f.Tipo === 'Barrio');
    ok(filaBarrio && comunasReales.map(nombrePropio).includes(filaBarrio.Pertenece),
      'el barrio de ejemplo apunta a una comuna QUE EXISTE (no a una inventada)', { fila: filaBarrio, comunasReales });
    const corrReales = (await pool.query("SELECT nombre FROM territorios WHERE tipo = 'corregimiento'"))[0].map((c) => c.nombre);
    const filaVereda = filasCat.find((f) => f.Tipo === 'Vereda');
    ok(filaVereda && corrReales.map(nombrePropio).includes(filaVereda.Pertenece),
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
      /* orden 165: eliminar (simulando y con error) y el aviso de eliminados tampoco llevan la llave */
      const idSob = (await pool.query("SELECT id FROM territorios WHERE nombre = 'Barrio Sobrante 165'"))[0][0].id;
      cuerpos.push((await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idSob}/eliminar?simular=1`, 2, { motivo_eliminar: 'no_existe' })).txt);
      cuerpos.push((await pedirJson(base, 'POST', `/api/territorial/territorios/catalogo/${idSob}/eliminar`, 2, { motivo_eliminar: 'otro', motivo: 'TIENEHIJOS' })).txt);
      cuerpos.push((await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/eliminados-en-uso', 2)).txt);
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
