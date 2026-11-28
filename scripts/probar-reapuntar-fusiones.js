#!/usr/bin/env node
// scripts/probar-reapuntar-fusiones.js
//
// ORDEN 163 — LOS TERRITORIOS FUSIONADOS. Backend puro: sin Chromium, contra las rutas y los módulos reales y un Territorios FALSO
// que solo sabe contestar GET /fusiones.
//
//   A. EL FILTRO `fusionado_en` (config/territoriosFusionados.js): la vista `territorios` trae una SEXTA columna (NULL en los normales).
//      Un id fusionado se sigue RESOLVIENDO con el nombre del que se queda, pero NINGUNA lista ni desplegable lo muestra. Con una vista
//      VIEJA (sin la columna) y en modo propio (una tabla) no se filtra y no se rompe nada.
//   A2. (ORDEN 165) LOS ELIMINADOS: un territorio que Territorios eliminó SIN duplicado tiene, en la vista, `fusionado_en` = SU PROPIO id (un
//      fusionado apunta a OTRO). Sale de las listas como un fusionado y se sigue resolviendo con lo suyo.
//   A3. (ORDEN 168) EL AVISO AMARILLO LO DECIDE LA VISTA, no la memoria: si Territorios REACTIVA un territorio eliminado, la vista lo suelta (fusionado_en
//      vuelve a NULL) y el aviso baja al siguiente cálculo, SIN reiniciar, aunque `/eliminaciones` siga listándolo. Sin la columna (vista vieja) se usa lo que
//      dijo Territorios.
//   B. EL REAPUNTADO (lib/reapuntarFusiones.js): por cada par id_viejo → id_nuevo mueve las 14 columnas en una transacción; no repite al
//      volver a correr (cursor + clave única); las cadenas A→B→C llegan a C; lo que una persona tenía en los dos territorios no choca con
//      la clave única; páginas de 1000; sin llave o en modo propio no hace nada; Territorios caído no rompe nada; una sola corrida a la
//      vez (GET_LOCK); y el log no lleva datos personales.
//
// USO (base desechable ya inicializada con init-db):
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada163 node scripts/probar-reapuntar-fusiones.js
require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) { console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';

const http = require('http');
const mysql = require('mysql2/promise');
const pool = require('../config/db');
const { sembrar } = require('./capturas/semilla');
const { crear } = require('./capturas/servidor');
const modoTerritorios = require('../config/territoriosModo');
const fusionados = require('../config/territoriosFusionados');
const { COLUMNAS_CON_TERRITORIO } = require('../config/territoriosValidacion');
const reapuntarFusiones = require('../lib/reapuntarFusiones');
const { listaDeComunas } = require('../lib/comunasDeLaCampana');
const zonas = require('../lib/zonas');
const tareas = require('../lib/tareas');
const { resolverTerritorioDesdeNombres } = require('../config/territorioResolver');

let fallos = 0;
function ok(cond, texto, extra) {
  if (cond) console.log('  ok   ' + texto);
  else { fallos++; console.log('  FALLA ' + texto + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 700) : '')); }
}

const LLAVE = 'ctc_prueba_163';

/* ---- el Territorios falso: solo /fusiones ---- */
function crearFalso() {
  const visto = { consultas: [], fusiones: [], fallar: false, llaves: [], eliminaciones: [], consultasElim: [], fallarElim: false };
  const srv = http.createServer((req, res) => {
    const llave = (req.headers.authorization || '').replace(/^Bearer /, '') || req.headers['x-api-key'] || '';
    visto.llaves.push(llave);
    const responder = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (llave !== LLAVE) return responder(401, { error: 'llave_invalida' });
    const ruta = (req.url || '').split('?')[0];
    if (req.method === 'GET' && ruta === '/fusiones') {
      visto.consultas.push(req.url);
      if (visto.fallar) return responder(500, { error: 'error_interno', mensaje: 'se cayó' });
      const q = new URL(req.url, 'http://x').searchParams;
      const desde = Date.parse(q.get('desde') || '');
      if (!Number.isFinite(desde)) return responder(400, { error: 'fecha_invalida', mensaje: 'desde' });
      const limite = Math.min(Number(q.get('limite') || 1000), 1000);
      const todas = visto.fusiones.filter((x) => !Number.isFinite(Date.parse(x.aprobada_en)) || Date.parse(x.aprobada_en) >= desde)
        .sort((a, b) => (Date.parse(a.aprobada_en) || 0) - (Date.parse(b.aprobada_en) || 0));
      return responder(200, { campana: 'campana-prueba', desde: q.get('desde'), total: todas.length, limite, fusiones: todas.slice(0, limite) });
    }
    if (req.method === 'GET' && ruta === '/eliminaciones') {
      visto.consultasElim.push(req.url);
      if (visto.fallarElim) return responder(500, { error: 'error_interno', mensaje: 'se cayó' });
      const q = new URL(req.url, 'http://x').searchParams;
      const desde = Date.parse(q.get('desde') || '');
      if (!Number.isFinite(desde)) return responder(400, { error: 'fecha_invalida', mensaje: 'desde' });
      const limite = Math.min(Number(q.get('limite') || 1000), 1000);
      const todas = visto.eliminaciones.filter((x) => Date.parse(x.aprobada_en) >= desde).sort((a, b) => Date.parse(a.aprobada_en) - Date.parse(b.aprobada_en));
      return responder(200, { campana: 'campana-prueba', desde: q.get('desde'), total: todas.length, limite, eliminaciones: todas.slice(0, limite) });
    }
    return responder(404, { error: 'no_encontrado' });
  });
  return { srv, visto };
}

