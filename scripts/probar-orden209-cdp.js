#!/usr/bin/env node
// scripts/probar-orden209-cdp.js — ORDEN 209, Chromium contra el app.js real: el service worker se instala con complementos apagados o encendidos (y con un archivo que
// no contesta), /app/ abre sin señal, «Actualizar» desde los parches 410 y 411, el texto del panel según el rol y la guía del iPhone que no se repite.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada209 [PUERTO_PRUEBA=36500] node scripts/probar-orden209-cdp.js   (base recién inicializada)
// El Chromium de snap guarda los service workers por puerto entre corridas: si algo sale raro, repetir con otro PUERTO_PRUEBA.
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn, execSync } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { sembrar, CLAVE_CORREO, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const BASE_PUERTO = Number(process.env.PUERTO_PRUEBA) || 36500;
const RAIZ = path.join(__dirname, '..');
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 700) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ESTADO_SW = "navigator.serviceWorker.getRegistration().then(async (r) => ({ activo: r && r.active ? r.active.state : null, instalando: !!(r && r.installing), caches: await caches.keys() }))";
const GUARDADO = "caches.keys().then(async (k) => { const c = await caches.open('estrategia-v285'); return (await c.keys()).map((r) => new URL(r.url).pathname); })";

/** Una copia del código de un commit anterior (para actualizar «desde» ese parche). */
function copiaDe(commit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orden209-'));
  execSync(`git -C ${RAIZ} archive ${commit} | tar -x -C ${dir}`);
  fs.symlinkSync(path.join(RAIZ, 'node_modules'), path.join(dir, 'node_modules'));
  return dir;
}

/** El servidor detrás de un intermediario: `cortar()` simula quedarse sin señal y `colgar` deja una ruta sin respuesta. */
async function montar(puerto) {
  const est = { sinSenal: false, colgar: null, srv: null, raiz: RAIZ };
  const intermedio = http.createServer((a, b) => {
    if (est.sinSenal) return a.socket.destroy();
    if (est.colgar && a.url.startsWith(est.colgar)) return;
    const u = http.request({ host: '127.0.0.1', port: puerto + 1, path: a.url, method: a.method, headers: a.headers }, (r) => { b.writeHead(r.statusCode, r.headers); r.pipe(b); });
    u.on('error', () => b.destroy()); a.pipe(u);
  }).listen(puerto, '127.0.0.1');
  est.arrancar = async (raiz = RAIZ) => {
    if (est.srv) { await new Promise((si) => { est.srv.once('exit', si); est.srv.kill(); }); }
    est.srv = spawn(process.execPath, ['app.js'], { cwd: raiz, stdio: ['ignore', 'ignore', 'ignore'],
      env: { ...process.env, PORT: String(puerto + 1), NODE_ENV: 'development', COMPLEMENTOS_CACHE_MS: '0', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${puerto + 2}` } });
    for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${puerto + 1}/login.html`); return; } catch (e) { await espera(500); } }
    throw new Error('el servidor no arrancó en ' + raiz);
  };
  est.cerrar = () => { if (est.srv) est.srv.kill(); intermedio.closeAllConnections(); intermedio.close(); };
  est.base = `http://127.0.0.1:${puerto}`;
  return est;
}

