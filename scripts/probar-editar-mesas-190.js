#!/usr/bin/env node
// scripts/probar-editar-mesas-190.js — Orden 190: aumentar/disminuir mesas de un puesto (PUT /api/dia-d/config/puestos-votacion/:id).
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada190 node scripts/probar-editar-mesas-190.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada/prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente'; delete process.env.NODE_ENV;
const express = require('express'), session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { csrfToken, csrfProtegido } = require('../middleware/csrf');
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? ' → ' + JSON.stringify(x).slice(0, 500) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const app = express(); app.set('trust proxy', 1); app.use(express.json());
app.use(session({ key: 'campana_sid', secret: 's', store: new MySQLStore({}, pool), resave: false, saveUninitialized: false, cookie: { httpOnly: true, secure: false, sameSite: 'lax' } }));
app.use(csrfToken); app.get('/api/csrf-token', (req, res) => res.json({ csrfToken: req.session.csrfToken }));
app.use('/api', csrfProtegido);
app.use('/api/auth', require('../routes/auth.routes'));
app.use('/api/dia-d', require('../routes/diaD.routes'));
let base = '', ipN = 0;
function cliente() {
  const c = { cookie: '', csrf: null }, ip = `198.51.100.${(ipN++ % 200) + 20}`;
  c.pedir = async (m, ruta, json) => {
    const h = { 'X-Forwarded-For': ip }; if (c.cookie) h.Cookie = c.cookie; if (json) h['Content-Type'] = 'application/json';
    if (m !== 'GET') { if (!c.csrf) { const r0 = await fetch(base + '/api/csrf-token', { headers: h }); const n0 = (r0.headers.getSetCookie() || []).find(x => x.startsWith('campana_sid=')); if (n0) { c.cookie = n0.split(';')[0]; h.Cookie = c.cookie; } c.csrf = (await r0.json()).csrfToken; } h['X-CSRF-Token'] = c.csrf; }
    const r = await fetch(base + '/api' + ruta, { method: m, headers: h, body: json ? JSON.stringify(json) : undefined });
    const n = (r.headers.getSetCookie() || []).find(x => x.startsWith('campana_sid=')); if (n) { c.cookie = n.split(';')[0]; c.csrf = null; }
    let d = null; try { d = await r.json(); } catch (_) {} return { status: r.status, datos: d };
  }; return c;
}
const sello = String(Date.now()).slice(-6); let n = 0;
async function usuario(nombre, rol) {
  n++; const ced = `95${sello}${n}`;
  const [r] = await pool.query(`INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo) VALUES (?,?,?,?,(SELECT id FROM roles WHERE nombre=?),1)`, [nombre, ced, ced, bcrypt.hashSync('x', 4), rol]);
  const c = cliente(); await c.pedir('POST', '/auth/login', { email: ced, password: 'x', recordar: false }); c.id = r.insertId; return c;
}
(async () => {
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); }); base = `http://127.0.0.1:${srv.address().port}`;
  const admin = await usuario('Admin Prueba', 'admin'), lider = await usuario('Lider Prueba', 'lider'), tes = await usuario('Testigo Mesa11', 'testigo'), tes2 = await usuario('Coord Puesto', 'testigo');
  const [p] = await pool.query(`INSERT INTO dia_d_puestos_votacion (aspirante_id, nombre, cantidad_mesas) VALUES (0,'COLEGIO PRUEBA 190',10)`);
  const id = p.insertId, put = (c, b) => c.pedir('PUT', `/dia-d/config/puestos-votacion/${id}`, { nombre: 'COLEGIO PRUEBA 190', ...b });
  const mesas = async () => (await q(`SELECT cantidad_mesas c FROM dia_d_puestos_votacion WHERE id=?`, [id]))[0].c;

  console.log('Aumentar 10 → 12');
  let r = await put(admin, { cantidad_mesas: 12 }); ok(r.status === 200 && await mesas() === 12, 'admin sube a 12', r);
  const aud = await q(`SELECT detalle, usuario_id FROM auditoria WHERE entidad='dia_d_puestos_votacion' AND entidad_id=? ORDER BY id DESC LIMIT 1`, [id]);
  ok(aud[0] && /de 10 a 12/.test(aud[0].detalle) && aud[0].usuario_id === admin.id, 'auditoría «de 10 a 12» con el usuario', aud);
  const lis = await admin.pedir('GET', '/dia-d/config/puestos-votacion?cobertura=1');
  ok(lis.status === 200 && Array.isArray(lis.datos), 'la lista responde (sin ámbito: vacía es válida)');

  console.log('Disminuir 12 → 10 sin asignados');
  r = await put(admin, { cantidad_mesas: 10 }); ok(r.status === 200 && await mesas() === 10, 'baja sin avisos', r);

  console.log('Disminuir con gente en la mesa 11');
  await pool.query(`UPDATE dia_d_puestos_votacion SET cantidad_mesas=12 WHERE id=?`, [id]);
  for (let i = 0; i < 3; i++) await pool.query(`INSERT INTO votantes (nombre, cedula, lider_id, puesto_votacion, mesa_votacion, categoria) VALUES (?,?,?,?,?, 'votante')`, [`V${i}`, `8${sello}${i}`, lider.id, 'COLEGIO PRUEBA 190', 11]);
  await pool.query(`INSERT INTO estructura (usuario_id, cargo, tipo_testigo, puesto_votacion, puesto_id, mesa_votacion, activo) VALUES (?, 'testigo','mesa','COLEGIO PRUEBA 190',?,11,1)`, [tes.id, id]);
  await pool.query(`INSERT INTO estructura (usuario_id, cargo, tipo_testigo, puesto_votacion, puesto_id, mesas_asignadas, activo) VALUES (?, 'testigo','puesto','COLEGIO PRUEBA 190',?,'[3,11,12]',1)`, [tes2.id, id]);
  r = await put(admin, { cantidad_mesas: 10 });
  ok(r.status === 409 && r.datos.requiere_confirmacion, 'sin confirmar: 409', r);
  ok((r.datos.avisos || []).some(a => /^La mesa 11 tiene 3 votantes y 2 testigos/.test(a)), 'aviso con conteo', r.datos.avisos);
  ok(await mesas() === 12, 'cancelar (no confirmar) no cambia nada');
  ok((await q(`SELECT COUNT(*) n FROM estructura WHERE mesa_votacion=11`))[0].n === 1, 'testigos intactos antes de confirmar');
  r = await put(admin, { cantidad_mesas: 10, confirmar: true });
  ok(r.status === 200 && await mesas() === 10, 'confirmar baja a 10', r);
  ok((await q(`SELECT COUNT(*) n FROM votantes WHERE mesa_votacion=11`))[0].n === 3, 'votantes conservan mesa 11 (quedan fuera de rango)');
  ok((await q(`SELECT mesa_votacion m FROM estructura WHERE usuario_id=?`, [tes.id]))[0].m === null, 'testigo de mesa queda sin mesa');
  const lp = (await q(`SELECT mesas_asignadas m FROM estructura WHERE usuario_id=?`, [tes2.id]))[0].m;
  ok(JSON.stringify(typeof lp === 'string' ? JSON.parse(lp) : lp) === '[3]', 'coordinador de puesto conserva solo [3]', lp);
  ok(/Se confirmó quitar mesas/.test((await q(`SELECT detalle FROM auditoria WHERE entidad_id=? ORDER BY id DESC LIMIT 1`, [id]))[0].detalle), 'auditoría deja constancia de la confirmación');

  console.log('Validación y permisos');
  for (const v of [0, 201, 3.5, 'x']) { r = await put(admin, { cantidad_mesas: v }); ok(r.status === 400, `cantidad ${v} → 400`); }
  r = await put(lider, { cantidad_mesas: 5 }); ok(r.status === 403, 'líder → 403', r);
  r = await put(tes, { cantidad_mesas: 5 }); ok(r.status === 403, 'testigo → 403', r);
  ok(await mesas() === 10, 'los rechazados no cambiaron nada');
  srv.close(); await pool.end();
  console.log(fallos ? `\n${fallos} FALLO(S)` : '\nTODO OK'); process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
