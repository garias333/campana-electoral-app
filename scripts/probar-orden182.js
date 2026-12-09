#!/usr/bin/env node
// scripts/probar-orden182.js
//
// Prueba de la ORDEN 182 (tareas de campo): «Mis tareas» destacada del líder, el coordinador asigna y sigue tareas desde el celular y el selector
// «Se la asigno a» nunca esconde a un líder. Servidor (API) + Chromium REAL en 390×844 y 1280, con capturas.
//
// USO (sobre una base desechable ya inicializada con init-db; hace falta Chromium):
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada182 SALIDA=$HOME/capturas-orden182 node scripts/probar-orden182.js
//
// SE NIEGA A CORRER si DB_NAME no empieza por «simulada» o «prueba». Sale con código 1 si algo no cuadra.

require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) {
  console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`);
  process.exit(2);
}
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { lanzar, espera } = require('./capturas/navegador');
const { crear } = require('./capturas/servidor');

const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden182');
fs.mkdirSync(SALIDA, { recursive: true });

let fallos = 0;
function ok(cond, texto, extra) {
  if (cond) console.log('  ok   ' + texto);
  else { fallos++; console.log('  FALLA ' + texto + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 500) : '')); }
}
async function q(sql, p) { const [f] = await pool.query(sql, p); return f; }

let n = 0;
async function persona(nombre, rol, cargo, supervisor, extra = {}) {
  n++;
  const [r] = await pool.query(
    `INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo, telefono, no_contactar) VALUES (?, ?, ?, ?, (SELECT id FROM roles WHERE nombre = ?), ?, ?, ?)`,
    [nombre, `9820000${n}`, `u9820000${n}`, bcrypt.hashSync('clave-ejemplo', 4), rol, extra.activo === 0 ? 0 : 1, extra.telefono === undefined ? `31012345${String(10 + n).slice(-2)}` : extra.telefono, extra.no_contactar ? 1 : 0]);
  if (cargo) await pool.query('INSERT INTO estructura (usuario_id, cargo, supervisor_id, territorio_id, activo, meta_votos) VALUES (?, ?, ?, ?, 1, ?)', [r.insertId, cargo, supervisor || null, extra.territorio || null, extra.meta || null]);
  return r.insertId;
}
async function permisos(rol, v, e, a) {
  await q(`INSERT INTO permisos_rol (rol, modulo, permitido, editar, agregar) VALUES (?, 'tareas', ?, ?, ?) ON DUPLICATE KEY UPDATE permitido = VALUES(permitido), editar = VALUES(editar), agregar = VALUES(agregar)`, [rol, v, e, a]);
}

(async () => {
  await require('./fixtures/encender-complementos')(pool, ['tareas']);
  await q('INSERT IGNORE INTO configuracion_campana (id) VALUES (1)');
  const app = crear(pool);
  const servidor = http.createServer(app);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const pedir = async (metodo, ruta, usuario, json) => {
    const h = { Cookie: `ej_usuario=${usuario}`, 'X-Forwarded-For': '198.51.100.9' };
    if (json !== undefined) h['Content-Type'] = 'application/json';
    const r = await fetch(base + '/api' + ruta, { method: metodo, headers: h, body: json !== undefined ? JSON.stringify(json) : undefined });
    let datos = null; try { datos = await r.json(); } catch (_) { /* no json */ }
    return { status: r.status, datos };
  };
  console.log('ORDEN 182 — base «' + nombreBase + '»\n');

  /* ================================================================ la gente y los barrios */
  const admin = (await q(`SELECT u.id FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE r.nombre = 'admin' ORDER BY u.id LIMIT 1`))[0].id;
  await q(`INSERT INTO territorios (id, tipo, nombre, padre_id) VALUES (9100, 'municipio', 'Municipio Ejemplo', NULL), (9101, 'comuna', 'Comuna Centro', 9100), (9102, 'barrio', 'El Carmen', 9101), (9103, 'barrio', 'La Esperanza', 9101), (9104, 'barrio', 'Los Pinos', 9100)`);
  const c1 = await persona('Coordinadora Uno', 'coordinador', 'coordinador', null);
  const c2 = await persona('Coordinador Dos', 'coordinador', 'coordinador', null);
  const lRojo = await persona('Lider Rojo', 'lider', 'lider', c1, { meta: 200 });
  const lVerde = await persona('Lider Verde', 'lider', 'lider', c1, { meta: 10 });
  const lComuna = await persona('Lider De Comuna', 'lider', 'lider', c1, { territorio: 9101 });          // ficha: la comuna que CONTIENE al barrio
  const lMuni = await persona('Lider De Municipio', 'lider', 'lider', c1, { territorio: 9100 });          // ficha: el municipio que contiene al barrio
  const lSin = await persona('Andres Felipe Catano Jaramillo', 'lider', 'lider', c1);                       // sin territorio y sin votantes: el caso real
  const lOtro = await persona('Lider Ajeno', 'lider', 'lider', c2);
  const lInactivo = await persona('Lider Inactivo', 'lider', 'lider', c1, { activo: 0 });
  const sub = await persona('Sublider Uno', 'sublider', 'usuario', lRojo);
  const lNoCont = await persona('Lider No Contactar', 'lider', 'lider', c1, { no_contactar: true });
  const lSinTel = await persona('Lider Sin Telefono', 'lider', 'lider', c1, { telefono: null });
  // votantes: Lider Verde tiene gente en El Carmen (9102); Lider Rojo tiene 3 sin verificar en otro barrio.
  const votante = async (lider, terr, i, verif) => q(`INSERT INTO votantes (nombre, cedula, lider_id, territorio_id, puesto_votacion, mesa_votacion) VALUES (?, ?, ?, ?, ?, ?)`,
    [`Votante ${lider}-${i}`, `8${lider}${String(i).padStart(2, '0')}`.padEnd(9, '1'), lider, terr, verif ? 'Puesto Ejemplo' : null, verif ? 1 : null]);
  for (let i = 0; i < 12; i++) await votante(lVerde, 9102, i, true);
  for (let i = 0; i < 3; i++) await votante(lRojo, 9104, i, false);

  /* ================================================================ A. permisos de fábrica de esta orden */
  console.log('[A] Permisos: coordinador Ver/Agregar/Editar 1; líder Ver 1; el complemento es el interruptor general');
  // Para poder repetir la prueba: se quita la marca y se corre init-db otra vez (en una base nueva es lo que ya pasó una sola vez).
  const initDb = () => { try { execFileSync(process.execPath, [path.join(__dirname, '..', 'db', 'init-db.js')], { env: { ...process.env }, stdio: 'pipe', cwd: path.join(__dirname, '..') }); } catch (e) { console.log('  (init-db: ' + String(e.stderr || e.message).slice(0, 200) + ')'); } };
  await q('ALTER TABLE configuracion_campana DROP COLUMN tareas_orden182_sembrado').catch(() => {});
  initDb();
  const pr = async (rol) => (await q(`SELECT permitido, agregar, editar FROM permisos_rol WHERE rol = ? AND modulo = 'tareas'`, [rol]))[0];
  const pc = await pr('coordinador'), pl = await pr('lider');
  ok(Number(pc.permitido) === 1 && Number(pc.agregar) === 1 && Number(pc.editar) === 1, 'coordinador: Ver 1 · Agregar 1 · Editar 1', pc);
  ok(Number(pl.permitido) === 1 && Number(pl.agregar) === 0 && Number(pl.editar) === 0, 'líder: Ver 1 (sin agregar ni editar)', pl);
  // La siembra es de UNA vez: si el administrador cambia algo y se vuelve a correr init-db, no se pisa.
  await permisos('coordinador', 1, 0, 1);
  initDb();
  const pc2 = await pr('coordinador');
  ok(Number(pc2.editar) === 0, 'una segunda corrida de init-db NO pisa lo que el administrador cambió (marca idempotente)', pc2);
  await permisos('coordinador', 1, 1, 1);
  const reglas = await q(`SELECT nombre, activo, desfase_min FROM recordatorio_reglas WHERE tipo = 'tarea_vence' ORDER BY desfase_min`);
  ok(reglas.length === 3 && reglas.filter((r) => Number(r.activo) === 1).map((r) => r.desfase_min).sort((a, b) => a - b).join() === '-1440,0' && Number(reglas.find((r) => r.desfase_min === -4320).activo) === 0,
    'recordatorios: «1 día antes» y «el día que vence» ENCENDIDOS; «3 días antes» apagada', reglas);

  /* ================================================================ B. el líder ve lo suyo aunque el módulo esté en 0 */
  console.log('\n[B] El líder ve SUS tareas aunque el módulo Tareas esté en 0 para su rol');
  await permisos('lider', 0, 0, 0);
  const hoy = (await q(`SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') f`))[0].f;
  const f = async (d) => (await q(`SELECT DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL ? DAY), '%Y-%m-%d') f`, [d]))[0].f;
  const tarea = async (o) => (await q(`INSERT INTO tareas (tipo, titulo, estado, zona_texto, fecha_limite, creada_por, asignada_a, creada_en) VALUES (?,?,?,?,?,?,?, DATE_SUB(NOW(), INTERVAL 5 DAY))`,
    [o.tipo || 'libre', o.titulo, o.estado || 'pendiente', o.zona || null, o.fecha || null, o.creador || c1, o.para])).insertId;
  const t1 = await tarea({ titulo: 'Visitar La Esperanza', fecha: await f(-2), para: lVerde, tipo: 'visita', zona: 'La Esperanza' });
  await tarea({ titulo: 'Llevar volantes', fecha: hoy, para: lVerde });
  await tarea({ titulo: 'Reunión de líderes', fecha: await f(4), para: lVerde });
  const mias = await pedir('GET', '/tareas/mias', lVerde);
  ok(mias.status === 200 && mias.datos.tareas.length === 3, '/mias: 200 y sus 3 tareas, con el módulo en 0', [mias.status, mias.datos && mias.datos.error]);
  ok((await pedir('GET', '/tareas/resumen', lVerde)).status === 200, '/resumen: 200');
  ok((await pedir('GET', '/tareas', lVerde)).status === 403, 'pero la lista general sigue cerrada (403): solo lee lo suyo');
  const acc = await pedir('POST', '/tareas/accion', lVerde, { tarea_id: t1, accion: 'empece' });
  ok(acc.status === 201 || acc.status === 200, 'y puede ejecutar lo suyo (empecé)', acc);
  ok((await pedir('GET', '/tareas/mias', lRojo)).status === 200 && (await pedir('GET', '/tareas/mias', lRojo)).datos.tareas.length === 0, 'otro líder: 200 y lista vacía (solo lo suyo)');
  const panel = await pedir('GET', '/panel-lider', lVerde);
  ok(panel.status === 200 && panel.datos.tareas && panel.datos.tareas.pendientes === 3 && panel.datos.tareas.vencen_hoy === 1 && panel.datos.tareas.vencidas === 1, 'el panel del Inicio trae las cifras de sus tareas', panel.datos && panel.datos.tareas);
  ok(panel.datos.tareas.proximas.length === 2 && panel.datos.tareas.proximas[0].titulo === 'Visitar La Esperanza', 'y las 2 más próximas (primero la vencida)', panel.datos.tareas.proximas);
  await q(`UPDATE complementos_campana SET activo = 0 WHERE clave = 'tareas'`); require('../lib/complementos').invalidar();
  ok((await pedir('GET', '/tareas/mias', lVerde)).status === 403, 'con el complemento «Tareas» APAGADO nada de esto se ve (403)');
  await q(`UPDATE complementos_campana SET activo = 1 WHERE clave = 'tareas'`); require('../lib/complementos').invalidar();

  /* ================================================================ C. recordatorio programado (simula la fecha) */
  console.log('\n[C] Recordatorio: 1 día antes y el día del vencimiento, a las 8:00 a. m. (Colombia)');
  const R = require('../lib/recordatorios');
  const enviados = [];
  R.deps.enviar = async (canal, o) => { enviados.push({ canal, usuario: o.ficha.usuario_id, texto: o.texto, regla: o.regla.id }); return 'push:1'; };
  await q('DELETE FROM tareas'); await q('DELETE FROM recordatorio_envios');
  await q('UPDATE configuracion_campana SET recordatorios_activos = 1 WHERE id = 1');
  const COL = (iso) => new Date(iso);
  const tr = await tarea({ titulo: 'Con fecha', fecha: '2026-12-20', para: lVerde, tipo: 'visita', zona: 'El Carmen' });
  await q('UPDATE tareas SET creada_en = ? WHERE id = ?', ['2026-12-10 10:00:00', tr]);
  let r = await R.vuelta({ ahora: COL('2026-12-19T12:00:00Z') });        // 19 dic 07:00 Colombia: todavía no
  ok(enviados.length === 0, 'el 19 de diciembre a las 7:00 todavía no sale');
  r = await R.vuelta({ ahora: COL('2026-12-19T13:30:00Z') });            // 19 dic 08:30
  ok(enviados.length === 1 && enviados[0].usuario === lVerde && /vence mañana/.test(enviados[0].texto), '1 día antes (19 dic, 8:30 a. m.): UN aviso, «vence mañana»', enviados.map((e) => e.texto));
  r = await R.vuelta({ ahora: COL('2026-12-20T13:30:00Z') });            // 20 dic 08:30
  ok(enviados.length === 2 && /vence hoy/.test(enviados[1].texto), 'el día del vencimiento (20 dic, 8:30 a. m.): el segundo, «vence hoy»', enviados.map((e) => e.texto));
  r = await R.vuelta({ ahora: COL('2026-12-20T13:32:00Z') });
  ok(enviados.length === 2 && !enviados.some((e) => /vence en 3 días/.test(e.texto)), 'una vuelta más no repite, y no hay aviso de «3 días antes»');
  const Avisos = require('../lib/tareasAvisos'); const empujes = [];
  Avisos.deps.enviarPush = async (id, c) => { empujes.push({ id, ...c }); };
  const asig = await pedir('POST', '/tareas', c1, { tipo: 'libre', titulo: 'Para la lista', asignada_a: lVerde });
  ok(asig.status === 201 && empujes.some((e) => e.id === lVerde), 'al asignar la tarea se le avisa al líder (aunque el módulo esté en 0 para su rol)', [asig.status, empujes.length]);

  /* ================================================================ D. el selector: nunca se esconde un líder */
  console.log('\n[D] «Se la asigno a»: «Líderes de este barrio» y «Otros líderes»');
  await q('DELETE FROM tareas');
  const rb = await pedir('GET', '/tareas/responsables?territorio_id=9102', admin);
  const idsDe = (l) => (l || []).map((x) => x.id);
  ok(rb.status === 200 && idsDe(rb.datos.responsables).includes(lVerde), 'El Carmen: «Líderes de este barrio» trae a quien tiene votantes ahí', rb.datos);
  ok(idsDe(rb.datos.responsables).includes(lComuna), '…y a quien tiene en su ficha la COMUNA que contiene al barrio');
  ok(idsDe(rb.datos.responsables).includes(lMuni), '…y a quien tiene el MUNICIPIO que lo contiene');
  ok(!idsDe(rb.datos.responsables).includes(lSin) && idsDe(rb.datos.otros).includes(lSin), 'el líder sin territorio ni votantes (el caso de Andrés Felipe) sale en «Otros líderes»');
  ok(!idsDe(rb.datos.otros).includes(lRojo) && !idsDe(rb.datos.responsables).includes(lRojo) && idsDe(rb.datos.otros).includes(sub), 'Orden 187: «Líderes sin barrios asignados» (antes «Otros líderes») trae solo a quienes no tienen ningún barrio: el sublíder sí; Lider Rojo, que tiene gente en OTRO barrio, no se ofrece (el servidor lo rechazaría)', { otros: idsDe(rb.datos.otros), lRojo, lOtro, sub });
  const todos = [...idsDe(rb.datos.responsables), ...idsDe(rb.datos.otros)];
  ok(!todos.includes(lInactivo), 'solo cuentas activas: el líder inactivo no se ofrece');
  const todosLideres = (await q(`SELECT u.id FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.activo = 1 AND r.nombre IN ('lider','sublider')`)).map((x) => x.id);
  /* Orden 187: lo que se ofrece es lo que el servidor acepta, así que un líder que tiene OTROS barrios (en su ficha o donde ya registró gente) ya no se ofrece para este: el servidor lo rechazaría (422). Siguen sin repetirse. */
  const faltan = todosLideres.filter((i) => !todos.includes(i));
  const conOtroLugar = faltan.length ? (await q(`SELECT u.id FROM usuarios u WHERE u.id IN (?) AND (EXISTS (SELECT 1 FROM estructura e WHERE e.usuario_id = u.id AND e.activo = 1 AND e.territorio_id IS NOT NULL) OR EXISTS (SELECT 1 FROM votantes v WHERE v.lider_id = u.id AND v.territorio_id IS NOT NULL) OR EXISTS (SELECT 1 FROM votantes v WHERE v.sublider_id = u.id AND v.territorio_id IS NOT NULL))`, [faltan])).map((x) => x.id) : [];
  ok(new Set(todos).size === todos.length && faltan.every((i) => conOtroLugar.includes(i)), 'ninguno se repite, y solo faltan los que tienen OTROS barrios (Orden 187): ' + todos.length + ' de ' + todosLideres.length, { faltan, conOtroLugar });
  const rc = await pedir('GET', '/tareas/responsables?territorio_id=9102', c1);
  ok(!idsDe(rc.datos.otros).includes(lOtro) && idsDe(rc.datos.otros).includes(lSin), 'la coordinadora ve solo los de su rama (no el líder de otro coordinador), y a lSin en «Otros líderes»');
  const crearA = await pedir('POST', '/tareas', admin, { tipo: 'visita', titulo: 'Visitar El Carmen', asignada_a: lSin, territorio_id: 9102 });
  ok(crearA.status === 201, 'el servidor ACEPTA la tarea para quien sale en «Otros líderes» (ya no hay 422)', crearA);
  // el tope de 500
  const masivos = [];
  for (let i = 0; i < 520; i++) masivos.push([`Lider Masivo ${String(i).padStart(3, '0')}`, `9830${String(i).padStart(5, '0')}`, `m${i}`]);
  const rolLider = (await q(`SELECT id FROM roles WHERE nombre = 'lider'`))[0].id;
  await q(`INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo) VALUES ?`, [masivos.map((m) => [m[0], m[1], m[2], 'x', rolLider, 1])]);
  const nuevos = await q(`SELECT id FROM usuarios WHERE nombre LIKE 'Lider Masivo %'`);
  await q(`INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES ?`, [nuevos.map((u) => [u.id, 'lider', c1, 1])]);
  const lista = await pedir('GET', '/tareas/responsables', admin);
  ok(lista.datos.responsables.length > 500, 'sin el tope de 500: el administrador recibe ' + lista.datos.responsables.length + ' personas');
  const t0 = Date.now();
  const rbm = await pedir('GET', '/tareas/responsables?territorio_id=9102', admin);
  console.log('       (con ' + (rbm.datos.otros.length + rbm.datos.responsables.length) + ' líderes, el selector del barrio responde en ' + (Date.now() - t0) + ' ms)');
  ok(rbm.status === 200 && rbm.datos.otros.length > 500, 'y «Otros líderes» también pasa de 500');
  await q(`DELETE FROM estructura WHERE usuario_id IN (SELECT id FROM usuarios WHERE nombre LIKE 'Lider Masivo %')`); await q(`DELETE FROM usuarios WHERE nombre LIKE 'Lider Masivo %'`);

  /* ================================================================ E. el coordinador asigna solo a su rama */
  console.log('\n[E] El coordinador asigna y edita solo lo que le toca');
  await q('DELETE FROM tareas');
  const crearC = (para, o = {}) => pedir('POST', '/tareas', c1, { tipo: 'libre', titulo: 'Registrar votantes', asignada_a: para, ...o });
  ok((await crearC(lRojo)).status === 201 && (await crearC(sub)).status === 201, 'a su líder y al sublíder de su líder: 201');
  const aAjeno = await crearC(lOtro);
  ok(aAjeno.status === 403, 'a un líder AJENO (petición a mano): 403', aAjeno);
  ok((await crearC(c1)).status === 403 && (await crearC(c2)).status === 403 && (await crearC(admin)).status === 403, 'a sí mismo, a otro coordinador o al administrador: 403');
  ok((await pedir('POST', '/tareas', lRojo, { tipo: 'libre', titulo: 'Registrar votantes', asignada_a: sub })).status === 403, 'el líder (Agregar 0) sigue sin poder crear: 403');
  const propia = (await q(`SELECT id FROM tareas WHERE creada_por = ? AND asignada_a = ? LIMIT 1`, [c1, lRojo]))[0].id;
  ok((await pedir('PUT', '/tareas/' + propia, c1, { titulo: 'Registrar 30 votantes' })).status === 200, 'edita una tarea que ÉL creó: 200');
  const ajenaAlC = await tarea({ titulo: 'La creó el administrador', creador: admin, para: lRojo });
  const e1 = await pedir('PUT', '/tareas/' + ajenaAlC, c1, { titulo: 'No debería' });
  ok(e1.status === 404, 'pero NO la que creó otro, aunque sea de su rama (404, no se dice más)', e1);
  ok((await pedir('PUT', '/tareas/' + propia, c1, { asignada_a: lOtro })).status === 403, 'y no puede reasignar una suya a un líder ajeno (403)');
  ok((await pedir('POST', '/tareas', admin, { tipo: 'libre', titulo: 'Admin sin cambios', asignada_a: lOtro })).status === 201 && (await pedir('POST', '/tareas', admin, { tipo: 'libre', titulo: 'Admin al coordinador', asignada_a: c1 })).status === 201, 'el administrador sigue igual: a cualquiera (201)');
  ok((await pedir('PUT', '/tareas/' + ajenaAlC, admin, { titulo: 'El admin sí edita' })).status === 200, 'y edita lo que quiera (200)');

  /* ================================================================ F. el seguimiento */
  console.log('\n[F] Seguimiento: de rojo a verde y pestañas');
  await q('DELETE FROM tareas');
  const mk = (o) => tarea({ creador: c1, ...o });
  await mk({ titulo: 'Pendiente', para: lRojo, fecha: await f(3) });
  await mk({ titulo: 'Vencida', para: lRojo, fecha: await f(-3) });
  const hecha = await mk({ titulo: 'Hecha', para: lVerde, estado: 'hecha' });
  await mk({ titulo: 'Ajena a su rama', para: lOtro, creador: c2 });
  await mk({ titulo: 'La creó el admin', para: lVerde, creador: admin });
  const seg = await pedir('GET', '/tareas/coordinador', c1);
  ok(seg.status === 200 && seg.datos.lideres.length >= 7, 'GET /tareas/coordinador: 200 y sus líderes', seg.status);
  const orden = { rojo: 0, amarillo: 1, verde: 2, sin_meta: 3 };
  const col = seg.datos.lideres.map((l) => orden[l.semaforo] ?? 3);
  ok(col.every((v, i) => i === 0 || col[i - 1] <= v), 'ordenados de rojo a verde (sin meta al final): ' + seg.datos.lideres.slice(0, 4).map((l) => l.nombre.split(' ').pop() + ':' + l.semaforo).join(', '));
  ok(seg.datos.lideres.find((l) => l.id === lRojo).abiertas === 2, 'cuántas tareas abiertas tiene cada uno (Lider Rojo: 2)');
  ok(!seg.datos.lideres.some((l) => l.id === lInactivo), 'una cuenta inactiva no aparece (no se le puede asignar)');
  ok(!seg.datos.lideres.some((l) => l.id === lOtro) && seg.datos.tareas.every((t) => t.titulo !== 'Ajena a su rama' && t.titulo !== 'La creó el admin'), 'solo SUS líderes y solo las tareas que ÉL asignó');
  const gr = (g) => seg.datos.tareas.filter((t) => t.grupo === g).map((t) => t.titulo);
  ok(gr('pendientes').join() === 'Pendiente' && gr('vencidas').join() === 'Vencida' && gr('hechas').join() === 'Hecha', 'los estados caen en Pendientes / Vencidas / Hechas', seg.datos.tareas);
  ok(seg.datos.lideres.every((l) => !('cedula' in l) && !('email' in l) && !('numero_identificacion' in l)), 'sin cédulas ni correos');
  ok((await pedir('GET', '/tareas/coordinador', lRojo)).status === 403, 'un líder pidiendo el seguimiento a mano: 403');
  void hecha;

  /* ================================================================ G. pantallas en Chromium */
  console.log('\n[G] Chromium 390×844 y 1280');
  const navegador = await lanzar();
  const p = await navegador.pagina('about:blank');
  const entrarComo = async (id) => { await p.cmd('Network.clearBrowserCookies'); await p.cmd('Network.setCookie', { name: 'ej_usuario', value: String(id), url: base }); };
  const vista = (w, h, movil) => p.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: movil ? 2 : 1, mobile: movil });
  const ir = async (ruta, ms = 2600) => { await p.cmd('Page.navigate', { url: base + ruta }); await espera(ms); };
  const foto = async (nombre) => { const r = await p.cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SALIDA, nombre + '.png'), Buffer.from(r.result.data, 'base64')); };
  const ev = (x) => p.ev(x);
  await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: 'window.confirm = () => true;' });
  await q('DELETE FROM tareas'); await q('DELETE FROM tarea_historial');
  const hoyT = hoy;
  await tarea({ titulo: 'Visitar el barrio La Esperanza', fecha: await f(-1), para: lVerde, tipo: 'visita', zona: 'La Esperanza' });
  await tarea({ titulo: 'Llevar los volantes a la junta', fecha: hoyT, para: lVerde });
  await tarea({ titulo: 'Reunión con sublíderes', fecha: await f(5), para: lVerde });

  await vista(390, 844, true);
  await entrarComo(lVerde);
  await ir('/app/inicio.html', 3500);
  const tarj = await ev(`(() => {
    const t = document.querySelector('#pl-tareas'); if (!t) return null;
    const cs = getComputedStyle(t), ti = t.querySelector('.pl-tareas-titulo'), roja = t.querySelector('.pl-tareas-roja');
    const tarjetas = [...document.querySelectorAll('#panel-lider > .pl-tarjeta')];
    return { primera: tarjetas[0] === t, fondo: cs.backgroundColor, borde: cs.borderLeftColor, anchoBorde: cs.borderLeftWidth, titulo: ti && ti.textContent, tam: ti && getComputedStyle(ti).fontSize,
      texto: t.textContent.replace(/\\s+/g, ' '), roja: roja && getComputedStyle(roja).color, items: t.querySelectorAll('.pl-tareas-lista li').length, boton: (t.querySelector('.pl-tareas-boton') || {}).textContent };
  })()`);
  ok(tarj && tarj.primera, 'la tarjeta «Mis tareas» es la PRIMERA del Inicio', tarj);
  ok(tarj && tarj.fondo === 'rgb(255, 195, 0)' && tarj.borde === 'rgb(8, 66, 152)', 'fondo #FFC300 y borde izquierdo #084298', tarj);
  ok(tarj && tarj.titulo === 'Mis tareas' && tarj.tam === '19px', 'título «Mis tareas» de 19 px', tarj);
  ok(tarj && /Tiene 3 tareas pendientes · 1 vence hoy/.test(tarj.texto) && /1 vencida/.test(tarj.texto) && tarj.roja === 'rgb(214, 58, 58)', 'frase «Tiene 3 tareas pendientes · 1 vence hoy · 1 vencida» con la vencida en rojo #d63a3a', tarj && tarj.texto);
  ok(tarj && tarj.items === 2 && /Visitar el barrio/.test(tarj.texto) && tarj.boton === 'Ver mis tareas', 'las 2 más próximas (título + fecha) y el botón «Ver mis tareas»', tarj);
  const menu = await ev(`(() => { const g = [...document.querySelectorAll('.menu-grupo')]; const i = g.findIndex((x) => /Mis tareas/.test(x.textContent));
    const globo = document.querySelector('#globo-mis-tareas'); const ent = [...document.querySelectorAll('.menu-boton .texto strong')].map((x) => x.textContent);
    return { grupo: i, globo: globo && !globo.hidden ? globo.textContent : null, color: globo && getComputedStyle(globo).backgroundColor, orden: ent }; })()`);
  ok(menu.grupo === 0 && menu.globo === '3' && menu.color === 'rgb(214, 58, 58)', 'en el menú, «Mis tareas» va en el primer grupo con el globo rojo (3 = pendientes + vencidas)', menu);
  const iM = menu.orden.indexOf('Mis tareas');
  ok(iM >= 0 && !(menu.orden.indexOf('Reportar un problema') >= 0 && menu.orden.indexOf('Reportar un problema') < iM), '…y arriba de Reportar un problema / Mis problemas reportados', menu.orden);
  await foto('01-lider-inicio-390');
  await ev(`window.scrollTo(0, 0)`);
  // sin tareas pendientes: tarjeta pequeña gris
  await entrarComo(lRojo);
  await ir('/app/inicio.html', 3200);
  const gris = await ev(`(() => { const t = document.querySelector('#pl-tareas'); if (!t) return null; return { fondo: getComputedStyle(t).backgroundColor, texto: t.textContent.trim(), alto: t.getBoundingClientRect().height, pos: [...document.querySelectorAll('#panel-lider > .pl-tarjeta')].indexOf(t) }; })()`);
  ok(gris && /No tiene tareas pendientes/.test(gris.texto) && gris.alto < 70 && gris.fondo !== 'rgb(255, 195, 0)', 'sin tareas: tarjeta pequeña gris «No tiene tareas pendientes»', gris);
  await foto('02-lider-sin-tareas-390');

  // El coordinador
  await entrarComo(c1);
  await ir('/app/inicio.html', 3500);
  const mc = await ev(`[...document.querySelectorAll('.menu-boton .texto strong')].map((x) => x.textContent)`);
  ok(mc.includes('Tareas de mis líderes') && mc.indexOf('Tareas de mis líderes') < mc.indexOf('Mis tareas') + 1 && mc.indexOf('Mis líderes') < mc.indexOf('Tareas de mis líderes'), 'el menú del coordinador trae «Tareas de mis líderes» en el grupo de su equipo, junto a «Mis líderes»', mc.slice(0, 6));
  await foto('03-coordinador-menu-390');
  await ir('/app/coordinador-tareas.html', 3000);
  const pant = await ev(`(() => ({ filas: document.querySelectorAll('.lider-fila').length, puntos: [...document.querySelectorAll('.lider-fila .punto')].map((x) => x.className.replace('punto ', '')), sub: document.querySelector('.lider-fila .sub').textContent, boton: document.querySelector('#btn-nueva').textContent }))()`);
  ok(pant.filas >= 7 && pant.boton === 'Nueva tarea' && /al corte|Sin meta/.test(pant.sub), 'lista de SUS líderes con «X de Y al corte» y el botón «Nueva tarea»', pant);
  await foto('04-coordinador-tareas-390');
  await ev(`document.querySelector('#btn-nueva').click()`);
  await espera(1200);
  await ev(`(() => { const s = document.querySelector('#f-lider'); s.value = '${lRojo}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const sug = await ev(`(() => { const s = document.querySelector('#f-sugerencia'); return { visible: getComputedStyle(s).display !== 'none', texto: s.textContent, tams: ['#f-lider','#f-tipo','#f-barrio','#f-titulo','#f-fecha'].map((x) => getComputedStyle(document.querySelector(x)).fontSize) }; })()`);
  ok(/Este líder está en rojo: puede asignarle registrar votantes/.test(sug.texto) && sug.visible, 'con un líder en rojo sale la sugerencia «Este líder está en rojo: puede asignarle registrar votantes»', sug);
  ok(sug.tams.every((t) => parseFloat(t) >= 16), 'los campos del formulario son de 16 px o más', sug.tams);
  await foto('05-coordinador-formulario-390');
  await ev(`document.querySelector('#f-usar-sug').click(); document.querySelector('#f-fecha').value = '${await f(7)}'`);
  await ev(`document.querySelector('#f-guardar').click()`);
  await espera(1800);
  const creada = await q(`SELECT estado, asignada_a, creada_por, titulo FROM tareas WHERE titulo = 'Registrar votantes' AND creada_por = ?`, [c1]);
  ok(creada.length === 1 && creada[0].asignada_a === lRojo, 'el coordinador crea la tarea desde el celular para su líder (queda en la base)', creada);
  await ev(`document.querySelector('[data-grupo=vencidas]').click()`);
  // contacto
  await q('DELETE FROM tareas');
  await tarea({ titulo: 'Con teléfono', para: lRojo, fecha: await f(2) });
  await tarea({ titulo: 'No contactar', para: lNoCont, fecha: await f(2) });
  await tarea({ titulo: 'Sin teléfono', para: lSinTel, fecha: await f(2) });
  await tarea({ titulo: 'Esta ya venció', para: lVerde, fecha: await f(-4) });
  await tarea({ titulo: 'Esta ya está hecha', para: lVerde, estado: 'hecha' });
  await ir('/app/coordinador-tareas.html', 3000);
  const tabs = await ev(`[...document.querySelectorAll('#pestanas button')].map((b) => b.textContent)`);
  ok(tabs.join('|') === 'Pendientes (3)|Vencidas (1)|Hechas (1)', 'pestañas con su cuenta: Pendientes / Vencidas / Hechas', tabs);
  const cont = await ev(`(() => { const c = (t) => { const caja = [...document.querySelectorAll('.caja-tar')].find((x) => x.textContent.includes(t)); if (!caja) return null;
    return { llamar: (caja.querySelector('.btn-llamar') || {}).href || null, wa: (caja.querySelector('.btn-whatsapp') || {}).href || null, sms: (caja.querySelector('.btn-sms') || {}).href || null, off: caja.querySelectorAll('.deshabilitado').length, nota: (caja.querySelector('.nota-contacto') || {}).textContent || '' }; };
    return { conTel: c('Con teléfono'), noCont: c('No contactar'), sinTel: c('Sin teléfono') }; })()`);
  ok(cont.conTel && /^tel:\+57310/.test(cont.conTel.llamar) && /^https:\/\/wa\.me\/57310/.test(cont.conTel.wa) && /^sms:\+57310/.test(cont.conTel.sms), 'Llamar, WhatsApp y SMS al líder', cont.conTel);
  ok(cont.noCont && cont.noCont.llamar && !cont.noCont.wa && !cont.noCont.sms && cont.noCont.off === 2, 'no_contactar: solo se puede llamar (WhatsApp y SMS deshabilitados)', cont.noCont);
  ok(cont.sinTel && !cont.sinTel.llamar && cont.sinTel.off === 3, 'sin celular: los tres deshabilitados', cont.sinTel);
  await foto('06-coordinador-seguimiento-390');
  await ev(`document.querySelector('[data-grupo=vencidas]').click()`); await espera(300);
  ok((await ev(`document.querySelector('#lista-tareas').textContent`)).includes('Esta ya venció'), 'la pestaña Vencidas muestra la vencida');
  await ev(`document.querySelector('[data-grupo=hechas]').click()`); await espera(300);
  ok((await ev(`document.querySelector('#lista-tareas').textContent`)).includes('Esta ya está hecha'), 'la pestaña Hechas muestra la hecha');
  ok((await ev(`document.documentElement.scrollWidth <= window.innerWidth + 1`)), 'sin desbordamiento horizontal a 390 px');

  // Escritorio 1280: tareas.html con barrio
  await vista(1280, 900, false);
  await entrarComo(admin);
  await ir('/tareas.html', 3000);
  await ev(`(async () => { const b = document.querySelector('#btn-nueva, [data-nueva], #tar-btn-nueva') || [...document.querySelectorAll('button')].find((x) => /Nueva tarea/.test(x.textContent)); if (b) b.click(); })()`);
  await espera(1200);
  await ev(`(() => { const s = document.querySelector('#n-tipo'); s.value = 'visita'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await espera(1500);
  await ev(`(() => { const s = document.querySelector('#n-zona'); s.value = '9102'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await espera(2500);
  const sel = await ev(`(() => { const s = document.querySelector('#n-asignada'); return { grupos: [...s.querySelectorAll('optgroup')].map((g) => g.label + ':' + g.children.length), opts: [...s.options].map((o) => o.textContent), buscador: getComputedStyle(document.querySelector('#n-asig-buscar')).display }; })()`);
  ok(sel.grupos[0].startsWith('Líderes de este barrio') && sel.grupos[1] && sel.grupos[1].startsWith('Líderes sin barrios asignados'), 'tareas.html con barrio elegido: primero «Líderes de este barrio» y debajo «Líderes sin barrios asignados» (antes «Otros líderes»; Orden 187)', sel);
  ok(sel.opts.some((t) => /Andres Felipe Catano/.test(t)), 'el líder sin territorio ni votantes aparece (en «Otros líderes»)', sel.opts.slice(0, 12));
  ok(sel.buscador === (sel.opts.length - 1 > 8 ? '' : 'none') || sel.buscador !== 'none', 'el buscador por nombre aparece cuando hay más de 8 líderes');
  await ev(`(() => { const b = document.querySelector('#n-asig-buscar'); b.value = 'felipe'; b.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await espera(300);
  const fil = await ev(`[...document.querySelector('#n-asignada').options].map((o) => o.textContent)`);
  ok(fil.filter((t) => !/Elija/.test(t)).length === 1 && /Felipe/.test(fil[fil.length - 1]), 'el buscador filtra por nombre («felipe» deja a uno)', fil);
  await foto('07-escritorio-tareas-asignar-1280');
  await entrarComo(c1);
  await ir('/app/coordinador-tareas.html', 3000);
  await foto('08-coordinador-tareas-1280');

  navegador.cerrar();
  servidor.close();
  console.log('\n' + (fallos ? `FALLARON ${fallos} comprobaciones.` : 'Todo bien.') + '  Capturas en ' + SALIDA);
  await pool.end();
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR en la prueba:', e); process.exit(1); });