function pedirJson(base, metodo, ruta, idUsuario) {
  return new Promise((res, rej) => {
    const u = new URL(base + ruta);
    const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: metodo, headers: { Cookie: `ej_usuario=${idUsuario}` } }, (resp) => {
      const trozos = [];
      resp.on('data', (c) => trozos.push(c));
      resp.on('end', () => { const txt = Buffer.concat(trozos).toString('utf8'); let json = null; try { json = JSON.parse(txt); } catch (_) { /* no era JSON */ } res({ status: resp.statusCode, json, txt }); });
    });
    r.on('error', rej);
    r.end();
  });
}

(async () => {
  const ids = await sembrar(pool);
  const ADMIN = ids.admin;
  const falso = crearFalso();
  await new Promise((r) => falso.srv.listen(0, '127.0.0.1', r));
  process.env.TERRITORIOS_API_URL = `http://127.0.0.1:${falso.srv.address().port}`;
  process.env.TERRITORIOS_API_CLAVE = LLAVE;
  const s = http.createServer(crear(pool));
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;

  /* Una conexión aparte, sin llaves foráneas y sin modo estricto, para armar datos (lo que se prueba es el reapuntado). */
  const cx = await mysql.createConnection({ host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  await cx.query("SET SESSION sql_mode = ''");
  await cx.query('SET FOREIGN_KEY_CHECKS = 0');
  const q = async (sql, p) => (await cx.query(sql, p))[0];
  const uno = async (sql, p) => (await q(sql, p))[0];
  const n = async (sql, p) => Number((await uno(sql, p)).n);

  /* Las catorce columnas, como en una campaña real (init-db no crea las cuatro opcionales). */
  await q('CREATE TABLE IF NOT EXISTS encuesta_cuotas (id INT AUTO_INCREMENT PRIMARY KEY, territorio_id INT NULL)');
  await q('CREATE TABLE IF NOT EXISTS encuesta_respuestas (id INT AUTO_INCREMENT PRIMARY KEY, territorio_id INT NULL)');
  await q('ALTER TABLE usuarios ADD COLUMN comuna_residencia_id BIGINT NULL, ADD COLUMN territorio_residencia_id BIGINT NULL');

  /* Territorios: dos municipios no hacen falta. Un municipio, una comuna y los barrios de la prueba. D es un duplicado de B con id MENOR
     (para que, sin el filtro, un LIMIT 1 por nombre lo eligiera a él). */
  const dep = (await q("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('departamento', 'Depto 163', NULL)")).insertId;
  const mun = (await q("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('municipio', 'Municipio 163', ?)", [dep])).insertId;
  const com = (await q("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('comuna', 'Comuna 163', ?)", [mun])).insertId;
  const mk = async (nombre, padre = com) => (await q("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('barrio', ?, ?)", [nombre, padre])).insertId;
  const A = await mk('Barrio Duplicado A');
  const D = await mk('Barrio Doble 163');          // duplicado de B: se fusiona
  const B = await mk('Barrio Doble 163');          // el que se queda (mismo nombre a propósito)
  const C = await mk('Barrio Destino Final C');
  const E = await mk('Barrio Eliminado 163');       // Territorios lo eliminó (sin duplicado): fusionado_en = SU id
  const F = await mk('Barrio Solo API 163');        // la vista (vieja) no lo marca, pero /eliminaciones sí

  /* ===================================================================== A. EL FILTRO */
  console.log('\n[A. La sexta columna `fusionado_en`: las listas no muestran los fusionados]');
  await q('RENAME TABLE territorios TO territorios_local');
  await q('ALTER TABLE territorios_local ADD COLUMN fusionado_en INT NULL, ADD COLUMN sucesor_id INT NULL');   // el id del que se queda (el suyo, si lo eliminaron)
  const crearVista = (conColumna) => q(`CREATE VIEW territorios AS
    SELECT t.id, CAST(t.tipo AS CHAR) AS tipo, COALESCE(s.nombre, t.nombre) AS nombre, COALESCE(s.padre_id, t.padre_id) AS padre_id, t.created_at${conColumna ? ', t.fusionado_en' : ''}
      FROM territorios_local t LEFT JOIN territorios_local s ON s.id = t.sucesor_id
     WHERE t.id IN (SELECT id FROM territorios_local)`);
  await crearVista(true);
  await q('UPDATE territorios_local SET fusionado_en = ?, sucesor_id = ? WHERE id = ?', [B, B, D]);   // D quedó fusionado en B
  await q('UPDATE territorios_local SET fusionado_en = id, sucesor_id = id WHERE id = ?', [E]);        // E, eliminado: apunta a SÍ MISMO
  modoTerritorios.olvidarCache();
  fusionados.olvidarCache();
  ok(await fusionados.hayColumnaFusionado() === true, 'el detector ve la sexta columna en la vista nueva');
  ok((await uno('SELECT nombre, fusionado_en IS NOT NULL AS f FROM territorios WHERE id = ?', [D])).nombre === 'Barrio Doble 163', 'un id FUSIONADO se sigue resolviendo, con el nombre del que se queda');
  ok(Number((await uno('SELECT padre_id FROM territorios WHERE id = ?', [D])).padre_id) === com, '…y con su padre');

  const lista = await pedirJson(base, 'GET', '/api/territorial/territorios', ADMIN);
  ok(lista.status === 200 && !lista.json.some((t) => t.id === D) && lista.json.some((t) => t.id === B), 'GET /territorios (el árbol de los desplegables): NO trae al fusionado, sí al que se queda');
  /* A2: el ELIMINADO. La sexta columna ya lo saca de las listas (fusionado_en IS NULL): no hace falta tocar ninguna lista. */
  ok(!lista.json.some((t) => t.id === E), 'orden 165: GET /territorios tampoco trae al ELIMINADO (fusionado_en = su propio id): el filtro de la 163 ya lo saca');
  const resE = await uno('SELECT nombre, tipo, padre_id, fusionado_en FROM territorios WHERE id = ?', [E]);
  ok(resE.nombre === 'Barrio Eliminado 163' && resE.tipo === 'barrio' && Number(resE.padre_id) === com && Number(resE.fusionado_en) === E, 'orden 165: y el eliminado se SIGUE resolviendo por su id, con su propio nombre, tipo y padre (no con los de otro)', resE);
  const lzE = await zonas.listaDeZonas({}, pool);
  const tzE = await tareas.todasLasZonas();
  ok(!lzE.zonas.some((z) => z.id === E) && !tzE.zonas.some((z) => z.id === E) && (await tareas.buscarZonas('Eliminado 163')).zonas.length === 0, 'orden 165: ni las zonas del celular, ni el selector de Tareas, ni su buscador lo ofrecen');
  const rsE = await resolverTerritorioDesdeNombres(pool, { area: 'urbano', barrio: 'Barrio Eliminado 163', comuna: 'Comuna 163' });
  ok(!rsE.territorioId, 'orden 165: una importación por nombre no lo resuelve (no se puede asignar gente a un eliminado)', rsE);
  ok(lista.json.every((t) => t.fusionado_en === null || t.fusionado_en === undefined), '(y a nadie fusionado)');
  const xls = await fetch(base + '/api/territorial/territorios/exportar-excel', { headers: { Cookie: `ej_usuario=${ADMIN}` } });
  const XLSX = require('xlsx');
  const filasX = XLSX.utils.sheet_to_json(XLSX.read(Buffer.from(await xls.arrayBuffer()), { type: 'buffer' }).Sheets.Territorios, { defval: '' });
  ok(xls.status === 200 && filasX.filter((f) => f.Nombre === 'Barrio Doble 163').length === 1, 'el Excel de territorios: el nombre del duplicado sale UNA sola vez (no dos)', filasX.filter((f) => /Doble/.test(f.Nombre)).length);
  ok((await listaDeComunas(pool)).hay === true, 'listaDeComunas funciona (y filtra)');
  const lz = await zonas.listaDeZonas({}, pool);
  ok(!lz.zonas.some((z) => z.id === D) && lz.zonas.some((z) => z.id === B), 'lib/zonas.listaDeZonas (la lista del celular): sin el fusionado');
  const tz = await tareas.todasLasZonas();
  ok(!tz.zonas.some((z) => z.id === D) && tz.zonas.some((z) => z.id === B), 'lib/tareas.todasLasZonas (el selector de Tareas): sin el fusionado');
  const bz = await tareas.buscarZonas('Doble');
  ok(bz.zonas.filter((z) => z.nombre === 'Barrio Doble 163').length === 1 && !bz.zonas.some((z) => z.id === D), 'lib/tareas.buscarZonas («Doble»): una sola, la que se queda');
  const rs = await resolverTerritorioDesdeNombres(pool, { area: 'urbano', barrio: 'Barrio Doble 163', comuna: 'Comuna 163' });
  ok(rs.territorioId === B, 'las importaciones por nombre (territorioResolver) resuelven al que se queda, no al fusionado (aunque tenga el id menor)', rs);
  const cob = await pedirJson(base, 'GET', '/api/votantes-dashboard/cobertura', ADMIN);
  ok(cob.status === 200, 'el dashboard de cobertura responde', cob.status);
  const totalBarrios = await n('SELECT COUNT(*) n FROM territorios_local WHERE tipo = "barrio" AND fusionado_en IS NULL');
  ok(cob.json && cob.json.barrios && cob.json.barrios.total === totalBarrios, `el dashboard de cobertura cuenta los barrios SIN el fusionado (${totalBarrios}, no ${totalBarrios + 1})`, cob.json && cob.json.barrios);

  console.log('  · vista VIEJA (sin la columna): no se filtra y no se rompe');
  await q('DROP VIEW territorios');
  await crearVista(false);
  modoTerritorios.olvidarCache();
  fusionados.olvidarCache();
  ok(await fusionados.hayColumnaFusionado() === false, 'el detector ve que NO hay columna');
  const vieja = await pedirJson(base, 'GET', '/api/territorial/territorios', ADMIN);
  ok(vieja.status === 200 && vieja.json.some((t) => t.id === D), 'GET /territorios responde 200 y lista todo (no hay con qué filtrar)');
  ok((await zonas.listaDeZonas({}, pool)).zonas.length > 0 && (await tareas.todasLasZonas()).zonas.length > 0 && (await listaDeComunas(pool)).hay, 'las listas de zonas y comunas siguen funcionando');
  ok((await resolverTerritorioDesdeNombres(pool, { area: 'urbano', barrio: 'Barrio Destino Final C', comuna: 'Comuna 163' })).territorioId === C, 'y el resolver por nombre');

  console.log('  · modo propio (`territorios` es una tabla): tampoco');
  await q('DROP VIEW territorios');
  await q('RENAME TABLE territorios_local TO territorios');
  await q('ALTER TABLE territorios DROP COLUMN fusionado_en, DROP COLUMN sucesor_id');
  modoTerritorios.olvidarCache();
  fusionados.olvidarCache();
  ok(await fusionados.hayColumnaFusionado() === false, 'el detector ve que no hay columna en la tabla local');
  const propio = await pedirJson(base, 'GET', '/api/territorial/territorios', ADMIN);
  ok(propio.status === 200 && propio.json.length >= 6, 'GET /territorios responde con la tabla local');
  const rp = await reapuntarFusiones.reapuntar();
  ok(rp.estado === 'omitido' && rp.motivo === 'modo_propio' && falso.visto.consultas.length === 0, 'reapuntar en modo propio: omitido, y NO le pregunta nada a Territorios', rp);

  /* Se vuelve a la vista NUEVA para el resto. */
  await q('RENAME TABLE territorios TO territorios_local');
  await q('ALTER TABLE territorios_local ADD COLUMN fusionado_en INT NULL, ADD COLUMN sucesor_id INT NULL');   // el id del que se queda (el suyo, si lo eliminaron)
  await q('UPDATE territorios_local SET fusionado_en = ?, sucesor_id = ? WHERE id = ?', [B, B, D]);
  await q('UPDATE territorios_local SET fusionado_en = id, sucesor_id = id WHERE id = ?', [E]);
  await crearVista(true);
  modoTerritorios.olvidarCache();
  fusionados.olvidarCache();

  /* ===================================================================== B. REAPUNTAR */
  console.log('\n[B. Reapuntar]');
  const insertar = async (tabla, columnas, valores, params) => (await q(`INSERT INTO ${tabla} (${columnas}) VALUES (${valores})`, params)).insertId;
  /* Una fila en cada una de las 14 columnas que apunta a `t`. estructura_territorios usa la persona `e` (una por territorio, por su clave única). */
  async function sembrarUso(t, e) {
    await q('UPDATE usuarios SET territorio_id = ?, comuna_residencia_id = ?, territorio_residencia_id = ? WHERE id = ?', [t, t, t, ADMIN]);   // las tres de usuarios, en UNA persona
    await insertar('estructura', 'usuario_id, cargo, territorio_id', '?, "", ?', [ADMIN, t]);
    await insertar('estructura_territorios', 'estructura_id, territorio_id, es_principal', '?, ?, 0', [e, t]);
    await insertar('votantes', 'nombre, territorio_id', '"Votante 163", ?', [t]);
    await insertar('eventos', 'titulo, fecha_inicio, created_by, territorio_id', '"Evento 163", NOW(), ?, ?', [ADMIN, t]);
    await insertar('finanzas_movimientos', 'categoria_id, tipo, monto, fecha, registrado_por, territorio_id', '1, "", 1, CURDATE(), ?, ?', [ADMIN, t]);
    await insertar('encuesta_cuotas', 'territorio_id', '?', [t]);
    await insertar('encuesta_respuestas', 'territorio_id', '?', [t]);
    await insertar('puerta_listas', 'nombre, asignada_a, creada_por, territorio_id', '"Lista 163", ?, ?, ?', [ADMIN, ADMIN, t]);
    await insertar('puerta_visitas', 'cliente_uuid, item_id, lista_id, resultado, fecha, franja, territorio_id', 'UUID(), 1, 1, "", CURDATE(), "", ?', [t]);
    await insertar('solicitudes', 'cliente_uuid, categoria_id, descripcion, territorio_id', 'UUID(), 1, "Solicitud 163", ?', [t]);
    await insertar('tareas', 'titulo, creada_por, asignada_a, territorio_id', '"Tarea 163", ?, ?, ?', [ADMIN, ADMIN, t]);
  }
  const cuenta = async (t) => {
    const out = {};
    for (const c of COLUMNAS_CON_TERRITORIO) out[c.clave] = await n(`SELECT COUNT(*) n FROM ${c.tabla} WHERE ${c.columna} = ?`, [t]);
    return out;
  };
  const e1 = await insertar('estructura', 'usuario_id, cargo', '?, ""', [ADMIN]);
  await sembrarUso(A, e1);
  const antesA = await cuenta(A);
  ok(COLUMNAS_CON_TERRITORIO.every((c) => antesA[c.clave] >= 1), 'preparado: A está en las CATORCE columnas', antesA);

  const t1 = new Date(Date.now() - 3600 * 1000).toISOString();
  falso.visto.fusiones = [{ id_viejo: A, id_nuevo: B, aprobada_en: t1, tipo: 'barrio', nombre_viejo: 'Barrio Duplicado A', nombre_nuevo: 'Barrio Doble 163' }];
  reapuntarFusiones.olvidar();
  const lineas = [];
  const logOriginal = console.log;
  console.log = (...a) => { lineas.push(a.join(' ')); };
  let r1;
  try { r1 = await reapuntarFusiones.reapuntar(); } finally { console.log = logOriginal; }
  ok(r1.estado === 'ok' && r1.aplicadas === 1 && r1.revisadas === 1, 'una corrida: 1 par aplicado', r1);
  const despuesA = await cuenta(A);
  const enB = await cuenta(B);
  ok(COLUMNAS_CON_TERRITORIO.every((c) => despuesA[c.clave] === 0), 'A ya no está en NINGUNA de las catorce columnas', despuesA);
  ok(COLUMNAS_CON_TERRITORIO.every((c) => enB[c.clave] === antesA[c.clave]), 'todo lo que tenía A está ahora en B, columna por columna', { antesA, enB });
  const reg = await uno('SELECT * FROM territorios_fusiones_aplicadas WHERE id_viejo = ? AND id_nuevo = ?', [A, B]);
  ok(reg && Number(reg.filas_movidas) === r1.filas && Number(reg.aprobada_en_ms) === Date.parse(t1) && reg.tipo === 'barrio', 'quedó anotado el par, el cursor y cuántas filas se movieron', reg);
  ok(JSON.parse(reg.detalle).votantes === 1 && JSON.parse(reg.detalle).tareas === 1, 'con el detalle por columna');
  ok(lineas.length === 1 && /^\[fusiones\] \d+ → \d+ \(barrio\): \d+ fila\(s\) pasadas/.test(lineas[0]) && !/Votante|Tarea|Solicitud|@|Laura|Admin|Ejemplo/.test(lineas[0]),
    'el log: una línea con ids, tipo y conteos; ni nombres de personas ni correos', lineas);
  const pedido = (u) => decodeURIComponent(u);   // URLSearchParams escapa los «:» de la fecha (%3A); Territorios los decodifica
  ok(falso.visto.consultas.length === 1 && /desde=1970-01-01T00:00:00.000Z/.test(pedido(falso.visto.consultas[0])) && /limite=1000/.test(falso.visto.consultas[0]), 'la primera vez pidió desde 1970, de a 1000', falso.visto.consultas);

  /* No repite al volver a correr. */
  reapuntarFusiones.olvidar();
  const logs2 = [];
  console.log = (...a) => { logs2.push(a.join(' ')); };
  let r2;
  try { r2 = await reapuntarFusiones.reapuntar(); } finally { console.log = logOriginal; }
  ok(r2.estado === 'ok' && r2.aplicadas === 0 && r2.revisadas === 1 && r2.filas === 0 && logs2.length === 0, 'volver a correr: Territorios devuelve el mismo par (desde es inclusivo) y NO se repite, ni se anota', r2);
  ok(await n('SELECT COUNT(*) n FROM territorios_fusiones_aplicadas') === 1, 'la tabla sigue con una sola fila');
  ok(pedido(falso.visto.consultas[1]).includes('desde=' + t1), 'y esta vez pidió desde la fecha del último par aplicado (el cursor)', falso.visto.consultas[1]);
  ok(JSON.stringify(await cuenta(B)) === JSON.stringify(enB), 'B quedó igual');

  /* Cadena A→B ya aplicada; ahora B→C: lo que estaba en B (incluido lo que vino de A) llega a C. */
  console.log('  · cadena A→B→C, y la persona que tenía los dos');
  const p1 = await insertar('estructura', 'usuario_id, cargo, territorio_id', '?, "", ?', [ADMIN, B]);   // principal en B (se mueve con B)
  const x1 = await insertar('estructura', 'usuario_id, cargo, territorio_id', '?, "", ?', [ADMIN, B]);   // E_x1: tiene B (principal) y C (extra)
  const x2 = await insertar('estructura', 'usuario_id, cargo, territorio_id', '?, "", ?', [ADMIN, C]);   // E_x2: tiene B (extra) y C (principal)
  await q('INSERT INTO estructura_territorios (estructura_id, territorio_id, es_principal) VALUES (?, ?, 1), (?, ?, 0), (?, ?, 0), (?, ?, 1)', [p1, B, x1, B, x1, C, x2, B]);
  await q('UPDATE estructura_territorios SET es_principal = 1 WHERE estructura_id = ? AND territorio_id = ?', [x1, B]);
  await q('UPDATE estructura_territorios SET es_principal = 0 WHERE estructura_id = ? AND territorio_id = ?', [x2, B]);
  await q('INSERT INTO estructura_territorios (estructura_id, territorio_id, es_principal) VALUES (?, ?, 1)', [x2, C]);
  const t2 = new Date(Date.now() - 1800 * 1000).toISOString();
  falso.visto.fusiones.push({ id_viejo: B, id_nuevo: C, aprobada_en: t2, tipo: 'barrio', nombre_viejo: 'Barrio Doble 163', nombre_nuevo: 'Barrio Destino Final C' });
  reapuntarFusiones.olvidar();
  const r3 = await reapuntarFusiones.reapuntar();
  ok(r3.estado === 'ok' && r3.aplicadas === 1, 'B→C: un par nuevo aplicado (A→B ya estaba)', r3);
  const enB3 = await cuenta(B), enC3 = await cuenta(C);
  ok(COLUMNAS_CON_TERRITORIO.every((c) => enB3[c.clave] === 0), 'B ya no está en ninguna columna', enB3);
  ok(COLUMNAS_CON_TERRITORIO.filter((c) => c.clave !== 'estructura_territorios').every((c) => enC3[c.clave] === enB[c.clave] + (c.clave === 'estructura' ? 3 : 0)),
    'C tiene ahora lo de A (que ya había pasado a B) y lo de B: la cadena llegó hasta el final', { enB, enC3 });
  const fila = (e, t) => uno('SELECT es_principal FROM estructura_territorios WHERE estructura_id = ? AND territorio_id = ?', [e, t]);
  ok(await n('SELECT COUNT(*) n FROM estructura_territorios WHERE estructura_id = ? AND territorio_id = ?', [x1, C]) === 1 && !(await fila(x1, B)) && Number((await fila(x1, C)).es_principal) === 1,
    'la persona que tenía B (principal) y C: queda con UNA fila de C, y es la principal (sin chocar con la clave única)');
  ok(await n('SELECT COUNT(*) n FROM estructura_territorios WHERE estructura_id = ? AND territorio_id = ?', [x2, C]) === 1 && !(await fila(x2, B)) && Number((await fila(x2, C)).es_principal) === 1,
    'la que tenía C (principal) y B: queda con UNA fila de C, principal');
  ok(await n('SELECT COUNT(*) n FROM estructura_territorios WHERE estructura_id = ? AND territorio_id = ?', [p1, C]) === 1 && Number((await fila(p1, C)).es_principal) === 1, 'y la que solo tenía B: ahora tiene C, principal');
  ok(await n('SELECT COUNT(*) n FROM territorios_fusiones_aplicadas') === 2, 'dos pares en el registro, en el orden en que se aprobaron');

  /* Pares que no valen se saltan. */
  console.log('  · pares inválidos, y Territorios que no contesta');
  falso.visto.fusiones.push({ id_viejo: 777, id_nuevo: 777, aprobada_en: new Date().toISOString() }, { id_viejo: 'x', id_nuevo: C, aprobada_en: new Date().toISOString() },
    { id_viejo: 778, id_nuevo: C, aprobada_en: 'no es una fecha' });
  reapuntarFusiones.olvidar();
  const warn0 = console.warn; const avisos = []; console.warn = (...a) => { avisos.push(a.join(' ')); };
  let r4; try { r4 = await reapuntarFusiones.reapuntar(); } finally { console.warn = warn0; }
  ok(r4.estado === 'ok' && r4.aplicadas === 0 && await n('SELECT COUNT(*) n FROM territorios_fusiones_aplicadas') === 2, 'un par con ids iguales, no numéricos o con fecha mala se salta (no se anota ni rompe)', r4);
  falso.visto.fusiones = falso.visto.fusiones.slice(0, 2);

  falso.visto.fallar = true;
  reapuntarFusiones.olvidar();
  const antesCaido = JSON.stringify(await cuenta(C));
  const warn1 = console.warn; const avisos2 = []; console.warn = (...a) => { avisos2.push(a.join(' ')); };
  let r5; try { r5 = await reapuntarFusiones.reapuntar(); } finally { console.warn = warn1; }
  ok(r5.estado === 'sin_respuesta' && r5.aplicadas === 0 && JSON.stringify(await cuenta(C)) === antesCaido, 'Territorios responde 500: estado «sin_respuesta», no pasa nada y no lanza', r5);
  ok(avisos2.length === 1 && /se reintenta/.test(avisos2[0]) && !/ctc_/.test(avisos2[0]), 'queda una línea de aviso, sin la llave', avisos2);
  falso.visto.fallar = false;
  const salida = await reapuntarFusiones.reapuntar();
  ok(['ok', 'omitido'].includes(salida.estado), 'al siguiente ciclo se recupera solo', salida);

  /* Territorios que ni siquiera responde (se cerró el puerto). */
  const puertoViejo = process.env.TERRITORIOS_API_URL;
  process.env.TERRITORIOS_API_URL = 'http://127.0.0.1:1';
  reapuntarFusiones.olvidar();
  const warn2 = console.warn; console.warn = () => {};
  let r6; try { r6 = await reapuntarFusiones.reapuntar(); } finally { console.warn = warn2; }
  ok(r6.estado === 'sin_respuesta', 'con el servicio apagado (conexión rechazada): «sin_respuesta», no lanza', r6);
  process.env.TERRITORIOS_API_URL = puertoViejo;

  /* Sin llave. */
  const claveVieja = process.env.TERRITORIOS_API_CLAVE;
  delete process.env.TERRITORIOS_API_CLAVE;
  reapuntarFusiones.olvidar();
  const consultasSinLlave = falso.visto.consultas.length;
  const r7 = await reapuntarFusiones.reapuntar();
  ok(r7.estado === 'omitido' && r7.motivo === 'sin_llave' && falso.visto.consultas.length === consultasSinLlave, 'sin llave: omitido, y no llama a Territorios', r7);
  process.env.TERRITORIOS_API_CLAVE = claveVieja;

  /* Una sola corrida a la vez. */
  const lock = await mysql.createConnection({ host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  await lock.query('SELECT GET_LOCK(?, 0)', [reapuntarFusiones.NOMBRE_LOCK]);
  reapuntarFusiones.olvidar();
  const consultasLock = falso.visto.consultas.length;
  const r8 = await reapuntarFusiones.reapuntar();
  ok(r8.estado === 'omitido' && r8.motivo === 'en_curso' && falso.visto.consultas.length === consultasLock, 'con otra corrida en marcha (cerrojo tomado): omitido, sin llamar a Territorios', r8);
  await lock.query('SELECT RELEASE_LOCK(?)', [reapuntarFusiones.NOMBRE_LOCK]);
  await lock.end();
  reapuntarFusiones.olvidar();
  const [a1, a2] = await Promise.all([reapuntarFusiones.reapuntar(), reapuntarFusiones.reapuntar()]);
  ok(a1 === a2 || JSON.stringify(a1) === JSON.stringify(a2), 'dos disparos a la vez comparten UNA sola corrida');

  /* ===================================================================== C. ELIMINACIONES (orden 165) */
  console.log('\n[C. Los territorios ELIMINADOS que todavía usan registros: se avisa, no se mueve nada]');
  /* Registros de la campaña que apuntan a E (eliminado) y a F (que solo la API dice que está eliminado), y uno a D (fusionado: NO es una eliminación). */
  await insertar('votantes', 'nombre, territorio_id', '"Votante E1", ?', [E]);
  await insertar('votantes', 'nombre, territorio_id', '"Votante E2", ?', [E]);
  await insertar('tareas', 'titulo, creada_por, asignada_a, territorio_id', '"Tarea E", ?, ?, ?', [ADMIN, ADMIN, E]);
  await insertar('solicitudes', 'cliente_uuid, categoria_id, descripcion, territorio_id', 'UUID(), 1, "Solicitud E", ?', [E]);
  await insertar('votantes', 'nombre, territorio_id', '"Votante F1", ?', [F]);
  await insertar('votantes', 'nombre, territorio_id', '"Votante D1", ?', [D]);
  const contarTodo = async (t) => (await n('SELECT COUNT(*) n FROM votantes WHERE territorio_id = ?', [t])) + (await n('SELECT COUNT(*) n FROM tareas WHERE territorio_id = ?', [t])) + (await n('SELECT COUNT(*) n FROM solicitudes WHERE territorio_id = ?', [t]));
  const antes = { E: await contarTodo(E), F: await contarTodo(F), D: await contarTodo(D) };
  falso.visto.fusiones = falso.visto.fusiones.slice(0, 2);

  /* 1) Solo lo que dice LA VISTA (Territorios no contesta /eliminaciones): el aviso sale igual. */
  falso.visto.fallarElim = true;
  reapuntarFusiones.olvidar();
  reapuntarFusiones.olvidarEliminaciones();
  const lineasE = [];
  console.log = (...a) => { lineasE.push(a.join(' ')); };
  const warn3 = console.warn; console.warn = () => {};
  let c1; try { c1 = await reapuntarFusiones.reapuntar(); } finally { console.log = logOriginal; console.warn = warn3; }
  ok(c1.estado === 'ok' && c1.eliminaciones && c1.eliminaciones.estado === 'sin_respuesta' && c1.eliminaciones.conRegistros === 1 && c1.eliminaciones.registros === 4,
    'con /eliminaciones caído, la vista sola basta: 1 eliminado con 4 registros (el ciclo no se cae)', c1.eliminaciones);
  const elLog = lineasE.filter((l) => /^\[eliminaciones\]/.test(l));
  ok(elLog.length === 1 && elLog[0] === `[eliminaciones] ${E} (barrio): 4 registro(s) aún lo usan [votantes 2, solicitudes 1, tareas 1]. No se tocan.`, 'el log: una línea con el id, el tipo y los conteos por módulo', lineasE);
  ok(!/Votante|Tarea|Solicitud|E1|E2|@|Laura|Admin|Ejemplo|163/.test(elLog[0].replace(String(E), '')), 'y ninguna palabra de una persona ni de un nombre: solo ids, tipo y conteos');
  const det1 = await reapuntarFusiones.eliminadosEnUso();
  ok(det1.total === 4 && det1.territorios.length === 1 && det1.territorios[0].id === E && det1.territorios[0].nombre === 'Barrio Eliminado 163' && det1.territorios[0].modulos.length === 3, 'eliminadosEnUso(): E con 4 registros en 3 módulos, y con su nombre', det1);
  ok(!det1.territorios.some((t) => t.id === D), 'el FUSIONADO (D) NO cuenta como eliminado: su fusionado_en apunta a OTRO id');

  /* 2) Territorios contesta /eliminaciones, y la vista TIENE la columna: manda la vista. F solo lo dice la API y la vista no lo marca → NO cuenta (orden 168). */
  falso.visto.fallarElim = false;
  const t0 = Date.now() - 3600 * 1000;
  falso.visto.eliminaciones = [{ id: E, aprobada_en: new Date(t0).toISOString(), tipo: 'barrio', nombre: 'Barrio Eliminado 163', motivo_eliminar: 'no_existe' },
    { id: F, aprobada_en: new Date(t0 + 60000).toISOString(), tipo: 'barrio', nombre: 'Barrio Solo API 163', motivo_eliminar: 'no_corresponde' },
    { id: 99999991, aprobada_en: new Date(t0 + 120000).toISOString(), tipo: 'vereda', nombre: 'Sin registros', motivo_eliminar: 'otro' }];
  reapuntarFusiones.olvidar();
  reapuntarFusiones.olvidarEliminaciones();
  const consultasAntesE = falso.visto.consultasElim.length;
  const lineasE2 = [];
  console.log = (...a) => { lineasE2.push(a.join(' ')); };
  let c2; try { c2 = await reapuntarFusiones.reapuntar(); } finally { console.log = logOriginal; }
  ok(c2.eliminaciones.estado === 'ok' && c2.eliminaciones.revisadas === 3 && c2.eliminaciones.conRegistros === 1 && c2.eliminaciones.registros === 4,
    'con la vista nueva MANDA LA VISTA: /eliminaciones trae 3, pero solo E está marcado en la vista y cuenta (4 registros); F, que solo dice la API, no', c2.eliminaciones);
  ok(/desde=1970-01-01T00:00:00.000Z/.test(decodeURIComponent(falso.visto.consultasElim[consultasAntesE])) && /limite=1000/.test(falso.visto.consultasElim[consultasAntesE]), 'la primera vez pidió desde 1970 (válido) de a 1000', falso.visto.consultasElim.slice(consultasAntesE));
  ok(lineasE2.filter((l) => /^\[eliminaciones\]/.test(l)).length === 1, 'el log: una línea (E)', lineasE2);

  /* 3) Nada se movió ni se borró; y no se anotó como si fuera una fusión. */
  const despues = { E: await contarTodo(E), F: await contarTodo(F), D: await contarTodo(D) };
  ok(despues.E === antes.E && despues.F === antes.F && despues.D === antes.D, 'NO se movió ni se borró ningún registro (de E, de F ni de D)', { antes, despues });
  ok(await n('SELECT COUNT(*) n FROM territorios_fusiones_aplicadas WHERE id_viejo IN (?, ?)', [E, F]) === 0, 'y no quedó anotado en territorios_fusiones_aplicadas: un eliminado NO es una fusión, no se reapunta');
  const [[{ nVista }]] = await cx.query('SELECT COUNT(*) AS nVista FROM territorios_local WHERE fusionado_en = id');
  ok(Number(nVista) === 1, 'en la vista hay UN apuntando a sí mismo (E); D apunta a B, y el reapuntado de fusiones ignora a los que apuntan a sí mismos');

  /* 4) El siguiente ciclo: pregunta desde el último aprobada_en (inclusivo), cuenta lo mismo y NO repite el log. */
  reapuntarFusiones.olvidar();
  const lineasE3 = [];
  console.log = (...a) => { lineasE3.push(a.join(' ')); };
  let c3; try { c3 = await reapuntarFusiones.reapuntar(); } finally { console.log = logOriginal; }
  const ultimaElim = falso.visto.consultasElim[falso.visto.consultasElim.length - 1];
  ok(decodeURIComponent(ultimaElim).includes('desde=' + new Date(t0 + 120000).toISOString()), 'el siguiente ciclo pidió desde la fecha del último aprobado (el cursor)', ultimaElim);
  ok(c3.eliminaciones.conRegistros === 1 && c3.eliminaciones.registros === 4, 'y sigue contando lo mismo', c3.eliminaciones);
  ok(lineasE3.filter((l) => /^\[eliminaciones\]/.test(l)).length === 0, 'sin repetir el log si nada cambió (no llena el log cada 30 segundos)', lineasE3);

  /* 5) REACTIVAN E en Territorios: la vista lo suelta. El aviso baja SIN reiniciar, aunque /eliminaciones siga listándolo y la memoria lo recuerde. */
  console.log('  · reactivan un territorio eliminado (orden 168)');
  await q('UPDATE territorios_local SET fusionado_en = NULL, sucesor_id = NULL WHERE id = ?', [E]);
  const det0 = await reapuntarFusiones.eliminadosEnUso();
  ok(det0.total === 0 && det0.territorios.length === 0, 'reactivado E: eliminadosEnUso() da 0 sin reiniciar nada (la vista manda; la memoria de /eliminaciones ya no cuenta)', det0);
  reapuntarFusiones.olvidar();
  const c5 = await reapuntarFusiones.reapuntar();
  ok(c5.eliminaciones.conRegistros === 0 && c5.eliminaciones.registros === 0, 'el ciclo también: 0 con registros', c5.eliminaciones);
  const ruta0 = await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/eliminados-en-uso', ADMIN);
  ok(ruta0.status === 200 && ruta0.json.total === 0, 'y la ruta de la ficha: total 0 (el aviso desaparece al abrirla)', ruta0.json);
  ok((await pedirJson(base, 'GET', '/api/territorial/territorios', ADMIN)).json.some((t) => t.id === E), 'E vuelve a las listas (ya no está eliminado)');
  ok(await contarTodo(E) === antes.E, 'y sus registros siguen en E, como estaban');
  /* Vuelven a eliminarlo: el aviso vuelve. */
  await q('UPDATE territorios_local SET fusionado_en = id, sucesor_id = id WHERE id = ?', [E]);
  ok((await reapuntarFusiones.eliminadosEnUso()).total === 4, 'si lo vuelven a eliminar, el aviso vuelve (4)');

  /* 6) UNA VISTA VIEJA (sin la columna): ahí no hay otra forma de saberlo que lo que dijo Territorios. */
  console.log('  · vista vieja, sin fusionado_en: se usa lo que dijo Territorios');
  await q('DROP VIEW territorios');
  await crearVista(false);
  modoTerritorios.olvidarCache();
  fusionados.olvidarCache();
  reapuntarFusiones.olvidar();
  const c6 = await reapuntarFusiones.reapuntar();
  ok(c6.eliminaciones.conRegistros === 2 && c6.eliminaciones.registros === 5, 'sin la columna cuentan E y F (lo que dijo /eliminaciones): 5 registros', c6.eliminaciones);
  await q('UPDATE votantes SET territorio_id = ? WHERE territorio_id = ?', [B, F]);
  ok((await reapuntarFusiones.eliminadosEnUso()).total === 4, 'y baja cuando alguien reasigna los registros de F (4)');
  await q('DROP VIEW territorios');
  await crearVista(true);
  modoTerritorios.olvidarCache();
  fusionados.olvidarCache();
  ok((await reapuntarFusiones.eliminadosEnUso()).total === 4, 'de vuelta a la vista nueva: manda la vista (E, 4)');

  /* 6) La ruta de la ficha. */
  const rutaEU = await pedirJson(base, 'GET', '/api/territorial/territorios/catalogo/eliminados-en-uso', ADMIN);
  ok(rutaEU.status === 200 && rutaEU.json.total === 4 && rutaEU.json.territorios[0].id === E && rutaEU.json.territorios[0].modulos.some((m) => m.clave === 'votantes' && m.cantidad === 2), 'GET /eliminados-en-uso: lo mismo que cuenta el aviso de la ficha', rutaEU.json);

  /* Más de una página. */
  console.log('  · más de 1000 pares: varias páginas');
  const base0 = Date.parse(t2) + 60 * 1000;   // todos posteriores al cursor (Territorios solo devuelve lo que es >= desde)
  const MUCHOS = 1050;
  falso.visto.fusiones = falso.visto.fusiones.slice(0, 2);
  for (let i = 0; i < MUCHOS; i++) falso.visto.fusiones.push({ id_viejo: 500000 + i, id_nuevo: 600000 + i, aprobada_en: new Date(base0 + i * 1000).toISOString(), tipo: 'barrio' });
  reapuntarFusiones.olvidar();
  const c0 = falso.visto.consultas.length;
  const r9 = await reapuntarFusiones.reapuntar();
  ok(r9.estado === 'ok' && r9.aplicadas === MUCHOS, `los ${MUCHOS} pares se aplican`, { estado: r9.estado, aplicadas: r9.aplicadas, revisadas: r9.revisadas });
  const paginas = falso.visto.consultas.slice(c0);
  ok(paginas.length >= 2 && paginas.length <= 3, `en ${paginas.length} páginas (la segunda empieza donde terminó la primera)`, paginas);
  ok(await n('SELECT COUNT(*) n FROM territorios_fusiones_aplicadas') === 2 + MUCHOS, 'todos quedaron anotados, ninguno repetido');

  await cx.end();
  s.close();
  falso.srv.close();
  await pool.end();
  console.log(fallos ? `\n${fallos} FALLA(S)` : '\nTodo en orden: 0 fallas.');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
