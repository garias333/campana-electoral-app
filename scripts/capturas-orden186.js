#!/usr/bin/env node
// scripts/capturas-orden186.js — capturas del semáforo (órdenes 181/186): Inicio del líder (390×844) y Estructura escritorio con la leyenda (1280).
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada186 SALIDA=/ruta node scripts/capturas-orden186.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const path = require('path'); const http = require('http');
const pool = require('../config/db');
const { sembrar, crearApp, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { lanzar, espera } = require('./capturas/navegador');
const SALIDA = process.env.SALIDA || '/tmp/capturas-orden186'; fs.mkdirSync(SALIDA, { recursive: true });

(async () => {
  const { ids, votantes } = await sembrar(pool);
  // Un reparto con colores: Diego verificado, Beto con 3 de 5, Ana con 2 de 7.
  for (const v of votantes.diego) await pool.query('UPDATE votantes SET datos_verificados = 1 WHERE id = ?', [v]);
  for (const v of votantes.beto.slice(0, 3)) await pool.query("UPDATE votantes SET puesto_votacion = 'Puesto 1', mesa_votacion = 2 WHERE id = ?", [v]);
  for (const v of votantes.ana.slice(0, 2)) await pool.query('UPDATE votantes SET datos_verificados = 1 WHERE id = ?', [v]);
  await pool.query("UPDATE configuracion_campana SET fecha_eleccion = DATE_ADD(CURDATE(), INTERVAL 7 MONTH) WHERE id = 1");
  await require('../lib/claveCelular').sincronizarClaveCelular(pool, ids.coord1);
  const s = http.createServer(crearApp(pool)); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  const nav = await lanzar(); const p = await nav.pagina('about:blank'); const { cmd, ev } = p;
  const ir = async (u) => { await cmd('Page.navigate', { url: u }); await espera(1200); };
  const esperar = async (expr, ms = 10000) => { const t = Date.now() + ms; while (Date.now() < t) { try { if (await ev(expr)) return true; } catch (_) { /* */ } await espera(150); } return false; };
  const foto = async (n) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SALIDA, n + '.png'), Buffer.from(r.result.data, 'base64')); };
  const entrar = (c, k) => ev(`fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ${JSON.stringify(c)}, password: ${JSON.stringify(k)} }) }).then(x => x.status)`);

  // Inicio del líder (Ana), celular
  await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await ir(base + '/login.html');
  console.log('login líder:', await entrar('1055000001', '1055000001'));
  await ir(base + '/app/inicio.html');
  console.log('panel líder visible:', await esperar("!!document.getElementById('panel-lider') && !document.getElementById('panel-lider').hidden && document.querySelector('.pl-sem')"));
  await espera(500); await foto('inicio-lider-390x844');
  console.log('texto Mi meta:', (await ev("(document.querySelector('.pl-sem') || {parentElement:{innerText:''}}).parentElement.innerText")).replace(/\n/g, ' | '));

  // Estructura escritorio (admin), 1280
  await cmd('Network.clearBrowserCookies');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await ir(base + '/login.html'); await ev('localStorage.clear(); sessionStorage.clear()');
  console.log('login admin:', await entrar('admin.ej@ejemplo.co', CLAVE_ADMIN));
  await ir(base + '/territorial.html');
  await esperar("document.querySelectorAll('#tbody-estructura .ficha-p').length > 0 && !!document.querySelector('#selector-vistas-estructura')", 15000);
  await ev("document.querySelector('#selector-vistas-estructura [data-vista=\"tarjetas\"]').click()"); await espera(600);
  await ev("document.getElementById('bloque-estructura').scrollIntoView()"); await espera(300);
  await foto('estructura-tarjetas-1280');
  console.log('leyenda:', await ev("document.getElementById('leyenda-sem-estructura').innerText"));
  await ev("document.querySelector('#selector-vistas-estructura [data-vista=\"ranking\"]').click()"); await espera(600);
  await foto('estructura-ranking-1280');
  await nav.cerrar && nav.cerrar(); s.close(); await pool.end(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
