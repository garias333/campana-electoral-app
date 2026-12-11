#!/usr/bin/env node
// scripts/probar-orden203-cdp.js — ORDEN 203, Chromium 390×844 contra el app.js real: zoom desde el botón (y al volver), barra quieta, sin destello blanco,
// «reducir movimiento», doble toque, recorrido de menús por rol, cierre de sesión, respaldo sin View Transitions y sin señal. Capturas inicio/mitad/final.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada203 node scripts/probar-orden203-cdp.js   (base recién inicializada con init-db)
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN, CLAVE_CORREO } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 34910;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden203'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 900) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];

(async () => {
  console.log('[Archivos]');
  const dir = path.join(__dirname, '..', 'public', 'app');
  const paginas = fs.readdirSync(dir).filter((f) => f.endsWith('.html'));
  const faltan = paginas.filter((f) => { const t = fs.readFileSync(path.join(dir, f), 'utf8'); return !(t.includes('/app/js/transiciones.js') && t.includes('id="tr-fin"') && t.includes('/app/estilos-app.css')); });
  ok(!faltan.length, `las ${paginas.length} pantallas de /app/ cargan el módulo y los estilos`, faltan);

  const { ids } = await sembrar(pool);
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  const persona = async (nombre, r, cedula, email) => (await q('INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, es_candidato) VALUES (?,?,?,?,?,?,1,?)',
    [nombre, cedula, cedula, email, bcrypt.hashSync(CLAVE_CORREO, 4), await rol(r), r === 'candidato' ? 1 : 0])).insertId;
  ids.testigo = await persona('Teo Testigo Ejemplo', 'testigo', '1066000001', null);
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, 'testigo', ?, 1)", [ids.testigo, ids.coord1]);
  ids.candidato = await persona('Juana Candidata Ejemplo', 'candidato', '1066000002', 'cand@ejemplo.co');
  for (const k of ['coord1', 'ana', 'sara', 'testigo']) await sincronizarClaveCelular(pool, ids[k]);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1');
  await q('UPDATE complementos_campana SET activo = 1');

  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 2, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', COMPLEMENTOS_CACHE_MS: '0', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 2}` }, stdio: 'ignore' });
  const BASE = `http://127.0.0.1:${PUERTO}`;
  let nav;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(BASE + '/login.html'); break; } catch (e) { await espera(500); } }
    nav = await lanzar();
    const p = await nav.pagina('about:blank');
    await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await p.cmd('Animation.enable');
    // En cada documento: se anotan los errores de consola, las animaciones de la transición, el fondo y la barra en el primer cuadro.
    await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `
      (function () {
        var anota = function (k, v) { try { var a = JSON.parse(sessionStorage.getItem(k) || '[]'); a.push(v); sessionStorage.setItem(k, JSON.stringify(a)); } catch (e) {} };
        var ce = console.error; console.error = function () { anota('p_err', location.pathname + ' ' + Array.from(arguments).map(String).join(' ')); return ce.apply(console, arguments); };
        addEventListener('error', function (e) { anota('p_err', location.pathname + ' ' + e.message); });
        addEventListener('unhandledrejection', function (e) { anota('p_err', location.pathname + ' rechazo ' + (e.reason && e.reason.message || e.reason)); });
        addEventListener('pagereveal', function (e) {
          var b = document.getElementById('app-barra'), o = document.getElementById('app-oculta-hasta-sesion');
          window.__primero = { fondo: getComputedStyle(document.documentElement).backgroundColor, barraTop: b ? Math.round(b.getBoundingClientRect().top) : null,
            barraAlto: b ? Math.round(b.getBoundingClientRect().height) : null, titulo: b ? (b.querySelector('h1') || {}).textContent : null, oculta: !!o, vt: !!e.viewTransition, anim: [] };
          if (e.viewTransition) e.viewTransition.ready.then(function () {
            window.__primero.anim = document.getAnimations().filter(function (a) { return a.effect && a.effect.pseudoElement; }).map(function (a) {
              return { n: a.animationName, de: a.effect.pseudoElement, ms: a.effect.getTiming().duration }; });
            window.__primero.origen = getComputedStyle(document.documentElement, '::view-transition-' + (document.documentElement.dataset.tr === 'volver' ? 'old' : 'new') + '(root)').transformOrigin;
            window.__primero.tr = document.documentElement.dataset.tr;
          }, function (err) { window.__primero.fallo = String(err); });
        });
      })();` });
    const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await p.ev(expr); if (v) return v; } catch (_) { /* cargando */ } await espera(100); } return null; };
    const foto = async (f) => { const r = await p.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); fs.writeFileSync(path.join(SALIDA, f), Buffer.from(r.result.data, 'base64')); };
    const ir = async (ruta, listo) => { await p.cmd('Page.navigate', { url: BASE + ruta }); await espera(400); const v = await hasta(listo || "document.readyState === 'complete'"); await espera(900); return v; };
    const POST = (ruta, cuerpo) => p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('${ruta}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo))} })).then(async r => { await r.text(); return r.status; })`);
    const QUIEN = {
      coordinador: ['login-coordinador', { cedula: '1023456789', clave: '456789' }],
      lider: ['login-celular', { cedula: '1055000001', clave: '000001' }],
      sublider: ['login-celular', { cedula: '1055000006', clave: '000006' }],
      testigo: ['login-celular', { cedula: '1066000001', clave: '000001' }],
      admin: ['login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }],
      candidato: ['login', { email: 'cand@ejemplo.co', password: CLAVE_CORREO }],
    };
    const entrar = async (quien) => {
      await p.cmd('Network.clearBrowserCookies');
      await ir('/login.html'); await p.ev('localStorage.clear(); sessionStorage.clear()');
      const st = await POST('/api/auth/' + QUIEN[quien][0], QUIEN[quien][1]);
      if (st !== 200) throw new Error('ingreso ' + quien + ' ' + st);
    };
    const MENU = "location.pathname === '/app/inicio.html' && !!document.querySelector('#menu-app a[href=\"/app/mis-lideres.html\"]') && !document.querySelector('#menu-app[data-tr-copia]')";
    const centro = (sel) => p.ev(`(() => { const e = document.querySelector('${sel}'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    const tocar = (sel) => p.ev(`document.querySelector('${sel}').click()`);
    const llego = async (ruta) => { await hasta(`location.pathname === '${ruta}' && !!window.__primero && (!window.__primero.vt || window.__primero.anim.length > 0)`); return p.ev('window.__primero'); };
    const capturar = async (nombre, accion) => {     // la transición a 1/20 de velocidad: 260 ms → 5,2 s
      await p.cmd('Animation.setPlaybackRate', { playbackRate: 0.05 });
      await accion(); await espera(500); await foto(`${nombre}-1-inicio.jpg`);
      await espera(1500); await foto(`${nombre}-2-mitad.jpg`);
      await p.cmd('Animation.setPlaybackRate', { playbackRate: 1 }); await espera(1200); await foto(`${nombre}-3-final.jpg`);
    };
    const hay = (r, nombre, pseudo) => (r.anim || []).some((a) => a.n === nombre && a.de === pseudo);

    console.log('\n[Zoom desde el botón · coordinador]');
    await entrar('coordinador'); await ir('/app/inicio.html', MENU);
    ok(await p.ev("!!window.CSSViewTransitionRule"), 'el navegador de prueba tiene View Transitions entre documentos');
    for (const [nombre, ruta] of [['mis-lideres', '/app/mis-lideres.html'], ['mis-tareas', '/app/mis-tareas.html'], ['eventos', '/app/eventos.html']]) {
      await ir('/app/inicio.html', MENU);
      const sel = `#menu-app a[href="${ruta}"]`;
      const c = await centro(sel); await espera(200);
      const antes = await p.ev("Math.round(document.getElementById('app-barra').getBoundingClientRect().top)");
      const scroll = await p.ev('scrollY');
      await capturar(`${nombre}-entrar`, () => tocar(sel));
      const r = await llego(ruta);
      ok(r.tr === 'entrar' && hay(r, 'tr-crecer', '::view-transition-new(root)') && hay(r, 'tr-alejar', '::view-transition-old(root)'), `${nombre}: entra creciendo y la anterior se aleja`, r);
      ok(r.origen === `${c.x}px ${c.y}px`, `${nombre}: crece desde el botón tocado (${c.x}, ${c.y})`, r.origen);
      ok(r.anim.filter((a) => a.n.startsWith('tr-')).every((a) => a.ms === 260), `${nombre}: 260 ms`, r.anim);
      ok(!r.anim.some((a) => /app-barra/.test(a.de)), `${nombre}: la barra superior no tiene animación`, r.anim);
      ok(r.barraTop === 0 && (await p.ev("Math.round(document.getElementById('app-barra').getBoundingClientRect().top)")) === 0 && (scroll > 0 || antes === 0), `${nombre}: la barra está en el mismo sitio antes, durante y después`, { antes, primero: r.barraTop, scroll });
      ok(r.fondo === 'rgb(244, 246, 251)' && !r.oculta, `${nombre}: primer cuadro con el fondo de la app y la pantalla a la vista`, r);
      const alto = await p.ev("Math.round(document.getElementById('app-barra').getBoundingClientRect().height)");
      ok(r.barraAlto === alto && !!r.titulo, `${nombre}: el encabezado nace con su alto definitivo (${alto} px)`, { primero: r.barraAlto, alto, titulo: r.titulo });
      await capturar(`${nombre}-volver`, () => tocar('#app-barra .volver'));
      const v = await llego('/app/inicio.html');
      ok(v.tr === 'volver' && hay(v, 'tr-encoger', '::view-transition-old(root)') && hay(v, 'tr-acercar', '::view-transition-new(root)'), `${nombre}: «‹» encoge la pantalla y aparece el menú`, v);
      ok(v.origen === `${c.x}px ${c.y}px`, `${nombre}: encoge hacia el botón del que salió`, v.origen);
    }

    console.log('\n[Botón atrás de Android / historial]');
    await ir('/app/inicio.html', MENU);
    const c = await centro('#menu-app a[href="/app/eventos.html"]'); await tocar('#menu-app a[href="/app/eventos.html"]'); await llego('/app/eventos.html'); await espera(800);
    await p.ev('window.__primero = null; history.back()');
    const a = await llego('/app/inicio.html');
    ok(a.tr === 'volver' && a.origen === `${c.x}px ${c.y}px`, 'atrás del sistema: encoge hacia el botón', a);

    console.log('\n[Doble toque]');
    await ir('/app/inicio.html', MENU);
    const n0 = p.peticiones.filter((u) => u.includes('/app/mis-tareas.html')).length;
    const prevenidos = await p.ev(`(() => { const a = document.querySelector('#menu-app a[href="/app/mis-tareas.html"]'); const r = []; const f = (e) => r.push(e.defaultPrevented); a.addEventListener('click', f);
      a.click(); return new Promise((ok) => setTimeout(() => { a.click(); ok(r.length); }, 5)); })()`).catch(() => 'navegó');
    await hasta("location.pathname === '/app/mis-tareas.html'"); await espera(800);
    ok(p.peticiones.filter((u) => u.includes('/app/mis-tareas.html')).length - n0 <= 2 && (prevenidos === 1 || prevenidos === 'navegó'), 'el segundo toque no llega a la página ni dispara otra navegación', { prevenidos });
    ok((await p.ev('navigation.entries().filter(e => e.url.includes("mis-tareas.html")).length')) >= 1, 'quedó en Mis tareas');

    console.log('\n[Reducir movimiento]');
    await p.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await ir('/app/inicio.html', MENU);
    await tocar('#menu-app a[href="/app/eventos.html"]'); await hasta("location.pathname === '/app/eventos.html' && !!window.__primero"); await espera(500);
    const rm = await p.ev('({ p: window.__primero, n: document.getAnimations().length })');
    ok(!rm.p.vt && !rm.p.anim.length && !rm.n, 'cambio directo, sin animación', rm);
    await p.cmd('Emulation.setEmulatedMedia', { features: [] });

    console.log('\n[Recorrido de menús, por rol]');
    const recorrer = async (quien, origen, selector) => {
      await ir(origen, `document.querySelectorAll('${selector}').length > 0`);
      const destinos = await p.ev(`[...document.querySelectorAll('${selector}')].map(a => a.getAttribute('href')).filter(h => h.startsWith('/app/') && !h.startsWith(location.pathname))`);
      const malos = [];
      for (const h of destinos) {
        await ir(origen, `document.querySelectorAll('${selector}').length > 0 && !document.querySelector('[data-tr-copia]')`);
        await p.ev(`document.querySelector('${selector}[href="${h}"]').click()`);
        const base = h.split('?')[0];
        const bien = await hasta(`location.pathname === '${base}' && getComputedStyle(document.body).visibility === 'visible' && !document.documentElement.classList.contains('tr-esperando')`);
        await espera(700);
        if (!bien) malos.push(h);
      }
      ok(!malos.length, `${quien}: ${destinos.length} pantallas abren desde ${origen}`, malos);
    };
    const errores = [];
    const juntar = async (quien) => { const e = JSON.parse(await p.ev("sessionStorage.getItem('p_err') || '[]'")); errores.push(...e.map((x) => quien + ': ' + x)); await p.ev("sessionStorage.removeItem('p_err')"); };
    for (const quien of ['coordinador', 'lider', 'sublider', 'admin']) {
      await entrar(quien); await recorrer(quien, '/app/inicio.html', '#menu-app a.menu-boton'); await juntar(quien);
      if (quien === 'admin') { await recorrer(quien, '/app/admin-panel.html', '#nav-admin a'); await juntar(quien); }
    }
    await entrar('candidato'); await recorrer('candidato', '/app/candidato.html', '#nav-candidato a'); await recorrer('candidato', '/app/candidato-mas.html', '.menu-grupo a'); await juntar('candidato');
    await entrar('testigo'); await ir('/app/inicio.html', "location.pathname === '/app/dia-d.html'"); await espera(1500);
    ok(await p.ev("location.pathname === '/app/dia-d.html'"), 'testigo: va a su pantalla'); await juntar('testigo');
    ok(!errores.length, 'sin errores de consola en el recorrido', errores.slice(0, 8));
    ok(!p.avisos.length, 'sin excepciones', p.avisos.slice(0, 5));

    console.log('\n[Después de cerrar sesión]');
    await entrar('coordinador'); await ir('/app/inicio.html', MENU);
    ok(await p.ev("sessionStorage.getItem('tr_sesion') === '1'"), 'con sesión queda la marca');
    await p.cmd('Network.clearBrowserCookies'); await ir('/login.html');   // sin cookie: login no devuelve a la app
    ok(await p.ev("Object.keys(sessionStorage).every(k => k.indexOf('tr_') !== 0)"), '/login.html olvida la marca y las copias');

    console.log('\n[Respaldo sin View Transitions]');
    const quitar = await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: 'try { delete window.CSSViewTransitionRule; Object.defineProperty(window, "CSSViewTransitionRule", { value: undefined }); } catch (e) {} window.__resp = []; const an = Element.prototype.animate; Element.prototype.animate = function (k, o) { window.__resp.push({ el: this.tagName, de: k[0].transform, ms: o.duration, origen: this.style.transformOrigin }); return an.call(this, k, o); };' });
    await entrar('coordinador'); await ir('/app/inicio.html', MENU);
    await tocar('#menu-app a[href="/app/mis-tareas.html"]'); await hasta("location.pathname === '/app/mis-tareas.html'"); await espera(900);
    const resp = await p.ev('window.__resp');
    ok(resp.length === 1 && resp[0].de === 'scale(0.3)' && resp[0].ms === 260 && !!resp[0].origen, 'anima el contenido desde el botón', resp);
    await p.cmd('Page.removeScriptToEvaluateOnNewDocument', { identifier: quitar.result.identifier });

    console.log('\n[Con service worker y sin señal]');
    await p.cmd('Network.setBypassServiceWorker', { bypass: false });
    await entrar('coordinador'); await ir('/app/inicio.html', MENU); await hasta('!!navigator.serviceWorker.controller'); await espera(2500); await ir('/app/inicio.html', MENU);
    const guardadas = await p.ev("caches.open('estrategia-v287').then(c => c.keys()).then(k => k.map(r => new URL(r.url)).filter(u => /^\\/app\\/[^/]+\\.html$/.test(u.pathname)).length)");
    ok(guardadas >= 30, `pantallas de /app/ en la copia del service worker: ${guardadas}`);
    ok(await hasta(MENU), 'el Inicio quedó listo antes de cortar', await p.ev("({ r: location.pathname, c: !!navigator.serviceWorker.controller, h: document.body.innerText.slice(0, 200), e: sessionStorage.getItem('p_err') })"));
    srv.kill('SIGKILL'); await espera(800);
    await tocar('#menu-app a[href="/app/mis-tareas.html"]');
    ok(await hasta("location.pathname === '/app/mis-tareas.html' && !!document.querySelector('#app-barra h1') && getComputedStyle(document.body).visibility === 'visible'"), 'sin señal la pantalla abre con su encabezado');
  } finally {
    if (nav) nav.cerrar(); srv.kill('SIGKILL'); licencias.close(); await pool.end();
  }
  console.log(fallos ? `\n${fallos} FALLAS` : '\nTODO BIEN');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
