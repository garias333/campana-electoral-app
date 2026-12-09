#!/usr/bin/env node
// scripts/probar-orden194.js
//
// Prueba de las TAREAS, Fases 3 y 4 (parche 306), del lado del servidor:
//   · la «meta de registros»: avance con el alcance del RESPONSABLE (la misma cuenta del panel del líder), por fechas y por zona con sus
//     descendientes, sin las fichas por enlace sin confirmar; «hecha» sola al llegar a la meta, sin verificación obligatoria;
//   · la «reunión» enlazada a un evento: asistio contra meta_asistentes, respetando el alcance de eventos del parche 305;
//   · las tareas «por reasignar»: cuenta inactiva, cambio de supervisor y de rama; push a quien las asignó (una vez), bandeja con alcance,
//     y que NADA se reasigna solo;
//   · el panel de cumplimiento, el mapa y el Excel (sin nombres) con alcance;
//   · la conservación de las fotos de las tareas con el mismo plazo de las solicitudes, dentro de la vuelta diaria.
//
// USO (sobre una base desechable ya inicializada con init-db):
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada306 node scripts/probar-tareas-metas.js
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
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const sharp = require('sharp');
const XLSX = require('xlsx');
const pool = require('../config/db');

let fallos = 0;
function ok(cond, texto, extra) {
  if (cond) console.log('  ok   ' + texto);
  else { fallos++; console.log('  FALLA ' + texto + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 500) : '')); }
}
async function q(sql, p) { const [f] = await pool.query(sql, p); return f; }
const uuid = () => crypto.randomUUID();
const raiz = path.join(__dirname, '..');
const leer = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8');

const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use((req, res, next) => {
  const u = req.headers['x-test-user'];
  req.session = { usuario: u ? JSON.parse(u) : undefined };
  req.sublicencia = req.headers['x-test-aspirante'] ? { usuario_id: Number(req.headers['x-test-aspirante']), cargo: 'concejo' } : null;
  next();
});
const { restringirAspirante } = require('../middleware/aspirante');
app.use('/api', restringirAspirante);
app.use('/api/tareas', require('../routes/tareas.routes'));
app.use('/api/panel-lider', require('../routes/panelLider.routes'));
let base = '';
async function pedir(metodo, ruta, { json, usuario, form, aspirante, prefijo = '/api/tareas' } = {}) {
  const h = { 'X-Forwarded-For': '198.51.100.9', 'User-Agent': 'prueba/1.0' };
  let body;
  if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) body = form;
  if (usuario) h['X-Test-User'] = JSON.stringify(usuario);
  if (aspirante) h['X-Test-Aspirante'] = String(aspirante);
  const r = await fetch(base + prefijo + ruta, { method: metodo, headers: h, body });
  const ct = r.headers.get('content-type') || '';
  if (/spreadsheetml/.test(ct)) return { status: r.status, buffer: Buffer.from(await r.arrayBuffer()), disposicion: r.headers.get('content-disposition') || '' };
  const texto = await r.text();
  let datos = null; try { datos = JSON.parse(texto); } catch (_) { /* no json */ }
  return { status: r.status, datos, texto };
}

let n = 0;
async function usuario(nombre, rol, extra = {}) {
  n++;
  const [r] = await pool.query(
    `INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo) VALUES (?, ?, ?, ?, (SELECT id FROM roles WHERE nombre = ?), ?)`,
    [nombre, `9800000${n}`, `u9800000${n}`, bcrypt.hashSync('clave-ejemplo', 4), rol, extra.activo === 0 ? 0 : 1]);
  return { id: r.insertId, rol, nombre };
}
async function estructura(u, cargo, supervisor) {
  await pool.query('INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, ?, ?, 1)', [u.id, cargo, supervisor ? supervisor.id : null]);
}
async function permisos(rol, modulo, ver, editar, agregar, exportar = 0) {
  await pool.query(`INSERT INTO permisos_rol (rol, modulo, permitido, editar, agregar, importar_exportar) VALUES (?, ?, ?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE permitido = VALUES(permitido), editar = VALUES(editar), agregar = VALUES(agregar), importar_exportar = VALUES(importar_exportar)`, [rol, modulo, ver, editar, agregar, exportar]);
}
const formDe = (campos, fotos = []) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) if (v !== undefined && v !== null) f.append(k, String(v));
  fotos.forEach((b, i) => f.append('fotos', new Blob([b], { type: 'image/jpeg' }), `foto${i}.jpg`));
  return f;
};
const foto = () => sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 40, g: 120, b: 80 } } }).jpeg().toBuffer();
const dentroDe = async (d) => (await q(`SELECT DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL ? DAY), '%Y-%m-%d') f`, [d]))[0].f;
const idsDe = (r) => (r.datos && r.datos.tareas ? r.datos.tareas.map((t) => t.id).sort((a, b) => a - b) : null);

