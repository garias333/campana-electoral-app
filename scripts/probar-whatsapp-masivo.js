#!/usr/bin/env node
// scripts/probar-whatsapp-masivo.js
//
// Prueba de «WHATSAPP MASIVO POR ONURIX» (parche 393, orden 178): plantillas de Meta con botón «Acepto» y «No quiero recibir más», envío por la cola de campañas,
// créditos del libro de licencias, y los avisos (webhook) de estado y de botones. NADA SALE DE VERDAD: Onurix se imita con un servidor local
// (ONURIX_WA_SEND_URL) y el libro de créditos es una base desechable creada aquí mismo.
//   · Complemento «whatsapp_masivo» APAGADO: sin menú y la API da 403 (administrador incluido). Encendido: rol y permiso también en el servidor.
//   · Configuración: el token del webhook nace solo (32 bytes), se muestran las dos direcciones, «Generar nuevo» invalida el anterior, y el webhook rechaza
//     (401) un token malo; el respaldo ONURIX_WEBHOOK_TOKEN del .env también abre.
//   · Plantillas: sin el botón de baja no se guarda; una que no está «aprobada» no se puede usar.
//   · Quién recibe: =1 recibe; NULL no (salvo la solicitud de consentimiento, con la autorización firmada); =0 y no_contactar nunca; la solicitud no se repite antes de 30 días.
//   · El envío: cuerpo JSON correcto con las variables en orden, error de Onurix traducido, franja de 8 a 20, programado, créditos (se descuentan y se devuelven).
//   · El webhook: entregado/leído/fallido actualizan el envío; «Acepto» pone 1 (repetido no cambia la fecha); «No quiero recibir más» pone 0 en las fichas de ese
//     celular sin tocar no_contactar ni el SMS; el texto «BAJA» sigue siendo la baja global; la atribución por messageId.
//   · Ficha del votante, filtro, corrección manual con motivo (auditada), informe de la campaña y su Excel.
//   · Chromium real a 390×844 y 1366×768, sin desborde y sin errores de consola.
//
// USO (base desechable ya inicializada con init-db; hace falta Chromium, ver scripts/capturas/navegador.js):
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada393 node scripts/probar-whatsapp-masivo.js
// SALIDA=/home/<usuario>/capturas-orden178 cambia dónde van las capturas (por omisión ~/capturas-orden178).
// SE NIEGA A CORRER si DB_NAME no empieza por «simulada» o «prueba». Sale con código 1 si algo no cuadra. Al final borra lo que creó (incluida la base del libro).

