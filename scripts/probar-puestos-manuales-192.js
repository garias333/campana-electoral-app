#!/usr/bin/env node
// scripts/probar-puestos-manuales-192.js — Orden 192: puestos agregados a mano en las listas (GET /api/catalogo/puestos, /dia-d/puestos-con-mesas).
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada192 node scripts/probar-puestos-manuales-192.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada/prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = process.env.CATALOGO_DB_PRUEBA || 'catalogo_prueba192'; delete process.env.NODE_ENV;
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
app.use('/api/catalogo', require('../routes/catalogo.routes'));
app.use('/api/votantes', require('../routes/votantes.routes'));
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
  const CAT = process.env.CATALOGO_DB;
  await q(`CREATE TABLE IF NOT EXISTS ${CAT}.ctc_territorios (id INT PRIMARY KEY, nombre VARCHAR(100), padre_id INT, nivel_id INT, estado VARCHAR(10) DEFAULT 'ACTIVO', codigo_dane VARCHAR(10))`);
  await q(`CREATE TABLE IF NOT EXISTS ${CAT}.ctc_alias (id INT AUTO_INCREMENT PRIMARY KEY, territorio_id INT, alias VARCHAR(100))`);
  await q(`CREATE TABLE IF NOT EXISTS ${CAT}.ctc_puestos_votacion (id INT PRIMARY KEY, nombre VARCHAR(100), municipio_id INT, estado VARCHAR(10) DEFAULT 'ACTIVO', total_mesas INT, direccion VARCHAR(100))`);
  await q(`DELETE FROM ${CAT}.ctc_territorios`); await q(`DELETE FROM ${CAT}.ctc_puestos_votacion`);
  await q(`INSERT INTO ${CAT}.ctc_territorios (id,nombre,padre_id,nivel_id) VALUES (1,'ANTIOQUIA',NULL,2),(2,'PUERTO BERRÍO',1,3),(3,'MEDELLÍN',1,3),(4,'CALDAS',NULL,2),(5,'SALAMINA',4,3)`);
  await q(`INSERT INTO ${CAT}.ctc_puestos_votacion (id,nombre,municipio_id,total_mesas) VALUES (911,'CARCEL',2,4),(912,'VIRGINIAS',2,6),(913,'COLEGIO X',2,5),(920,'PUESTO MEDELLIN',3,3),(930,'PUESTO SALAMINA',5,2)`);
  await q(`DELETE FROM configuracion_campana`);
  await q(`INSERT INTO configuracion_campana (id, departamento, ciudad) VALUES (1,'Antioquia','Puerto Berrío')`);
  await q(`DELETE FROM dia_d_puestos_votacion`);
  await q(`INSERT INTO dia_d_puestos_votacion (aspirante_id,nombre,cantidad_mesas,ctc_puesto_id) VALUES (0,'CARCEL',4,911),(0,'VIRGINIAS',8,912),(0,'CENTRO DÍA',7,NULL),(0,'colegio x',5,NULL)`);
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); }); base = `http://127.0.0.1:${srv.address().port}`;
  const admin = await usuario('Admin Prueba', 'admin'), lider = await usuario('Lider Prueba', 'lider');

  console.log('Puerto Berrío (ámbito municipal): catálogo + manuales');
  let r = await admin.pedir('GET', '/catalogo/puestos?municipio_id=2');
  const por = (n) => (r.datos || []).find(x => x.nombre === n);
  ok(r.status === 200 && Array.isArray(r.datos), 'responde', r);
  ok(por('CENTRO DÍA') && por('CENTRO DÍA').manual === true && por('CENTRO DÍA').total_mesas === 7 && por('CENTRO DÍA').id === null, 'CENTRO DÍA sale, manual, con 7 mesas', por('CENTRO DÍA'));
  ok(por('CENTRO DÍA') && por('CENTRO DÍA').dia_d_id > 0 && por('CENTRO DÍA').ya_agregado === true, 'CENTRO DÍA lleva dia_d_id y ya_agregado');
  ok(por('CARCEL').ya_agregado === true && por('CARCEL').total_mesas === 4 && por('CARCEL').manual === false, 'CARCEL: del catálogo, ya agregado');
  ok(por('VIRGINIAS').total_mesas === 8, 'VIRGINIAS usa las mesas de la campaña (8, no 6)');
  ok(por('COLEGIO X').ya_agregado === true && por('COLEGIO X').dia_d_id > 0 && por('COLEGIO X').total_mesas === 5, 'COLEGIO X (catálogo) con un manual homónimo: queda «ya agregado» apuntando al manual');
  ok((r.datos || []).filter(x => x.nombre.toUpperCase() === 'COLEGIO X').length === 1, 'manual «colegio x» (mismo nombre que el del catálogo) NO se duplica');
  ok(r.datos.length === 4, 'son 4: 3 del catálogo + CENTRO DÍA', r.datos.map(x => x.nombre));

  console.log('Otro municipio del departamento (ámbito municipal): sin manuales');
  r = await admin.pedir('GET', '/catalogo/puestos?municipio_id=3');
  ok(r.datos.length === 1 && !r.datos[0].manual, 'Medellín: solo el suyo', r.datos);
  console.log('Otro departamento: sin manuales');
  r = await admin.pedir('GET', '/catalogo/puestos?municipio_id=5');
  ok(r.datos.length === 1 && !r.datos[0].manual, 'Salamina (Caldas): solo el suyo', r.datos);

  console.log('Ámbito departamental: manuales en todos los municipios del departamento');
  await q(`UPDATE configuracion_campana SET ciudad='' WHERE id=1`);
  r = await admin.pedir('GET', '/catalogo/puestos?municipio_id=3');
  ok(r.datos.some(x => x.nombre === 'CENTRO DÍA' && x.manual), 'Medellín (ámbito Antioquia) ve CENTRO DÍA');
  r = await admin.pedir('GET', '/catalogo/puestos?municipio_id=5');
  ok(!r.datos.some(x => x.manual), 'Salamina sigue sin manuales');
  await q(`UPDATE configuracion_campana SET ciudad='Puerto Berrío' WHERE id=1`);

  console.log('Celular: /dia-d/puestos-con-mesas');
  r = await lider.pedir('GET', '/dia-d/puestos-con-mesas');
  ok(r.status === 200 && r.datos.length === 4, 'trae los 4', r);
  const cd = (r.datos || []).find(x => x.nombre === 'CENTRO DÍA');
  ok(cd && cd.cantidad_mesas === 7 && cd.manual === true, 'CENTRO DÍA: 7 mesas, manual', cd);
  ok(!(r.datos || []).find(x => x.nombre === 'CARCEL').manual, 'CARCEL no es manual');
  ok(!('ctc_puesto_id' in (r.datos[0] || {})), 'no se filtra ctc_puesto_id');

  console.log('Agregar un puesto ya agregado no lo duplica (el modal pasa a editar)');
  r = await admin.pedir('POST', '/dia-d/config/puestos-votacion', { nombre: 'CARCEL', cantidad_mesas: 4, ctc_puesto_id: 911 });
  ok(r.status === 400, 'duplicado del catálogo → 400', r);
  r = await admin.pedir('PUT', `/dia-d/config/puestos-votacion/${cd.id}`, { nombre: 'CENTRO DÍA', cantidad_mesas: 9 });
  ok(r.status === 200, 'editar mesas de un manual (190) → 200', r);
  r = await admin.pedir('GET', '/catalogo/puestos?municipio_id=2');
  ok(por('CENTRO DÍA').total_mesas === 9, 'el formulario ya ve 9 mesas');

  console.log('Guardar un votante en el puesto manual');
  await q(`UPDATE dia_d_puestos_votacion SET cantidad_mesas=7 WHERE nombre='CENTRO DÍA'`);
  r = await admin.pedir('POST', '/votantes', { nombre: 'Votante Centro Dia', cedula: '9' + sello + '1', telefono: '3001234567', categoria: 'votante', 
    departamento_votacion: 'Antioquia', municipio_votacion: 'Puerto Berrío', puesto_votacion: 'CENTRO DÍA', mesa_votacion: 5, consentimiento_autorizado: true });
  ok(r.status === 200 || r.status === 201, 'POST /votantes con puesto manual', r);
  const vv = (await q(`SELECT puesto_votacion, ctc_puesto_id, mesa_votacion, puesto_id FROM votantes WHERE cedula=?`, ['9' + sello + '1']))[0];
  console.log('  guardado:', JSON.stringify(vv));
  ok(vv && vv.puesto_votacion === 'CENTRO DÍA' && vv.ctc_puesto_id === null && Number(vv.mesa_votacion) === 5, 'puesto_votacion=«CENTRO DÍA», ctc_puesto_id nulo, mesa 5', vv);
  const sem = require('../lib/semaforoMetas');
  ok(sem.esVotanteVerificado({ puesto_votacion: vv.puesto_votacion, mesa_votacion: vv.mesa_votacion }), 'cuenta como verificado (nombre + mesa, regla 181)');

  srv.close(); await pool.end();
  console.log(fallos ? `\n${fallos} FALLO(S)` : '\nTODO OK'); process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
