#!/usr/bin/env node
// scripts/capturas-orden194.js — capturas de la Orden 194 (meta de registros): tarjeta con avance y mensaje «Faltan N registros…».
// USO: DB_NAME=simulada194 (ya inicializada, VACÍA) ... node scripts/capturas-orden194.js [carpeta-de-salida]
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por «simulada» o «prueba».'); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const path = require('path'); const http = require('http'); const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { lanzar, espera } = require('./capturas/navegador');
const { crear } = require('./capturas/servidor');
const SALIDA = path.resolve(process.argv[2] || path.join(__dirname, '..', 'capturas-194'));
fs.mkdirSync(SALIDA, { recursive: true });
const q = async (s, p) => (await pool.query(s, p))[0];
let n = 0;
async function persona(nombre, rol, cargo, sup) {
  n++;
  const [r] = await pool.query(`INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo, clave_celular_pregunta_hecha) VALUES (?, ?, ?, ?, (SELECT id FROM roles WHERE nombre = ?), 1, 1)`,
    [nombre, `9400000${n}`, `u9400000${n}`, bcrypt.hashSync('clave-ejemplo', 4), rol]);
  if (cargo) await pool.query('INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, ?, ?, 1)', [r.insertId, cargo, sup || null]);
  return r.insertId;
}
(async () => {
  await require('./fixtures/encender-complementos')(pool, ['tareas']);
  await q('INSERT IGNORE INTO configuracion_campana (id) VALUES (1)');
  for (const [rol, v, e, a] of [['coordinador', 1, 1, 1], ['lider', 1, 1, 1]]) await q(`INSERT INTO permisos_rol (rol, modulo, permitido, editar, agregar) VALUES (?, 'tareas', ?, ?, ?) ON DUPLICATE KEY UPDATE permitido = VALUES(permitido), editar = VALUES(editar), agregar = VALUES(agregar)`, [rol, v, e, a]);
  const admin = await persona('Admin Ejemplo', 'admin');
  const coord = await persona('Marta Coordinadora', 'coordinador', 'coordinador');
  const lider = await persona('Luis Líder', 'lider', 'lider', coord);
  const d = async (k) => (await q(`SELECT DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL ? DAY), '%Y-%m-%d') f`, [k]))[0].f;
  const [t] = await pool.query(`INSERT INTO tareas (tipo, titulo, estado, meta_n, desde, fecha_limite, creada_por, asignada_a) VALUES ('meta_registros', 'Meta: 5 registros nuevos', 'pendiente', 5, ?, ?, ?, ?)`, [await d(0), await d(11), coord, lider]);
  await pool.query(`INSERT INTO tarea_historial (tarea_id, tipo, estado_despues, asignada_despues, usuario_id) VALUES (?, 'creada', 'pendiente', ?, ?)`, [t.insertId, lider, coord]);
  for (let i = 1; i <= 3; i++) await pool.query(`INSERT INTO votantes (nombre, cedula, categoria, lider_id, origen) VALUES (?, ?, 'votante', ?, 'manual')`, [`Votante ${i}`, `5500000${i}`, lider]);
  const servidor = http.createServer(crear(pool)); await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const nav = await lanzar(); const p = await nav.pagina('about:blank');
  const foto = async (nombre) => { const r = await p.cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SALIDA, nombre + '.png'), Buffer.from(r.result.data, 'base64')); console.log('  captura', nombre); };
  const entrar = (id) => p.cmd('Network.setCookie', { name: 'ej_usuario', value: String(id), url: base });
  const ir = async (ruta) => { await p.cmd('Page.navigate', { url: base + ruta }); await espera(2500); };
  await p.cmd('Network.enable');
  await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: 'window.confirm = () => true;' });
  // Celular 390×844
  await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await entrar(lider); await ir('/app/mis-tareas.html');
  await p.ev(`document.querySelector('[data-abrir="${t.insertId}"]').click()`); await espera(500);
  await foto('meta-tarjeta-lider-390x844');
  await p.ev(`document.querySelector('[data-cumplida="${t.insertId}"]').click()`); await espera(1200);
  await foto('meta-mensaje-faltan-390x844');
  console.log('  mensaje:', await p.ev(`(document.querySelector('#toast-app')||document.querySelector('#aviso')||{}).textContent`));
  await entrar(coord); await ir('/app/coordinador-tareas.html');
  await foto('meta-tarjeta-coordinador-390x844');
  // Escritorio 1280
  await p.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await entrar(admin); await ir('/tareas.html');
  await foto('meta-lista-escritorio-1280');
  await p.ev(`(() => { const tr = document.querySelector('tr[data-id="${t.insertId}"]'); if (tr) tr.click(); })()`); await espera(1200);
  await p.ev(`document.querySelector('#tar-detalle') && document.querySelector('#tar-detalle').scrollIntoView()`); await espera(300);
  await foto('meta-detalle-admin-1280');
  servidor.close(); await pool.end(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
