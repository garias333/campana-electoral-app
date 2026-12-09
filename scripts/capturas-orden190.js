#!/usr/bin/env node
// scripts/capturas-orden190.js — capturas del modal «Editar puesto de votación» (aumentar/disminuir mesas), orden 190.
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada190b SALIDA=/ruta node scripts/capturas-orden190.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const path = require('path'); const http = require('http');
const pool = require('../config/db');
const { sembrar, crearApp, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { lanzar, espera } = require('./capturas/navegador');
const SALIDA = process.env.SALIDA || '/tmp/capturas-orden190'; fs.mkdirSync(SALIDA, { recursive: true });
(async () => {
  const { ids } = await sembrar(pool);
  const [p] = await pool.query(`INSERT INTO dia_d_puestos_votacion (aspirante_id, nombre, cantidad_mesas, ctc_puesto_id) VALUES (0,'I.E. SAN JOSE',12,777)`);
  for (let i = 0; i < 8; i++) await pool.query(`INSERT INTO votantes (nombre, cedula, lider_id, puesto_votacion, mesa_votacion, categoria) VALUES (?,?,?,?,11,'votante')`, [`Votante ${i}`, `6100${i}`, ids.coord1, 'I.E. SAN JOSE']);
  const s = http.createServer(crearApp(pool)); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  const nav = await lanzar(); const pg = await nav.pagina('about:blank'); const { cmd, ev } = pg;
  const ir = async (u) => { await cmd('Page.navigate', { url: u }); await espera(1500); };
  const foto = async (n) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SALIDA, n + '.png'), Buffer.from(r.result.data, 'base64')); };
  const entrar = (c, k) => ev(`fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ${JSON.stringify(c)}, password: ${JSON.stringify(k)} }) }).then(x => x.status)`);
  for (const [nom, w, h, mob] of [['1280', 1280, 900, false], ['390x844', 390, 844, true]]) {
    await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: mob });
    await ir(base + '/login.html'); console.log('login', await entrar('admin.ej@ejemplo.co', CLAVE_ADMIN));
    await ir(base + '/configuracion.html');
    await ev(`abrirEdicionPuesto({id:${p.insertId}, nombre:'I.E. SAN JOSE', cantidad_mesas:12, ctc_puesto_id:777, mesas_catalogo:12})`); await espera(500);
    await foto(`editar-puesto-${nom}`);
    await ev(`document.getElementById('puesto-mesas-menos').click(); document.getElementById('puesto-mesas-menos').click()`);
    console.log('valor tras − −:', await ev(`document.getElementById('puesto-form-cantidad-mesas').value`));
    await ev(`document.getElementById('form-puesto').requestSubmit()`); await espera(900);
    console.log('aviso:', (await ev(`document.getElementById('puesto-form-aviso-mesas').innerText`)).replace(/\n/g, ' | '));
    await ev(`document.getElementById('puesto-form-aviso-mesas').scrollIntoView()`); await espera(200);
    await foto(`aviso-quitar-mesas-${nom}`);
    await ev(`document.getElementById('btn-puesto-cancelar-quitar').click()`);
    console.log('tras Cancelar, valor:', await ev(`document.getElementById('puesto-form-cantidad-mesas').value`), '| BD:', (await pool.query('SELECT cantidad_mesas c FROM dia_d_puestos_votacion WHERE id=?', [p.insertId]))[0][0].c);
    await cmd('Network.clearBrowserCookies');
  }
  await nav.cerrar && nav.cerrar(); s.close(); await pool.end(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
