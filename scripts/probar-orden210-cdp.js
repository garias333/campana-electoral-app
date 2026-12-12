#!/usr/bin/env node
// scripts/probar-orden210-cdp.js — ORDEN 210, Chromium 390×844 contra el app.js real: quien entró por cédula en la APP INSTALADA (standalone simulado) abre /app/ sin señal con la barra,
// registra en pendientes, y al volver la señal se envía; si el servidor cerró la sesión mientras tanto va al ingreso SIN perder los pendientes; en el navegador, con el perfil vencido o tras «Cerrar sesión» no hay entrada sin señal.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada210 [PUERTO_PRUEBA=36600] node scripts/probar-orden210-cdp.js   (base recién inicializada)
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
const BASE_PUERTO = Number(process.env.PUERTO_PRUEBA) || 36600;
const RAIZ = path.join(__dirname, '..');
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 700) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ESTADO_SW = "navigator.serviceWorker.getRegistration().then(async (r) => ({ activo: r && r.active ? r.active.state : null, instalando: !!(r && r.installing), caches: await caches.keys() }))";
const GUARDADO = "caches.keys().then(async (k) => { const c = await caches.open('estrategia-v288'); return (await c.keys()).map((r) => new URL(r.url).pathname); })";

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
    est.srv = spawn(process.execPath, ['app.js'], { cwd: raiz, stdio: ['ignore', 'ignore', process.env.VER_SERVIDOR ? 'inherit' : 'ignore'],
      env: { ...process.env, PORT: String(puerto + 1), NODE_ENV: 'development', COMPLEMENTOS_CACHE_MS: '0', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${puerto + 2}` } });
    for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${puerto + 1}/login.html`); return; } catch (e) { await espera(500); } }
    throw new Error('el servidor no arrancó en ' + raiz);
  };
  est.cerrar = () => { if (est.srv) est.srv.kill(); intermedio.closeAllConnections(); intermedio.close(); };
  est.base = `http://127.0.0.1:${puerto}`;
  return est;
}

async function abrir(nav, BASE, ua, instalada = true) {
  const p = await nav.pagina('about:blank');
  await p.cmd('Network.setBypassServiceWorker', { bypass: false });
  await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await p.cmd('Emulation.setTouchEmulationEnabled', { enabled: true });
  await p.cmd('Network.setUserAgentOverride', { userAgent: ua, platform: /iPhone/.test(ua) ? 'iPhone' : 'Linux armv8l' });
  await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `window.__errores = []; ${instalada ? "const mm = window.matchMedia.bind(window); window.matchMedia = (q) => /display-mode:\\s*standalone/.test(q) ? { matches: true, addEventListener() {}, addListener() {} } : mm(q);" : ''} addEventListener('error', (e) => window.__errores.push(e.message)); addEventListener('beforeinstallprompt', (e) => { if (e.isTrusted) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);` });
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


const PERFIL = "(() => { try { return JSON.parse(localStorage.getItem('perfil_sin_senal_app')); } catch (e) { return null; } })()";
const COLA = "listarColaOffline('votantes_pendientes').then((l) => l.length)";
const encolar = (cedula) => `guardarEnColaOffline('votantes_pendientes', { clienteUuid: 'u-210-${cedula}', creadoEn: Date.now(), estado: 'pendiente', payload: { categoria: 'votante', nombre: 'Persona Sin Senal ${cedula}', cedula: '${cedula}', telefono: '3109998877', genero: 'mujer', edad: '30', consentimiento_autorizado: true, consentimiento_metodo: 'verbal_formulario_campo', cliente_uuid: 'u-210-${cedula}' } }).then(() => true)`;

