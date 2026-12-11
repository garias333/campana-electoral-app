#!/usr/bin/env node
// scripts/probar-orden207-cdp.js — ORDEN 207, Chromium (390×844, user agents FALSOS) contra el app.js real: salida del navegador de otras apps, instalar en Android,
// guía del iPhone, app instalada, aviso «Actualizar», service worker «red primero» y sesión de 30 días.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada207 node scripts/probar-orden207-cdp.js   (base recién inicializada con init-db)
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const vm = require('vm'); const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN, CLAVE_CORREO } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular, restablecerClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 35070;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden207'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 600) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];

const AND = 'Mozilla/5.0 (Linux; Android 14; SM-A155M';
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const UA = {
  waAndroid: `${AND}; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.0.0 Mobile Safari/537.36 WhatsApp/2.24.20.89`,
  waIphone: `${IOS} Mobile/15E148 WhatsApp/2.24.20`,
  instagramIphone: `${IOS} Mobile/15E148 Instagram 350.0.0.0.0 (iPhone14,5; iOS 17_5; es_CO)`,
  safari17: `${IOS} Version/17.5 Mobile/15E148 Safari/604.1`,
  safari26: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  chromeIOS: `${IOS} CriOS/128.0.0.0 Mobile/15E148 Safari/604.1`,
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36',
};

/** El service worker en una caja: red primero con 3 s de espera. */
async function probarServiceWorker() {
  console.log('\n[Service worker]');
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'public', 'service-worker.js'), 'utf8');
  const correr = async (red, hayCopia) => {
    const copia = { nombre: 'copia', redirected: false };
    const guardado = new Map(hayCopia ? [['/app/inicio.html', copia]] : []);
    const cache = { match: async (k) => guardado.get(typeof k === 'string' ? k : '') || undefined, put: async (k, v) => guardado.set(k, v), delete: async (k) => guardado.delete(k) };
    const ctx = { self: { navigator: { userAgent: 'Mobile' }, addEventListener() {}, location: { origin: 'x' } }, URL, setTimeout, clearTimeout,
      caches: { open: async () => cache, match: async () => undefined }, fetch: red, Request: function (r) { return r; }, Response: { error: () => ({ nombre: 'error' }) } };
    vm.createContext(ctx); vm.runInContext(codigo + ';this.f = pantallaRedPrimero; this.v = CACHE_NAME;', ctx);
    const t0 = Date.now(); let pedido;
    ctx.f({ request: {}, waitUntil() {}, respondWith: (p) => { pedido = p; } }, { pathname: '/app/inicio.html' });
    const r = await pedido;
    return { r: r.nombre, ms: Date.now() - t0, v: ctx.v };
  };
  const resp = (nombre, status = 200) => ({ nombre, status, ok: status < 400, redirected: false, clone() { return this; } });
  const tras = (ms, v) => () => new Promise((si) => setTimeout(() => si(v), ms));
  let a = await correr(tras(50, resp('red')), true);
  ok(a.v === 'estrategia-v286', 'versión estrategia-v286', a.v);
  ok(a.r === 'red', 'con señal sale lo del servidor, aunque haya copia', a);
  a = await correr(tras(6000, resp('red')), true);
  ok(a.r === 'copia' && a.ms >= 2900 && a.ms < 3600, 'señal lenta: a los 3 s sale la copia', a);
  a = await correr(async () => { throw new Error('sin señal'); }, true);
  ok(a.r === 'copia' && a.ms < 500, 'sin señal sale la copia', a);
  a = await correr(tras(20, resp('502', 502)), true);
  ok(a.r === 'copia', 'servidor reiniciando (502): sale la copia', a);
}

const cookieDe = (r) => (r.headers.getSetCookie() || []).find((c) => c.startsWith('campana_sid='));
const diasDe = (c) => { const m = /Expires=([^;]+)/i.exec(c || ''); return m ? (new Date(m[1]) - Date.now()) / 86400000 : null; };

