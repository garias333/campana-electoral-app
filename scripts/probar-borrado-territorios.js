#!/usr/bin/env node
// scripts/probar-borrado-territorios.js
//
// ORDEN 158 — NO BORRAR UN TERRITORIO QUE ESTÁ EN USO, EN LAS CATORCE COLUMNAS que guardan su id
// (config/territoriosValidacion.js → COLUMNAS_CON_TERRITORIO). Backend puro: sin Chromium, contra las rutas reales.
//
//   A. UNA INSTALACIÓN SIN LAS CUATRO COLUMNAS/TABLAS OPCIONALES (encuesta_cuotas, encuesta_respuestas,
//      usuarios.comuna_residencia_id, usuarios.territorio_residencia_id: no las crea init-db) NO REVIENTA: un territorio
//      sin uso se borra, y uno usado en `solicitudes` se niega igual.
//   B. CON LAS CATORCE PRESENTES (como en una campaña real): para CADA columna, un territorio usado SOLO ahí se niega
//      con 409, el mensaje dice en qué módulo y cuántos registros, el territorio sigue existiendo; al quitar el uso se
//      borra (200). Las cuatro que pide la orden por nombre van marcadas: solicitudes, tareas, puerta_visitas y la
//      residencia de un usuario.
//   C. Varias a la vez: el mensaje las suma («2 votantes y 1 tareas»). Un territorio con hijos se sigue negando.
//   D. «Eliminar todos»: contraseña mala → 403; con UNA fila en cada columna, por separado, se niega con 409 y
//      nombra el módulo.
//   E. MODO CATÁLOGO (`territorios` convertida en VISTA): borrar uno y «Eliminar todos» responden el 409 de siempre,
//      sin tocar nada.
//   F. Sin uso en ninguna columna, «Eliminar todos» borra (es lo último: no se deshace).
//
// USO (base desechable ya inicializada con init-db; sin Chromium, pero no hace falta correrla con otra):
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada158 node scripts/probar-borrado-territorios.js
require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) { console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';

const http = require('http');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const pool = require('../config/db');
const { sembrar } = require('./capturas/semilla');
const { crear } = require('./capturas/servidor');
const modoTerritorios = require('../config/territoriosModo');
const { COLUMNAS_CON_TERRITORIO } = require('../config/territoriosValidacion');

let fallos = 0;
function ok(cond, texto, extra) {
  if (cond) console.log('  ok   ' + texto);
  else { fallos++; console.log('  FALLA ' + texto + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 700) : '')); }
}

function pedir(base, metodo, ruta, idUsuario, cuerpo) {
  return new Promise((res, rej) => {
    const datos = cuerpo === undefined ? null : Buffer.from(JSON.stringify(cuerpo));
    const u = new URL(base + ruta);
    const headers = { Cookie: `ej_usuario=${idUsuario}` };
    if (datos) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = datos.length; }
    const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: metodo, headers }, (resp) => {
      const trozos = [];
      resp.on('data', (c) => trozos.push(c));
      resp.on('end', () => {
        const txt = Buffer.concat(trozos).toString('utf8');
        let json = null; try { json = JSON.parse(txt); } catch (_) { /* no era JSON */ }
        res({ status: resp.statusCode, json, txt });
      });
    });
    r.on('error', rej);
    if (datos) r.write(datos);
    r.end();
  });
}