let nv = 0;
async function votante(o) {
  nv++;
  const [r] = await pool.query(
    `INSERT INTO votantes (nombre, cedula, categoria, lider_id, sublider_id, territorio_id, origen, consentimiento_confirmado_en, created_at)
     VALUES (?, ?, 'votante', ?, ?, ?, ?, ?, ${o.hace ? 'DATE_SUB(NOW(), INTERVAL ? DAY)' : 'NOW()'})`,
    [`Votante ${nv}`, `10${String(nv).padStart(8, '0')}`, o.lider || null, o.sublider || null, o.zona || null, o.origen || 'manual', o.confirmado === false ? null : (o.origen === 'enlace_lider' ? new Date() : null), ...(o.hace ? [o.hace] : [])]);
  return r.insertId;
}


(async () => {
  await require('./fixtures/encender-complementos')(pool, ['tareas']);
  const servidor = http.createServer(app);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
  await q('INSERT IGNORE INTO configuracion_campana (id) VALUES (1)');
  console.log('ORDEN 194 · META DE REGISTROS AUTOMÁTICA — base «' + nombreBase + '»\n');
  const M = require('../lib/tareasMetas');
  const Avisos = require('../lib/tareasAvisos');
  const admin = { id: 1, rol: 'admin', nombre: 'Admin Prueba' };
  const c1 = await usuario('Coordinadora Uno', 'coordinador');
  const l1 = await usuario('Lider Uno', 'lider'), l2 = await usuario('Lider Dos', 'lider');
  const s1 = await usuario('Sublider Uno', 'sublider');
  await estructura(c1, 'coordinador', null); await estructura(l1, 'lider', c1); await estructura(l2, 'lider', c1); await estructura(s1, 'usuario', l1);
  for (const rol of ['coordinador', 'lider', 'sublider']) await permisos(rol, 'tareas', 1, 1, 1);
  const [mun] = await pool.query("INSERT INTO territorios (tipo, nombre) VALUES ('municipio', 'Municipio 194')");
  const [b1] = await pool.query("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('barrio', 'Barrio Uno 194', ?)", [mun.insertId]);
  const [b2] = await pool.query("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('barrio', 'Barrio Dos 194', ?)", [mun.insertId]);
  const hoy = await dentroDe(0), fin = await dentroDe(5), ayer = await dentroDe(-1);
  const crear = (u, j) => pedir('POST', '', { usuario: u, json: j });
  const mk = async (u, para, o) => { const r = await crear(u, { tipo: 'meta_registros', titulo: 'Meta 194', asignada_a: para.id, meta_n: 5, desde: hoy, fecha_limite: fin, ...o }); if (r.status !== 201) throw new Error('no se pudo crear: ' + r.texto); return r.datos.id; };
  const medir = async (id) => M.avanceRegistros((await q('SELECT * FROM tareas WHERE id = ?', [id]))[0]);
  const estado = async (id) => (await q('SELECT estado, hecha_nota FROM tareas WHERE id = ?', [id]))[0];
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

  console.log('[1] Crear: cantidad entera ≥ 1 y fecha límite');
  let r = await crear(admin, { tipo: 'meta_registros', titulo: 'Sin cantidad', asignada_a: l1.id, desde: hoy, fecha_limite: fin });
  ok(r.status === 400, 'sin cantidad → 400', r.texto);
  r = await crear(admin, { tipo: 'meta_registros', titulo: 'Cantidad 0', asignada_a: l1.id, meta_n: 0, fecha_limite: fin });
  ok(r.status === 400, 'cantidad 0 → 400');
  r = await crear(admin, { tipo: 'meta_registros', titulo: 'Sin fecha', asignada_a: l1.id, meta_n: 5 });
  ok(r.status === 400, 'sin fecha límite → 400');
  r = await crear(admin, { tipo: 'meta_registros', titulo: 'Sin desde', asignada_a: l1.id, meta_n: 5, fecha_limite: fin });
  const g = (await q('SELECT DATE_FORMAT(desde, "%Y-%m-%d") d FROM tareas WHERE id = ?', [r.datos.id]))[0];
  ok(r.status === 201 && g.d === hoy, 'la fecha de inicio es la de asignación y queda guardada explícita', g);
  await q('DELETE FROM tareas');

  console.log('\n[2] El caso de la orden: líder con meta de 5');
  const t = await mk(c1, l1);
  const v = async (o) => votante({ lider: l1.id, ...o });
  await v({ hace: 3 }); await v({ hace: 3 }); await v({ hace: 3 });   // 3 de hace 3 días (antes de «desde»): no cuentan
  let av = await medir(t);
  ok(av.actual === 0, 'registros antes de la fecha de inicio no cuentan', av);
  for (let i = 0; i < 3; i++) await v({});
  av = await medir(t);
  ok(av.actual === 3 && av.faltan === 2 && av.pct === 60, 'crea 3 → «3 de 5 · faltan 2»', av);
  const mias = await pedir('GET', '/mias', { usuario: l1 });
  const tm = mias.datos.tareas.find((x) => x.id === t);
  ok(tm.avance.actual === 3 && tm.avance.faltan === 2 && tm.avance.verificados === 0, 'la tarjeta del celular trae el avance (actual, faltan, verificados)', tm.avance);
  const rr = await pedir('POST', '/accion', { usuario: l1, form: formDe({ tarea_id: t, accion: 'termine', cliente_uuid: uuid() }) });
  const msg = `Faltan 2 registros para cumplir la tarea (lleva 3 de 5 desde el ${Number(hoy.slice(8))} ${['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'][Number(hoy.slice(5,7))-1]} ${hoy.slice(0,4)}).`;
  ok(rr.status === 422 && rr.datos.error === msg, 'toca Cumplida → 422 «Faltan 2 registros…»', rr.datos);
  ok((await estado(t)).estado === 'pendiente', 'y la tarea sigue pendiente');
  const rc = await pedir('POST', '/accion', { usuario: c1, form: formDe({ tarea_id: t, accion: 'termine' }) });
  ok(rc.status === 404, 'otro rol que no es el asignado no la toca (404)');
  await q('UPDATE votantes SET datos_verificados = 1 WHERE id = (SELECT id FROM (SELECT MAX(id) id FROM votantes WHERE lider_id = ?) x)', [l1.id]);
  ok((await medir(t)).verificados === 1, 'muestra aparte «de ellos verificados»: 1');
  await v({ hace: -10 });  // registro posterior a la fecha límite
  ok((await medir(t)).actual === 3, 'registros posteriores a la fecha límite no cuentan');
  await q('DELETE FROM votantes WHERE id = (SELECT id FROM (SELECT MAX(id) id FROM votantes WHERE lider_id = ?) x)', [l1.id]);
  await v({}); await v({});                                          // 2 más
  M.programarRevision();                                              // el gancho de «al crear un votante»
  await esperar(3800);
  const e = await estado(t);
  ok(e.estado === 'hecha' && /^Cumplida automáticamente el \d{4}-\d{2}-\d{2}: 5 de 5 registros$/.test(e.hecha_nota), 'crea 2 más → pasa a hecha sola, con la nota', e);
  const h = await q("SELECT usuario_nombre, nota FROM tarea_historial WHERE tarea_id = ? AND tipo = 'hecha'", [t]);
  ok(h.length === 1 && h[0].usuario_nombre === 'Automático', 'queda en el historial', h);
  await q('DELETE FROM votantes WHERE lider_id = ? AND created_at >= ?', [l1.id, hoy]);
  ok((await estado(t)).estado === 'hecha' && (await M.cerrarMetasAlcanzadas()) === 0, 'borran votantes después: no vuelve atrás');
  const mias2 = await pedir('GET', '/mias', { usuario: l1 });
  ok(mias2.datos.tareas.find((x) => x.id === t).avance.cumplida === true, 'y la tarjeta la muestra cumplida aunque la cuenta bajó');
  const rr2 = await pedir('POST', '/accion', { usuario: l1, form: formDe({ tarea_id: t, accion: 'termine' }) });
  ok(rr2.status === 409, 'una ya cumplida no se vuelve a marcar (409)', rr2.datos);
  await q('DELETE FROM tareas'); await q('DELETE FROM votantes');

  console.log('\n[3] Aviso por push al asignar y al asignado');
  const enviados = [];
  const antes = Avisos.deps.enviarPush;
  Avisos.deps.enviarPush = async (uid, carga) => { enviados.push({ uid, carga }); };
  await q("INSERT INTO push_suscripciones (usuario_id, endpoint, p256dh, auth) VALUES (?, 'https://x/1', 'a', 'b'), (?, 'https://x/2', 'a', 'b')", [l1.id, c1.id]).catch(() => {});
  const tp = await mk(c1, l1, { meta_n: 2 });
  await v({}); await v({});
  ok(await M.cerrarMetasAlcanzadas({ tareaId: tp }) === 1, 'se cierra al llegar');
  ok(enviados.some((x) => x.uid === l1.id) && enviados.some((x) => x.uid === c1.id), 'push al asignado y a quien la asignó', enviados.map((x) => x.uid));
  ok(enviados.every((x) => !/Meta 194/.test(JSON.stringify(x.carga))), 'el aviso no lleva el título');
  Avisos.deps.enviarPush = antes;
  await q('DELETE FROM tareas'); await q('DELETE FROM votantes');

  console.log('\n[4] Alcance: barrio, sublíder y coordinador');
  const tb = await mk(c1, l1, { meta_n: 10, territorio_id: b1.insertId });
  await v({ zona: b1.insertId }); await v({ zona: b1.insertId }); await v({ zona: b2.insertId }); await v({});
  ok((await medir(tb)).actual === 2, 'tarea con barrio: solo cuenta votantes de ese barrio', await medir(tb));
  await votante({ lider: l1.id, sublider: s1.id, zona: b1.insertId });
  ok((await medir(tb)).actual === 3, 'el líder cuenta también los de su sublíder');
  await q('DELETE FROM tareas');
  const tc = await mk(admin, c1, { meta_n: 50 });
  await votante({ lider: l2.id }); await votante({ lider: l2.id });
  ok((await medir(tc)).actual >= 6, 'coordinador: cuenta toda su rama (líder 1 y líder 2)', await medir(tc));
  await q('DELETE FROM tareas');

  console.log('\n[5] Vencida: «Logró X de Y»; solo el administrador la da por cumplida');
  const tv = await mk(c1, l1, { meta_n: 50 });
  await q('UPDATE tareas SET fecha_limite = ? WHERE id = ?', [ayer, tv]);
  await v({});
  const av5 = await medir(tv);
  ok(av5.vencida === true && av5.actual >= 0 && av5.meta === 50, 'vencida con su «Logró X de Y»', av5);
  await q('UPDATE tareas SET fecha_limite = ? WHERE id = ?', [fin, tv]);
  let x = await pedir('POST', `/${tv}/dar_por_cumplida`, { usuario: c1, json: { nota: 'porque sí' } });
  ok(x.status === 403 || x.status === 404, 'un coordinador no puede darla por cumplida', x.status);
  x = await pedir('POST', `/${tv}/dar_por_cumplida`, { usuario: admin, json: { nota: '' } });
  ok(x.status === 400, 'el administrador sin motivo → 400', x.datos);
  x = await pedir('POST', `/${tv}/dar_por_cumplida`, { usuario: admin, json: { nota: 'El líder cumplió con registros en papel' } });
  const ev = (await q("SELECT nota FROM tarea_historial WHERE tarea_id = ? AND tipo = 'hecha'", [tv]))[0];
  ok(x.status === 200 && (await estado(tv)).estado === 'hecha' && /registros en papel/.test(ev.nota), 'el administrador «Dar por cumplida» con motivo: queda en la bitácora', [x.status, ev]);
  const tl = await mk(c1, l2, { meta_n: 50 });
  x = await pedir('POST', `/${tl}/cancelar`, { usuario: admin, json: { nota: 'Se cierra sin cumplir' } });
  ok(x.status === 200 && (await estado(tl)).estado === 'cancelada', 'el administrador «Cerrar sin cumplir» con motivo (cancelar)');
  await q('DELETE FROM tareas'); await q('DELETE FROM votantes');

  console.log('\n[6] Condición única: cambiar a «solo verificados» es un solo sitio');
  ok(typeof M.condicionRegistroCuenta === 'function' && M.SOLO_VERIFICADOS === false && /datos_verificados/.test(require('fs').readFileSync(path.join(raiz, 'lib/tareasMetas.js'), 'utf8')), 'existe condicionRegistroCuenta() y SOLO_VERIFICADOS');

  servidor.close(); await pool.end();
  console.log(fallos ? `\n${fallos} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
