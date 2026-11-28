#!/usr/bin/env node
// scripts/probar-sin-hash-en-log.js
//
// ORDEN 156 — «No volcar el hash de contraseña al log».
//
// `console.error(err)` imprime el objeto entero de mysql2, y ahí va `err.sql` con la sentencia COMPLETA; en la tabla
// `usuarios` esa sentencia lleva `password_hash` (un bcrypt, «$2a$12$…»). Quedaba en texto plano en el log de PM2
// (se vio el 24-nov-2026 en el de c001-2027, con un correo repetido). El arreglo de agosto (`registrarErrorSinSql`,
// config/erroresUsuarios.js) solo estaba puesto en routes/usuarios.routes.js.
//
// ESTA PRUEBA fuerza un error de SQL en cada ruta que escribe `password_hash` y mira DOS cosas:
//   1. El LOG (todo lo que sale por console.error / warn / info) NO contiene «$2» ni «password_hash».
//   2. El navegador sigue recibiendo el mismo mensaje claro de siempre (el arreglo no cambia lo que ve la persona).
// y, para que no pase en vacío, comprueba que el error SÍ se registró (si el log queda vacío, la prueba no probó nada).
//
// Rutas: las tres de territorial.routes.js con INSERT INTO usuarios (POST /estructura con correo repetido; las dos
// importaciones de Excel, cuyo catch interno no registra nada) y las que se encontraron en routes/ con un catch que
// imprime el error entero: votantes (sublíder; asignar testigo), auth (cambiar y resetear contraseña) y
// usuarios (sincronizar con identificación). Los errores que no salen de un correo repetido se fuerzan con un
// disparador de la base DESECHABLE (SIGNAL), que lanza el error en el momento del INSERT/UPDATE: es el mismo
// objeto de error de mysql2, con `sql` incluido.
//
// USO (base desechable ya inicializada con init-db; no toca nada real):
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada156 node scripts/probar-sin-hash-en-log.js
require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) { console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';

const http = require('http');
const util = require('util');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const XLSX = require('xlsx');
const pool = require('../config/db');
const { sembrar } = require('./capturas/semilla');
const { crear } = require('./capturas/servidor');

// --- El log: todo lo que las rutas escriban con console.error/warn/info queda aquí, tal como lo vería PM2.
const salida = console.log.bind(console);
const LOG = [];
for (const m of ['error', 'warn', 'info']) console[m] = (...a) => { LOG.push(util.format(...a)); };
const volcado = () => LOG.join('\n');
const limpiarLog = () => { LOG.length = 0; };

let bien = 0, mal = 0;
const ok = (cond, texto, extra) => {
  if (cond) { bien++; salida('  ok  ' + texto); return; }
  mal++; salida('  FALLA ' + texto + (extra === undefined ? '' : ' → ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 260)));
};
const sinHash = (t) => !t.includes('$2') && !t.includes('password_hash');
const q = async (sql, p = []) => (await pool.query(sql, p))[0];

let base;
async function llamar(metodo, ruta, cuerpo, usuarioId) {
  const cabeceras = { Cookie: `ej_usuario=${usuarioId == null ? 1 : usuarioId}` };
  let body;
  if (cuerpo instanceof FormData) body = cuerpo;
  else if (cuerpo !== undefined) { cabeceras['Content-Type'] = 'application/json'; body = JSON.stringify(cuerpo); }
  const r = await fetch(base + '/api' + ruta, { method: metodo, headers: cabeceras, body });
  const texto = await r.text();
  let datos = null; try { datos = JSON.parse(texto); } catch (_) { /* no es JSON */ }
  return { status: r.status, datos, texto };
}
const excel = (filas) => {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas), 'Hoja1');
  const fd = new FormData();
  fd.append('archivo', new Blob([XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' })]), 'prueba.xlsx');
  return fd;
};

/** Corre `fn` con el log limpio y devuelve lo que el log recogió. */
async function conLog(fn) { limpiarLog(); const r = await fn(); return { r, log: volcado() }; }

(async () => {
  await sembrar(pool);
  const servidor = http.createServer(crear(pool));
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;

  // --- Datos de apoyo
  const [[bar]] = await pool.query("SELECT id, nombre FROM territorios WHERE tipo = 'barrio' ORDER BY id LIMIT 1");
  const [[lid]] = await pool.query("SELECT id FROM usuarios WHERE nombre = 'Laura Muestra'");
  const [[rolLider]] = await pool.query("SELECT id FROM roles WHERE nombre = 'lider'");
  const CORREO_FORZADO = 'forzar-error@prueba.test';
  const CLAVE = '482915';
  // Disparadores de la base desechable: lanzan un error de SQL con la sentencia entera (como un fallo real de MySQL).
  await q('DROP TRIGGER IF EXISTS prueba156_ins');
  await q('DROP TRIGGER IF EXISTS prueba156_upd');
  await q(`CREATE TRIGGER prueba156_ins BEFORE INSERT ON usuarios FOR EACH ROW
           BEGIN IF NEW.email = '${CORREO_FORZADO}' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'error forzado de prueba (insert)'; END IF; END`);
  await q(`CREATE TRIGGER prueba156_upd BEFORE UPDATE ON usuarios FOR EACH ROW
           BEGIN IF NEW.nombre = 'Forzar Error 156' AND NEW.password_hash <> OLD.password_hash THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'error forzado de prueba (update)'; END IF; END`);
  const hashClave = await bcrypt.hash(CLAVE, 4);
  const ins = await q(
    `INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, debe_cambiar_password)
     VALUES ('Forzar Error 156', '1000156', 'forzar.error', 'forzar156@prueba.test', ?, ?, 1, 0)`, [hashClave, rolLider.id]);
  const forzadoId = ins.insertId;
  // La contraseña del administrador de la semilla no es conocida: se le pone una para la acción que la pide (sincronizar).
  await q('UPDATE usuarios SET password_hash = ? WHERE id = 1', [await bcrypt.hash('clave-ejemplo', 4)]);

  salida('\n[0] La prueba puede ver una fuga: el log recoge lo que escriben las rutas');
  limpiarLog(); console.error({ prueba: true, sql: "INSERT INTO usuarios (password_hash) VALUES ('$2a$12$abc')" });
  ok(!sinHash(volcado()), 'control: un console.error con «sql» y «$2» SÍ se ve en el log (la prueba no es ciega)');

  salida('\n[1] territorial POST /estructura — correo repetido (INSERT INTO usuarios, línea ~1665)');
  let x = await conLog(() => llamar('POST', '/territorial/estructura', {
    nombre: 'Dup Correo 156', cargo: 'lider', numero_identificacion: '1099156001', email: 'admin@ejemplo.co', telefono: '3001560001',
    area: 'urbano', territorio_id: bar.id, territorio_ids: [bar.id] }));
  ok(x.r.status === 400 && x.r.datos && x.r.datos.error === 'Ya existe un usuario con ese email.', 'el navegador recibe el mensaje claro de siempre («Ya existe un usuario con ese email.»)', [x.r.status, x.r.texto]);
  ok(/ER_DUP_ENTRY|Duplicate entry/.test(x.log), 'el error SÍ quedó registrado (con su código y mensaje)', x.log.slice(0, 160));
  ok(sinHash(x.log), 'el log NO contiene «$2» ni «password_hash»', x.log.slice(0, 400));

  salida('\n[2] territorial POST /estructura/importar-excel — falla el INSERT INTO usuarios de una fila nueva (línea ~2924)');
  // Ojo: aquí un correo repetido NO revienta el INSERT: desde la orden 160 la fila ni llega a él (queda como error «Correo ya usado por otra persona»). Por eso el error se fuerza.
  const filaEstructura = (extra) => excel([{ Nombre: 'Forzado Estructura 156', 'Número de identificación': '1099156002', Cargo: 'lider', Teléfono: '3001560002', Área: 'Urbano', Barrio: bar.nombre, ...extra }]);
  x = await conLog(() => llamar('POST', '/territorial/estructura/importar-excel', filaEstructura({ Email: CORREO_FORZADO })));
  ok(x.r.status === 200 && x.r.datos && Array.isArray(x.r.datos.errores) && x.r.datos.errores.length === 1 && /^Error a/.test(x.r.datos.errores[0].error),
    'la fila vuelve en «errores» con el mensaje de siempre', x.r.texto);
  ok(sinHash(x.log), 'el log NO contiene «$2» ni «password_hash»', x.log.slice(0, 400));
  x = await conLog(() => llamar('POST', '/territorial/estructura/importar-excel', excel([{
    Nombre: 'Dup Estructura 156', 'Número de identificación': '1099156006', Cargo: 'lider', Email: 'admin@ejemplo.co', Teléfono: '3001560006', Área: 'Urbano', Barrio: bar.nombre }])));
  // Orden 160: una cédula NUEVA con el correo de otra persona ya no se une a su cuenta: es un error de esa fila (y el log sigue sin hash).
  ok(x.r.status === 200 && x.r.datos && x.r.datos.errores.length === 1 && /Correo ya usado por otra persona/.test(x.r.datos.errores[0].error) && sinHash(x.log), 'con un correo repetido la fila NO se une a la cuenta de otra persona (error «Correo ya usado por otra persona») y el log sigue limpio', [x.r.texto, x.log.slice(0, 200)]);

  salida('\n[3] territorial POST /testigos/importar-excel — falla el INSERT INTO usuarios de una fila nueva (línea ~3673)');
  // Ojo: aquí un correo repetido NO revienta el INSERT: desde la orden 160 la fila ni llega a él (queda como error «Correo ya usado por otra persona»). Por eso el error se fuerza.
  x = await conLog(() => llamar('POST', '/territorial/testigos/importar-excel', excel([{
    Nombre: 'Forzado Testigo 156', 'Número de identificación': '1099156003', Email: CORREO_FORZADO, Teléfono: '3001560003' }])));
  ok(x.r.status === 200 && x.r.datos && Array.isArray(x.r.datos.errores) && x.r.datos.errores.length === 1 && x.r.datos.errores[0].error === 'Error al procesar esta fila.',
    'la fila vuelve en «errores» con el mensaje de siempre', x.r.texto);
  ok(sinHash(x.log), 'el log NO contiene «$2» ni «password_hash»', x.log.slice(0, 400));
  x = await conLog(() => llamar('POST', '/territorial/testigos/importar-excel', excel([{
    Nombre: 'Dup Testigo 156', 'Número de identificación': '1099156005', Email: 'admin@ejemplo.co', Teléfono: '3001560005' }])));
  // Orden 160: una cédula NUEVA con el correo de otra persona ya no se une a su cuenta: es un error de esa fila (y el log sigue sin hash).
  ok(x.r.status === 200 && x.r.datos && x.r.datos.errores.length === 1 && /Correo ya usado por otra persona/.test(x.r.datos.errores[0].error) && sinHash(x.log), 'con un correo repetido la fila NO se une a la cuenta de otra persona (error «Correo ya usado por otra persona») y el log sigue limpio', [x.r.texto, x.log.slice(0, 200)]);

  salida('\n[4] Control: usuarios POST /usuarios con correo repetido (la ruta que ya tenía el arreglo)');
  x = await conLog(() => llamar('POST', '/usuarios', { nombre: 'Dup Admin 156', email: 'admin@ejemplo.co', rol: 'lider', numero_identificacion: '1099156004' }));
  ok(x.r.status >= 400 && x.r.datos && /correo/i.test(x.r.datos.error || ''), 'el mensaje nombra el campo repetido (el correo)', x.r.texto);
  ok(sinHash(x.log), 'el log NO contiene «$2» ni «password_hash»', x.log.slice(0, 400));

  salida('\n[5] votantes POST /:id/asignar-testigo — falla el INSERT INTO usuarios del testigo (config/testigoElectoral)');
  const [[vot]] = await pool.query('SELECT id FROM votantes ORDER BY id LIMIT 1');
  await q('UPDATE votantes SET cedula = ?, email = ? WHERE id = ?', ['1000157', CORREO_FORZADO, vot.id]);
  x = await conLog(() => llamar('POST', `/votantes/${vot.id}/asignar-testigo`, { puesto_votacion: 'Puesto 156', mesa_votacion: '1' }));
  ok(x.r.status === 500 && x.r.datos && x.r.datos.error === 'Error asignando la capacidad de testigo electoral.', 'el navegador recibe el mensaje de siempre', [x.r.status, x.r.texto]);
  ok(/error forzado de prueba/.test(x.log), 'el error SÍ quedó registrado', x.log.slice(0, 160));
  ok(sinHash(x.log), 'el log NO contiene «$2» ni «password_hash»', x.log.slice(0, 400));

  salida('\n[6] votantes POST / con categoría «sublíder» — falla el INSERT INTO usuarios de la cuenta de acceso (procesarSublider)');
  x = await conLog(() => llamar('POST', '/votantes', {
    nombre: 'Sublíder Forzado 156', categoria: 'sublider', consentimiento_autorizado: true, cedula: '1000158', email: CORREO_FORZADO, telefono: '3001560008',
    lider_id: lid.id, territorio_id: bar.id, territorio_ids: [bar.id] }));
  ok(/error forzado de prueba/.test(x.log), 'el error SÍ quedó registrado', [x.r.status, x.r.texto.slice(0, 160), x.log.slice(0, 160)]);
  ok(sinHash(x.log), 'el log NO contiene «$2» ni «password_hash»', x.log.slice(0, 400));

  salida('\n[7] auth POST /cambiar-password — falla el UPDATE password_hash');
  x = await conLog(() => llamar('POST', '/auth/cambiar-password', { passwordActual: CLAVE, passwordNueva: '739204' }, forzadoId));
  ok(x.r.status === 500 && x.r.datos && x.r.datos.error === 'Error interno al cambiar la contraseña.', 'el navegador recibe el mensaje de siempre', [x.r.status, x.r.texto]);
  ok(/error forzado de prueba/.test(x.log), 'el error SÍ quedó registrado', x.log.slice(0, 160));
  ok(sinHash(x.log), 'el log NO contiene «$2» ni «password_hash»', x.log.slice(0, 400));

  salida('\n[8] auth POST /resetear-password — falla el UPDATE password_hash');
  const token = 'token-de-prueba-156';
  await q(`INSERT INTO password_resets (usuario_id, token_hash, expira_en) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 1 HOUR))`,
    [forzadoId, crypto.createHash('sha256').update(token).digest('hex')]);
  x = await conLog(() => llamar('POST', '/auth/resetear-password', { token, nuevaPassword: '739204' }));
  ok(x.r.status === 500 && x.r.datos && x.r.datos.error === 'Error interno al restablecer la contraseña.', 'el navegador recibe el mensaje de siempre', [x.r.status, x.r.texto]);
  ok(/error forzado de prueba/.test(x.log), 'el error SÍ quedó registrado', x.log.slice(0, 160));
  ok(sinHash(x.log), 'el log NO contiene «$2» ni «password_hash»', x.log.slice(0, 400));

  salida('\n[9] usuarios POST /sincronizar-con-identificacion — falla el UPDATE de UNA persona (catch interno)');
  x = await conLog(() => llamar('POST', '/usuarios/sincronizar-con-identificacion', { password: 'clave-ejemplo' }));
  ok(x.r.status === 200 && x.r.datos && x.r.datos.ok === true && x.r.datos.fallidos >= 1, 'la respuesta cuenta la persona fallida y sigue con las demás', [x.r.status, x.r.texto]);
  ok(/error forzado de prueba/.test(x.log), 'el error SÍ quedó registrado', x.log.slice(0, 160));
  ok(sinHash(x.log), 'el log NO contiene «$2» ni «password_hash»', x.log.slice(0, 400));

  await q('DROP TRIGGER IF EXISTS prueba156_ins');
  await q('DROP TRIGGER IF EXISTS prueba156_upd');
  salida(`\n${bien} ok, ${mal} FALLA`);
  await new Promise((r) => servidor.close(r));
  await pool.end();
  process.exit(mal ? 1 : 0);
})().catch((e) => { salida('LA PRUEBA SE ROMPIÓ: ' + (e && e.stack || e)); process.exit(3); });