/** Un «navegador» mínimo con su cookie, para las pruebas de sesión. */
function cliente(BASE) {
  let sid = '';
  const pedir = async (metodo, ruta, cuerpo) => {
    const cab = { cookie: sid };
    if (metodo !== 'GET') {
      const t = await fetch(BASE + '/api/csrf-token', { headers: cab });
      const c = cookieDe(t); if (c) { sid = c.split(';')[0]; cab.cookie = sid; }
      cab['x-csrf-token'] = (await t.json()).csrfToken; cab['content-type'] = 'application/json';
    }
    const r = await fetch(BASE + ruta, { method: metodo, headers: cab, body: cuerpo ? JSON.stringify(cuerpo) : undefined, redirect: 'manual' });
    const c = cookieDe(r); if (c) sid = c.split(';')[0];
    return { s: r.status, cookie: c, dias: diasDe(c), j: await r.json().catch(() => ({})), sid };
  };
  return { pedir, sid: () => sid };
}

async function probarSesion(BASE, ids) {
  console.log('\n[Sesión: 30 días en la app instalada]');
  const entrar = async (cedula, clave, instalada) => { const c = cliente(BASE); const r = await c.pedir('POST', '/api/auth/login-celular', { cedula, clave, instalada }); return { c, r }; };
  const viva = async (c) => (await c.pedir('GET', '/api/auth/me')).s === 200;
  const ocho = (d) => d > 0.32 && d < 0.34;
  const treinta = (d) => d > 29.9 && d < 30.1;

  let a = await entrar('1055000001', '000001', false);
  ok(a.r.s === 200 && ocho(a.r.dias), 'líder en el navegador: cookie de 8 horas', { s: a.r.s, d: a.r.dias });
  const inst = await entrar('1055000001', '000001', true);
  ok(inst.r.s === 200 && treinta(inst.r.dias), 'líder en la app instalada: cookie de 30 días', { s: inst.r.s, d: inst.r.dias });
  a = await entrar('1023456789', '456789', true);
  ok(treinta(a.r.dias), 'coordinador instalado: 30 días', a.r.dias);
  const t = await entrar('1066000001', '000001', true);
  ok(treinta(t.r.dias), 'testigo instalado: 30 días', t.r.dias);
  const cand = cliente(BASE);
  let r = await cand.pedir('POST', '/api/auth/login', { email: 'cand@ejemplo.co', password: CLAVE_CORREO, instalada: true });
  ok(r.s === 200 && treinta(r.dias), 'candidato instalado: 30 días', { s: r.s, d: r.dias, j: r.j });
  const adm = cliente(BASE);
  r = await adm.pedir('POST', '/api/auth/login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN, instalada: true });
  ok(r.s === 200 && ocho(r.dias), 'administrador instalado: sigue en 8 horas', { s: r.s, d: r.dias, j: r.j });

  // Renovación con el uso: al día siguiente se vuelve a mandar la cookie con 30 días.
  r = await inst.c.pedir('GET', '/api/auth/me');
  ok(r.s === 200 && !r.cookie, 'el mismo día no se reenvía la cookie', r.cookie);
  const id = decodeURIComponent(inst.c.sid().split('=')[1]).slice(2).split('.')[0];
  await q("UPDATE sessions SET data = JSON_SET(data, '$.renovadaEl', '2000-01-01') WHERE session_id = ?", [id]);
  r = await inst.c.pedir('GET', '/api/auth/me');
  ok(r.s === 200 && treinta(r.dias), 'otro día de uso: se renueva a 30 días', { s: r.s, d: r.dias });

  // Cerrar sesión
  r = await inst.c.pedir('POST', '/api/auth/logout');
  ok(r.s === 200 && !(await viva(inst.c)) && !(await q('SELECT 1 FROM sessions WHERE session_id = ?', [id])).length, '«Cerrar sesión» destruye la sesión de 30 días');

  // Cambiar la clave desde otro equipo
  const uno = (await entrar('1055000001', '000001', true)).c;
  const dos = (await entrar('1055000001', '000001', true)).c;
  r = await dos.pedir('POST', '/api/auth/cambiar-clave-celular', { actual: '000001', nueva: '482913', repetir: '482913' });
  ok(r.s === 200 && (await viva(dos)), 'quien cambia su clave sigue dentro en ese celular', r);
  ok(!(await viva(uno)), 'cambiar la clave cierra las otras sesiones de 30 días');

  // Restablecer la clave (lo que hace el administrador)
  const tres = (await entrar('1055000001', '482913', true)).c;
  await restablecerClaveCelular(pool, ids.ana);
  ok(!(await viva(tres)), 'restablecer la clave del celular cierra la sesión');
  const cuatro = (await entrar('1055000001', '000001', true)).c;
  await q('UPDATE usuarios SET password_hash = ? WHERE id = ?', [bcrypt.hashSync('918273', 4), ids.ana]);
  ok(!(await viva(cuatro)), 'cambiar la contraseña cierra la sesión');

  // Desactivar
  ok(await viva(t.c), 'el testigo sigue dentro');
  await q('UPDATE usuarios SET activo = 0 WHERE id = ?', [ids.testigo]);
  ok(!(await viva(t.c)), 'desactivar al usuario cierra su sesión de 30 días');
  const pag = await t.c.pedir('GET', '/app/dia-d.html');
  ok(pag.s === 302, 'y la pantalla de la app manda al ingreso', pag.s);
  await q('UPDATE usuarios SET activo = 1 WHERE id = ?', [ids.testigo]);
}

(async () => {
  await probarServiceWorker();

  const { ids } = await sembrar(pool);
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  const persona = async (nombre, r, cedula, email) => (await q('INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, es_candidato) VALUES (?,?,?,?,?,?,1,?)',
    [nombre, cedula, cedula, email, bcrypt.hashSync(CLAVE_CORREO, 4), await rol(r), r === 'candidato' ? 1 : 0])).insertId;
  ids.testigo = await persona('Teo Testigo Ejemplo', 'testigo', '1066000001', null);
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, 'testigo', ?, 1)", [ids.testigo, ids.coord1]);
  ids.candidato = await persona('Juana Candidata Ejemplo', 'candidato', '1066000002', 'cand@ejemplo.co');
  for (const k of ['coord1', 'ana', 'sara', 'testigo']) await sincronizarClaveCelular(pool, ids[k]);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1, debe_cambiar_password = 0');
  await q('UPDATE complementos_campana SET activo = 1');

  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 2, '127.0.0.1');
  const entorno = { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', COMPLEMENTOS_CACHE_MS: '0', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 2}`,
    VAPID_PUBLIC_KEY: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U' };
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: entorno, stdio: ['ignore', 'ignore', 'inherit'] });
  const BASE = `http://127.0.0.1:${PUERTO}`;
  let nav;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(BASE + '/login.html'); break; } catch (e) { await espera(500); } }

    console.log('\n[/api/version]');
    const v = await fetch(BASE + '/api/version');
    const vj = await v.json();
    const parche = fs.readFileSync(path.join(__dirname, '..', '.version-parche'), 'utf8').trim();
    ok(v.status === 200 && vj.version === parche && vj.sw === 'estrategia-v286' && v.headers.get('cache-control') === 'no-store' && !v.headers.getSetCookie().length,
      'sin sesión, no-store, sin cookie', { vj, c: v.headers.get('cache-control') });
    const html = await (await fetch(BASE + '/login.html')).text();
    ok(html.includes(`<meta name="app-version" content="${parche}|estrategia-v286">`), 'la pantalla sale con su versión escrita');

    await probarSesion(BASE, ids);

    nav = await lanzar();
    const abrir = async (ua, { instalada = false, sw = false } = {}) => {
      const p = await nav.pagina('about:blank');
      await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await p.cmd('Emulation.setTouchEmulationEnabled', { enabled: true });
      await p.cmd('Network.setUserAgentOverride', { userAgent: ua, platform: /iPhone/.test(ua) ? 'iPhone' : 'Linux armv8l' });
      if (sw) await p.cmd('Network.setBypassServiceWorker', { bypass: false });
      // Chromium no deja emular display-mode: se parcha matchMedia. Y /api/version se puede falsear desde sessionStorage.
      await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
        ${instalada ? "const mm = window.matchMedia.bind(window); window.matchMedia = (q) => /display-mode:\\s*standalone/.test(q) ? { matches: true, addEventListener() {}, addListener() {} } : mm(q);" : ''}
        const f = window.fetch.bind(window);
        window.fetch = (u, o) => (String(u) === '/api/version' && sessionStorage.getItem('version_falsa'))
          ? Promise.resolve(new Response('{"version":"999","sw":"estrategia-v999"}', { headers: { 'content-type': 'application/json' } })) : f(u, o);
        window.__errores = []; addEventListener('error', (e) => window.__errores.push(e.message));
        // Este Chromium sí manda el aviso de instalar: se tapa el suyo para controlar el caso (la prueba lanza uno propio).
        addEventListener('beforeinstallprompt', (e) => { if (e.isTrusted) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
      })();` });
      const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const r = await p.ev(expr); if (r) return r; } catch (_) { /* cargando */ } await espera(100); } return null; };
      const ir = async (ruta, listo) => { await p.cmd('Page.navigate', { url: BASE + ruta }); await espera(500); const r = await hasta(listo || "document.readyState === 'complete'"); await espera(700); return r; };
      const foto = async (f) => { const r = await p.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); fs.writeFileSync(path.join(SALIDA, f), Buffer.from(r.result.data, 'base64')); };
      const limpiar = async () => { await p.cmd('Network.clearBrowserCookies'); await ir('/login.html'); await p.ev('localStorage.clear(); sessionStorage.clear()'); };
      const entrar = async (quien) => {
        const QUIEN = { lider: ['login-celular', { cedula: '1055000001', clave: '000001' }], testigo: ['login-celular', { cedula: '1066000001', clave: '000001' }], candidato: ['login', { email: 'cand@ejemplo.co', password: CLAVE_CORREO }] };
        await limpiar();
        const st = await p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/auth/${QUIEN[quien][0]}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(QUIEN[quien][1]))} })).then(r => r.status)`);
        if (st !== 200) throw new Error('ingreso ' + quien + ' ' + st);
      };
      return { p, hasta, ir, foto, limpiar, entrar };
    };
    await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1, debe_cambiar_password = 0');
    await restablecerClaveCelular(pool, ids.ana); await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1');

    console.log('\n[Dentro de otra aplicación]');
    for (const [nombre, ua, ios] of [['waAndroid', UA.waAndroid, false], ['waIphone', UA.waIphone, true], ['instagramIphone', UA.instagramIphone, true]]) {
      const n = await abrir(ua); await n.limpiar(); await n.ir('/login.html?x=1', "!!document.getElementById('ia-otra-app')");
      const d = await n.p.ev("(() => { const d = document.getElementById('ia-otra-app'); if (!d) return null; return { t: d.querySelector('h2').textContent, chrome: (d.querySelector('.ia-chrome') || { getAttribute: () => null }).getAttribute('href'), copiar: !!d.querySelector('.ia-copiar'), svg: !!d.querySelector('svg'), alto: d.getBoundingClientRect().height, guia: !!document.getElementById('ia-guia') }; })()");
      ok(!!d && d.alto === 844 && d.copiar && !d.guia, `${nombre}: pantalla completa antes de todo`, d);
      if (!ios) ok(d && d.chrome === `intent://127.0.0.1:${PUERTO}/login.html?x=1#Intent;scheme=https;package=com.android.chrome;end`, `${nombre}: «Abrir en Chrome» con la ruta y los parámetros`, d && d.chrome);
      else ok(d && /Safari/.test(d.t) && d.svg && !d.chrome, `${nombre}: dibujo y «Abrir en Safari»`, d);
      await n.foto(`1-otra-app-${nombre}.jpg`);
      await n.p.ev("navigator.clipboard.writeText = () => Promise.reject(new Error('no'))");
      await n.p.ev("document.querySelector('.ia-copiar').click()"); await espera(300);
      ok(await n.p.ev("(() => { const c = document.querySelector('.ia-url'); return !c.hidden && c.value === location.href; })()"), `${nombre}: si no se puede copiar, el enlace queda seleccionable`);
      await n.p.ev("document.querySelector('.ia-seguir').click()");
      await n.ir('/login.html');
      ok(await n.p.ev("!document.getElementById('ia-otra-app') && sessionStorage.getItem('instalar_continuar_aqui') === '1'"), `${nombre}: «Continuar aquí» se recuerda en la pestaña`);
      n.p.cerrar();
    }
    {
      const n = await abrir(UA.waAndroid); await n.entrar('lider'); await n.p.ev('sessionStorage.clear()');
      await n.ir('/app/inicio.html', "!!document.getElementById('ia-otra-app')"); await espera(1200);
      ok(await n.p.ev("(() => { const d = document.getElementById('ia-otra-app'); return !!d && getComputedStyle(d).visibility === 'visible'; })()"), 'en una pantalla de /app/ también sale');
      await n.p.ev('sessionStorage.clear()'); await n.ir('/app/mis-lideres.html', "!!document.getElementById('ia-otra-app')");
      ok(await n.p.ev("!!document.getElementById('ia-otra-app')"), 'y en pantallas que no traen el script (lo carga app-comun.js)');
      n.p.cerrar();
    }

    console.log('\n[Android · Chrome]');
    {
      const n = await abrir(UA.chromeAndroid); await n.limpiar(); await n.ir('/login.html'); await espera(2500);
      let z = await n.p.ev("(() => { const z = document.getElementById('zona-instalar-app'); return { t: z.innerText, otra: !!document.getElementById('ia-otra-app'), guia: !!document.getElementById('ia-guia') }; })()");
      ok(!z.otra && !z.guia && /No me aparece el botón/.test(z.t) && /Ya la instalé/.test(z.t) && !/menú/.test(z.t), 'sin aviso del navegador: sin ayuda hasta que la pidan', z);
      await n.foto('2-android-sin-evento.jpg');
      await n.p.ev("document.querySelector('.ia-no-sale').click()");
      ok(await n.p.ev("/⋮/.test(document.getElementById('zona-instalar-app').innerText)"), '«No me aparece el botón» muestra la ayuda');
      await n.foto('2-android-ayuda.jpg');
      await n.p.ev("(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = () => { window.__pidio = 1; }; e.userChoice = Promise.resolve({ outcome: 'dismissed' }); window.dispatchEvent(e); })()");
      const orden = await n.p.ev("(() => { const b = document.getElementById('btn-instalar-app'); const f = [...document.querySelectorAll('form, #form-elegir-acceso')].find((x) => x.getClientRects().length); return b && f ? { b: b.getBoundingClientRect().bottom, f: f.getBoundingClientRect().top, alto: b.getBoundingClientRect().height } : null; })()");
      ok(!!orden && orden.b <= orden.f && orden.b < 844, 'botón «Instalar la aplicación» antes del formulario', orden);
      await n.foto('2-android-boton.jpg');
      await n.p.ev("document.getElementById('btn-instalar-app').click()"); await espera(300);
      ok(await n.p.ev('window.__pidio === 1'), 'el botón abre el diálogo del navegador');
      await n.p.ev("document.querySelector('.ia-ya').click()");
      await n.ir('/login.html'); await espera(2500);
      ok(await n.p.ev("getComputedStyle(document.getElementById('zona-instalar-app')).display === 'none'"), '«Ya la instalé» oculta el aviso');
      n.p.cerrar();
    }

    console.log('\n[iPhone · Safari y Chrome]');
    for (const [nombre, ua, flecha] of [['safari17', UA.safari17, 'ia-abajo-centro'], ['safari26', UA.safari26, 'ia-abajo-derecha'], ['chromeIOS', UA.chromeIOS, 'ia-arriba-derecha']]) {
      const n = await abrir(ua); await n.limpiar(); await n.ir('/login.html', "!!document.getElementById('ia-guia')");
      const g = await n.p.ev("(() => { const g = document.getElementById('ia-guia'); const f = document.getElementById('ia-guia-flecha'); return g && { pasos: g.querySelectorAll('.ia-paso').length, t: g.innerText, f: f.className, anim: getComputedStyle(f).animationName, svgs: g.querySelectorAll('svg').length }; })()");
      ok(!!g && g.pasos === 3 && /iOS 26/.test(g.t) && /Agregar a inicio/.test(g.t) && /Ingresar sin instalar/.test(g.t) && g.svgs >= 4, `${nombre}: guía de 3 pasos antes de ingresar`, g);
      ok(!!g && g.f.includes(flecha) && /ia-rebote/.test(g.anim), `${nombre}: flecha animada (${flecha})`, g && g.f);
      await n.foto(`3-iphone-guia-${nombre}.jpg`);
      if (nombre === 'safari17') {
        await n.p.ev("document.getElementById('ia-guia').scrollTop = 9999"); await espera(200); await n.foto('3-iphone-guia-final.jpg');
        await n.p.ev("document.querySelector('#ia-guia .ia-cerrar').click()"); await n.ir('/login.html');
        ok(await n.p.ev("!document.getElementById('ia-guia') && !document.getElementById('ia-guia-flecha') && !!document.querySelector('.ia-ver-guia')"), '«Ingresar sin instalar»: no vuelve a tapar y queda el botón pequeño');
        await n.foto('3-iphone-ingreso-sin-instalar.jpg');
      }
      n.p.cerrar();
    }

    console.log('\n[Testigo y candidato]');
    for (const [quien, ruta] of [['testigo', '/app/dia-d.html'], ['candidato', '/app/candidato.html']]) {
      const n = await abrir(UA.safari17); await n.entrar(quien); await n.ir(ruta, "!!document.getElementById('ia-panel') && !document.getElementById('app-oculta-hasta-sesion')"); await espera(1500);
      ok(await n.p.ev("(() => { const d = document.getElementById('ia-panel'); return !!d && d.querySelectorAll('.ia-paso').length === 3 && !document.getElementById('zona-instalar-app'); })()"), `${quien} (iPhone): panel con la guía (orden 208), sin recuadro en la pantalla`);
      await n.foto(`4-${quien}-iphone.jpg`);
      await n.p.ev("document.querySelector('.ia-ahora-no').click()");
      if (quien === 'testigo') {
        await n.hasta("!!document.querySelector('#caja-avisos-push .ver-guia-instalar')");
        await n.p.ev("document.getElementById('caja-avisos-push').scrollIntoView({ block: 'center' })"); await espera(300); await n.foto('5-testigo-iphone-avisos.jpg');
        await n.p.ev("document.querySelector('#caja-avisos-push .ver-guia-instalar').click()"); await espera(300);
        ok(await n.p.ev("!!document.getElementById('ia-guia')"), 'testigo en iPhone sin instalar: en vez de la casilla, enlace a la guía');
      }
      n.p.cerrar();
    }
    {
      const n = await abrir(UA.chromeAndroid); await n.entrar('testigo'); await n.ir('/app/dia-d.html', "!!document.getElementById('chk-avisos-push')");
      ok(await n.p.ev("!!document.getElementById('chk-avisos-push')"), 'testigo en Android: casilla «Recibir avisos en este dispositivo»', await n.p.ev("({ c: document.getElementById('caja-avisos-push').innerText, e: window.__errores })"));
      await n.p.ev("document.getElementById('caja-avisos-push').scrollIntoView({ block: 'center' })"); await espera(300); await n.foto('5-testigo-android-avisos.jpg');
      n.p.cerrar();
    }

    console.log('\n[App instalada]');
    for (const [nombre, ua] of [['iphone', UA.safari26], ['android', UA.chromeAndroid]]) {
      const n = await abrir(ua, { instalada: true }); await n.limpiar(); await n.ir('/login.html'); await espera(2800);
      ok(await n.p.ev("!document.getElementById('ia-guia') && !document.getElementById('ia-otra-app') && getComputedStyle(document.getElementById('zona-instalar-app')).display === 'none'"), `${nombre} instalada: ningún aviso de instalar`);
      await n.foto(`6-instalada-${nombre}.jpg`);
      // El formulario real del celular manda el indicador.
      await n.p.ev("(() => { document.getElementById('campo-cedula-coord').value = '1055000001'; document.getElementById('campo-clave-coord').value = '000001'; document.getElementById('form-coordinador').requestSubmit(); })()");
      await n.hasta("location.pathname === '/app/inicio.html'");
      const c = (await n.p.cmd('Network.getCookies', { urls: [BASE] })).result.cookies.find((x) => x.name === 'campana_sid');
      const dias = c ? (c.expires - Date.now() / 1000) / 86400 : 0;
      ok(dias > 29.9 && dias < 30.1, `${nombre} instalada: el ingreso del formulario deja cookie de 30 días`, dias);
      n.p.cerrar();
    }
    {
      const n = await abrir(UA.chromeAndroid); await n.limpiar(); await n.ir('/login.html');
      await n.p.ev("(() => { document.getElementById('campo-cedula-coord').value = '1055000001'; document.getElementById('campo-clave-coord').value = '000001'; document.getElementById('form-coordinador').requestSubmit(); })()");
      await n.hasta("location.pathname === '/app/inicio.html'");
      const c = (await n.p.cmd('Network.getCookies', { urls: [BASE] })).result.cookies.find((x) => x.name === 'campana_sid');
      const dias = c ? (c.expires - Date.now() / 1000) / 86400 : 0;
      ok(dias > 0.32 && dias < 0.34, 'en el navegador, el mismo formulario deja 8 horas', dias);
      n.p.cerrar();
    }

    console.log('\n[Hay una versión nueva]');
    {
      const n = await abrir(UA.chromeAndroid, { instalada: true, sw: true }); await n.entrar('lider');
      await n.ir('/app/mis-avisos.html', "!!window.VersionNueva && !!navigator.serviceWorker.controller");
      ok(await n.p.ev("!document.getElementById('barra-version-nueva')"), 'misma versión: sin barra');
      await n.p.ev("localStorage.setItem('marca_prueba', 'sigo'); new Promise((si, no) => { const r = indexedDB.open('estrategia_offline'); r.onupgradeneeded = () => r.result.createObjectStore('prueba207', { keyPath: 'clienteUuid' }); r.onsuccess = () => { const db = r.result; const s = db.objectStoreNames[0]; const t = db.transaction(s, 'readwrite'); t.objectStore(s).put({ clienteUuid: 'pendiente-207', usuarioId: 999999, nombre: 'Registro sin señal' }); t.oncomplete = () => { sessionStorage.setItem('almacen207', s); db.close(); si(1); }; t.onerror = () => no(t.error); }; r.onerror = () => no(r.error); })");
      await n.p.ev("caches.open('estrategia-v286').then((c) => c.put('/marca-vieja', new Response('vieja')))");
      await n.p.ev("sessionStorage.setItem('version_falsa', '1'); document.dispatchEvent(new Event('visibilitychange'))");
      ok(await n.hasta("!!document.getElementById('barra-version-nueva')"), 'al volver del segundo plano sale la barra');
      await n.foto('7-version-nueva.jpg');
      // Con un formulario a medias no recarga.
      await n.p.ev("(() => { const f = document.createElement('form'); f.id = 'f207'; f.innerHTML = '<input id=\"i207\" style=\"position:fixed;top:80px;left:10px;z-index:99999;visibility:visible\">'; document.body.appendChild(f); document.getElementById('i207').focus(); window.__sin_recargar = 1; })()");
      await n.p.cmd('Input.insertText', { text: 'algo escrito' });
      await n.p.ev("document.querySelector('#barra-version-nueva button').click()"); await espera(800);
      ok(await n.p.ev("window.__sin_recargar === 1 && /Guarde primero/.test(document.getElementById('barra-version-nueva').innerText)"), 'con datos sin guardar: «Guarde primero» y no recarga');
      await n.foto('7-guarde-primero.jpg');
      await n.p.ev("document.getElementById('f207').remove()");
      await n.p.ev("document.querySelector('#barra-version-nueva button').click()");
      ok(await n.hasta("window.__sin_recargar !== 1 && !!window.VersionNueva", 30000), '«Actualizar» recarga');
      await n.p.ev("sessionStorage.removeItem('version_falsa')"); await espera(1500);
      const q207 = await n.p.ev("new Promise((si) => { const r = indexedDB.open('estrategia_offline'); r.onsuccess = () => { const s = sessionStorage.getItem('almacen207'); const g = r.result.transaction(s).objectStore(s).get('pendiente-207'); g.onsuccess = () => si(g.result || null); }; })");
      ok(!!q207 && q207.nombre === 'Registro sin señal', 'el registro pendiente de IndexedDB sigue ahí', q207);
      ok(await n.p.ev("localStorage.getItem('marca_prueba') === 'sigo'"), 'localStorage intacto');
      ok(await n.p.ev("fetch('/api/auth/me').then((r) => r.status === 200)"), 'la sesión (cookie) sigue');
      ok(await n.hasta("caches.open('estrategia-v286').then((c) => Promise.all([c.match('/marca-vieja'), c.match('/js/offline-utils.js')])).then(([v, j]) => !v && !!j)"), 'se borró la caché vieja y se volvió a guardar lo que sirve sin señal');
      ok(await n.p.ev("caches.open('estrategia-v286').then((c) => c.keys()).then((k) => !k.some((r) => r.url.includes('/api/')))"), 'el service worker no guarda nada de /api');
      n.p.cerrar();
    }
  } catch (e) {
    fallos++; console.log('  FALLA la prueba se cortó: ' + (e && e.stack || e));
  } finally {
    if (nav) nav.cerrar(); srv.kill(); licencias.close(); await pool.end();
  }
  console.log(`\n${fallos ? fallos + ' FALLA(S)' : 'TODO BIEN'} · capturas en ${SALIDA}`);
  process.exit(fallos ? 1 : 0);
})();