async function abrir(nav, BASE, ua) {
  const p = await nav.pagina('about:blank');
  await p.cmd('Network.setBypassServiceWorker', { bypass: false });
  await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await p.cmd('Emulation.setTouchEmulationEnabled', { enabled: true });
  await p.cmd('Network.setUserAgentOverride', { userAgent: ua, platform: /iPhone/.test(ua) ? 'iPhone' : 'Linux armv8l' });
  await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: "window.__errores = []; addEventListener('error', (e) => window.__errores.push(e.message)); addEventListener('beforeinstallprompt', (e) => { if (e.isTrusted) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);" });
  const hasta = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const r = await p.ev(expr); if (r) return r; } catch (_) { /* cargando */ } await espera(150); } return null; };
  const ir = async (ruta, listo) => { await p.cmd('Page.navigate', { url: BASE + ruta }); await espera(500); const r = await hasta(listo || "document.readyState === 'complete'"); await espera(700); return r; };
  const limpiar = async () => { await p.cmd('Network.clearBrowserCookies'); await ir('/login.html'); await p.ev('localStorage.clear(); sessionStorage.clear()'); };
  const ingresar = async (cerrarGuia = true) => {
    await ir('/login.html');
    await p.ev(`(() => { const g = document.querySelector('#ia-guia .ia-cerrar'); if (g && ${cerrarGuia}) g.click(); document.getElementById('campo-cedula-coord').value = '1055000001'; document.getElementById('campo-clave-coord').value = '000001'; document.getElementById('form-coordinador').requestSubmit(); })()`);
    await hasta("location.pathname === '/app/inicio.html' && !!document.querySelector('#menu-app .menu-boton')"); await espera(1500);
  };
  return { p, hasta, ir, limpiar, ingresar };
}