require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) {
  console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`);
  process.exit(2);
}

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const mysql = require('mysql2/promise');

const RAIZ = path.join(__dirname, '..');
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden178');
const sello = String(Date.now()).slice(-6);
const BASE_LIBRO = `${nombreBase}_libro${sello}`;
const USUARIO_LIBRO = `wa${sello}`;
const CLAVE_LIBRO = 'clave-libro-prueba-393';
const CAMPANA_LIBRO = `campana-prueba-${sello}`;

let fallos = 0;
function ok(cond, texto, extra) {
  if (cond) console.log('  ok   ' + texto);
  else { fallos++; console.log('  FALLA ' + texto + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 700) : '')); }
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function esperarHasta(cond, ms = 20000) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) { if (await cond()) return true; await dormir(120); }
  return false;
}

/* ------------------------------------------------------------------------------------------------------------ Onurix de mentira */
const falso = { peticiones: [], modo: 'ok', fallarTelefonos: new Set(), n: 0 };
function arrancarOnurixFalso() {
  const srv = http.createServer((req, res) => {
    let t = '';
    req.on('data', (c) => { t += c; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://falso');
      let body = null; try { body = JSON.parse(t); } catch (_) { /* no es JSON */ }
      falso.peticiones.push({ metodo: req.method, ruta: url.pathname, query: Object.fromEntries(url.searchParams), body, crudo: t, cabeceras: req.headers });
      res.setHeader('Content-Type', 'application/json');
      if (falso.modo === 'http500') { res.statusCode = 500; return res.end('{"detail":"se cayó"}'); }
      if (body && falso.fallarTelefonos.has(body.phones)) return res.end(JSON.stringify({ error: 1004, msg: 'IP no permitida' }));
      if (falso.modo === 'error') return res.end(JSON.stringify({ error: 1015, msg: 'Hora fuera del intervalo valido' }));
      if (falso.modo === 'sinwamid') return res.end(JSON.stringify({ status: 'ok', id: 900000 + (++falso.n) }));
      return res.end(JSON.stringify({ status: 'success', data: { messageId: `wamid.PRUEBA${sello}_${++falso.n}` } }));
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

(async () => {
  let servidor; let navegador; let onurix; let libro;
  const nuevosUsuarios = []; const nuevosVotantes = []; const nuevosTerritorios = [];
  let pool; let C; let respaldoPermisos = []; let respaldoConfigCampana = null; let respaldoSmsConfig = null; let respaldoComunic = null; let hayFilaComunic = false;
  try {
    /* ------------------------------------------------------------ el entorno: ANTES de cargar nada de la aplicación */
    onurix = await arrancarOnurixFalso();
    process.env.ONURIX_WA_SEND_URL = `http://127.0.0.1:${onurix.address().port}/api/v1/whatsapp/send`;
    process.env.WHATSAPP_PAUSA_MS = '0';
    process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
    process.env.LICENCIA_DOMINIO = 'campana.prueba';
    process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
    process.env.COMPLEMENTOS_CACHE_MS = '0';
    process.env.SMS_PROVIDER = 'onurix';
    process.env.ONURIX_CLIENT = 'cliente-prueba';
    process.env.ONURIX_KEY = 'llave-prueba-0000';
    delete process.env.ONURIX_WEBHOOK_TOKEN;
    process.env.SMS_LEDGER_HOST = process.env.DB_HOST || '127.0.0.1';
    process.env.SMS_LEDGER_PORT = process.env.DB_PORT || '3306';
    process.env.SMS_LEDGER_USER = USUARIO_LIBRO;
    process.env.SMS_LEDGER_PASSWORD = CLAVE_LIBRO;
    process.env.SMS_LEDGER_DB = BASE_LIBRO;
    process.env.SMS_CAMPANA_ID = CAMPANA_LIBRO;

    // El libro de créditos: una base desechable con las tablas reales de licenciasdb (sql/migracion-sms-licencias.sql) y una cuenta que solo ve esa base.
    const raiz = await mysql.createConnection({
      host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER, password: process.env.DB_PASSWORD || '', multipleStatements: true,
    });
    await raiz.query(`CREATE DATABASE \`${BASE_LIBRO}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
    await raiz.query(`USE \`${BASE_LIBRO}\``);
    await raiz.query(fs.readFileSync(path.join(RAIZ, 'sql/migracion-sms-licencias.sql'), 'utf8'));
    await raiz.query(`CREATE USER '${USUARIO_LIBRO}'@'%' IDENTIFIED BY '${CLAVE_LIBRO}'`);
    await raiz.query(`GRANT ALL ON \`${BASE_LIBRO}\`.* TO '${USUARIO_LIBRO}'@'%'`);
    await raiz.query('INSERT INTO sms_cuota (campana_id, creditos_asignados, creditos_consumidos, limite_diario, activo) VALUES (?, 1000, 0, 0, 1)', [CAMPANA_LIBRO]);
    libro = raiz;
    const cuota = async () => (await libro.query('SELECT creditos_asignados AS a, creditos_consumidos AS c FROM sms_cuota WHERE campana_id = ?', [CAMPANA_LIBRO]))[0][0];
    const movimientos = async (tipo) => Number((await libro.query('SELECT COUNT(*) AS n FROM sms_movimientos WHERE campana_id = ? AND tipo = ?', [CAMPANA_LIBRO, tipo]))[0][0].n);

    const bcrypt = require('bcryptjs');
    pool = require('../config/db');
    C = require('../lib/complementos');
    const M = require('../public/js/marcadores-whatsapp');
    const smsSvc = require('../config/sms');
    const crm = require('../routes/comunicaciones.routes');
    const W = require('../lib/whatsappMasivo');
    const WA = require('../config/whatsappMasivo');
    const WH = require('../lib/whatsappWebhook');
    const { crear } = require('./capturas/servidor');
    const { lanzar, espera } = require('./capturas/navegador');
    const q = async (sql, p) => { const [f] = await pool.query(sql, p); return f; };
    const T = (k) => '31' + sello + String(k).padStart(2, '0');

    async function persona(nombre, rol, { supervisor = null, estructura = true } = {}) {
      const [r] = await pool.query(
        `INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo, telefono)
         VALUES (?, ?, ?, ?, (SELECT id FROM roles WHERE nombre = ?), 1, ?)`,
        [nombre, `78${sello}${nuevosUsuarios.length}`, `u78${sello}${nuevosUsuarios.length}`, bcrypt.hashSync('clave-ejemplo', 4), rol, T(80 + nuevosUsuarios.length)]);
      nuevosUsuarios.push(r.insertId);
      if (estructura) {
        await pool.query('INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, ?, ?, 1)',
          [r.insertId, rol === 'coordinador' ? 'coordinador' : rol === 'lider' ? 'lider' : 'usuario', supervisor]);
      }
      return r.insertId;
    }
    async function votante(v) {
      const [r] = await pool.query(
        `INSERT INTO votantes (nombre, telefono, territorio_id, lider_id, apoya_a, puesto_votacion, mesa_votacion, consentimiento_whatsapp, consentimiento_autorizado,
                               no_contactar, origen, consentimiento_confirmado_en, whatsapp_solicitud_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [v.nombre, v.telefono === undefined ? null : v.telefono, v.territorio || null, v.lider, v.apoya ? JSON.stringify(v.apoya) : null,
          v.puesto || null, v.mesa || null, v.wa === undefined ? null : v.wa, v.aut === undefined ? 1 : v.aut, v.baja ? 1 : 0, v.origen || 'manual',
          v.confirmado || null, v.solicitud || null]);
      nuevosVotantes.push(r.insertId);
      return r.insertId;
    }
    const ficha = async (id) => (await q('SELECT * FROM votantes WHERE id = ?', [id]))[0];

    respaldoPermisos = await q(`SELECT rol, modulo, permitido, editar, agregar, importar_exportar FROM permisos_rol WHERE modulo = 'enviar_whatsapp'`);
    await q('INSERT IGNORE INTO configuracion_campana (id) VALUES (1)');
    [respaldoConfigCampana] = await q('SELECT nombre_candidato, slogan_campana, cargo_aspira FROM configuracion_campana WHERE id = 1');
    await q(`UPDATE configuracion_campana SET nombre_candidato = 'Candidata Ejemplo', slogan_campana = 'Juntos por Manizales', cargo_aspira = 'concejo' WHERE id = 1`);
    await q('INSERT IGNORE INTO sms_config (id) VALUES (1)');
    [respaldoSmsConfig] = await q('SELECT horario_inicio, horario_fin FROM sms_config WHERE id = 1');
    const franja = async (inicio, fin) => { await q('UPDATE sms_config SET horario_inicio = ?, horario_fin = ? WHERE id = 1', [inicio, fin]); smsSvc.invalidarCache(); };
    await franja(0, 24);
    const filaComunic = await q('SELECT onurix_wa_sender_id, onurix_wa_webhook_token FROM configuracion_comunicaciones WHERE id = 1');
    hayFilaComunic = filaComunic.length > 0; respaldoComunic = filaComunic[0] || null;
    await q('UPDATE configuracion_comunicaciones SET onurix_wa_sender_id = NULL, onurix_wa_webhook_token = NULL WHERE id = 1');
    await q(`UPDATE complementos_campana SET activo = 0 WHERE clave = 'whatsapp_masivo'`); C.invalidar();
    require('../config/comunicacionesConfig').invalidarCache();

    const [admin] = await q(`SELECT u.id FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE r.nombre = 'admin' AND u.es_superadmin = 0 ORDER BY u.id LIMIT 1`)
      .then((f) => (f.length ? f : q(`SELECT u.id FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE r.nombre = 'admin' ORDER BY u.id LIMIT 1`)));

    /* ---------------------------------------------------------------- personas y votantes */
    const coord = await persona('Coordinadora Ejemplo ' + sello, 'coordinador');
    const lidA = await persona('Lider Uno ' + sello, 'lider', { supervisor: coord });
    const lidB = await persona('Lider Dos ' + sello, 'lider');
    const testigo = await persona('Testigo Ejemplo ' + sello, 'testigo', { estructura: false });
    const asistente = await persona('Asistente Ejemplo ' + sello, 'asistente_administrativo', { estructura: false });

    const [tA] = await pool.query(`INSERT INTO territorios (tipo, nombre) VALUES ('barrio', ?)`, ['Barrio Prueba A ' + sello]);
    const [tB] = await pool.query(`INSERT INTO territorios (tipo, nombre) VALUES ('barrio', ?)`, ['Barrio Prueba B ' + sello]);
    nuevosTerritorios.push(tA.insertId, tB.insertId);
    const bA = tA.insertId; const bB = tB.insertId;
    const hace = (dias) => new Date(Date.now() - dias * 86400000);

    const a1 = await votante({ nombre: `Ana María Ruiz ${sello}`, telefono: T(1), territorio: bA, lider: lidA, apoya: ['alcaldia'], puesto: 'Colegio Central', mesa: 5, wa: 1 });
    const a2 = await votante({ nombre: `Bruno Díaz ${sello}`, telefono: T(2), territorio: bA, lider: lidA, apoya: ['concejo'], puesto: 'Colegio Central', mesa: 6, wa: 1 });
    const a3 = await votante({ nombre: `Carla Gómez ${sello}`, telefono: T(3), territorio: bB, lider: lidA, apoya: ['alcaldia', 'concejo'], puesto: 'Escuela Norte', wa: 1 });   // sin mesa
    const a4 = await votante({ nombre: `Diego Pérez ${sello}`, telefono: T(4), territorio: bA, lider: lidA, wa: null, aut: 1 });                      // «no consta», firmó
    const a5 = await votante({ nombre: `Elena Soto ${sello}`, telefono: T(5), territorio: bA, lider: lidA, wa: null, aut: 0 });                       // «no consta», no firmó
    const a6 = await votante({ nombre: `Fabio Ruiz ${sello}`, telefono: T(6), territorio: bA, lider: lidA, wa: 0, aut: 1 });                          // dijo que no
    const a7 = await votante({ nombre: `Gloria Baja ${sello}`, telefono: T(7), territorio: bA, lider: lidA, wa: 1, baja: true });                     // no_contactar
    const a8 = await votante({ nombre: `Hugo Reciente ${sello}`, telefono: T(8), territorio: bA, lider: lidA, wa: null, aut: 1, solicitud: hace(10) });   // se le pidió hace 10 días
    const a9 = await votante({ nombre: `Irene Antigua ${sello}`, telefono: T(9), territorio: bA, lider: lidA, wa: null, aut: 1, solicitud: hace(40) });   // se le pidió hace 40 días
    const a10 = await votante({ nombre: `Julio Sin Celular ${sello}`, telefono: null, territorio: bA, lider: lidA, wa: 1 });
    const a11 = await votante({ nombre: `Karla Comparte ${sello}`, telefono: T(11), territorio: bA, lider: lidA, wa: 1 });                             // su celular lo comparte una ficha de baja
    const b12 = await votante({ nombre: `Luis De Baja ${sello}`, telefono: T(11), territorio: bA, lider: lidB, wa: 1, baja: true });
    const a13 = await votante({ nombre: `Marta Por Enlace ${sello}`, telefono: T(13), territorio: bA, lider: lidA, wa: 1, origen: 'enlace_lider' });  // sin confirmar
    const a14 = await votante({ nombre: `Nora Repetida ${sello}`, telefono: T(1), territorio: bA, lider: lidA, wa: 1 });                              // mismo celular que Ana
    const a15 = await votante({ nombre: `Omar Sin Puesto ${sello}`, telefono: T(15), territorio: bB, lider: lidA, wa: 1 });
    const b16 = await votante({ nombre: `Paula Comparte Uno ${sello}`, telefono: T(16), territorio: bA, lider: lidB, wa: null, aut: 1 });          // dos fichas, mismo celular
    const b17 = await votante({ nombre: `Pablo Comparte Dos ${sello}`, telefono: T(16), territorio: bA, lider: lidB, wa: null, aut: 1 });

    /* ---------------------------------------------------------------- servidor y ayudantes */
    const app = crear(pool);
    servidor = http.createServer(app);
    await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${servidor.address().port}`;
    const api = (metodo, ruta, cuerpo, como) => new Promise((res, rej) => {
      const datos = cuerpo ? JSON.stringify(cuerpo) : null;
      const req = http.request(base + ruta, { method: metodo, headers: { Cookie: `ej_usuario=${como}`, 'Content-Type': 'application/json', ...(datos ? { 'Content-Length': Buffer.byteLength(datos) } : {}) } }, (r) => {
        const trozos = []; r.on('data', (c) => trozos.push(c)); r.on('end', () => {
          const buf = Buffer.concat(trozos); const t = buf.toString('utf8');
          try { res({ status: r.statusCode, cuerpo: JSON.parse(t), crudo: t, buf, tipo: r.headers['content-type'] }); } catch (_) { res({ status: r.statusCode, cuerpo: null, crudo: t, buf, tipo: r.headers['content-type'] }); }
        });
      });
      req.on('error', rej); if (datos) req.write(datos); req.end();
    });
    // El aviso de Onurix: sin sesión, con el token en la URL.
    const aviso = (ruta, cuerpo, token) => new Promise((res, rej) => {
      const datos = JSON.stringify(cuerpo);
      const req = http.request(`${base}/webhooks/onurix/${ruta}${token === undefined ? '' : '?verify_token=' + encodeURIComponent(token)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(datos) } }, (r) => {
          let t = ''; r.on('data', (c) => { t += c; }); r.on('end', () => res({ status: r.statusCode, crudo: t }));
        });
      req.on('error', rej); req.write(datos); req.end();
    });
    const WAPI = '/api/whatsapp-masivo';
    const tokenActual = async () => (await q('SELECT onurix_wa_webhook_token AS t FROM configuracion_comunicaciones WHERE id = 1'))[0].t;

    console.log(`WHATSAPP MASIVO POR ONURIX — base «${nombreBase}», libro «${BASE_LIBRO}»\n`);

    /* ======================================================================================================================= 1 */
    console.log('[1] Estático, esquema y catálogo');
    const sw = fs.readFileSync(path.join(RAIZ, 'public/service-worker.js'), 'utf8');
    ok(/CACHE_NAME = 'estrategia-v261'/.test(sw), 'el service worker subió uno: estrategia-v261');
    ok(C.CLAVES.length === 13 && C.CLAVES.includes('whatsapp_masivo'), 'el catálogo trae trece complementos, uno es whatsapp_masivo');
    const def = C.CATALOGO.find((c) => c.clave === 'whatsapp_masivo');
    ok(def && def.modulos.join() === 'enviar_whatsapp' && def.descripcion.length > 20 && def.descripcion.length < 140 && def.depende === null, 'su módulo es enviar_whatsapp, no depende de otro y la descripción cabe en la tarjeta');
    ok(require('../middleware/complemento').PAGINAS['/enviar-whatsapp-masivo.html'] === 'whatsapp_masivo', 'la pantalla está atada al complemento en middleware/complemento.js');
    const comun = fs.readFileSync(path.join(RAIZ, 'public/js/common.js'), 'utf8');
    ok(/href: '\/enviar-whatsapp-masivo\.html'[^}]*modulo: 'enviar_whatsapp'[^}]*roles: \['admin', 'asistente_administrativo'\]/.test(comun), 'el menú «Enviar WhatsApp (masivo)» tiene su módulo y sus roles');
    const appJs = fs.readFileSync(path.join(RAIZ, 'app.js'), 'utf8');
    ok(/app\.use\('\/webhooks', limitadorWebhooksFallos, limitadorWebhooks, /.test(appJs) && /const limitadorWebhooksFallos = rateLimit\([^)]*skipSuccessfulRequests: true/s.test(appJs),
      'app.js: /webhooks lleva un límite que solo cuenta los intentos fallidos (no corta las ráfagas normales) y un tope alto por minuto');
    const cols = (await q(`SELECT TABLE_NAME AS t, COLUMN_NAME AS c, COLUMN_TYPE AS tipo FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`));
    const tiene = (t, c) => cols.some((x) => x.t === t && x.c === c);
    ok([['configuracion_comunicaciones', 'onurix_wa_sender_id'], ['configuracion_comunicaciones', 'onurix_wa_webhook_token'], ['comunicaciones_plantillas', 'meta_template_id'],
      ['comunicaciones_plantillas', 'meta_variables'], ['comunicaciones_plantillas', 'meta_estado'], ['comunicaciones_plantillas', 'es_solicitud_consentimiento'], ['comunicaciones_plantillas', 'botones'],
      ['comunicaciones_campanas', 'plantilla_id'], ['comunicaciones_campanas', 'parametros'], ['comunicaciones_envios', 'proveedor_msg_id'], ['comunicaciones_envios', 'entrega_estado'],
      ['comunicaciones_envios', 'entrega_en'], ['comunicaciones_envios', 'entrega_error'], ['comunicaciones_envios', 'proveedor_respuesta'], ['comunicaciones_respuestas', 'accion'],
      ['comunicaciones_respuestas', 'envio_id'], ['comunicaciones_respuestas', 'payload'], ['votantes', 'consentimiento_whatsapp_fecha'], ['votantes', 'consentimiento_whatsapp_origen'],
      ['votantes', 'whatsapp_solicitud_en']].every(([t, c]) => tiene(t, c)), 'las columnas nuevas existen');
    const tipoDe = (t, c) => (cols.find((x) => x.t === t && x.c === c) || {}).tipo || '';
    ok(tipoDe('comunicaciones_campanas', 'canal').includes('whatsapp_api') && tipoDe('comunicaciones_plantillas', 'canal').includes('whatsapp_api'), 'el canal «whatsapp_api» está en los ENUM de campañas y plantillas');
    ok(tipoDe('votantes', 'consentimiento_confirmado_canal').includes('whatsapp') && ['baja', 'acepta_whatsapp', 'baja_whatsapp'].every((a) => tipoDe('comunicaciones_respuestas', 'accion').includes(a)), 'los ENUM de confirmación y de acción de la respuesta traen lo nuevo');
    const permisos = Object.fromEntries(respaldoPermisos.map((f) => [f.rol, f.permitido]));
    ok(permisos.admin === 1 && permisos.asistente_administrativo === 1 && permisos.coordinador === 0 && ['lider', 'sublider', 'testigo'].every((r) => !permisos[r]),
      'permiso sembrado: admin y asistente administrativo sí; coordinador sin él; líder, sublíder y testigo no', permisos);

    /* ======================================================================================================================= 2 */
    console.log('\n[2] Complemento APAGADO: ni pantalla ni API, para nadie');
    for (const [quien, id] of [['administrador', admin.id], ['asistente administrativo', asistente], ['coordinador', coord]]) {
      const r = await api('GET', `${WAPI}/estado`, null, id);
      ok(r.status === 403 && r.cuerpo && r.cuerpo.motivo === 'complemento_inactivo', `${quien}: /estado → 403 «complemento_inactivo»`, { s: r.status, c: r.cuerpo });
    }
    for (const [metodo, ruta, cuerpo] of [['GET', '/configuracion'], ['GET', '/plantillas'], ['POST', '/campanas', { plantilla_id: 1 }], ['POST', '/destinatarios', {}], ['GET', '/campanas'], ['POST', '/configuracion/token', {}]]) {
      const r = await api(metodo, WAPI + ruta, cuerpo, admin.id);
      ok(r.status === 403 && r.cuerpo && r.cuerpo.motivo === 'complemento_inactivo', `el administrador: ${metodo} ${ruta} → 403 con el complemento apagado`, { s: r.status });
    }
    const pagApagada = await api('GET', '/enviar-whatsapp-masivo.html', null, admin.id);
    ok(pagApagada.status === 403 && /Este complemento no está activo/.test(pagApagada.crudo), 'la pantalla dice «Este complemento no está activo»', pagApagada.status);
    const miosApagado = await api('GET', '/api/permisos/mios', null, asistente);
    ok(miosApagado.status === 200 && miosApagado.cuerpo.complementos.whatsapp_masivo === false && !miosApagado.cuerpo.modulos.includes('enviar_whatsapp'), 'el asistente no recibe el módulo ni el complemento encendido', miosApagado.cuerpo && miosApagado.cuerpo.modulos);
    const lista13 = await api('GET', '/api/complementos', null, admin.id);
    const nuevo = (lista13.cuerpo.complementos || []).find((c) => c.clave === 'whatsapp_masivo');
    ok(lista13.status === 200 && lista13.cuerpo.complementos.length === 13 && nuevo && nuevo.activo === false && nuevo.nombre === 'WhatsApp masivo', 'en «Activar complementos» son trece y el nuevo nace APAGADO', nuevo);
    const enc = await api('PUT', '/api/complementos/whatsapp_masivo', { activo: true }, admin.id);
    ok(enc.status === 200 && enc.cuerpo.cambiadas.join() === 'whatsapp_masivo', 'se enciende desde la API real', enc.cuerpo);

    /* ======================================================================================================================= 3 */
    console.log('\n[3] Encendido: rol y permiso, también en el servidor');
    for (const [quien, id] of [['administrador', admin.id], ['asistente administrativo', asistente]]) {
      const r = await api('GET', `${WAPI}/estado`, null, id);
      ok(r.status === 200, `${quien}: entra`, r.status);
    }
    const coordSin = await api('GET', `${WAPI}/estado`, null, coord);
    ok(coordSin.status === 403, 'el coordinador entra por rol pero SIN el permiso de fábrica → 403 (gasta créditos)', coordSin.status);
    await q(`UPDATE permisos_rol SET permitido = 1 WHERE rol = 'coordinador' AND modulo = 'enviar_whatsapp'`);
    const coordCon = await api('GET', `${WAPI}/estado`, null, coord);
    ok(coordCon.status === 200, 'con el permiso abierto en «Asignación de permisos», el coordinador entra', coordCon.status);
    const coordConf = await api('GET', `${WAPI}/configuracion`, null, coord);
    ok(coordConf.status === 403, 'pero configurar es solo del administrador → 403', coordConf.status);
    await q(`UPDATE permisos_rol SET permitido = 0 WHERE rol = 'coordinador' AND modulo = 'enviar_whatsapp'`);
    await q(`UPDATE permisos_rol SET permitido = 1 WHERE rol IN ('lider', 'testigo') AND modulo = 'enviar_whatsapp'`);
    for (const [quien, id] of [['líder', lidA], ['testigo', testigo]]) {
      const r = await api('GET', `${WAPI}/estado`, null, id);
      ok(r.status === 403, `${quien}: un rol que la ruta no admite → 403 aunque la casilla esté encendida`, r.status);
    }
    await q(`UPDATE permisos_rol SET permitido = 0 WHERE rol IN ('lider', 'testigo') AND modulo = 'enviar_whatsapp'`);
    const asisConf = await api('GET', `${WAPI}/configuracion`, null, asistente);
    ok(asisConf.status === 403, 'el asistente administrativo no ve la configuración (solo el administrador)', asisConf.status);
    const asisPl = await api('POST', `${WAPI}/plantillas`, { nombre: 'x' }, asistente);
    ok(asisPl.status === 403, 'ni crea plantillas', asisPl.status);
    const mios = await api('GET', '/api/permisos/mios', null, asistente);
    ok(mios.cuerpo.complementos.whatsapp_masivo === true && mios.cuerpo.modulos.includes('enviar_whatsapp'), 'ahora el asistente recibe el módulo y el complemento', mios.cuerpo.modulos);
    const matriz = await api('GET', '/api/permisos/matriz', null, admin.id);
    ok(matriz.status === 200 && matriz.cuerpo.modulos.some((m) => m.clave === 'enviar_whatsapp' && /WhatsApp masivo/.test(m.etiqueta)), 'la matriz de «Asignación de permisos» trae el módulo');

    /* ======================================================================================================================= 4 */
    console.log('\n[4] Plantillas: sin botón de baja no se guarda; solo las aprobadas se usan');
    const BOTONES = { acepta: 'Acepto recibir mensajes', baja: 'No quiero recibir más' };
    const pBase = { nombre: `Prueba · Saludo ${sello}`, cuerpo: 'Hola {{1}}, te escribe el equipo de {{2}}. {{3}}', meta_template_id: `tpl_saludo_${sello}`, meta_variables: ['{primer_nombre}', '{candidato}', 'texto'], meta_estado: 'aprobada', botones: BOTONES };
    const cuentaPl = async () => Number((await q(`SELECT COUNT(*) AS n FROM comunicaciones_plantillas WHERE nombre LIKE ?`, [`%${sello}%`]))[0].n);
    const sinBaja = await api('POST', `${WAPI}/plantillas`, { ...pBase, nombre: `Sin baja ${sello}`, botones: { acepta: 'Acepto', baja: '' } }, admin.id);
    ok(sinBaja.status === 400 && /botón para salirse/.test(sinBaja.cuerpo.error), 'sin el botón de baja → 400 y el mensaje lo explica', sinBaja.cuerpo);
    ok(await cuentaPl() === 0, 'y no se guardó nada');
    const unSoloBoton = await api('POST', `${WAPI}/plantillas`, { ...pBase, nombre: `Solo baja ${sello}`, botones: { acepta: '', baja: 'Salir' } }, admin.id);
    ok(unSoloBoton.status === 200, 'solo con el botón de baja SÍ se guarda (el de aceptar es opcional salvo en la solicitud)', unSoloBoton.cuerpo);
    await q('DELETE FROM comunicaciones_plantillas WHERE id = ?', [unSoloBoton.cuerpo.id]);
    const largo = await api('POST', `${WAPI}/plantillas`, { ...pBase, nombre: `Largo ${sello}`, botones: { acepta: 'Acepto', baja: 'x'.repeat(26) } }, admin.id);
    ok(largo.status === 400 && /25/.test(largo.cuerpo.error), 'un botón de más de 25 caracteres (límite de Meta) → 400', largo.cuerpo);
    const iguales = await api('POST', `${WAPI}/plantillas`, { ...pBase, nombre: `Iguales ${sello}`, botones: { acepta: '¡Salir!', baja: 'salir' } }, admin.id);
    ok(iguales.status === 400, 'los dos botones no pueden decir lo mismo', iguales.cuerpo);
    const malasVars = await api('POST', `${WAPI}/plantillas`, { ...pBase, nombre: `Vars ${sello}`, meta_variables: ['{primer_nombre}'] }, admin.id);
    ok(malasVars.status === 400 && /variable/.test(malasVars.cuerpo.error), 'las variables indicadas deben coincidir con las {{n}} del cuerpo', malasVars.cuerpo);
    const varRara = await api('POST', `${WAPI}/plantillas`, { ...pBase, nombre: `Rara ${sello}`, meta_variables: ['{primer_nombre}', '{candidato}', '{cedula}'] }, admin.id);
    ok(varRara.status === 400, 'una variable que no es ni un marcador de la app ni «texto» → 400', varRara.cuerpo);
    const sinId = await api('POST', `${WAPI}/plantillas`, { ...pBase, nombre: `Sin id ${sello}`, meta_template_id: '' }, admin.id);
    ok(sinId.status === 400 && /meta_template_id/.test(sinId.cuerpo.error), 'marcarla «aprobada» sin el id de Meta → 400', sinId.cuerpo);
    const solSinAcepta = await api('POST', `${WAPI}/plantillas`, { ...pBase, nombre: `Sol ${sello}`, es_solicitud_consentimiento: true, botones: { acepta: '', baja: 'No quiero recibir más' } }, admin.id);
    ok(solSinAcepta.status === 400 && /aceptar/.test(solSinAcepta.cuerpo.error), 'la solicitud de consentimiento exige además el botón de aceptar', solSinAcepta.cuerpo);

    const pBaseR = await api('POST', `${WAPI}/plantillas`, pBase, admin.id);
    ok(pBaseR.status === 200 && pBaseR.cuerpo.id, 'una plantilla completa se guarda', pBaseR.cuerpo);
    const P_BASE = pBaseR.cuerpo.id;
    const dup = await api('POST', `${WAPI}/plantillas`, pBase, admin.id);
    ok(dup.status === 409, 'repetir el nombre → 409', dup.status);
    const P_SOL = (await api('POST', `${WAPI}/plantillas`, { nombre: `Prueba · Solicitud ${sello}`, cuerpo: 'Hola {{1}}, ¿aceptas recibir mensajes del equipo de {{2}}?', meta_template_id: `tpl_solicitud_${sello}`,
      meta_variables: ['{primer_nombre}', '{candidato}'], meta_estado: 'aprobada', es_solicitud_consentimiento: true, botones: BOTONES }, admin.id)).cuerpo.id;
    const P_LUGAR = (await api('POST', `${WAPI}/plantillas`, { nombre: `Prueba · Lugar ${sello}`, cuerpo: 'Hola {{1}}, tu puesto es {{2}}, mesa {{3}}.', meta_template_id: `tpl_lugar_${sello}`,
      meta_variables: ['{primer_nombre}', '{puesto}', '{mesa}'], meta_estado: 'aprobada', botones: BOTONES }, admin.id)).cuerpo.id;
    const P_REV = (await api('POST', `${WAPI}/plantillas`, { nombre: `Prueba · En revisión ${sello}`, cuerpo: 'Hola {{1}}.', meta_template_id: `tpl_rev_${sello}`,
      meta_variables: ['{primer_nombre}'], meta_estado: 'en_revision', botones: BOTONES }, admin.id)).cuerpo.id;
    const lp = await api('GET', `${WAPI}/plantillas`, null, asistente);
    ok(lp.status === 200 && lp.cuerpo.plantillas.filter((p) => p.nombre.includes(sello)).length === 4, 'el asistente VE las plantillas (para elegir)', lp.cuerpo && lp.cuerpo.plantillas.length);
    const lu = await api('GET', `${WAPI}/plantillas?usables=1`, null, asistente);
    ok(lu.cuerpo.plantillas.every((p) => p.meta_estado === 'aprobada' && p.meta_template_id) && !lu.cuerpo.plantillas.some((p) => p.id === P_REV), '?usables=1 solo trae las aprobadas con su id');
    const prevRev = await api('POST', `${WAPI}/destinatarios`, { plantilla_id: P_REV, filtros: { lider_id: lidA } }, admin.id);
    ok(prevRev.status === 400 && /no está aprobada/.test(prevRev.cuerpo.error), 'la vista previa con una plantilla «en revisión» → 400', prevRev.cuerpo);
    const crearRev = await api('POST', `${WAPI}/campanas`, { plantilla_id: P_REV, filtros: { lider_id: lidA } }, admin.id);
    ok(crearRev.status === 400 && /no está aprobada/.test(crearRev.cuerpo.error), 'crear un envío con ella → 400: no se puede usar', crearRev.cuerpo);
    ok(Number((await q(`SELECT COUNT(*) AS n FROM comunicaciones_campanas WHERE plantilla_id = ?`, [P_REV]))[0].n) === 0, 'y no quedó ninguna campaña');
    ok(W.plantillaUsable(await W.plantillaPorId(P_BASE)) && !W.plantillaUsable(await W.plantillaPorId(P_REV)), 'plantillaUsable: la aprobada sí, la «en revisión» no');

    /* ======================================================================================================================= 5 */
    console.log('\n[5] Configuración: el token nace solo, las direcciones, el webhook');
    const estadoSin = await api('GET', `${WAPI}/estado`, null, admin.id);
    ok(estadoSin.cuerpo.configurado === false && /remitente/.test(estadoSin.cuerpo.motivo) && /token del webhook/.test(estadoSin.cuerpo.motivo), 'sin remitente ni token, /estado dice qué falta', estadoSin.cuerpo);
    ok(estadoSin.cuerpo.saldo && estadoSin.cuerpo.saldo.asignados === 1000 && estadoSin.cuerpo.enFranja === true, 'ya muestra el saldo del libro y que está en franja', estadoSin.cuerpo.saldo);
    const sinCfg = await api('POST', `${WAPI}/campanas`, { plantilla_id: P_BASE, parametros: { 3: 'x' }, filtros: { lider_id: lidA } }, admin.id);
    ok(sinCfg.status === 400 && /Falta configurar/.test(sinCfg.cuerpo.error), 'crear un envío sin configurar → 400 «Falta configurar…»', sinCfg.cuerpo);

    const cfg1 = await api('GET', `${WAPI}/configuracion`, null, admin.id);
    const tokenViejo = cfg1.cuerpo.token;
    ok(cfg1.status === 200 && /^[0-9a-f]{64}$/.test(tokenViejo || ''), 'el primer día el token nace solo: 32 bytes en hexadecimal (64 caracteres)', cfg1.cuerpo && cfg1.cuerpo.token_mascara);
    ok(cfg1.cuerpo.url_entrante === `https://campana.prueba/webhooks/onurix/entrante?verify_token=${tokenViejo}` && cfg1.cuerpo.url_estado === `https://campana.prueba/webhooks/onurix/estado?verify_token=${tokenViejo}`,
      'muestra las dos direcciones completas, con el dominio de la licencia y el token', { e: cfg1.cuerpo.url_entrante });
    ok(!JSON.stringify(cfg1.cuerpo).includes('llave-prueba-0000') && /^••••\d{4}$/.test(cfg1.cuerpo.key_mascara), 'la llave de Onurix sale enmascarada, nunca completa', cfg1.cuerpo.key_mascara);
    ok((await tokenActual()) === tokenViejo, 'el token quedó guardado en la base');
    const cfg2 = await api('GET', `${WAPI}/configuracion`, null, admin.id);
    ok(cfg2.cuerpo.token === tokenViejo, 'abrir otra vez NO lo cambia');

    const sMalo = await api('PUT', `${WAPI}/configuracion`, { sender_id: 'un remitente con espacios' }, admin.id);
    ok(sMalo.status === 400, 'un remitente con espacios o signos raros → 400', sMalo.cuerpo);
    const sOk = await api('PUT', `${WAPI}/configuracion`, { sender_id: 'REMITENTE393' }, admin.id);
    ok(sOk.status === 200 && (await q('SELECT onurix_wa_sender_id AS s FROM configuracion_comunicaciones WHERE id = 1'))[0].s === 'REMITENTE393', 'el remitente se guarda', sOk.cuerpo);
    const estadoOk = await api('GET', `${WAPI}/estado`, null, admin.id);
    ok(estadoOk.cuerpo.configurado === true && estadoOk.cuerpo.falta.length === 0, 'con remitente, token, cliente, llave y libro: «configurado»', estadoOk.cuerpo);

    const nuevoTok = await api('POST', `${WAPI}/configuracion/token`, {}, admin.id);
    const tokenNuevo = nuevoTok.cuerpo.token;
    ok(nuevoTok.status === 200 && /^[0-9a-f]{64}$/.test(tokenNuevo) && tokenNuevo !== tokenViejo && (await tokenActual()) === tokenNuevo, '«Generar nuevo» cambia el token y lo guarda');
    ok(nuevoTok.cuerpo.url_entrante.endsWith(tokenNuevo) && nuevoTok.cuerpo.url_estado.endsWith(tokenNuevo), 'y devuelve las dos direcciones nuevas');
    ok(Number((await q(`SELECT COUNT(*) AS n FROM auditoria WHERE accion = 'whatsapp_masivo_token' AND usuario_id = ?`, [admin.id]))[0].n) >= 1, 'queda en la auditoría');

    console.log('\n    El webhook y su token');
    const cuerpoNada = { event: 'message_status', messageId: 'wamid.NO_EXISTE', status: 'delivered' };
    for (const ruta of ['estado', 'entrante']) {
      ok((await aviso(ruta, cuerpoNada, 'token-malo')).status === 401, `/${ruta} con un token malo → 401`);
      ok((await aviso(ruta, cuerpoNada, undefined)).status === 401, `/${ruta} sin token → 401`);
      ok((await aviso(ruta, cuerpoNada, tokenViejo)).status === 401, `/${ruta} con el token VIEJO (ya generaron otro) → 401`);
      ok((await aviso(ruta, cuerpoNada, tokenNuevo)).status === 200, `/${ruta} con el token de la base → 200`);
    }
    process.env.ONURIX_WEBHOOK_TOKEN = 'token-del-env-393';
    ok((await aviso('estado', cuerpoNada, 'token-del-env-393')).status === 200, 'el respaldo ONURIX_WEBHOOK_TOKEN del .env también abre');
    delete process.env.ONURIX_WEBHOOK_TOKEN;
    ok((await aviso('estado', cuerpoNada, 'token-del-env-393')).status === 401, 'quitado del .env, deja de abrir');
    const sinNada = await q(`SELECT COUNT(*) AS n FROM comunicaciones_respuestas WHERE de_contacto LIKE ?`, [`%${sello}%`]);
    ok(Number(sinNada[0].n) === 0, 'los avisos rechazados no escribieron nada');

    /* ======================================================================================================================= 6 */
    console.log('\n[6] «Enviar prueba» con el Onurix de mentira');
    const antesPrueba = await cuota();
    falso.peticiones.length = 0;
    const prueba = await api('POST', `${WAPI}/configuracion/probar`, { plantilla_id: P_BASE, telefono: T(90), parametros: { 3: 'Esto es una prueba' } }, admin.id);
    ok(prueba.status === 200 && prueba.cuerpo.ok === true && /^wamid\.PRUEBA/.test(prueba.cuerpo.id), 'la prueba sale y devuelve el wamid de Onurix', prueba.cuerpo);
    const rp = falso.peticiones[0];
    ok(rp && rp.metodo === 'POST' && rp.ruta === '/api/v1/whatsapp/send', 'POST a /api/v1/whatsapp/send', rp && rp.ruta);
    ok(rp.query.client === 'cliente-prueba' && rp.query.key === 'llave-prueba-0000' && rp.query['phone-sender-id'] === 'REMITENTE393' && rp.query['template-id'] === `tpl_saludo_${sello}`,
      'en la URL: client, key, phone-sender-id y template-id', rp.query);
    ok(rp.body && rp.body.phones === '57' + T(90) && rp.body.header && rp.body.button && typeof rp.body.body === 'object', 'el cuerpo JSON: phones con 57, body, header y button', rp.body);
    ok(rp.body.body['1'].type === 'text' && rp.body.body['1'].value === 'Prueba' && rp.body.body['2'].value === 'Candidata Ejemplo' && rp.body.body['3'].value === 'Esto es una prueba' && Object.keys(rp.body.body).join() === '1,2,3',
      'las variables van por posición y en orden: {{1}} nombre, {{2}} candidato, {{3}} el texto', rp.body.body);
    ok((await cuota()).c === antesPrueba.c + 1 && (await movimientos('consumo')) === 1, 'gastó UN crédito del libro');
    falso.modo = 'error';
    const pruebaMala = await api('POST', `${WAPI}/configuracion/probar`, { plantilla_id: P_BASE, telefono: T(90), parametros: { 3: 'x' } }, admin.id);
    falso.modo = 'ok';
    ok(pruebaMala.status === 200 && pruebaMala.cuerpo.ok === false && /Hora fuera del intervalo/i.test(pruebaMala.cuerpo.mensaje) && pruebaMala.cuerpo.codigo === '1015', 'el error de Onurix {error,msg} vuelve TRADUCIDO («Hora fuera del intervalo válido…»)', pruebaMala.cuerpo);
    ok((await cuota()).c === antesPrueba.c + 1 && (await movimientos('devolucion')) === 1, 'y el crédito de la prueba rechazada se DEVUELVE');
    const pruebaNum = await api('POST', `${WAPI}/configuracion/probar`, { plantilla_id: P_BASE, telefono: '12345' }, admin.id);
    ok(pruebaNum.status === 400, 'un celular inválido → 400', pruebaNum.cuerpo);
    falso.modo = 'http500';
    const prueba500 = await api('POST', `${WAPI}/configuracion/probar`, { plantilla_id: P_BASE, telefono: T(90), parametros: { 3: 'x' } }, admin.id);
    falso.modo = 'ok';
    ok(prueba500.cuerpo.ok === false && /HTTP 500/.test(prueba500.cuerpo.mensaje), 'un HTTP 500 de Onurix se dice como tal', prueba500.cuerpo);
    ok(Number((await q(`SELECT COUNT(*) AS n FROM auditoria WHERE accion = 'whatsapp_masivo_prueba' AND usuario_id = ?`, [admin.id]))[0].n) >= 3, 'las pruebas quedan en la auditoría');

    /* ======================================================================================================================= 7 */
    console.log('\n[7] Quién recibe (la regla estricta) — vista previa');
    const previa = async (plantilla, filtros, parametros) => (await api('POST', `${WAPI}/destinatarios`, { plantilla_id: plantilla, filtros: { lider_id: lidA, ...filtros }, parametros: parametros || { 3: 'x' } }, admin.id)).cuerpo;
    const pv = await previa(P_BASE);
    ok(pv.total === 4 && pv.en_alcance === 14, 'plantilla normal: reciben 4 de 14 (a1, a2, a3, a15)', { total: pv.total, en_alcance: pv.en_alcance });
    ok(pv.excluidos.sin_celular === 1 && pv.excluidos.baja === 2 && pv.excluidos.retiro_whatsapp === 1 && pv.excluidos.sin_autorizacion === 4 && pv.excluidos.pendiente_confirmar === 1 && pv.excluidos.repetido === 1,
      'quedan fuera, CON SU MOTIVO: sin celular 1, baja 2 (una por compartir celular), dijo que no 1, sin autorización 4 (NULL no alcanza), sin confirmar 1, repetido 1', pv.excluidos);
    ok(pv.ejemplo && /^Hola Ana, te escribe el equipo de Candidata Ejemplo\. x$/.test(pv.ejemplo.texto) && pv.ejemplo.botones.baja === 'No quiero recibir más', 'el ejemplo lee el texto con las variables puestas y muestra los dos botones', pv.ejemplo);
    ok(pv.creditos === 4 && pv.es_solicitud === false, 'cuesta 4 créditos');

    const ps = await previa(P_SOL);
    ok(ps.total === 2 && ps.es_solicitud === true, 'la SOLICITUD de consentimiento llega a quien tiene NULL y firmó: a4 y a9 (2)', { total: ps.total });
    ok(ps.excluidos.retiro_whatsapp === 1 && ps.excluidos.sin_firma === 1 && ps.excluidos.solicitud_reciente === 1 && ps.excluidos.ya_acepto === 6 && ps.excluidos.baja === 2 && ps.excluidos.sin_celular === 1,
      'y NUNCA a quien dijo que no (0), ni a quien no firmó, ni a quien se le pidió hace menos de 30 días, ni a quien ya aceptó, ni a las bajas', ps.excluidos);
    ok(W.motivoDeExclusion({ no_contactar: 0, consentimiento_whatsapp: 0, consentimiento_autorizado: 1 }, { es_solicitud_consentimiento: true }) === 'retiro_whatsapp', 'motivoDeExclusion: =0 con la solicitud sigue excluido');
    ok(W.motivoDeExclusion({ no_contactar: 1, consentimiento_whatsapp: 1, consentimiento_autorizado: 1 }, { es_solicitud_consentimiento: false }) === 'baja', 'motivoDeExclusion: no_contactar gana sobre el =1');
    const limite = (dias) => W.motivoDeExclusion({ no_contactar: 0, consentimiento_whatsapp: null, consentimiento_autorizado: 1, whatsapp_solicitud_en: new Date(Date.now() - dias * 86400000) }, { es_solicitud_consentimiento: true });
    ok(limite(29) === 'solicitud_reciente' && limite(31) === null, 'el límite de 30 días: a los 29 sigue excluido, a los 31 ya puede');

    const pl = await previa(P_LUGAR, {}, {});
    ok(pl.total === 2 && pl.excluidos.sin_lugar === 3, 'una plantilla con {puesto} y {mesa}: quien no los tiene queda fuera (a3 sin mesa, a14 y a15 sin puesto)', pl.excluidos);
    ok(pl.ejemplo && /tu puesto es Colegio Central, mesa 5/.test(pl.ejemplo.texto), 'y el ejemplo trae el puesto y la mesa reales', pl.ejemplo);

    console.log('\n    Segmentos');
    ok((await previa(P_BASE, { territorio_id: bA })).total === 2, 'por barrio A: 2 (a1 y a2; a14 comparte el celular de a1 y queda como repetido)');
    ok((await previa(P_BASE, { territorio_id: bB })).total === 2, 'por barrio B: 2 (a3 y a15)');
    ok((await previa(P_BASE, { puesto_votacion: 'Colegio Central' })).total === 2, 'por puesto de votación: 2');
    ok((await previa(P_BASE, { apoya_a: 'concejo' })).total === 2, '«apoya a» concejo: 2 (a2 y a3)');
    ok((await previa(P_BASE, { apoya_a: 'senado' })).en_alcance === 14, 'un «apoya a» que no existe se ignora (no entra a la consulta)');
    ok((await previa(P_BASE, { lider_id: lidB })).total === 0, 'por líder: el líder B no tiene a nadie que haya aceptado');
    const fl = await api('GET', `${WAPI}/filtros`, null, admin.id);
    ok(fl.status === 200 && fl.cuerpo.lideres.some((l) => l.id === lidA) && fl.cuerpo.territorios.some((t) => t.id === bA) && fl.cuerpo.puestos.some((p) => p.nombre === 'Colegio Central') && fl.cuerpo.apoya_a.includes('concejo'),
      '/filtros trae líderes, barrios, puestos y «apoya a»', Object.keys(fl.cuerpo));

    console.log('\n    La relectura justo antes de enviar (la misma regla)');
    const fila = (id, tipo = 'votante', tel = 1) => ({ destinatario_tipo: tipo, destinatario_id: id, destinatario_contacto: `57${T(tel)}` });
    const campBase = { canal: 'whatsapp_api', plantilla_id: P_BASE };
    const campSol = { canal: 'whatsapp_api', plantilla_id: P_SOL };
    ok(await crm.releerAntesDeEnviar(fila(a1, 'votante', 1), campBase) === null, 'a1 (=1): puede recibir');
    ok(!!(await crm.releerAntesDeEnviar(fila(a4, 'votante', 4), campBase)), 'a4 (NULL) con una plantilla normal: NO');
    ok(await crm.releerAntesDeEnviar(fila(a4, 'votante', 4), campSol) === null, 'a4 (NULL, firmó) con la solicitud: SÍ');
    ok(!!(await crm.releerAntesDeEnviar(fila(a6, 'votante', 6), campSol)), 'a6 (=0) con la solicitud: NO, nunca');
    ok(!!(await crm.releerAntesDeEnviar(fila(a7, 'votante', 7), campBase)), 'a7 (no_contactar): NO');
    ok(!!(await crm.releerAntesDeEnviar(fila(a11, 'votante', 11), campBase)), 'a11 (comparte celular con una baja): NO');
    ok(!!(await crm.releerAntesDeEnviar(fila(a8, 'votante', 8), campSol)), 'a8 (solicitud hace 10 días): NO');
    ok(!!(await crm.releerAntesDeEnviar(fila(0, 'estructura'), campBase)), 'a un usuario de la estructura: NO (primera versión, solo votantes)');

    /* ======================================================================================================================= 8 */
    console.log('\n[8] Crear el envío y mandarlo por la cola');
    const final = async (id) => esperarHasta(async () => ['enviado', 'fallido'].includes((await q('SELECT estado FROM comunicaciones_campanas WHERE id = ?', [id]))[0].estado));
    const filasDe = (id, estado) => q('SELECT * FROM comunicaciones_envios WHERE campana_id = ?' + (estado ? ' AND estado = ?' : '') + ' ORDER BY id', estado ? [id, estado] : [id]);
    const crearEnvio = (cuerpo) => api('POST', `${WAPI}/campanas`, { plantilla_id: P_BASE, parametros: { 3: 'Nos vemos mañana' }, filtros: { lider_id: lidA }, ...cuerpo }, admin.id);
    const crearProgramado = async (cuerpo) => {
      const r = await crearEnvio({ programado_para: new Date(Date.now() + 86400000).toISOString(), ...cuerpo });
      return r;
    };
    const despachar = async (id) => {
      await q('UPDATE comunicaciones_campanas SET programado_para = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE id = ?', [id]);
      await crm.despacharCampanasProgramadas();
    };

    console.log('    Un texto con el cargo y los textos obligatorios');
    const conCargo = await crearEnvio({ parametros: { 3: 'Vota por la Alcaldía' } });
    ok(conCargo.status === 400 && /cargo/.test(conCargo.cuerpo.error), 'precampaña: «Alcaldía» en el texto de quien envía → 400 (no se habla del cargo)', conCargo.cuerpo);
    const sinTexto = await crearEnvio({ parametros: {} });
    ok(sinTexto.status === 400 && /\{\{3\}\}/.test(sinTexto.cuerpo.error), 'la variable «texto» vacía → 400 (Meta no admite un parámetro en blanco)', sinTexto.cuerpo);
    const conLlaves = await crearEnvio({ parametros: { 3: 'hola {nombre}' } });
    ok(conLlaves.status === 400, 'un marcador entre llaves dentro del texto → 400', conLlaves.cuerpo);
    ok(Number((await q('SELECT COUNT(*) AS n FROM comunicaciones_campanas WHERE plantilla_id = ?', [P_BASE]))[0].n) === 0, 'ninguna de esas creó una campaña a medias');

    console.log('\n    Fuera de la franja horaria');
    const horaCol = smsSvc.horaColombia();
    const ini = (horaCol + 1) % 24;
    await franja(ini, ini + 1);
    const fuera = await crearEnvio({});
    ok(fuera.status === 400 && /Fuera del horario permitido/.test(fuera.cuerpo.error), 'ahora mismo, fuera de la franja → 400 con las horas puestas', fuera.cuerpo);
    const fueraProg = await crearProgramado({});
    ok(fueraProg.status === 400 && /Programaste el envío para las/.test(fueraProg.cuerpo.error), 'programado a una hora fuera de la franja → 400 con la hora', fueraProg.cuerpo);
    ok(Number((await q('SELECT COUNT(*) AS n FROM comunicaciones_campanas WHERE plantilla_id = ?', [P_BASE]))[0].n) === 0, 'y no se creó nada');
    const estFuera = await api('GET', `${WAPI}/estado`, null, admin.id);
    ok(estFuera.cuerpo.enFranja === false, '/estado dice «enFranja: false»');
    await franja(0, 24);

    console.log('\n    Un envío normal (C1)');
    falso.peticiones.length = 0;
    const antes = await cuota();
    const c1 = await crearEnvio({ nombre: 'Prueba C1' });
    ok(c1.status === 200 && c1.cuerpo.ok && c1.cuerpo.con_envio === 4 && c1.cuerpo.total === 14 && c1.cuerpo.programada === null, 'se crea: 4 mensajes, 14 personas en el segmento, no programado', c1.cuerpo);
    const C1 = c1.cuerpo.campanaId;
    ok(await final(C1), 'la campaña termina sola');
    const jsonDe = (x) => (typeof x === 'string' ? JSON.parse(x) : x);
    const camp1 = (await q('SELECT * FROM comunicaciones_campanas WHERE id = ?', [C1]))[0];
    ok(camp1.canal === 'whatsapp_api' && camp1.estado === 'enviado' && camp1.enviados === 4 && camp1.plantilla_id === P_BASE && camp1.total_destinatarios === 14, 'canal «whatsapp_api», estado «enviado», 4 enviados, con su plantilla', camp1);
    ok(jsonDe(camp1.filtros).origen === 'whatsapp_onurix', 'el filtro guarda su origen');
    const f1 = await filasDe(C1);
    const por = (estado) => f1.filter((f) => f.estado === estado).length;
    ok(f1.length === 14 && por('enviado') === 4 && por('dado_de_baja') === 2 && por('sin_autorizacion') === 6 && por('sin_contacto') === 1 && por('omitido') === 1,
      'las 14 personas quedaron como fila: 4 enviadas y las 10 que no, cada una con su estado', f1.map((f) => f.estado).join());
    ok(f1.filter((f) => f.estado !== 'enviado').every((f) => f.error_mensaje && f.error_mensaje.length > 10), 'y las que no salieron dicen por qué');
    ok(falso.peticiones.length === 4, 'Onurix recibió EXACTAMENTE 4 llamadas, una por persona', falso.peticiones.length);
    const llamada = (tel) => falso.peticiones.find((x) => x.body && x.body.phones === '57' + tel);
    const l1 = llamada(T(1));
    ok(l1 && l1.query['template-id'] === `tpl_saludo_${sello}` && l1.query['phone-sender-id'] === 'REMITENTE393', 'cada llamada lleva el id de la plantilla y el remitente', l1 && l1.query);
    ok(l1.body.body['1'].value === 'Ana' && l1.body.body['2'].value === 'Candidata Ejemplo' && l1.body.body['3'].value === 'Nos vemos mañana', 'a Ana: {{1}} «Ana», {{2}} «Candidata Ejemplo», {{3}} el texto', l1.body.body);
    ok(llamada(T(2)).body.body['1'].value === 'Bruno' && llamada(T(15)).body.body['1'].value === 'Omar', 'y a cada uno su nombre');
    ok(!falso.peticiones.some((x) => [T(4), T(5), T(6), T(7), T(11), T(13)].some((t) => x.body.phones === '57' + t)), 'NINGUNA llamada a quien no aceptó, dijo que no, es baja o comparte celular con una baja');
    const env1 = await filasDe(C1, 'enviado');
    ok(env1.every((f) => /^wamid\.PRUEBA/.test(f.proveedor_msg_id) && f.entrega_estado === 'enviado' && f.enviado_en), 'las enviadas guardan su wamid, «enviado» y la hora');
    ok(env1.filter((f) => f.proveedor_respuesta).length === 1 && jsonDe(env1.find((f) => f.proveedor_respuesta).proveedor_respuesta).data.messageId, 'la respuesta CRUDA de Onurix se guarda solo en la primera (para revisar su forma real)');
    const desp = await cuota();
    ok(desp.c === antes.c + 4, 'el libro descontó 4 créditos', { antes: antes.c, despues: desp.c });
    const movs = (await libro.query(`SELECT detalle FROM sms_movimientos WHERE campana_id = ? AND tipo = 'consumo' ORDER BY id DESC LIMIT 4`, [CAMPANA_LIBRO]))[0];
    ok(movs.length === 4 && movs.every((m) => /^whatsapp:/.test(m.detalle)), 'cada consumo dice «whatsapp: …» en el libro (el origen viaja en el detalle, sin cambiar licenciasdb)', movs);
    const desc = await libro.query('SHOW COLUMNS FROM sms_movimientos');
    ok(desc[0].map((c) => c.Field).join() === 'id,campana_id,tipo,creditos,saldo_despues,referencia,detalle,usuario,creado_en', 'el esquema del libro NO cambió');
    ok(await crm.releerAntesDeEnviar(fila(a1, 'votante', 1), campBase) === null, 'y el reenvío del mismo segmento no se bloquea por haber enviado antes (no hay «ya enviado» en la plantilla normal)');

    console.log('\n    Un fallo de Onurix en una persona (C2)');
    falso.peticiones.length = 0; falso.fallarTelefonos.add('57' + T(3));
    const antes2 = await cuota(); const dev2 = await movimientos('devolucion');
    const c2 = await crearEnvio({ nombre: 'Prueba C2', filtros: { lider_id: lidA, territorio_id: bB } });
    const C2 = c2.cuerpo.campanaId;
    ok(c2.status === 200 && await final(C2), 'se crea y termina (a3 y a15)');
    falso.fallarTelefonos.clear();
    const f2 = await filasDe(C2);
    const fallo3 = f2.find((f) => f.destinatario_id === a3);
    ok(fallo3.estado === 'fallido' && /IP no esta permitida|registre la IPv4/.test(fallo3.error_mensaje), 'a3: «fallido» con el error de Onurix TRADUCIDO (código 1004)', fallo3.error_mensaje);
    ok(f2.find((f) => f.destinatario_id === a15).estado === 'enviado', 'a15 salió normal: un fallo no frena a los demás');
    const camp2 = (await q('SELECT estado, enviados, fallidos FROM comunicaciones_campanas WHERE id = ?', [C2]))[0];
    ok(camp2.estado === 'enviado' && camp2.enviados === 1 && camp2.fallidos === 1, 'la campaña cierra con 1 enviado y 1 fallido', camp2);
    ok((await cuota()).c === antes2.c + 1 && (await movimientos('devolucion')) === dev2 + 1, 'el libro: UN crédito neto (el del fallido se devolvió)');

    console.log('\n    Reintentar fallidos y la puerta genérica del CRM');
    const genericoWa = await api('POST', '/api/comunicaciones/campanas', { nombre: 'x', canal: 'whatsapp_api', mensaje: 'x', filtros: {} }, admin.id);
    ok(genericoWa.status === 400 && /propia pantalla/.test(genericoWa.cuerpo.error), 'el CRM genérico NO crea campañas «whatsapp_api»: remite a su propia pantalla', genericoWa.cuerpo);
    const genericoViejo = await api('POST', '/api/comunicaciones/campanas', { nombre: 'x', canal: 'whatsapp', mensaje: 'x', filtros: {} }, admin.id);
    ok(genericoViejo.status === 400 && /todavía no está disponible/.test(genericoViejo.cuerpo.error), 'y el canal «whatsapp» (wa.me) sigue rechazado en el masivo por API', genericoViejo.cuerpo);
    await q(`UPDATE complementos_campana SET activo = 0 WHERE clave = 'whatsapp_masivo'`); C.invalidar();
    const reintApagado = await api('POST', `/api/comunicaciones/campanas/${C2}/reintentar-fallidos`, null, admin.id);
    ok(reintApagado.status === 403 && (await filasDe(C2, 'fallido')).length === 1, 'reintentar los fallidos con el complemento apagado → 403 (también para el administrador) y no se toca nada', reintApagado.status);
    await q(`UPDATE complementos_campana SET activo = 1 WHERE clave = 'whatsapp_masivo'`); C.invalidar();
    falso.peticiones.length = 0;
    const reint = await api('POST', `/api/comunicaciones/campanas/${C2}/reintentar-fallidos`, null, admin.id);
    ok(reint.status === 200 && reint.cuerpo.reintentados === 1, 'encendido, el administrador reintenta el fallido de a3', reint.cuerpo);
    ok(await esperarHasta(async () => (await filasDe(C2, 'enviado')).length === 2), 'a3 sale esta vez (Onurix ya no lo rechaza)');
    ok(falso.peticiones.length === 1 && falso.peticiones[0].body.phones === '57' + T(3), 'con UNA sola llamada, solo a a3: a a15, que ya había recibido, no se le vuelve a escribir');

    console.log('\n    Onurix responde bien pero sin wamid (C3)');
    falso.modo = 'sinwamid';
    const c3 = await crearEnvio({ nombre: 'Prueba C3', filtros: { lider_id: lidA, puesto_votacion: 'Colegio Central' } });
    const C3 = c3.cuerpo.campanaId; await final(C3); falso.modo = 'ok';
    const f3 = await filasDe(C3, 'enviado');
    ok(f3.length === 2 && f3.every((f) => /^9000\d+$/.test(f.proveedor_msg_id) && f.proveedor_respuesta), 'se cuenta como enviado, guarda el id que haya y la respuesta cruda para revisarla', f3.map((f) => f.proveedor_msg_id));

    console.log('\n    Programado');
    falso.peticiones.length = 0;
    const c4 = await crearProgramado({ nombre: 'Prueba C4', filtros: { lider_id: lidA, territorio_id: bA } });
    const C4 = c4.cuerpo.campanaId;
    ok(c4.status === 200 && c4.cuerpo.programada && c4.cuerpo.con_envio === 2, 'se crea programado: 2 mensajes y su hora', c4.cuerpo);
    const camp4 = (await q('SELECT estado, programado_para FROM comunicaciones_campanas WHERE id = ?', [C4]))[0];
    ok(camp4.estado === 'borrador' && camp4.programado_para, 'queda «borrador» con programado_para', camp4);
    await dormir(400);
    await crm.despacharCampanasProgramadas(); await dormir(500);
    ok(falso.peticiones.length === 0 && (await filasDe(C4, 'pendiente')).length === 2, 'antes de su hora NO sale nada (ni lo despacha el ciclo)', falso.peticiones.length);
    const delEnUso = await api('DELETE', `${WAPI}/plantillas/${P_BASE}`, null, admin.id);
    ok(delEnUso.status === 409 && /programadas o en curso/.test(delEnUso.cuerpo.error), 'una plantilla con un envío programado no se puede borrar → 409', delEnUso.cuerpo);
    await despachar(C4);
    ok(await final(C4) && (await filasDe(C4, 'enviado')).length === 2 && falso.peticiones.length === 2, 'llegada su hora, el despachador lo envía: 2 mensajes');

    console.log('\n    Lo que cambia entre crear el envío y mandarlo');
    falso.peticiones.length = 0;
    const c5 = await crearProgramado({ nombre: 'Prueba C5', filtros: { lider_id: lidA, territorio_id: bA } });
    const C5 = c5.cuerpo.campanaId;
    await q('UPDATE votantes SET consentimiento_whatsapp = 0 WHERE id = ?', [a1]);
    await q('UPDATE votantes SET no_contactar = 1 WHERE id = ?', [a2]);
    await despachar(C5); await final(C5);
    const f5 = await filasDe(C5);
    ok(f5.every((f) => f.estado !== 'enviado') && falso.peticiones.length === 0, 'a1 se salió y a2 pidió la baja después de armar la lista: NO se les envía', f5.map((f) => f.estado));
    ok(f5.filter((f) => [a1, a2].includes(f.destinatario_id)).every((f) => /Se salió de WhatsApp|Pidió no recibir/.test(f.error_mensaje || '')), 'y la fila de a1 y a2 dice por qué (se salió / pidió la baja)', f5.filter((f) => [a1, a2].includes(f.destinatario_id)).map((f) => f.error_mensaje));
    await q('UPDATE votantes SET consentimiento_whatsapp = 1 WHERE id = ?', [a1]);
    await q('UPDATE votantes SET no_contactar = 0 WHERE id = ?', [a2]);

    falso.peticiones.length = 0;
    const c6 = await crearProgramado({ nombre: 'Prueba C6', filtros: { lider_id: lidA, territorio_id: bB } });
    const C6 = c6.cuerpo.campanaId;
    await api('PUT', `${WAPI}/plantillas/${P_BASE}`, { ...pBase, meta_estado: 'rechazada' }, admin.id);
    await despachar(C6); await final(C6);
    const f6 = await filasDe(C6, 'fallido');
    ok(f6.length === 2 && f6.every((f) => /ya no está aprobada/.test(f.error_mensaje)) && falso.peticiones.length === 0, 'Meta rechazó la plantilla con el envío en cola: NO sale nada y dice por qué', f6.map((f) => f.error_mensaje));
    const rechazada = await crearEnvio({});
    ok(rechazada.status === 400, 'y ya no se puede crear otro con ella', rechazada.status);
    await api('PUT', `${WAPI}/plantillas/${P_BASE}`, { ...pBase, meta_estado: 'aprobada' }, admin.id);

    falso.peticiones.length = 0;
    const c7 = await crearProgramado({ nombre: 'Prueba C7', filtros: { lider_id: lidA, territorio_id: bB } });
    const C7 = c7.cuerpo.campanaId;
    await q(`UPDATE complementos_campana SET activo = 0 WHERE clave = 'whatsapp_masivo'`); C.invalidar();
    await despachar(C7); await final(C7);
    const f7 = await filasDe(C7);
    ok(falso.peticiones.length === 0 && f7.filter((f) => f.estado === 'omitido' && /se apagó/.test(f.error_mensaje)).length === 2, 'apagan el complemento con el envío en cola: NO sale nada y dice «se apagó»', f7.map((f) => f.estado + ':' + f.error_mensaje));
    await q(`UPDATE complementos_campana SET activo = 1 WHERE clave = 'whatsapp_masivo'`); C.invalidar();

    falso.peticiones.length = 0;
    const c8 = await crearProgramado({ nombre: 'Prueba C8', plantilla_id: P_LUGAR, parametros: {}, filtros: { lider_id: lidA, territorio_id: bA } });
    const C8 = c8.cuerpo.campanaId;
    ok(c8.status === 200 && c8.cuerpo.con_envio === 2, 'plantilla con {puesto} y {mesa}: 2 mensajes (a1 y a2)', c8.cuerpo);
    await q('UPDATE votantes SET mesa_votacion = NULL WHERE id = ?', [a1]);
    await despachar(C8); await final(C8);
    const f8 = await filasDe(C8);
    ok(f8.find((f) => f.destinatario_id === a1).estado === 'sin_lugar_votacion' && f8.find((f) => f.destinatario_id === a2).estado === 'enviado', 'a1 perdió su mesa antes del envío: «sin puesto o mesa», sin mandarle el mensaje en blanco; a2 sale', f8.map((f) => f.estado));
    ok(falso.peticiones.length === 1 && falso.peticiones[0].body.body['2'].value === 'Colegio Central' && falso.peticiones[0].body.body['3'].value === '6', 'a2 recibe su puesto y su mesa en las variables 2 y 3', falso.peticiones[0] && falso.peticiones[0].body.body);
    await q('UPDATE votantes SET mesa_votacion = 5 WHERE id = ?', [a1]);

    falso.peticiones.length = 0;
    const c9 = await crearProgramado({ nombre: 'Prueba C9', filtros: { lider_id: lidA, territorio_id: bA } });
    const C9 = c9.cuerpo.campanaId;
    await franja(ini, ini + 1);
    await despachar(C9);
    ok(await esperarHasta(async () => (await q('SELECT estado FROM comunicaciones_campanas WHERE id = ?', [C9]))[0].estado === 'borrador'), 'se cerró la franja con el envío en cola: la campaña vuelve a «borrador»');
    const camp9 = (await q('SELECT estado, programado_para > NOW() AS futuro FROM comunicaciones_campanas WHERE id = ?', [C9]))[0];
    ok(camp9.futuro === 1 && (await filasDe(C9, 'pendiente')).length === 2 && falso.peticiones.length === 0, 'reprogramada para la apertura, las filas siguen «pendiente» y NO salió nada', camp9);
    await franja(0, 24);
    await despachar(C9);
    ok(await final(C9) && (await filasDe(C9, 'enviado')).length === 2, 'abierta la franja, sale completo (2 mensajes)');

    console.log('\n    Créditos');
    const c10 = await crearProgramado({ nombre: 'Prueba C10' });
    const C10 = c10.cuerpo.campanaId;
    let cu = await cuota();
    await libro.query('UPDATE sms_cuota SET creditos_asignados = ? WHERE campana_id = ?', [cu.c + 2, CAMPANA_LIBRO]);
    falso.peticiones.length = 0;
    await despachar(C10); await final(C10);
    const f10 = await filasDe(C10);
    ok(f10.filter((f) => f.estado === 'enviado').length === 2 && f10.filter((f) => f.estado === 'fallido' && /no tiene créditos|Se acabaron los créditos/.test(f.error_mensaje)).length === 2 && falso.peticiones.length === 2,
      'solo quedan 2 créditos de 4: salen 2 y las otras 2 quedan «fallido: no tiene créditos» (no se intentan)', f10.map((f) => f.estado));
    cu = await cuota();
    await libro.query('UPDATE sms_cuota SET creditos_asignados = ? WHERE campana_id = ?', [cu.c + 1, CAMPANA_LIBRO]);
    const sinSaldo = await crearEnvio({});
    ok(sinSaldo.status === 400 && /necesita 4 crédito/.test(sinSaldo.cuerpo.error), 'crear un envío que necesita 4 con 1 disponible → 400 «necesita 4 crédito(s)»', sinSaldo.cuerpo);
    await libro.query('UPDATE sms_cuota SET creditos_asignados = 1000 WHERE campana_id = ?', [CAMPANA_LIBRO]);
    await libro.query('UPDATE sms_cuota SET limite_diario = 3 WHERE campana_id = ?', [CAMPANA_LIBRO]);
    const limDia = await crearEnvio({});
    ok(limDia.status === 400 && /límite diario/.test(limDia.cuerpo.error), 'con el límite diario casi agotado, ahora mismo → 400', limDia.cuerpo);
    await libro.query('UPDATE sms_cuota SET limite_diario = 0 WHERE campana_id = ?', [CAMPANA_LIBRO]);

    console.log('\n    La solicitud de consentimiento (C11)');
    falso.peticiones.length = 0;
    const c11 = await crearEnvio({ nombre: 'Prueba C11', plantilla_id: P_SOL, parametros: {} });
    const C11 = c11.cuerpo.campanaId;
    ok(c11.status === 200 && c11.cuerpo.con_envio === 2 && await final(C11), 'sale a quien no ha respondido y firmó: a4 y a9');
    ok(falso.peticiones.length === 2 && falso.peticiones.every((x) => x.query['template-id'] === `tpl_solicitud_${sello}`), 'con el id de la plantilla de solicitud');
    const marcado = await q('SELECT id, TIMESTAMPDIFF(SECOND, whatsapp_solicitud_en, NOW()) AS seg FROM votantes WHERE id IN (?, ?)', [a4, a9]);
    ok(marcado.length === 2 && marcado.every((m) => m.seg !== null && m.seg < 120), 'quedó anotado cuándo se les pidió (whatsapp_solicitud_en)', marcado);
    ok((await ficha(a4)).consentimiento_whatsapp === null && (await ficha(a9)).consentimiento_whatsapp === null, 'y SIGUEN en «sin respuesta»: pedir el consentimiento no es tenerlo');
    const otra = await crearEnvio({ nombre: 'Prueba C11 repetida', plantilla_id: P_SOL, parametros: {} });
    ok(otra.status === 400 && /Nadie puede recibir/.test(otra.cuerpo.error) && /30 días/.test(otra.cuerpo.error), 'repetir la solicitud antes de 30 días → 400 «Nadie puede recibir… hace menos de 30 días»', otra.cuerpo);
    const env11 = Object.fromEntries((await filasDe(C11, 'enviado')).map((f) => [f.destinatario_id, f]));

    /* ======================================================================================================================= 9 */
    console.log('\n[9] El webhook: estado de entrega');
    const registro = []; const logOrig = console.log; const warnOrig = console.warn;
    console.log = (...a) => { registro.push(a.join(' ')); logOrig(...a); };
    const tok = await tokenActual();
    const e1 = env1.find((f) => f.destinatario_id === a1); const e2 = env1.find((f) => f.destinatario_id === a2); const e3 = env1.find((f) => f.destinatario_id === a3); const e4 = env1.find((f) => f.destinatario_id === a15);
    const estadoDe = async (id) => (await q('SELECT entrega_estado, entrega_en, entrega_error FROM comunicaciones_envios WHERE id = ?', [id]))[0];
    ok((await aviso('estado', { messageId: e1.proveedor_msg_id, status: 'delivered', timestamp: Math.floor(Date.now() / 1000) }, tok)).status === 200 && (await estadoDe(e1.id)).entrega_estado === 'entregado' && (await estadoDe(e1.id)).entrega_en,
      '«delivered» → entregado, con su hora');
    await aviso('estado', { messageId: e1.proveedor_msg_id, status: 'read' }, tok);
    ok((await estadoDe(e1.id)).entrega_estado === 'leido', '«read» → leído');
    await aviso('estado', { messageId: e1.proveedor_msg_id, status: 'delivered' }, tok);
    ok((await estadoDe(e1.id)).entrega_estado === 'leido', 'un «delivered» tardío NO retrocede un «leído»');
    await aviso('estado', { messageId: e1.proveedor_msg_id, status: 'failed', errorDetails: { errorCode: 131026, errorTitle: 'Message undeliverable' } }, tok);
    ok((await estadoDe(e1.id)).entrega_estado === 'leido', 'ni un «failed» tardío lo pisa');
    await aviso('estado', { data: { messageId: e2.proveedor_msg_id, status: 'DELIVERED' } }, tok);
    ok((await estadoDe(e2.id)).entrega_estado === 'entregado', 'el mismo aviso en otra forma ({data:{messageId,status}}) también se entiende');
    await aviso('estado', { messageId: e3.proveedor_msg_id, status: 'failed', errorDetails: { errorCode: 131026, errorTitle: 'Message undeliverable' } }, tok);
    const x3 = await estadoDe(e3.id);
    ok(x3.entrega_estado === 'fallido' && /^131026 — .*no usa WhatsApp/.test(x3.entrega_error) && /Message undeliverable/.test(x3.entrega_error), '«failed» → fallido con el motivo de Meta TRADUCIDO («131026 — … no usa WhatsApp…»)', x3);
    await aviso('entrante', { event: 'message_status', messageId: e4.proveedor_msg_id, status: 'delivered' }, tok);
    ok((await estadoDe(e4.id)).entrega_estado === 'entregado', 'el estado también llega por la dirección de «entrante» y se aplica');
    const conocido = await aviso('estado', { messageId: 'wamid.QUE_NO_ES_DE_WHATSAPP_MASIVO', status: 'delivered' }, tok);
    ok(conocido.status === 200, 'un aviso de otro mensaje (de un SMS, por ejemplo) sigue su camino de siempre');
    ok(registro.some((l) => /AVISO DE ESTADO #\d+/.test(l)), 'los primeros avisos quedan CRUDOS en el log (para ver cómo los manda Onurix de verdad)');

    console.log('\n[10] El webhook: botones «Acepto» y «No quiero recibir más»');
    let n = 0;
    const entrante = (tel, extra) => aviso('entrante', { event: 'inbound_message', messageId: `wamid.ENTRA${sello}_${++n}`, fromWhatsAppNumber: '57' + tel, ...extra }, tok);
    const respuestasDe = (tel) => q('SELECT * FROM comunicaciones_respuestas WHERE de_contacto LIKE ? ORDER BY id', [`%${tel}`]);
    const botonAcepto = (ctx) => ({ type: 'button', text: BOTONES.acepta, button: { text: BOTONES.acepta, payload: BOTONES.acepta }, ...(ctx ? { context: { id: ctx } } : {}) });

    const r4 = await entrante(T(4), botonAcepto(env11[a4].proveedor_msg_id));
    const v4 = await ficha(a4);
    ok(r4.status === 200 && v4.consentimiento_whatsapp === 1 && v4.consentimiento_whatsapp_origen === 'boton_whatsapp' && v4.consentimiento_whatsapp_fecha, '«Acepto» (atribuido por el mensaje al que respondió): consentimiento_whatsapp = 1, origen «botón» y fecha', v4);
    ok(v4.consentimiento_confirmado_canal === 'whatsapp' && v4.consentimiento_confirmado_en, 'y queda confirmado por el canal «whatsapp»');
    const ra = (await respuestasDe(T(4)))[0];
    ok(ra && ra.accion === 'acepta_whatsapp' && ra.envio_id === env11[a4].id && ra.votante_id === a4 && ra.canal === 'whatsapp' && /Acepto recibir mensajes/.test(ra.payload || ''), 'se guarda la respuesta: acción, envío al que contestó, la ficha y el aviso CRUDO', ra && { a: ra.accion, e: ra.envio_id, p: (ra.payload || '').slice(0, 80) });
    const fecha1 = String(v4.consentimiento_whatsapp_fecha);
    await dormir(1300);
    await entrante(T(4), botonAcepto(env11[a4].proveedor_msg_id));
    const v4b = await ficha(a4);
    ok(v4b.consentimiento_whatsapp === 1 && String(v4b.consentimiento_whatsapp_fecha) === fecha1 && v4b.consentimiento_whatsapp_origen === 'boton_whatsapp', 'un «Acepto» REPETIDO no cambia la fecha ni el origen', { antes: fecha1, despues: String(v4b.consentimiento_whatsapp_fecha) });
    const idDup = `wamid.REINTENTO${sello}`;
    await aviso('entrante', { event: 'inbound_message', messageId: idDup, fromWhatsAppNumber: '57' + T(4), ...botonAcepto() }, tok);
    await aviso('entrante', { event: 'inbound_message', messageId: idDup, fromWhatsAppNumber: '57' + T(4), ...botonAcepto() }, tok);
    ok((await q(`SELECT COUNT(*) AS n FROM comunicaciones_respuestas WHERE twilio_sid = ?`, [idDup]))[0].n === 1, 'si Onurix REINTENTA el mismo aviso, la respuesta no se duplica');

    const r9 = await entrante(T(9), botonAcepto());
    const v9 = await ficha(a9); const ra9 = (await respuestasDe(T(9)))[0];
    ok(r9.status === 200 && v9.consentimiento_whatsapp === 1 && ra9.envio_id === env11[a9].id, '«Acepto» SIN el mensaje citado: se atribuye al último WhatsApp masivo enviado a ese celular (últimos 30 días)', ra9);
    await entrante(T(16), botonAcepto());
    const v16 = await ficha(b16); const v17 = await ficha(b17); const r16 = (await respuestasDe(T(16)))[0];
    ok(v16.consentimiento_whatsapp === null && v17.consentimiento_whatsapp === null && r16 && r16.accion === 'ninguna' && r16.votante_id === null,
      '«Acepto» de un celular con DOS fichas y sin envío al que atribuirlo: NO se le marca a ninguna (queda guardado para que lo vea una persona)', r16 && r16.accion);

    const antesSms = await q('SELECT id, consentimiento_sms, consentimiento_email, no_contactar FROM votantes WHERE id IN (?, ?)', [a1, a14]);
    await entrante(T(1), { type: 'button', text: BOTONES.baja, button: { text: BOTONES.baja, payload: BOTONES.baja } });
    const despBaja = await q('SELECT id, consentimiento_whatsapp AS wa, consentimiento_whatsapp_origen AS origen, consentimiento_whatsapp_fecha AS fecha, consentimiento_sms, consentimiento_email, no_contactar FROM votantes WHERE id IN (?, ?)', [a1, a14]);
    ok(despBaja.length === 2 && despBaja.every((f) => f.wa === 0 && f.origen === 'boton_whatsapp' && f.fecha), '«No quiero recibir más»: consentimiento_whatsapp = 0 en TODAS las fichas de ese celular (a1 y a14)', despBaja);
    ok(despBaja.every((f, i) => f.no_contactar === antesSms[i].no_contactar && f.no_contactar === 0 && f.consentimiento_sms === antesSms[i].consentimiento_sms && f.consentimiento_email === antesSms[i].consentimiento_email),
      'SIN tocar no_contactar, el SMS ni el correo: se sale de WhatsApp, no de todo', { antesSms, despBaja });
    const rb = (await respuestasDe(T(1))).find((r) => r.accion === 'baja_whatsapp');
    ok(rb && rb.envio_id && /No quiero recibir más/.test(rb.payload), 'queda la respuesta «baja_whatsapp» con su envío y el aviso crudo');
    const pvDesp = await previa(P_BASE);
    ok(pvDesp.total === 5 && pvDesp.excluidos.retiro_whatsapp === 3, 'y de inmediato queda fuera de la lista (a1, a6 y a14 → «dijo que no»); siguen a2, a3, a4, a9 y a15', { t: pvDesp.total, e: pvDesp.excluidos });
    const pvSolDesp = await previa(P_SOL);
    ok(pvSolDesp.excluidos.retiro_whatsapp === 3, 'ni siquiera la solicitud de consentimiento le llega', pvSolDesp.excluidos);

    await entrante(T(15), { type: 'button', title: '¡No quiero recibir MÁS!' });
    ok((await ficha(a15)).consentimiento_whatsapp === 0, 'el botón se reconoce por su texto aunque cambien mayúsculas, tildes y signos (sin payload)');
    await entrante(T(3), { type: 'text', message: 'Sí quiero recibir más información' });
    const v3 = await ficha(a3);
    ok(v3.consentimiento_whatsapp === 1 && v3.no_contactar === 0, 'un texto parecido pero NO igual a un botón no se toma por baja: «Sí quiero recibir más…» no toca nada', v3);
    const rt = (await respuestasDe(T(3)))[0];
    ok(rt && rt.accion === 'ninguna' && rt.envio_id, 'se guarda como respuesta normal, atada al envío al que contestó', rt && { a: rt.accion, e: rt.envio_id });

    await entrante(T(2), { type: 'text', message: 'BAJA' });
    const v2 = await ficha(a2); const rbaja = (await respuestasDe(T(2)))[0];
    ok(v2.no_contactar === 1 && rbaja.accion === 'baja', 'el texto libre «BAJA» sigue siendo la baja GLOBAL de siempre (no_contactar = 1)', { nc: v2.no_contactar, a: rbaja && rbaja.accion });
    ok(v2.consentimiento_whatsapp === 1, 'sin cambiar su consentimiento de WhatsApp: son dos cosas distintas');
    ok(rbaja.envio_id, 'y la respuesta queda atada al último WhatsApp masivo que recibió');

    await q(`UPDATE complementos_campana SET activo = 0 WHERE clave = 'whatsapp_masivo'`); C.invalidar();
    await q('UPDATE votantes SET consentimiento_whatsapp = 1 WHERE id = ?', [a3]);
    const rApagado = await entrante(T(3), { type: 'button', text: BOTONES.baja, button: { text: BOTONES.baja, payload: BOTONES.baja } });
    ok(rApagado.status === 200 && (await ficha(a3)).consentimiento_whatsapp === 0, 'con el complemento APAGADO el botón «No quiero recibir más» se honra igual: una baja nunca se rechaza');
    await q(`UPDATE complementos_campana SET activo = 1 WHERE clave = 'whatsapp_masivo'`); C.invalidar();

    await q('UPDATE votantes SET no_contactar = 1, consentimiento_whatsapp = NULL WHERE id = ?', [a5]);
    await entrante(T(5), botonAcepto());
    const v5 = await ficha(a5);
    ok(v5.consentimiento_whatsapp === null && v5.no_contactar === 1, 'quien pidió la baja global y toca «Acepto»: NO se reactiva solo (eso lo decide una persona)', v5);
    ok(registro.some((l) => /BOTÓN #\d+/.test(l)), 'los primeros botones quedan CRUDOS en el log');
    console.log = logOrig; console.warn = warnOrig;

    const log = await entrante(T(50), { type: 'text', message: 'hola, gracias' });
    ok(log.status === 200, 'un mensaje de alguien que no está en el catálogo se acepta y se guarda sin romper nada');

    /* ======================================================================================================================= 11 */
    console.log('\n[11] Ficha del votante, filtro y corrección manual');
    const lista = async (valor) => (await api('GET', `/api/votantes?whatsapp=${valor}&limit=200&lider_id=${lidA}`, null, admin.id)).cuerpo;
    const ids = (r) => (r.data || []).map((v) => v.id);
    const acepta = await lista('acepta'); const noQuiere = await lista('no_quiere'); const sinResp = await lista('sin_respuesta');
    ok(ids(acepta).includes(a4) && ids(acepta).includes(a9) && ids(acepta).includes(a2) && !ids(acepta).includes(a1) && acepta.data.every((v) => v.consentimiento_whatsapp === 1), 'filtro «Acepta»: todos con consentimiento_whatsapp = 1', ids(acepta));
    ok(ids(noQuiere).includes(a1) && ids(noQuiere).includes(a6) && ids(noQuiere).includes(a14) && noQuiere.data.every((v) => v.consentimiento_whatsapp === 0), 'filtro «No quiere»: los que tocaron «No quiero recibir más» o dijeron que no', ids(noQuiere));
    ok(ids(sinResp).includes(a8) && !ids(sinResp).includes(a4) && sinResp.data.every((v) => v.consentimiento_whatsapp === null), 'filtro «Sin respuesta»: los NULL');
    // ORDEN 179 (parche 394): el filtro se llama «WhatsApp masivo» y las cifras cuadran contra la base: Todos = Aceptó + No quiere + Sin respuesta.
    // Los votantes de prueba se insertaron a mano, sin la fecha ni el origen de la respuesta (solo los que pasaron por el botón o la corrección los tienen): se los damos a los que faltan.
    await q(`UPDATE votantes SET consentimiento_whatsapp_fecha = NOW(), consentimiento_whatsapp_origen = 'formulario' WHERE lider_id = ? AND consentimiento_whatsapp IS NOT NULL AND consentimiento_whatsapp_fecha IS NULL`, [lidA]);
    const cuentaBase = async (cond) => Number((await q(`SELECT COUNT(*) AS n FROM votantes WHERE lider_id = ? AND ${cond}`, [lidA]))[0].n);
    const [nAcepto, nNoQuiere, nSinResp, nTodos] = [await cuentaBase('consentimiento_whatsapp = 1'), await cuentaBase('consentimiento_whatsapp = 0'), await cuentaBase('consentimiento_whatsapp IS NULL'), await cuentaBase('1 = 1')];
    const todosLista = await lista('');
    ok(Number(acepta.total) === nAcepto && Number(noQuiere.total) === nNoQuiere && Number(sinResp.total) === nSinResp && Number(todosLista.total) === nTodos && nAcepto + nNoQuiere + nSinResp === nTodos && nAcepto > 0 && nNoQuiere > 0 && nSinResp > 0,
      `cifras exactas del filtro «WhatsApp masivo»: Todos ${nTodos} = Aceptó ${nAcepto} + No quiere ${nNoQuiere} + Sin respuesta ${nSinResp}`, { acepta: acepta.total, noQuiere: noQuiere.total, sinResp: sinResp.total, todos: todosLista.total });
    console.log(`    (cifras de esta corrida: Todos ${nTodos} · Aceptó ${nAcepto} · No quiere ${nNoQuiere} · Sin respuesta ${nSinResp})`);
    const exportar = async (valor) => {
      const r = await api('GET', `/api/votantes/exportar-excel?lider_id=${lidA}${valor ? '&whatsapp=' + valor : ''}`, null, admin.id);
      const XL = require('xlsx'); const libro = XL.read(r.buf, { type: 'buffer' });
      return { status: r.status, columnas: (XL.utils.sheet_to_json(libro.Sheets.Votantes, { header: 1 })[0] || []), filas: XL.utils.sheet_to_json(libro.Sheets.Votantes) };
    };
    const xTodos = await exportar(''); const xAc = await exportar('acepta'); const xNo = await exportar('no_quiere'); const xSin = await exportar('sin_respuesta');
    ok(xTodos.status === 200 && xTodos.columnas.includes('WhatsApp masivo') && xTodos.columnas.includes('Fecha WhatsApp masivo') && xTodos.filas.length === nTodos, `Excel: trae las columnas «WhatsApp masivo» y «Fecha WhatsApp masivo» y ${nTodos} filas sin filtro`, { c: xTodos.columnas.slice(-3), f: xTodos.filas.length });
    ok(xAc.filas.length === nAcepto && xAc.filas.every((f) => f['WhatsApp masivo'] === 'Aceptó' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(f['Fecha WhatsApp masivo'] || '')), `Excel con el filtro «Aceptó»: ${nAcepto} filas, todas «Aceptó» y con su fecha (antes el servidor ignoraba el filtro y sacaba a todos)`, xAc.filas.slice(0, 2));
    ok(xNo.filas.length === nNoQuiere && xNo.filas.every((f) => f['WhatsApp masivo'] === 'No quiere' && /^\d{4}-/.test(f['Fecha WhatsApp masivo'] || '')), `Excel con «No quiere»: ${nNoQuiere} filas, todas «No quiere» y con su fecha`);
    ok(xSin.filas.length === nSinResp && xSin.filas.every((f) => f['WhatsApp masivo'] === 'Sin respuesta' && (f['Fecha WhatsApp masivo'] || '') === ''), `Excel con «Sin respuesta»: ${nSinResp} filas, todas «Sin respuesta» y SIN fecha`);
    const mezcla = xTodos.filas.reduce((m, f) => { m[f['WhatsApp masivo']] = (m[f['WhatsApp masivo']] || 0) + 1; return m; }, {});
    ok(mezcla['Aceptó'] === nAcepto && mezcla['No quiere'] === nNoQuiere && mezcla['Sin respuesta'] === nSinResp, 'y el Excel completo reparte igual que la base', mezcla);
    const detalle = await api('GET', `/api/votantes/${a4}`, null, admin.id);
    ok(detalle.cuerpo.consentimiento_whatsapp === 1 && detalle.cuerpo.consentimiento_whatsapp_origen === 'boton_whatsapp' && detalle.cuerpo.consentimiento_whatsapp_fecha, 'la ficha trae el estado, el origen y la fecha', detalle.cuerpo && { o: detalle.cuerpo.consentimiento_whatsapp_origen });
    const sinMotivo = await api('PUT', `/api/votantes/${a8}/consentimiento-whatsapp`, { valor: 1, motivo: '' }, admin.id);
    ok(sinMotivo.status === 400 && /motivo/i.test(sinMotivo.cuerpo.error), 'la corrección sin motivo → 400');
    const valorMalo = await api('PUT', `/api/votantes/${a8}/consentimiento-whatsapp`, { valor: 7, motivo: 'lo pidió por teléfono' }, admin.id);
    ok(valorMalo.status === 400, 'un valor que no es 1, 0 ni vacío → 400');
    for (const [quien, id] of [['asistente', asistente], ['coordinador', coord], ['líder', lidA]]) {
      const r = await api('PUT', `/api/votantes/${a8}/consentimiento-whatsapp`, { valor: 1, motivo: 'lo pidió por teléfono' }, id);
      ok(r.status === 403, `${quien} no puede corregirlo → 403 (solo el administrador)`, r.status);
    }
    const corr = await api('PUT', `/api/votantes/${a8}/consentimiento-whatsapp`, { valor: 1, motivo: 'lo pidió por teléfono el 02/12' }, admin.id);
    const v8 = await ficha(a8);
    ok(corr.status === 200 && v8.consentimiento_whatsapp === 1 && v8.consentimiento_whatsapp_origen === 'manual' && v8.consentimiento_whatsapp_fecha, 'el administrador lo corrige con motivo: 1, origen «manual» y fecha', v8);
    const aud = (await q(`SELECT detalle FROM auditoria WHERE accion = 'consentimiento_whatsapp_manual' AND usuario_id = ? ORDER BY id DESC LIMIT 1`, [admin.id]))[0];
    ok(aud && /sin respuesta → acepta/.test(aud.detalle) && /lo pidió por teléfono el 02\/12/.test(aud.detalle), 'queda auditado: antes → después y el motivo', aud);
    ok((await ficha(a8)).no_contactar === 0, 'corregir el consentimiento no toca no_contactar');
    const vuelve = await api('PUT', `/api/votantes/${a8}/consentimiento-whatsapp`, { valor: null, motivo: 'se anotó por error' }, admin.id);
    const v8b = await ficha(a8);
    ok(vuelve.status === 200 && v8b.consentimiento_whatsapp === null && v8b.consentimiento_whatsapp_fecha === null && v8b.consentimiento_whatsapp_origen === null, 'y se puede devolver a «sin respuesta»');

    /* ======================================================================================================================= 12 */
    console.log('\n[12] Informe de la campaña y su Excel');
    const inf1 = await api('GET', `${WAPI}/campanas/${C1}/informe`, null, admin.id);
    const i1 = inf1.cuerpo;
    ok(inf1.status === 200 && i1.enviados === 4 && i1.total === 14 && i1.creditos === 4, 'informe de C1: 4 enviados, 14 en total, 4 créditos', i1 && { e: i1.enviados, t: i1.total });
    ok(i1.entregados === 3 && i1.leidos === 1 && i1.fallidos === 1, 'entregados 3 (a1 leído, a2 y a15 entregados), leídos 1, fallidos 1 (a3 con el error de Meta)', { e: i1.entregados, l: i1.leidos, f: i1.fallidos });
    ok(i1.motivos_fallo.some((m) => /131026/.test(m.motivo) && m.n === 1), 'el motivo de la entrega fallida sale TRADUCIDO en el informe', i1.motivos_fallo);
    const sumaDe = (est) => i1.no_enviados.filter((m) => m.estado === est).reduce((a, m) => a + m.n, 0);
    ok(sumaDe('dado_de_baja') === 2 && sumaDe('sin_autorizacion') === 6 && i1.no_enviados.every((m) => m.motivo.length > 10), 'y «a quién no se le envió», agrupado con el motivo de cada grupo', i1.no_enviados);
    const inf11 = (await api('GET', `${WAPI}/campanas/${C11}/informe`, null, admin.id)).cuerpo;
    ok(inf11.enviados === 2 && inf11.aceptaron === 2 && inf11.se_salieron === 0, 'informe de la solicitud C11: 2 enviados y 2 personas ACEPTARON (a4 y a9)', { a: inf11.aceptaron, s: inf11.se_salieron });
    const envBaja = (await q(`SELECT e.campana_id FROM comunicaciones_respuestas r JOIN comunicaciones_envios e ON e.id = r.envio_id WHERE r.accion = 'baja_whatsapp' AND r.de_contacto LIKE ? LIMIT 1`, [`%${T(1)}`]))[0];
    const infBaja = (await api('GET', `${WAPI}/campanas/${envBaja.campana_id}/informe`, null, admin.id)).cuerpo;
    ok(infBaja.se_salieron >= 1, 'y «se salieron» cuenta a quien tocó «No quiero recibir más» en el envío al que contestó', infBaja.se_salieron);
    const hist = await api('GET', `${WAPI}/campanas`, null, admin.id);
    const h1 = hist.cuerpo.find((c) => c.id === C1);
    ok(hist.status === 200 && h1 && h1.enviados_real === 4 && h1.entregados === 3 && h1.leidos === 1, 'el historial trae enviados, entregados y leídos de cada envío', h1);
    ok((await api('GET', `${WAPI}/campanas/999999/informe`, null, admin.id)).status === 404, 'una campaña que no existe → 404');
    const campanaSms = (await q(`SELECT id FROM comunicaciones_campanas WHERE canal <> 'whatsapp_api' LIMIT 1`))[0];
    if (campanaSms) ok((await api('GET', `${WAPI}/campanas/${campanaSms.id}/informe`, null, admin.id)).status === 404, 'el informe de una campaña de otro canal → 404 (no se cuela)');
    const xl = await api('GET', `${WAPI}/campanas/${C1}/informe.xlsx`, null, admin.id);
    ok(xl.status === 200 && /spreadsheetml/.test(xl.tipo || ''), 'el Excel se descarga', { s: xl.status, t: xl.tipo });
    const XLSX = require('xlsx');
    const libroXl = XLSX.read(xl.buf, { type: 'buffer' });
    const detalleXl = XLSX.utils.sheet_to_json(libroXl.Sheets.Detalle);
    ok(libroXl.SheetNames.join() === 'Resumen,Detalle' && detalleXl.length === 14, 'con las hojas Resumen y Detalle, y una fila por persona (14)', { h: libroXl.SheetNames, f: detalleXl.length });
    const filaAna = detalleXl.find((f) => /Ana/.test(f.Nombre));
    ok(filaAna && filaAna.Estado === 'Enviado' && filaAna.Entrega === 'Leído', 'cada fila dice su estado y su entrega («Enviado» / «Leído»)', filaAna);
    ok(detalleXl.some((f) => f.Estado === 'Pidió no recibir más') && detalleXl.some((f) => /no usa WhatsApp/.test(f.Motivo || '')), 'y el motivo cuando no salió o no llegó');
    const resumenXl = XLSX.utils.sheet_to_json(libroXl.Sheets.Resumen, { header: 1 });
    ok(resumenXl.some((r) => r[0] === 'Enviados' && r[1] === 4) && resumenXl.some((r) => r[0] === 'Créditos gastados' && r[1] === 4), 'el resumen trae enviados y créditos gastados');
    ok(Number((await q(`SELECT COUNT(*) AS n FROM auditoria WHERE accion = 'whatsapp_masivo_exportar' AND usuario_id = ?`, [admin.id]))[0].n) === 1, 'la exportación queda auditada');
    ok((await api('GET', `${WAPI}/campanas/${C1}/informe.xlsx`, null, lidA)).status === 403, 'un líder no baja el Excel → 403');

    /* ======================================================================================================================= 13 */
    console.log('\n[13] Chromium real');
    fs.mkdirSync(SALIDA, { recursive: true });
    navegador = await lanzar();
    const p = await navegador.pagina('about:blank');
    const celular = () => p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    const escritorio = () => p.cmd('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    const entrarComo = async (id) => { await p.cmd('Network.clearBrowserCookies'); await p.cmd('Network.setCookie', { name: 'ej_usuario', value: String(id), url: base }); };
    let visita = 0;
    const erroresAcum = [];
    const ir = async (ruta, ms = 2400) => {
      try { erroresAcum.push(...await p.ev('window.__errs ? window.__errs.slice() : []')); } catch (_) { /* sin documento */ }
      const [sin, hash] = ruta.split('#');
      await p.cmd('Page.navigate', { url: base + sin + (sin.includes('?') ? '&' : '?') + 'r=' + (++visita) + (hash ? '#' + hash : '') });
      await espera(ms);
    };
    const foto = async (nombre) => {
      const r = await p.cmd('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SALIDA, nombre + '.png'), Buffer.from(r.result.data, 'base64'));
    };
    await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__errs = [];
      var ce = console.error; console.error = function () { window.__errs.push(Array.prototype.join.call(arguments, ' ')); ce.apply(console, arguments); };
      window.addEventListener('error', function (e) { window.__errs.push('error: ' + e.message); });
      window.addEventListener('unhandledrejection', function (e) { window.__errs.push('rechazo: ' + (e.reason && e.reason.message || e.reason)); });
      window.confirm = function () { return true; };
      window.alert = function (m) { window.__errs.push('alert: ' + m); };
    ` });
    const sinDesborde = () => p.ev('document.documentElement.scrollWidth <= window.innerWidth + 1');
    const errores = async () => erroresAcum.concat(await p.ev('window.__errs ? window.__errs.slice() : []'));
    const clic = (sel) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
    const texto = (sel) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e ? e.textContent.replace(/\\s+/g, ' ').trim() : null; })()`);
    const visible = (sel) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.offsetParent !== null; })()`);
    const escribir = (sel, valor) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(valor)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);

    /* ------------ el menú */
    await celular();
    await entrarComo(admin.id);
    await ir('/crm.html', 3000);
    ok(await p.ev(`Array.from(document.querySelectorAll('nav a, aside a, .sidebar a, #menu-lateral a')).some((a) => /enviar-whatsapp-masivo/.test(a.getAttribute('href') || ''))`), 'el menú lateral tiene «Enviar WhatsApp (masivo)» para el administrador');
    ok(await visible('#chip-wa-onurix') && /WhatsApp/.test((await texto('#chip-wa-onurix')) || ''), 'el CRM muestra el acceso «WhatsApp (Onurix)» junto a los canales');
    await entrarComo(asistente);
    await ir('/crm.html', 2600);
    ok(await p.ev(`Array.from(document.querySelectorAll('nav a, aside a, .sidebar a, #menu-lateral a')).some((a) => /enviar-whatsapp-masivo/.test(a.getAttribute('href') || ''))`), 'y el asistente administrativo también lo ve');
    await q(`UPDATE complementos_campana SET activo = 0 WHERE clave = 'whatsapp_masivo'`); C.invalidar();
    await entrarComo(admin.id); await ir('/crm.html', 2600);
    ok(!(await p.ev(`Array.from(document.querySelectorAll('nav a, aside a, .sidebar a, #menu-lateral a')).some((a) => /enviar-whatsapp-masivo/.test(a.getAttribute('href') || ''))`)) && !(await visible('#chip-wa-onurix')), 'con el complemento apagado no hay menú ni acceso, ni para el administrador');
    await ir('/enviar-whatsapp-masivo.html', 1500);
    ok(/Este complemento no está activo/.test((await texto('body')) || ''), 'y la pantalla dice «Este complemento no está activo»');
    await q(`UPDATE complementos_campana SET activo = 1 WHERE clave = 'whatsapp_masivo'`); C.invalidar();

    /* ------------ la pantalla, a 390×844 */
    await ir('/enviar-whatsapp-masivo.html', 3000);
    ok(/Canal listo/.test((await texto('#aviso-estado')) || '') && /cr[eé]ditos/i.test((await texto('#aviso-estado')) || ''), 'paso 0: «Canal listo» con el saldo', await texto('#aviso-estado'));
    const opciones = await p.ev(`Array.from(document.querySelectorAll('#sel-plantilla option')).map((o) => o.textContent.trim())`);
    ok(opciones.some((o) => o.includes(`Prueba · Saludo ${sello}`)) && opciones.some((o) => /solicitud de consentimiento/.test(o)) && !opciones.some((o) => o.includes('En revisión')), 'el desplegable trae SOLO las aprobadas (la «en revisión» no aparece)', opciones);
    ok(await sinDesborde(), 'paso 1 · 390 px: sin desborde horizontal');
    await foto('390-paso1-vacio');
    await escribir('#sel-plantilla', String(P_BASE)); await espera(400);
    ok(await visible('#vista-plantilla') && /\[/.test((await texto('#burbuja-cuerpo')) || ''), 'al elegir una plantilla se ve su texto con las variables marcadas');
    ok((await p.ev(`Array.from(document.querySelectorAll('#botones-plantilla .wam-boton')).map((b) => b.textContent.trim()).join('|')`)) === 'Acepto recibir mensajes|No quiero recibir más', 'y sus dos botones');
    ok(await p.ev(`document.getElementById('btn-enviar').disabled === true`), '«Enviar» está apagado hasta calcular quién lo recibe');
    await escribir('#txt-3', 'Nos vemos el sábado');
    await escribir('#f-lider', String(lidA));
    await clic('#btn-calcular'); await espera(1200);
    ok(await visible('#resultado-destinatarios') && /\d+ de \d+ personas lo recibirían/.test((await texto('#txt-total')) || ''), 'paso 2: «N de M personas lo recibirían» con el costo en créditos', await texto('#txt-total'));
    ok(await p.ev(`document.querySelectorAll('#lista-excluidos li').length >= 3`) && /Pidió no recibir/.test((await texto('#lista-excluidos')) || ''), 'y la lista de quién queda fuera y por qué', await texto('#lista-excluidos'));
    ok(await visible('#bloque-ejemplo') && /Candidata Ejemplo/.test((await texto('#ej-texto')) || '') && !/\{\{/.test((await texto('#ej-texto')) || ''), 'con un ejemplo real, sin variables sin llenar', await texto('#ej-texto'));
    ok(await p.ev(`document.getElementById('btn-enviar').disabled === false`), '«Enviar» se enciende');
    ok(await sinDesborde(), 'paso 2 · 390 px: sin desborde');
    await p.ev(`document.getElementById('paso-destinatarios').scrollIntoView()`); await espera(250);
    await foto('390-paso2');
    await escribir('#txt-3', 'Vota por la Alcaldía'); await espera(150);
    await clic('#btn-calcular'); await espera(1100);
    ok(/cargo/.test((await texto('#form-error')) || '') && await p.ev(`document.getElementById('btn-enviar').disabled === true`), 'precampaña: con «Alcaldía» aparece el aviso y «Enviar» se apaga', await texto('#form-error'));
    await escribir('#txt-3', 'Nos vemos el sábado'); await espera(150);
    await clic('#btn-calcular'); await espera(1100);
    const antesPantalla = Number((await q('SELECT COUNT(*) AS n FROM comunicaciones_campanas WHERE canal = ?', ['whatsapp_api']))[0].n);
    falso.peticiones.length = 0;
    await escribir('#in-nombre', 'Envío desde la pantalla');
    await clic('#btn-enviar'); await espera(2500);
    ok(/se está enviando a \d+ persona/.test((await texto('#form-ok')) || ''), 'enviar desde la pantalla: «se está enviando a N personas»', await texto('#form-ok'));
    ok(Number((await q('SELECT COUNT(*) AS n FROM comunicaciones_campanas WHERE canal = ?', ['whatsapp_api']))[0].n) === antesPantalla + 1 && falso.peticiones.length >= 1, 'creó UN envío y Onurix (el de mentira) recibió las llamadas', { llamadas: falso.peticiones.length });
    await espera(1500);
    ok(/Envío desde la pantalla/.test((await texto('#tbody-historial')) || ''), 'el envío aparece en el historial');
    await p.ev(`document.getElementById('tbody-historial').scrollIntoView({ block: 'center' })`); await espera(250);
    await foto('390-historial');
    await clic('[data-informe]'); await espera(1500);
    ok(await p.ev(`document.getElementById('overlay-informe').classList.contains('abierto')`) && /Enviados/.test((await texto('#inf-cuerpo')) || '') && /Entregados/.test((await texto('#inf-cuerpo')) || ''), 'el informe se abre con enviados, entregados…', (await texto('#inf-cuerpo') || '').slice(0, 160));
    ok(await sinDesborde(), 'informe · 390 px: sin desborde');
    await foto('390-informe');
    await clic('#cerrar-informe'); await espera(300);

    console.log('\n    Plantillas (solo administrador)');
    await p.ev('window.scrollTo(0, document.body.scrollHeight)'); await espera(300);
    ok(await visible('#seccion-plantillas') && await p.ev(`document.querySelectorAll('#tbody-plantillas tr').length >= 4`), 'el administrador ve la tabla de plantillas');
    await clic('#btn-nueva-plantilla'); await espera(400);
    await escribir('#pl-nombre', `Desde pantalla ${sello}`); await escribir('#pl-cuerpo', 'Hola, gracias por escribirnos.'); await escribir('#pl-boton-baja', '');
    await clic('#btn-guardar-plantilla'); await espera(900);
    ok(/botón para salirse/.test((await texto('#pl-error')) || ''), 'guardar sin el botón de baja: la pantalla muestra el motivo', await texto('#pl-error'));
    ok((await cuentaPl()) === 4, 'y no se guardó (siguen las 4 del principio)');
    await p.ev(`document.getElementById('form-plantilla').scrollIntoView({ block: 'center' })`); await espera(250);
    await foto('390-plantilla-error');
    await entrarComo(asistente); await ir('/enviar-whatsapp-masivo.html', 3000);
    ok(!(await visible('#seccion-plantillas')), 'el asistente administrativo NO ve la sección de plantillas ni de configuración');
    ok(await visible('#paso-mensaje') && await sinDesborde(), 'pero sí puede enviar (paso 1 visible, sin desborde)');

    /* ------------ Configurar CRM */
    await entrarComo(admin.id);
    await ir('/configurar-crm.html', 2600);
    await p.ev(`document.getElementById('crm-config-bloqueado').style.display = 'none'; document.getElementById('crm-config-card').style.display = 'block'; document.getElementById('crm-estado-card').style.display = 'block'; cargarWhatsappOnurix()`);
    await espera(1800);
    ok(await visible('#wa-onurix-card'), 'Configurar CRM: aparece la tarjeta «WhatsApp por Onurix»');
    const tokenCard = await p.ev(`document.getElementById('wa-url-entrante').value`);
    ok(/^https:\/\/campana\.prueba\/webhooks\/onurix\/entrante\?verify_token=[0-9a-f]{64}$/.test(tokenCard) && /\/webhooks\/onurix\/estado\?verify_token=/.test(await p.ev(`document.getElementById('wa-url-estado').value`)), 'muestra las dos direcciones del webhook con su token', tokenCard);
    ok((await p.ev(`document.getElementById('wa-sender').value`)) === 'REMITENTE393', 'y el remitente guardado');
    ok(await p.ev(`document.querySelectorAll('#wa-onurix-card [data-copiar]').length === 2`), 'cada dirección tiene su botón «Copiar»');
    ok(await sinDesborde(), 'configurar-crm · 390 px: sin desborde');
    await p.ev(`document.getElementById('wa-onurix-card').scrollIntoView()`); await espera(300);
    await foto('390-configurar');
    const tokAntes = await tokenActual();
    await clic('#wa-generar-token'); await espera(1500);
    ok((await tokenActual()) !== tokAntes && (await p.ev(`document.getElementById('wa-url-entrante').value`)).endsWith(await tokenActual()), '«Generar nuevo token» cambia el token y la dirección en pantalla');
    falso.modo = 'error';
    await escribir('#wa-prueba-plantilla', String(P_BASE)); await escribir('#wa-prueba-tel', T(91)); await escribir('#wa-prueba-textos', 'texto de prueba');
    await clic('#wa-probar'); await espera(1800);
    falso.modo = 'ok';
    ok(/Hora fuera del intervalo/i.test((await texto('#wa-prueba-resultado')) || ''), '«Enviar prueba» muestra la respuesta de Onurix TRADUCIDA', await texto('#wa-prueba-resultado'));
    await p.ev(`document.getElementById('wa-prueba-resultado').scrollIntoView({ block: 'center' })`); await espera(250);
    await foto('390-prueba-error');

    /* ------------ la ficha del votante */
    await ir('/votantes.html', 3200);
    ok((await p.ev(`document.querySelectorAll('#filtro-whatsapp option').length`)) === 4, 'Votantes: el filtro trae 4 opciones');
    ok((await p.ev(`Array.from(document.querySelectorAll('#filtro-whatsapp option')).map((o) => o.textContent.trim()).join('|')`)) === 'Todos|Aceptó|No quiere|Sin respuesta', 'con los nombres de la orden 179: Todos · Aceptó · No quiere · Sin respuesta');
    ok((await texto('label.filtro-rotulado[for="filtro-whatsapp"] > span')) === 'WhatsApp masivo', 'y el filtro se llama «WhatsApp masivo» (con su nombre a la vista, no solo «Todos»)', await texto('label.filtro-rotulado'));
    const contadorUI = async () => Number(String(await texto('#contador-resultados')).replace(/\D/g, ''));
    const filasUI = () => p.ev(`document.querySelectorAll('#tbody-votantes tr').length`);
    await escribir('#filtro-lider', String(lidA)); await espera(1500);
    ok(await contadorUI() === nTodos, `con el líder elegido y «Todos»: ${nTodos} registros (la cifra de la base)`, await texto('#contador-resultados'));
    await foto('390-votantes-todos');
    await escribir('#filtro-whatsapp', 'acepta'); await espera(1500);
    ok(await contadorUI() === nAcepto, `filtro «Aceptó»: ${nAcepto} registros`, await texto('#contador-resultados'));
    ok(await sinDesborde(), 'votantes · 390 px: sin desborde con el filtro puesto');
    ok((await p.ev(`document.querySelectorAll('#tbody-votantes .insignia-masivo.si').length`)) === await filasUI() && (await p.ev(`document.querySelectorAll('#tbody-votantes .insignia-masivo.no').length`)) === 0, 'cada fila de «Aceptó» lleva su insignia verde «Masivo ✓» y ninguna gris');
    ok((await p.ev(`(() => { const i = document.querySelector('#tbody-votantes .insignia-masivo.si'); return i.textContent.trim() + '|' + i.title; })()`)).replace(/\d{2}\/\d{2}\/\d{4}/, 'FECHA').match(/^Masivo ✓\|WhatsApp masivo: aceptó el FECHA · (por formulario|por botón|anotado a mano)$/) !== null,
      'la insignia dice «Masivo ✓» y su title trae la fecha y el origen', await p.ev(`document.querySelector('#tbody-votantes .insignia-masivo.si').title`));
    ok(await p.ev(`(() => { const td = document.querySelector('#tbody-votantes .insignia-masivo.si').closest('td'); return !!td.querySelector('.enlace-whatsapp'); })()`), 'y va en la celda del teléfono, junto al ícono de WhatsApp');
    await foto('390-votantes-filtro');
    await escribir('#filtro-whatsapp', 'no_quiere'); await espera(1500);
    ok(await contadorUI() === nNoQuiere && (await p.ev(`document.querySelectorAll('#tbody-votantes .insignia-masivo.no').length`)) === await filasUI() && (await p.ev(`document.querySelectorAll('#tbody-votantes .insignia-masivo.si').length`)) === 0,
      `filtro «No quiere»: ${nNoQuiere} registros, todos con «Masivo ✕» gris`, await texto('#contador-resultados'));
    ok(/^Masivo ✕$/.test(await p.ev(`document.querySelector('#tbody-votantes .insignia-masivo.no').textContent.trim()`)) && /^WhatsApp masivo: no quiere recibirlo el \d{2}\/\d{2}\/\d{4}/.test(await p.ev(`document.querySelector('#tbody-votantes .insignia-masivo.no').title`)), 'su title dice «no quiere recibirlo», con fecha y origen');
    await escribir('#filtro-whatsapp', 'sin_respuesta'); await espera(1500);
    ok(await contadorUI() === nSinResp && (await p.ev(`document.querySelectorAll('#tbody-votantes .insignia-masivo').length`)) === 0 && (await filasUI()) > 0, `filtro «Sin respuesta»: ${nSinResp} registros y NINGUNA insignia (en NULL no se muestra nada)`, await texto('#contador-resultados'));
    await escribir('#filtro-whatsapp', ''); await espera(1500);
    ok(await contadorUI() === nTodos, 'volver a «Todos» devuelve las cifras completas');
    await p.ev(`document.getElementById('btn-quitar-filtros-votantes').click()`); await espera(1200);
    ok((await p.ev(`document.getElementById('filtro-whatsapp').value`)) === '', '«Quitar filtros» también lo limpia');
    const fichaUI = (id) => p.ev(`(async () => { const v = await api('/votantes/${id}'); pintarConsentimiento(v); const b = document.getElementById('bloque-whatsapp-masivo'); b.scrollIntoView({ block: 'center' }); return { titulo: b.querySelector('.consent-titulo-wa').textContent.trim(), linea: document.getElementById('linea-whatsapp-masivo').textContent.replace(/\\s+/g, ' ').trim(), ayuda: b.querySelector('.consent-ayuda-wa').textContent.trim() }; })()`);
    const fa = await fichaUI(a4); await espera(250);
    await foto('390-ficha-whatsapp');
    ok(fa.titulo === 'WhatsApp masivo (Onurix)', 'la ficha: el bloque se titula «WhatsApp masivo (Onurix)»', fa.titulo);
    ok(fa.ayuda === 'Es el permiso para mensajes masivos. El líder puede escribir uno a uno desde su celular a quien no haya dicho que no.', 'y lleva la línea de ayuda exacta de la orden', fa.ayuda);
    ok(/^Estado: Aceptó el \d{2}\/\d{2}\/\d{4} · por botón$/.test(fa.linea.replace(' Corregir', '')), 'la línea dice «Estado: Aceptó el dd/mm/aaaa · por botón»', fa.linea);
    const fn = await fichaUI(a1);
    ok(/^Estado: No quiere el \d{2}\/\d{2}\/\d{4} · por botón$/.test(fn.linea.replace(' Corregir', '')), 'y la de quien se salió: «Estado: No quiere el … · por botón»', fn.linea);
    const fsn = await fichaUI(a5);
    ok(/^Estado: Sin respuesta/.test(fsn.linea), 'y la de quien nunca respondió: «Estado: Sin respuesta»', fsn.linea);
    ok(!(await p.ev(`/Estado para WhatsApp masivo|Acepta WhatsApp|No quiere WhatsApp desde/.test(document.getElementById('detalle-consentimiento').textContent)`)), 'ya no queda el texto viejo «Estado para WhatsApp masivo / Acepta WhatsApp»');
    await p.ev(`(async () => { const v = await api('/votantes/${a8}'); pintarConsentimiento(v); })()`); await espera(300);
    ok((await texto('#bloque-whatsapp-masivo .consent-titulo-wa')) === 'WhatsApp masivo (Onurix)' && /Corregir/.test((await texto('#linea-whatsapp-masivo')) || ''), 'el administrador ve «Corregir» en el bloque');
    await clic('[data-corregir-wa]'); await espera(300);
    ok((await p.ev(`Array.from(document.querySelectorAll('#wa-corr-valor option')).map((o) => o.textContent).join('|')`)) === 'Aceptó|No quiere|Sin respuesta', 'la corrección ofrece Aceptó · No quiere · Sin respuesta');
    await escribir('#wa-corr-valor', '1');
    await clic('#wa-corr-guardar'); await espera(700);
    ok(/Motivo|motivo/.test((await texto('#wa-corr-error')) || ''), 'corregir sin motivo: la ficha pide el motivo', await texto('#wa-corr-error'));
    await escribir('#wa-corr-motivo', 'lo pidió en la reunión del sábado');
    await clic('#wa-corr-guardar'); await espera(1500);
    ok(/Estado: Aceptó el \d{2}\/\d{2}\/\d{4} · anotado a mano/.test((await texto('#linea-whatsapp-masivo')) || '') && (await ficha(a8)).consentimiento_whatsapp === 1, 'con motivo: queda «Aceptó… anotado a mano» y guardado', await texto('#linea-whatsapp-masivo'));

    ok((await errores()).length === 0 && p.avisos.length === 0, 'cero errores de consola en toda la prueba a 390 px', { errs: await errores(), avisos: p.avisos });

    /* ------------ la misma pantalla en el computador */
    console.log('\n    1366×768');
    await escritorio();
    await ir('/enviar-whatsapp-masivo.html', 3000);
    ok(await visible('#paso-mensaje') && await sinDesborde(), 'paso 1 a 1366×768: visible y sin desborde');
    await escribir('#sel-plantilla', String(P_SOL)); await espera(400);
    ok(await visible('#aviso-solicitud') && /solicitud de consentimiento/.test((await texto('#aviso-solicitud')) || ''), 'la solicitud de consentimiento lo avisa en pantalla');
    await escribir('#f-lider', String(lidA)); await clic('#btn-calcular'); await espera(1200);
    ok(await visible('#resultado-destinatarios') && await sinDesborde(), 'paso 2 a 1366×768: sin desborde');
    await foto('1366-paso2');
    await p.ev('window.scrollTo(0, document.body.scrollHeight)'); await espera(300);
    ok(await visible('#seccion-plantillas'), 'las plantillas se ven al final');
    await foto('1366-plantillas');
    await ir('/configurar-crm.html', 2400);
    await p.ev(`document.getElementById('crm-config-bloqueado').style.display = 'none'; document.getElementById('crm-config-card').style.display = 'block'; document.getElementById('crm-estado-card').style.display = 'block'; cargarWhatsappOnurix()`);
    await espera(1500);
    await p.ev(`document.getElementById('wa-onurix-card').scrollIntoView()`); await espera(300);
    ok(await visible('#wa-onurix-card') && await sinDesborde(), 'configurar-crm a 1366×768: sin desborde');
    await foto('1366-configurar');
    await ir('/crm.html', 3000);
    ok(await visible('#chip-wa-onurix') && await sinDesborde(), 'crm.html a 1366×768: el acceso se ve y no hay desborde');
    await foto('1366-crm');
    const errs2 = await errores();
    ok(errs2.length === 0 && p.avisos.length === 0, 'cero errores de consola a 1366×768', { errs2, avisos: p.avisos });

    console.log(`\n${fallos === 0 ? 'TODO BIEN' : fallos + ' FALLA(S)'} — capturas en ${SALIDA}`);
  } catch (err) {
    fallos++;
    console.log('  FALLA la prueba se cayó:', err && err.stack ? err.stack.split('\n').slice(0, 8).join('\n') : err);
  } finally {
    // Se borra lo que se creó y se deja la base como estaba.
    try {
      if (pool) {
        const q2 = async (sql, p) => { try { await pool.query(sql, p); } catch (e) { console.log('  (limpieza:', e.message.slice(0, 120), ')'); } };
        await q2(`DELETE FROM comunicaciones_campanas WHERE canal = 'whatsapp_api' AND created_by IN (?)`, [nuevosUsuarios.length ? nuevosUsuarios : [0]]);
        await q2(`DELETE FROM comunicaciones_campanas WHERE canal = 'whatsapp_api' AND nombre LIKE 'Prueba C%'`);
        await q2(`DELETE FROM comunicaciones_campanas WHERE canal = 'whatsapp_api' AND nombre = 'Envío desde la pantalla'`);
        await q2(`DELETE FROM comunicaciones_respuestas WHERE de_contacto LIKE ?`, [`%31${sello}%`]);
        await q2(`DELETE FROM comunicaciones_respuestas WHERE twilio_sid LIKE ?`, [`%${sello}%`]);
        await q2(`DELETE FROM comunicaciones_plantillas WHERE nombre LIKE ?`, [`%${sello}%`]);
        if (nuevosVotantes.length) await q2('DELETE FROM votantes WHERE id IN (?)', [nuevosVotantes]);
        if (nuevosUsuarios.length) {
          await q2('DELETE FROM estructura WHERE usuario_id IN (?)', [nuevosUsuarios]);
          await q2('DELETE FROM auditoria WHERE usuario_id IN (?)', [nuevosUsuarios]);
          await q2('DELETE FROM usuarios WHERE id IN (?)', [nuevosUsuarios]);
        }
        await q2(`DELETE FROM auditoria WHERE accion IN ('whatsapp_masivo_token', 'whatsapp_masivo_prueba', 'whatsapp_masivo_configurar', 'whatsapp_masivo_plantilla', 'whatsapp_masivo_campana', 'whatsapp_masivo_exportar', 'consentimiento_whatsapp_manual') AND created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)`);
        if (nuevosTerritorios.length) await q2('DELETE FROM territorios WHERE id IN (?)', [nuevosTerritorios]);
        for (const f of respaldoPermisos) await q2('UPDATE permisos_rol SET permitido = ?, editar = ?, agregar = ?, importar_exportar = ? WHERE rol = ? AND modulo = ?', [f.permitido, f.editar, f.agregar, f.importar_exportar, f.rol, f.modulo]);
        if (respaldoConfigCampana) await q2('UPDATE configuracion_campana SET nombre_candidato = ?, slogan_campana = ?, cargo_aspira = ? WHERE id = 1', [respaldoConfigCampana.nombre_candidato, respaldoConfigCampana.slogan_campana, respaldoConfigCampana.cargo_aspira]);
        if (respaldoSmsConfig) await q2('UPDATE sms_config SET horario_inicio = ?, horario_fin = ? WHERE id = 1', [respaldoSmsConfig.horario_inicio, respaldoSmsConfig.horario_fin]);
        if (hayFilaComunic && respaldoComunic) await q2('UPDATE configuracion_comunicaciones SET onurix_wa_sender_id = ?, onurix_wa_webhook_token = ? WHERE id = 1', [respaldoComunic.onurix_wa_sender_id, respaldoComunic.onurix_wa_webhook_token]);
        else if (!hayFilaComunic) await q2('DELETE FROM configuracion_comunicaciones WHERE id = 1');
        await q2(`UPDATE complementos_campana SET activo = 0 WHERE clave = 'whatsapp_masivo'`);
        if (C) C.invalidar();
      }
    } catch (e) { console.log('  (no se pudo limpiar del todo:', e.message, ')'); }
    try { if (libro) { await libro.query(`DROP DATABASE IF EXISTS \`${BASE_LIBRO}\``); await libro.query(`DROP USER IF EXISTS '${USUARIO_LIBRO}'@'%'`); await libro.end(); } } catch (e) { console.log('  (no se pudo borrar el libro de prueba:', e.message, ')'); }
    if (navegador) navegador.cerrar();
    if (servidor) servidor.close();
    if (onurix) onurix.close();
    if (pool) await pool.end();
    process.exit(fallos ? 1 : 0);
  }
})();