(async () => {
  const ids = await sembrar(pool);
  const ADMIN = ids.admin;
  /* El administrador 1 lo deja init-db con una clave generada que nadie conoce; «Eliminar todos» pide la de ALGÚN administrador. */
  const CLAVE = 'clave-borrado-158';
  await pool.query('UPDATE usuarios SET password_hash = ? WHERE id = ?', [bcrypt.hashSync(CLAVE, 4), ADMIN]);
  const s = http.createServer(crear(pool));
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  const borrar = (id) => pedir(base, 'DELETE', `/api/territorial/territorios/${id}`, ADMIN);
  const eliminarTodo = (password) => pedir(base, 'POST', '/api/territorial/territorios/eliminar-todo', ADMIN, { password });

  /* Una conexión APARTE para armar los datos: sin llaves foráneas y sin modo estricto, porque lo que se prueba es el
     borrado del territorio, no que puerta_visitas pueda existir sin su lista. La aplicación sigue con su pool normal. */
  const cx = await mysql.createConnection({ host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  await cx.query("SET SESSION sql_mode = ''");
  await cx.query('SET FOREIGN_KEY_CHECKS = 0');
  const q = async (sql, p) => (await cx.query(sql, p))[0];

  const [[{ n: comunaId }]] = await cx.query("SELECT id AS n FROM territorios WHERE tipo = 'comuna' ORDER BY id LIMIT 1");
  let contador = 0;
  const nuevoTerritorio = async (tipo = 'barrio', padre = comunaId) =>
    (await q('INSERT INTO territorios (tipo, nombre, padre_id) VALUES (?,?,?)', [tipo, `Zona borrado 158 #${++contador}`, padre])).insertId;
  const existe = async (id) => (await q('SELECT COUNT(*) n FROM territorios WHERE id = ?', [id]))[0].n === 1;

  /* ---- cómo se pone, y se quita, UN uso en cada columna ----
     `poner(t)` deja exactamente una fila que usa el territorio `t` y devuelve cómo deshacerla. */
  const [[{ n: estructuraId }]] = await cx.query('SELECT COALESCE(MIN(id), 1) AS n FROM estructura');
  const FIXTURES = {
    'usuarios':                   (t) => usuarioCol('territorio_id', t),
    'usuarios.comuna_residencia_id':     (t) => usuarioCol('comuna_residencia_id', t),
    'usuarios.territorio_residencia_id': (t) => usuarioCol('territorio_residencia_id', t),
    'estructura':                 async (t) => { const i = (await q('INSERT INTO estructura (usuario_id, cargo, territorio_id) VALUES (?, "", ?)', [ADMIN, t])).insertId; return () => q('DELETE FROM estructura WHERE id = ?', [i]); },
    'estructura_territorios':     async (t) => { await q('INSERT INTO estructura_territorios (estructura_id, territorio_id, es_principal) VALUES (?, ?, 0)', [estructuraId, t]); return () => q('DELETE FROM estructura_territorios WHERE estructura_id = ? AND territorio_id = ?', [estructuraId, t]); },
    'votantes':                   (t, n = 1) => insertar('votantes', 'nombre, territorio_id', '"Votante 158", ?', [t], n),
    'eventos':                    (t) => insertar('eventos', 'titulo, fecha_inicio, created_by, territorio_id', '"Evento 158", NOW(), ?, ?', [ADMIN, t]),
    'finanzas_movimientos':       (t) => insertar('finanzas_movimientos', 'categoria_id, tipo, monto, fecha, registrado_por, territorio_id', '1, "", 1, CURDATE(), ?, ?', [ADMIN, t]),
    'encuesta_cuotas':            (t) => insertar('encuesta_cuotas', 'territorio_id', '?', [t]),
    'encuesta_respuestas':        (t) => insertar('encuesta_respuestas', 'territorio_id', '?', [t]),
    'puerta_listas':              (t) => insertar('puerta_listas', 'nombre, asignada_a, creada_por, territorio_id', '"Lista 158", ?, ?, ?', [ADMIN, ADMIN, t]),
    'puerta_visitas':             (t) => insertar('puerta_visitas', 'cliente_uuid, item_id, lista_id, resultado, fecha, franja, territorio_id', 'UUID(), 1, 1, "", CURDATE(), "", ?', [t]),
    'solicitudes':                (t) => insertar('solicitudes', 'cliente_uuid, categoria_id, descripcion, territorio_id', 'UUID(), 1, "Solicitud 158", ?', [t]),
    'tareas':                     (t) => insertar('tareas', 'titulo, creada_por, asignada_a, territorio_id', '"Tarea 158", ?, ?, ?', [ADMIN, ADMIN, t]),
  };
  async function usuarioCol(col, t) {
    const [[{ v }]] = await cx.query(`SELECT ${col} AS v FROM usuarios WHERE id = ?`, [ADMIN]);
    await q(`UPDATE usuarios SET ${col} = ? WHERE id = ?`, [t, ADMIN]);
    return () => q(`UPDATE usuarios SET ${col} = ? WHERE id = ?`, [v, ADMIN]);
  }
  async function insertar(tabla, columnas, valores, params, veces = 1) {
    const idsInsertados = [];
    for (let i = 0; i < veces; i++) idsInsertados.push((await q(`INSERT INTO ${tabla} (${columnas}) VALUES (${valores})`, params)).insertId);
    return () => q(`DELETE FROM ${tabla} WHERE id IN (${idsInsertados.join(',')})`);
  }

  const existenLasCatorce = async () => {
    const faltan = [];
    for (const c of COLUMNAS_CON_TERRITORIO) {
      const [[{ n }]] = await cx.query(
        `SELECT COUNT(*) n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [c.tabla, c.columna]);
      if (!n) faltan.push(`${c.tabla}.${c.columna}`);
    }
    return faltan;
  };

  /* ===================================================================== A */
  console.log('\n[A. Instalación sin las cuatro columnas opcionales: no revienta]');
  ok(COLUMNAS_CON_TERRITORIO.length === 14, 'la aplicación conoce CATORCE columnas', COLUMNAS_CON_TERRITORIO.length);
  const faltan = await existenLasCatorce();
  console.log('       ausentes en esta base recién inicializada: ' + (faltan.join(', ') || '(ninguna)'));
  ok(faltan.length === 4 && faltan.includes('encuesta_cuotas.territorio_id') && faltan.includes('usuarios.comuna_residencia_id'),
    'init-db no crea encuesta_cuotas, encuesta_respuestas ni las dos *_residencia_id (así es una instalación nueva)', faltan);
  const libre = await nuevoTerritorio();
  let r = await borrar(libre);
  ok(r.status === 200 && r.json && r.json.ok === true, 'un territorio sin uso se borra aunque falten esas tablas y columnas', r);
  ok(!(await existe(libre)), 'y ya no está');
  const usado = await nuevoTerritorio();
  const quitar = await FIXTURES.solicitudes(usado);
  r = await borrar(usado);
  ok(r.status === 409 && /1 solicitudes/.test(r.json && r.json.error), 'usado en solicitudes: se niega aunque falten esas tablas', r);
  await quitar();
  r = await borrar(usado);
  ok(r.status === 200, 'y sin el uso se borra', r);

  /* ===================================================================== B */
  console.log('\n[B. Las catorce columnas, una por una (como una campaña real)]');
  await q('CREATE TABLE IF NOT EXISTS encuesta_cuotas (id INT AUTO_INCREMENT PRIMARY KEY, territorio_id INT NULL)');
  await q('CREATE TABLE IF NOT EXISTS encuesta_respuestas (id INT AUTO_INCREMENT PRIMARY KEY, territorio_id INT NULL)');
  await q('ALTER TABLE usuarios ADD COLUMN comuna_residencia_id BIGINT NULL, ADD COLUMN territorio_residencia_id BIGINT NULL');
  ok((await existenLasCatorce()).length === 0, 'ahora la base tiene las catorce, como una campaña');
  const PEDIDAS = new Set(['solicitudes', 'tareas', 'puerta_visitas', 'usuarios.territorio_residencia_id', 'usuarios.comuna_residencia_id']);
  for (const c of COLUMNAS_CON_TERRITORIO) {
    const marca = PEDIDAS.has(c.clave) ? '  ← pedida por la orden' : '';
    const t = await nuevoTerritorio();
    const deshacer = await FIXTURES[c.clave](t);
    const neg = await borrar(t);
    ok(neg.status === 409 && !!neg.json && neg.json.referencias && neg.json.referencias[c.clave] === 1,
      `${c.tabla}.${c.columna}: usado solo ahí → 409 con la cuenta en «referencias»${marca}`, neg);
    ok(neg.json && new RegExp('1 ' + c.etiqueta.replace(/[()]/g, '\\$&')).test(neg.json.error || ''),
      `   el mensaje dice cuántos y dónde: «1 ${c.etiqueta}»`, neg.json && neg.json.error);
    ok(await existe(t), '   el territorio sigue existiendo');
    await deshacer();
    const bien = await borrar(t);
    ok(bien.status === 200 && !(await existe(t)), '   sin el uso, se borra', bien);
  }

  /* ===================================================================== C */
  console.log('\n[C. Varias a la vez, y los hijos]');
  const t3 = await nuevoTerritorio();
  const d1 = await FIXTURES.votantes(t3, 2);
  const d2 = await FIXTURES.tareas(t3);
  r = await borrar(t3);
  ok(r.status === 409 && /2 votantes y 1 tareas/.test(r.json && r.json.error), 'el mensaje suma: «2 votantes y 1 tareas»', r.json && r.json.error);
  await d1(); await d2();
  const padre = await nuevoTerritorio('comuna', (await q("SELECT id FROM territorios WHERE tipo = 'municipio' LIMIT 1"))[0].id);
  const hijo = await nuevoTerritorio('barrio', padre);
  r = await borrar(padre);
  ok(r.status === 409 && /1 territorio\(s\) que cuelgan de él/.test(r.json && r.json.error), 'con hijos sigue negándose', r.json && r.json.error);
  ok((await borrar(hijo)).status === 200 && (await borrar(padre)).status === 200, 'sin hijos, se borran');

  /* ===================================================================== D */
  console.log('\n[D. «Eliminar todos»]');
  r = await eliminarTodo('clave-equivocada');
  ok(r.status === 403, 'contraseña mala → 403', r);
  /* Se limpia TODO uso, para poder probar la columna sola. Es una base desechable. */
  for (const c of COLUMNAS_CON_TERRITORIO) {
    if (c.tabla === 'estructura_territorios' || c.tabla === 'estructura') await q(`DELETE FROM ${c.tabla} WHERE ${c.columna} IS NOT NULL`);
    else await q(`UPDATE ${c.tabla} SET ${c.columna} = NULL WHERE ${c.columna} IS NOT NULL`);
  }
  const [[{ n: totalTerr }]] = await cx.query('SELECT COUNT(*) n FROM territorios');
  const uno = (await q('SELECT id FROM territorios ORDER BY id LIMIT 1'))[0].id;
  for (const c of COLUMNAS_CON_TERRITORIO) {
    const deshacer = await FIXTURES[c.clave](uno);
    r = await eliminarTodo(CLAVE);
    ok(r.status === 409 && r.json && r.json.referencias && r.json.referencias[c.clave] === 1 && new RegExp('1 ' + c.etiqueta.replace(/[()]/g, '\\$&')).test(r.json.error || ''),
      `${c.tabla}.${c.columna}: con un solo uso ahí se niega y lo nombra`, r.json && r.json.error);
    await deshacer();
  }
  ok((await q('SELECT COUNT(*) n FROM territorios'))[0].n === totalTerr, 'ninguna de esas negativas borró nada');

  /* ===================================================================== E */
  console.log('\n[E. Modo Catálogo: no cambia nada]');
  await q('RENAME TABLE territorios TO territorios_local');
  await q(`CREATE VIEW territorios AS SELECT t.id, CAST(t.tipo AS CHAR) AS tipo, t.nombre, t.padre_id, t.created_at
             FROM territorios_local t WHERE t.id IN (SELECT id FROM territorios_local)`);
  modoTerritorios.olvidarCache();
  r = await borrar(uno);
  ok(r.status === 409 && /Catalogo Territorial/.test(r.json && r.json.error), 'borrar uno → el 409 del catálogo, el mensaje de siempre', r.json && r.json.error);
  r = await eliminarTodo(CLAVE);
  ok(r.status === 409 && /Catalogo Territorial/.test(r.json && r.json.error), '«Eliminar todos» → el mismo 409', r.json && r.json.error);
  ok((await q('SELECT COUNT(*) n FROM territorios_local'))[0].n === totalTerr, 'no se tocó ningún territorio');
  await q('DROP VIEW territorios');
  await q('RENAME TABLE territorios_local TO territorios');
  modoTerritorios.olvidarCache();

  /* ===================================================================== F */
  console.log('\n[F. Sin uso en ninguna columna, «Eliminar todos» borra]');
  r = await eliminarTodo(CLAVE);
  ok(r.status === 200 && r.json && r.json.eliminados === totalTerr, `borra los ${totalTerr}`, r);
  ok((await q('SELECT COUNT(*) n FROM territorios'))[0].n === 0, 'la tabla quedó vacía');

  await cx.end();
  s.close();
  await pool.end();
  console.log(fallos ? `\n${fallos} FALLA(S)` : '\nTodo en orden: 0 fallas.');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