(async () => {
  const { ids } = await sembrar(pool);
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  ids.candidato = (await q('INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, es_candidato) VALUES (?,?,?,?,?,?,1,1)',
    ['Juana Candidata Ejemplo', '1066000002', '1066000002', 'cand@ejemplo.co', bcrypt.hashSync(CLAVE_CORREO, 4), await rol('candidato')])).insertId;
  for (const k of ['coord1', 'ana']) await sincronizarClaveCelular(pool, ids[k]);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1, debe_cambiar_password = 0');
  const complementos = (v) => q('UPDATE complementos_campana SET activo = ?', [v]);
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); });
  const copias = [];
  let puerto = BASE_PUERTO;
  /** Cada caso: puerto, intermediario, servidor y navegador propios (así no hereda el service worker del anterior). */
  const caso = async (titulo, hacer, { raiz = RAIZ } = {}) => {
    console.log(`\n[${titulo}]`);
    puerto += 10;
    licencias.close(); await new Promise((si) => licencias.listen(puerto + 2, '127.0.0.1', si));
    const s = await montar(puerto); let nav;
    try { await s.arrancar(raiz); nav = await lanzar(); await hacer(s, nav); }
    catch (e) { fallos++; console.log('  FALLA el caso se cortó: ' + (e && e.stack || e)); }
    finally { if (nav) nav.cerrar(); s.cerrar(); }
  };

  try {
    for (const [nombre, v] of [['TODOS apagados', 0], ['TODOS encendidos', 1]]) {
      await complementos(v);
      await caso(`Complementos ${nombre}`, async (s, nav) => {
        const n = await abrir(nav, s.base, ANDROID); await n.limpiar();
        ok(await n.hasta(`${ESTADO_SW}.then((e) => e.activo === 'activated' && !e.instalando)`, 40000), 'el service worker queda «activated» (instalado desde el ingreso)', await n.p.ev(ESTADO_SW));
        await n.ingresar();
        ok(await n.hasta("caches.match('/app/inicio.html').then((r) => !!r)"), 'con sesión se guardan las pantallas de /app/');
        const g = await n.p.ev(GUARDADO);
        ok(['/login.html', '/js/offline-utils.js', '/js/api-core.js', '/app/inicio.html', '/app/registro-votante.html', '/territorial.html'].every((r) => g.includes(r)), 'la coraza está guardada', g.length);
        ok(g.includes('/testigos.html') === !!v, v ? '/testigos.html también' : '/testigos.html (apagado) no se guarda', g.includes('/testigos.html'));
        // Sin señal la app solo se queda adentro con la cuenta guardada en el teléfono (lo que hace «recordar»). El ingreso por cédula NO la guarda: eso es de antes y no cambia aquí.
        await n.p.ev("fetch('/api/auth/me').then((r) => r.json()).then((j) => guardarCuentaDispositivo(j.usuario, 'prueba'))");
        s.sinSenal = true;
        for (const ruta of ['/app/inicio.html', '/app/registro-votante.html']) {
          await n.ir(ruta, `location.pathname === '${ruta}' && document.readyState === 'complete'`);
          await espera(7000);   // los tres intentos de confirmar la sesión; después de eso ya no salta
          const r = await n.p.ev("({ ruta: location.pathname, texto: document.body.innerText.length, api: typeof window.api })");
          ok(r.ruta === ruta && r.texto > 100 && r.api === 'function', `sin señal abre ${ruta} y se queda`, r);
        }
      });
    }

    await complementos(0);
    await caso('Un archivo que nunca contesta', async (s, nav) => {
      s.colgar = '/js/qrcode-generator.js';
      const n = await abrir(nav, s.base, ANDROID);
      const t0 = Date.now();
      await n.p.cmd('Page.navigate', { url: s.base + '/login.html' });
      ok(await n.hasta(`${ESTADO_SW}.then((e) => e.activo === 'activated')`, 60000), `el service worker igual queda «activated» (${Math.round((Date.now() - t0) / 1000)} s)`, await n.p.ev(ESTADO_SW));
      const g = await n.p.ev(GUARDADO);
      ok(!g.includes('/js/qrcode-generator.js') && g.includes('/js/offline-utils.js') && g.includes('/testigos.html') === false, 'solo falta el que no contestó', g.length);
    });

    for (const [parche, commit] of [['410', '75a5f70'], ['411', '8762a78']]) {
      for (const [nombre, v] of [['apagados', 0], ['encendidos', 1]]) {
        await complementos(v);
        const vieja = copiaDe(commit); copias.push(vieja);
        await caso(`Del ${parche} a esta versión, complementos ${nombre}`, async (s, nav) => {
          const n = await abrir(nav, s.base, ANDROID); await n.limpiar(); await n.ingresar();
          await n.p.ev("(() => { const b = document.querySelector('.ia-ahora-no'); if (b) b.click(); })()");
          const antes = await n.p.ev(ESTADO_SW);
          await s.arrancar(RAIZ);
          await n.ir('/app/inicio.html', "!!window.VersionNueva && !!document.querySelector('#menu-app .menu-boton')");
          await n.p.ev('window.VersionNueva.revisar()');
          const hayBarra = await n.hasta("!!document.querySelector('#barra-version-nueva button')", 8000);
          // La pantalla va «red primero»: puede llegar ya nueva (sin barra). La barra se prueba con la pantalla vieja, que sigue abierta al publicar.
          console.log(`       antes: ${JSON.stringify(antes)} · barra tras recargar: ${!!hayBarra}`);
          ok(await n.hasta(`${ESTADO_SW}.then((e) => e.activo === 'activated' && !e.instalando && e.caches.join() === 'estrategia-v285')`, 40000), 'queda el service worker nuevo, «activated», y solo su caché', await n.p.ev(ESTADO_SW));
        }, { raiz: vieja });
        const otra = copiaDe(commit); copias.push(otra);
        await caso(`Barra «Actualizar» con la pantalla del ${parche} abierta, complementos ${nombre}`, async (s, nav) => {
          const n = await abrir(nav, s.base, ANDROID); await n.limpiar(); await n.ingresar();
          await n.p.ev("(() => { const b = document.querySelector('.ia-ahora-no'); if (b) b.click(); window.__sin_recargar = 1; })()");
          await s.arrancar(RAIZ);
          await n.p.ev('window.VersionNueva.revisar()');
          ok(await n.hasta("!!document.querySelector('#barra-version-nueva button')", 8000), 'sale la barra «Hay una versión nueva»');
          await n.p.ev("document.querySelector('#barra-version-nueva button').click()");
          ok(await n.hasta("window.__sin_recargar !== 1 && !!window.VersionNueva", 40000), '«Actualizar» recarga');
          ok(await n.hasta(`${ESTADO_SW}.then((e) => e.activo === 'activated' && !e.instalando && e.caches.join() === 'estrategia-v285')`, 40000), 'service worker v285 «activated»', await n.p.ev(ESTADO_SW));
          ok(await n.hasta("caches.match('/js/offline-utils.js').then((r) => !!r)"), 'lo que sirve sin señal quedó guardado', { guardado: await n.p.ev(GUARDADO), sw: await n.p.ev(ESTADO_SW), avisos: n.p.avisos });
          await espera(1500);
          ok(await n.p.ev("!document.getElementById('barra-version-nueva')"), 'la barra no vuelve a salir');
        }, { raiz: otra });
      }
    }

    // «Actualizar» tocado mientras el service worker se instalaba deja la caché a medias (carrera: no siempre se da). Aquí se provoca el resultado: caché borrada con él ya activo.
    await complementos(1);
    await caso('Caché borrada con el service worker ya activo', async (s, nav) => {
      const n = await abrir(nav, s.base, ANDROID); await n.limpiar(); await n.ingresar();
      await n.hasta("caches.match('/js/offline-utils.js').then((r) => !!r)");
      await n.p.ev("caches.keys().then((k) => Promise.all(k.map((x) => caches.delete(x))))");
      await n.ir('/app/inicio.html', "!!document.querySelector('#menu-app .menu-boton')");
      ok(await n.hasta("Promise.all(['/js/offline-utils.js', '/js/api-core.js', '/login.html'].map((u) => caches.match(u))).then((l) => l.every(Boolean))", 30000), 'la siguiente pantalla vuelve a guardar lo que sirve sin señal', await n.p.ev(GUARDADO));
    });

    await complementos(1);
    await caso('Texto del panel según el rol', async (s, nav) => {
      const n = await abrir(nav, s.base, ANDROID); await n.limpiar(); await n.ingresar();
      let t = await n.hasta("/recibe avisos/.test((document.getElementById('ia-panel') || {}).innerText || '') && document.getElementById('ia-panel').innerText");
      ok(/Entra más rápido, sin clave cada día, y recibe avisos/.test(t || ''), 'coordinador: «sin clave cada día»', t);
      for (const [quien, cuerpo, ruta, larga] of [['candidato', { email: 'cand@ejemplo.co', password: CLAVE_CORREO }, '/app/candidato.html', true], ['administrador', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }, '/app/admin-panel.html', false]]) {
        await n.limpiar();
        await n.p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo))} })).then(r => r.status)`);
        await n.ir(ruta, "!!document.getElementById('ia-panel')");
        t = await n.hasta("/recibe avisos/.test((document.getElementById('ia-panel') || {}).innerText || '') && document.getElementById('ia-panel').innerText");
        ok(larga ? /sin clave cada día/.test(t || '') : /Entra más rápido y recibe avisos/.test(t || '') && !/sin clave/.test(t), `${quien}: ${larga ? '«sin clave cada día»' : '«Entra más rápido y recibe avisos»'}`, t);
      }
    });

    await caso('iPhone: la guía no se repite', async (s, nav) => {
      const n = await abrir(nav, s.base, IPHONE); await n.limpiar(); await n.p.ev('sessionStorage.clear()'); await n.ir('/login.html', "!!document.getElementById('ia-guia')");
      ok(await n.p.ev("!!document.getElementById('ia-guia')"), 'en el ingreso sale la guía');
      await n.p.ev("document.querySelector('#ia-guia .ia-cerrar').click()");
      await n.p.ev("document.getElementById('campo-cedula-coord').value = '1055000001'; document.getElementById('campo-clave-coord').value = '000001'; document.getElementById('form-coordinador').requestSubmit()");
      await n.hasta("location.pathname === '/app/inicio.html' && !!document.querySelector('#menu-app .menu-boton')"); await espera(2500);
      ok(await n.p.ev("!document.getElementById('ia-panel') && !!document.querySelector('#menu-app [data-instalar-app]')"), '«Ingresar sin instalar»: el panel no sale en ese ingreso (queda la tarjeta)');
      await n.p.cmd('Network.clearBrowserCookies'); await n.ingresar();
      ok(await n.hasta("!!document.getElementById('ia-panel')", 8000), 'en el siguiente ingreso (misma pestaña) sí sale');
      ok(await n.p.ev('window.__errores.length === 0'), 'sin errores de JavaScript', await n.p.ev('window.__errores'));
    });
  } finally {
    licencias.close(); copias.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); await pool.end();
  }
  console.log(`\n${fallos ? fallos + ' FALLA(S)' : 'TODO BIEN'}`);
  process.exit(fallos ? 1 : 0);
})();
