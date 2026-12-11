#!/usr/bin/env node
// scripts/medir-orden203-cdp.js — ORDEN 203: cuánto tarda el paso Inicio → Mis líderes / Mis tareas / Eventos en un celular con red lenta.
// La lentitud la pone un intermediario propio (150 ms de ida y vuelta, ~1,6 Mbps) y no la emulación de CDP, porque esa NO frena las peticiones del service worker.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada203 node scripts/medir-orden203-cdp.js   (base recién inicializada con init-db)
//      CODIGO=/ruta/a/otra/copia mide esa copia (para el «antes»). PUERTO_PRUEBA cambia el puerto (el Chromium de snap guarda el service worker por puerto).
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const pool = require('../config/db');
const { sembrar } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 33710;
const CODIGO = process.env.CODIGO || path.join(__dirname, '..');
const IDA_VUELTA = 150, BYTES_POR_S = 200000;

(async () => {
  const { ids } = await sembrar(pool);
  await sincronizarClaveCelular(pool, ids.coord1);
  await pool.query('UPDATE usuarios SET clave_celular_pregunta_hecha = 1');
  await pool.query('UPDATE complementos_campana SET activo = 1');
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 2, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: CODIGO, env: { ...process.env, PORT: String(PUERTO + 1), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 2}` }, stdio: 'ignore' });
  let enLinea = Promise.resolve();   // un solo «tubo» de bajada, como el de un teléfono
  const lento = http.createServer((req, res) => {
    setTimeout(() => {
      const r = http.request({ host: '127.0.0.1', port: PUERTO + 1, path: req.url, method: req.method, headers: req.headers }, (x) => {
        const trozos = [];
        x.on('data', (c) => trozos.push(c));
        x.on('end', () => {
          const cuerpo = Buffer.concat(trozos);
          enLinea = enLinea.then(() => new Promise((ok) => setTimeout(() => { res.writeHead(x.statusCode, x.headers); res.end(cuerpo); ok(); }, (cuerpo.length + 400) / BYTES_POR_S * 1000)));
        });
      });
      r.on('error', () => { res.writeHead(502); res.end(); });
      req.pipe(r);
    }, IDA_VUELTA);
  }).listen(PUERTO, '127.0.0.1');
  const BASE = `http://127.0.0.1:${PUERTO}`;
  let nav;
  try {
    for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/login.html'); if (r.ok) break; } catch (e) { /* arrancando */ } await espera(500); }
    nav = await lanzar();
    const p = await nav.pagina('about:blank');
    await p.cmd('Network.setBypassServiceWorker', { bypass: false });
    await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await p.cmd('Network.clearBrowserCookies');
    const hasta = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await p.ev(expr)) return Date.now(); } catch (_) { /* cargando */ } await espera(15); } throw new Error('no llegó: ' + expr); };
    await p.cmd('Page.navigate', { url: BASE + '/login.html' }); await hasta("document.readyState === 'complete'");
    await p.ev('localStorage.clear(); sessionStorage.clear()');
    const st = await p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/auth/login-coordinador', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: JSON.stringify({ cedula: '1023456789', clave: '456789' }) })).then(r => r.status)`);
    if (st !== 200) throw new Error('ingreso ' + st);
    const MENU = "location.pathname === '/app/inicio.html' && !!document.querySelector('#menu-app a[href=\"/app/mis-lideres.html\"]')";
    const inicio = async () => { await p.cmd('Page.navigate', { url: BASE + '/app/inicio.html' }); await espera(300); await hasta(MENU); await espera(2500); };
    await inicio(); await inicio();   // la segunda ya va con el service worker instalado
    const visible = (ruta) => `location.pathname === '${ruta}' && !!document.body && getComputedStyle(document.body).visibility === 'visible' && !!document.querySelector('#app-barra h1')`;
    const DESTINOS = [
      ['Mis líderes', '/app/mis-lideres.html', "document.querySelector('#lista') && document.querySelector('#lista').children.length > 0"],
      ['Mis tareas', '/app/mis-tareas.html', "document.querySelector('#lista-servidor') && !/Cargando/.test(document.querySelector('#lista-servidor').textContent)"],
      ['Eventos', '/app/eventos.html', "document.querySelector('#vista') && !/Cargando/.test(document.querySelector('#vista').textContent)"],
    ];
    const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
    for (const [nombre, ruta, datos] of DESTINOS) {
      const v = [], d = [], vuelta = [];
      for (let i = 0; i < 4; i++) {
        await inicio();
        const t0 = Date.now();
        await p.ev(`document.querySelector('#menu-app a[href="${ruta}"]').click()`);
        const t1 = await hasta(visible(ruta));
        const t2 = await hasta(`${visible(ruta)} && !!(${datos})`);
        await espera(900);
        const t3 = Date.now();
        await p.ev("document.querySelector('#app-barra .volver').click()");
        const t4 = await hasta(MENU + " && getComputedStyle(document.body).visibility === 'visible'");
        if (i) { v.push(t1 - t0); d.push(t2 - t0); vuelta.push(t4 - t3); }   // la primera visita (sin copia) no cuenta
      }
      console.log(`Inicio → ${nombre}: se ve la pantalla ${med(v)} ms · con datos ${med(d)} ms · volver al menú ${med(vuelta)} ms`);
    }
    const err = p.avisos.slice(0, 5); if (err.length) console.log('excepciones:', err);
  } finally {
    if (nav) nav.cerrar(); srv.kill('SIGKILL'); lento.close(); licencias.close(); await pool.end();
  }
})().catch((e) => { console.error(e); process.exit(1); });