(async () => {
  const { ids } = await sembrar(pool);
  for (const k of ['coord1', 'ana']) await sincronizarClaveCelular(pool, ids[k]);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1, debe_cambiar_password = 0');
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); });
  let puerto = BASE_PUERTO;
  const caso = async (titulo, hacer) => {
    console.log(`\n[${titulo}]`);
    puerto += 10;
    licencias.close(); await new Promise((si) => licencias.listen(puerto + 2, '127.0.0.1', si));
    const s = await montar(puerto); let nav;
    try { await s.arrancar(RAIZ); nav = await lanzar(); await hacer(s, nav); }
    catch (e) { fallos++; console.log('  FALLA el caso se cortó: ' + (e && e.stack || e)); }
    finally { if (nav) nav.cerrar(); s.cerrar(); }
  };
  /** Ingresa y deja guardado en la caché del service worker lo que se abrirá sin señal. */
  const prepararSinSenal = async (n) => {
    await n.limpiar();
    ok(await n.hasta(`${ESTADO_SW}.then((e) => e.activo === 'activated' && !e.instalando)`, 40000), 'el service worker queda «activated»');
    await n.ingresar();
    for (const r of ['/app/registro-votante.html', '/app/inicio.html']) await n.ir(r, `location.pathname === '${r}' && !!document.querySelector('body') && document.body.innerText.length > 100`);
    ok(await n.hasta("caches.match('/app/registro-votante.html').then((r) => !!r) && caches.match('/js/offline-utils.js').then((r) => !!r)", 30000), 'las pantallas quedaron guardadas para abrir sin señal');
  };

  try {
    await caso('App instalada: ingreso por cédula, perfil mínimo, sin señal, pendiente y envío al volver', async (s, nav) => {
      const n = await abrir(nav, s.base, ANDROID, true);
      await prepararSinSenal(n);
      const perfil = await n.p.ev(PERFIL);
      const crudo = await n.p.ev("localStorage.getItem('perfil_sin_senal_app')");
      ok(perfil && perfil.v === 1 && Number(perfil.id) === ids.ana, 'el ingreso guardó el perfil con el id de la persona', perfil);
      ok(JSON.stringify(Object.keys(perfil || {}).sort()) === JSON.stringify(['campana', 'id', 'nombre', 'rol', 'v', 'vence']), 'solo guarda: id, nombre, rol, campaña, vencimiento (y la versión)', Object.keys(perfil || {}));
      ok(perfil.nombre === 'Ana Líder Alfa' && perfil.rol === 'lider' && perfil.campana === '127.0.0.1', 'nombre, rol y campaña correctos', perfil);
      const dias = (perfil.vence - Date.now()) / 86400000;
      ok(dias > 29 && dias <= 30.01, 'vence con la sesión de 30 días del servidor', dias);
      ok(!/1055000001|000001|token|password|clave/i.test(crudo.replace('"clave"', '')) , 'no hay cédula, clave ni token en lo guardado', crudo);
      ok(await n.p.ev("!document.getElementById('barra-sin-senal')"), 'con señal no hay barra de «sin señal»');

      s.sinSenal = true;
      await n.ir('/app/registro-votante.html', "location.pathname === '/app/registro-votante.html' && document.readyState === 'complete'");
      ok(await n.hasta("!!document.getElementById('barra-sin-senal')", 25000), 'sin señal aparece la barra');
      const r = await n.p.ev("({ ruta: location.pathname, texto: document.body.innerText.length, barra: document.getElementById('barra-sin-senal').innerText, visible: getComputedStyle(document.body).visibility !== 'hidden' && !document.getElementById('app-oculta-hasta-sesion') })");
      ok(r.ruta === '/app/registro-votante.html' && r.texto > 100 && r.visible, 'sin señal se queda en la pantalla y se ve', r);
      ok(r.barra === 'Sin señal: lo que registre se enviará cuando vuelva la conexión', 'la barra dice lo pedido', r.barra);
      ok(Number(await n.p.ev("localStorage.getItem('offline_usuario_id')")) === ids.ana, 'lo que se capture queda con su dueño');
      await n.p.ev(encolar('1099000111'));
      ok(await n.p.ev(COLA) === 1, 'el registro queda en pendientes (IndexedDB)');
      await n.ir('/app/inicio.html', "location.pathname === '/app/inicio.html' && document.readyState === 'complete'");
      ok(await n.hasta("!!document.getElementById('barra-sin-senal') && document.body.innerText.length > 100", 25000), 'otra pantalla de /app/ también abre sin señal, con la barra');

      s.sinSenal = false;
      await n.ir('/app/registro-votante.html', "location.pathname === '/app/registro-votante.html' && document.readyState === 'complete'");
      ok(await n.hasta("!document.getElementById('barra-sin-senal') && document.body.innerText.length > 100", 25000), 'al volver la señal no hay barra y la sesión sigue');
      ok(await n.hasta(`${COLA}.then((c) => c === 0)`, 30000), 'el pendiente se envió y salió de la cola', await n.p.ev("listarColaOffline('votantes_pendientes')".concat('.then((l) => JSON.stringify(l.map((r) => [r.estado, r.error])))')));
      const [v] = await q("SELECT nombre FROM votantes WHERE cedula = '1099000111'");
      ok(!!v, 'el votante llegó a la base', v);
      ok(!!(await n.p.ev(PERFIL)), 'el perfil sigue guardado');
    });

    await caso('La señal vuelve con la pantalla abierta: la barra se quita sola', async (s, nav) => {
      const n = await abrir(nav, s.base, ANDROID, true);
      await prepararSinSenal(n);
      s.sinSenal = true;
      await n.ir('/app/registro-votante.html', "location.pathname === '/app/registro-votante.html' && document.readyState === 'complete'");
      ok(await n.hasta("!!document.getElementById('barra-sin-senal')", 25000), 'sin señal aparece la barra');
      s.sinSenal = false;
      await n.p.ev("dispatchEvent(new Event('online'))");
      ok(await n.hasta("!document.getElementById('barra-sin-senal')", 15000), 'al volver la señal la verificación con el servidor quita la barra', await n.p.ev('location.pathname'));
      ok(await n.p.ev("location.pathname === '/app/registro-votante.html'") && !!(await n.p.ev(PERFIL)), 'se queda en la pantalla y el perfil se renovó');
    });

    await caso('Sesión cerrada desde el servidor mientras estaba sin señal', async (s, nav) => {
      const n = await abrir(nav, s.base, ANDROID, true);
      await prepararSinSenal(n);
      s.sinSenal = true;
      await n.ir('/app/registro-votante.html', "location.pathname === '/app/registro-votante.html' && document.readyState === 'complete'");
      ok(await n.hasta("!!document.getElementById('barra-sin-senal')", 25000), 'sin señal aparece la barra');
      await n.p.ev(encolar('1099000222'));
      ok(await n.p.ev(COLA) === 1, 'hay 1 pendiente');
      await q('UPDATE usuarios SET activo = 0 WHERE id = ?', [ids.ana]);   // «usuario desactivado»: el servidor corta la sesión de 30 días
      try {
        s.sinSenal = false;
        await n.p.ev("dispatchEvent(new Event('online'))");
        ok(await n.hasta("location.pathname === '/login.html'", 20000), 'al volver la señal el servidor responde 401 y va al ingreso', await n.p.ev('location.pathname'));
        ok(await n.hasta("localStorage.getItem('perfil_sin_senal_app') === null"), 'el perfil guardado se borró');
        ok(await n.hasta("!!document.getElementById('aviso-reingreso-pendientes')", 15000), 'el ingreso avisa de los pendientes', await n.p.ev("document.body.innerText.slice(0, 300)"));
        ok(await n.p.ev("document.getElementById('aviso-reingreso-pendientes').innerText") === 'Ingrese de nuevo para enviar 1 registro pendiente', 'el aviso dice «Ingrese de nuevo para enviar 1 registro pendiente»', await n.p.ev("(document.getElementById('aviso-reingreso-pendientes') || {}).innerText"));
        ok(await n.p.ev(`${COLA}.catch(() => -1)`) === 1 || await n.hasta(`listarColaOffline('votantes_pendientes').then((l) => l.length === 1)`, 5000), 'el registro pendiente sigue en IndexedDB');
        const [v] = await q("SELECT id FROM votantes WHERE cedula = '1099000222'");
        ok(!v, 'y no se envió (la sesión ya no vale)');
      } finally { await q('UPDATE usuarios SET activo = 1 WHERE id = ?', [ids.ana]); }
    });

    await caso('En el navegador (no instalada) sin señal: ingreso como hoy', async (s, nav) => {
      const n = await abrir(nav, s.base, ANDROID, false);
      await prepararSinSenal(n);
      ok(await n.p.ev(PERFIL) === null, 'en el navegador no se guarda perfil');
      s.sinSenal = true;
      await n.p.cmd('Page.navigate', { url: s.base + '/app/inicio.html' });
      ok(await n.hasta("location.pathname === '/login.html'", 30000), 'va al ingreso', await n.p.ev('location.pathname'));
      ok(await n.p.ev("!document.getElementById('barra-sin-senal')"), 'sin barra');
    });

    await caso('Instalada pero con el perfil vencido: ingreso', async (s, nav) => {
      const n = await abrir(nav, s.base, ANDROID, true);
      await prepararSinSenal(n);
      await n.p.ev("(() => { const p = JSON.parse(localStorage.getItem('perfil_sin_senal_app')); p.vence = Date.now() - 1000; localStorage.setItem('perfil_sin_senal_app', JSON.stringify(p)); })()");
      s.sinSenal = true;
      await n.p.cmd('Page.navigate', { url: s.base + '/app/inicio.html' });
      ok(await n.hasta("location.pathname === '/login.html'", 30000), 'vencido: va al ingreso', await n.p.ev('location.pathname'));
      ok(await n.p.ev(PERFIL) === null, 'y el perfil vencido se borró');
    });

    await caso('«Cerrar sesión» borra el perfil', async (s, nav) => {
      const n = await abrir(nav, s.base, ANDROID, true);
      await prepararSinSenal(n);
      ok(!!(await n.p.ev(PERFIL)), 'antes de cerrar sesión hay perfil');
      await n.p.ev("cargarCerrarSesionApp().then(() => cerrarSesionLocal())");
      ok(await n.hasta("location.pathname === '/login.html'", 20000), 'cierra y va al ingreso');
      ok(await n.p.ev(PERFIL) === null, 'el perfil guardado se borró');
      s.sinSenal = true;
      await n.p.cmd('Page.navigate', { url: s.base + '/app/inicio.html' });
      ok(await n.hasta("location.pathname === '/login.html'", 30000), 'sin señal tampoco entra después de cerrar sesión');
    });
  } finally {
    licencias.close(); await pool.end();
  }
  console.log(`\n${fallos ? fallos + ' FALLA(S)' : 'TODO BIEN'}`);
  process.exit(fallos ? 1 : 0);
})();
