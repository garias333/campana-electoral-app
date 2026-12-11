#!/usr/bin/env node
// scripts/probar-orden184-cdp.js — Orden 184 EN CHROMIUM REAL (390×844 y 1280×800), con el mismo método de la Orden 180:
// fotogramas cada 100 ms al abrir una pantalla de /app/. Un fotograma «muestra la app» si la dirección es /app/… y el cuerpo es visible; sin sesión NINGUNO debe serlo,
// y con sesión ninguno puede serlo ANTES de que /api/auth/me haya contestado. Escenarios: sin sesión, sesión vencida (cookie inválida), con sesión (líder, coordinador por
// cédula, candidato, admin) y app instalada (start_url, con el service worker ACTIVO). Además, capturas de la ficha del coordinador (B) y de las categorías (C).
// USO: igual que probar-orden184.js (COPIA_APP, base desechable) + SALIDA=/ruta/capturas. Sin otra prueba con Chromium a la vez.
require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) { console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN, CLAVE_CORREO } = require('./fixtures/coordinadores-celular');
const { lanzar, espera } = require('./capturas/navegador');
const VERSION_SW = /estrategia-v\d+/.exec(require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'service-worker.js'), 'utf8'))[0];
const RAIZ = path.join(__dirname, '..'); const PUERTO = 33284; const BASE = `http://127.0.0.1:${PUERTO}`;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden184'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 300) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];

async function cookieDe(ruta, cuerpo) {   // inicia sesión por la API y devuelve el valor de la cookie de sesión
  let cookie = '';
  const guardar = (r) => { for (const c of (r.headers.getSetCookie() || [])) { const [kv] = c.split(';'); cookie = kv; } };
  let r = await fetch(BASE + '/api/csrf-token'); guardar(r); const csrf = (await r.json()).csrfToken;
  r = await fetch(BASE + ruta, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, cookie }, body: JSON.stringify(cuerpo) });
  guardar(r);
  if (r.status !== 200) throw new Error(ruta + ' → ' + r.status + ' ' + (await r.text()));
  return cookie.split('=').slice(1).join('=');
}

(async () => {
  const { ids } = await sembrar(pool);
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  const mk = async (nombre, r, email, extra) => { const ced = String(Math.floor(1e9 + Math.random() * 8e8)); await pool.query(`INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo ${extra ? ', es_candidato' : ''}) VALUES (?, ?, ?, ?, ?, ?, 1 ${extra ? ', 1' : ''})`, [nombre, ced, email, email, bcrypt.hashSync(CLAVE_CORREO, 4), await rol(r)]); };
  await mk('Candidato Ejemplo', 'candidato', 'cand.ej@ejemplo.co');
  await q("INSERT INTO complementos_campana (clave, activo) VALUES ('solicitudes', 1) ON DUPLICATE KEY UPDATE activo = 1");
  const COPIA = process.env.COPIA_APP;
  if (!COPIA || COPIA === RAIZ || !fs.existsSync(path.join(COPIA, 'app.js'))) { console.error('Falta COPIA_APP=/ruta/a/una/copia.'); process.exit(2); }
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 1, '127.0.0.1');
  const servidor = spawn(process.execPath, ['app.js'], { cwd: COPIA, env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}`, LICENCIA_API_SECRET: 'x' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/login.html'); if (r.status) break; } catch (e) { await espera(500); } }
  const nav = await lanzar();
  const cookies = {
    lider: await cookieDe('/api/auth/login-celular', { cedula: '1055000001', clave: '000001' }),
    coordinador: await cookieDe('/api/auth/login-celular', { cedula: '1023456789', clave: '456789' }),
    candidato: await cookieDe('/api/auth/login', { email: 'cand.ej@ejemplo.co', password: CLAVE_CORREO }),
    admin: await cookieDe('/api/auth/login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }),
  };
  const VISTAS = { cel: { w: 390, h: 844, movil: true }, pc: { w: 1280, h: 800, movil: false } };
  const jpg = (b64, f) => fs.writeFileSync(path.join(SALIDA, f), Buffer.from(b64, 'base64'));
  const fijarVista = async (pg, v) => { await pg.cmd('Emulation.setDeviceMetricsOverride', { width: v.w, height: v.h, deviceScaleFactor: 1, mobile: v.movil }); };
  const poner = async (pg, valor) => { await pg.cmd('Network.clearBrowserCookies'); if (valor) await pg.cmd('Network.setCookie', { name: 'campana_sid', value: valor, url: BASE }); };

  /* LOS FOTOGRAMAS: cada 100 ms, dirección + visibilidad del cuerpo + captura. `meVisto` marca cuándo contestó /api/auth/me. */
  async function fotogramas(pg, destino, etiqueta, guardarTodos, { sw = false } = {}) {
    await pg.cmd('Network.setBypassServiceWorker', { bypass: !sw });
    const t0 = Date.now(); const marcas = [];
    await pg.cmd('Page.navigate', { url: BASE + destino });
    const respVistas = () => pg.respuestas.filter((r) => /\/api\/auth\/me/.test(r.url)).length;
    for (let i = 0; i < 28; i++) {
      await espera(100);
      let estado = {};
      try { estado = await pg.ev('({p: location.pathname, v: document.body ? getComputedStyle(document.body).visibility : "sin-cuerpo", t: (document.body && document.body.innerText || "").trim().length})'); } catch (e) { estado = { p: '?', v: '?', t: 0 }; }
      const m = respVistas();
      marcas.push({ i, ...estado, me: m });
      if (guardarTodos || i % 3 === 0) { try { const s = await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 45 }); jpg(s.result.data, `${etiqueta}-f${String(i).padStart(2, '0')}.jpg`); } catch (e) { /* navegando */ } }
    }
    return marcas;
  }
  const muestraApp = (m) => m.p.startsWith('/app/') && m.v !== 'hidden' && m.t > 0;

  try {
    for (const [vn, v] of Object.entries(VISTAS)) {
      console.log(`\n=== ${vn} ${v.w}×${v.h} ===`);
      const pg = await nav.pagina('about:blank'); await fijarVista(pg, v);
      // 1. sin sesión
      await poner(pg, null);
      let m = await fotogramas(pg, '/app/inicio.html', `${vn}-1-sin-sesion`, true);
      ok(!m.some(muestraApp), 'sin sesión: ningún fotograma muestra la app (todo es el login)', m.filter(muestraApp).slice(0, 3));
      ok(m.every((x) => x.p === '/login.html' || x.p === '/'), 'sin sesión: la dirección es /login.html en todos los fotogramas', [...new Set(m.map((x) => x.p))]);
      // 2. sesión vencida (cookie que el servidor no conoce)
      await poner(pg, 's%3Avencida.firmaFalsa');
      m = await fotogramas(pg, '/app/mis-lideres.html', `${vn}-2-vencida`, true);
      ok(!m.some(muestraApp), 'sesión vencida: ningún fotograma muestra la app', m.filter(muestraApp).slice(0, 3));
      // 3. con sesión, por rol
      for (const [rolN, destino] of [['lider', '/app/inicio.html'], ['coordinador', '/app/inicio.html'], ['candidato', '/app/candidato.html'], ['admin', '/app/admin-panel.html']]) {
        await poner(pg, cookies[rolN]);
        m = await fotogramas(pg, destino, `${vn}-3-${rolN}`, false);
        const primeraVisible = m.findIndex(muestraApp);
        ok(primeraVisible >= 0, `con sesión (${rolN}): la pantalla aparece`, m.slice(0, 5));
        ok(primeraVisible < 0 || m[primeraVisible].me > 0, `con sesión (${rolN}): nada visible antes de que /api/auth/me confirme`, m[primeraVisible]);
        ok(m.slice(0, Math.max(primeraVisible, 0)).every((x) => x.v === 'hidden' || !x.p.startsWith('/app/') || x.t === 0), `con sesión (${rolN}): mientras tanto el cuerpo está oculto`, m.slice(0, primeraVisible));
      }
      // 4. app instalada: start_url con el service worker ACTIVO. Primero con sesión (el SW guarda su copia), luego sin sesión: el SW no puede servir la guardada.
      await poner(pg, cookies.coordinador);
      await fotogramas(pg, '/app/inicio.html', `${vn}-4a-instalada-con-sesion`, false, { sw: true });
      await espera(1500);
      const sw = await pg.ev("navigator.serviceWorker.getRegistration().then(r => r ? (r.active ? r.active.state : 'sin-activo') : 'sin-registro')").catch(() => '?');
      ok(sw === 'activated', 'el service worker está activo', sw);
      const nombres = await pg.ev("caches.keys().then(k => k.join(','))").catch(() => '?');
      ok(nombres.includes(VERSION_SW), 'versión del service worker ' + VERSION_SW, nombres);
      const guardada = await pg.ev(`caches.open('${VERSION_SW}').then(c => c.match('/app/inicio.html')).then(r => !!r)`).catch(() => '?');
      ok(guardada === true, 'la copia de /app/inicio.html quedó guardada mientras había sesión', guardada);
      await poner(pg, null);   // la sesión terminó
      m = await fotogramas(pg, '/app/inicio.html', `${vn}-4b-instalada-sin-sesion`, true, { sw: true });
      ok(!m.some(muestraApp), 'app instalada (start_url) sin sesión: ningún fotograma muestra la app, aunque el SW tenía copia', m.filter(muestraApp).slice(0, 3));
      const aun = await pg.ev(`caches.open('${VERSION_SW}').then(c => c.match('/app/inicio.html')).then(r => !!r)`).catch(() => '?');
      ok(aun === false, 'el service worker borró la copia de la pantalla al recibir el 302', aun);
      pg.cerrar();
    }

    console.log('\n=== B. Ficha del coordinador y botón «Agregar líder» ===');
    for (const [vn, v] of Object.entries(VISTAS)) {
      const pg = await nav.pagina('about:blank'); await fijarVista(pg, v); await pg.cmd('Network.setBypassServiceWorker', { bypass: true });
      await poner(pg, cookies.admin);
      await pg.cmd('Page.navigate', { url: BASE + '/territorial.html#nuevo' }); await espera(3500);
      await pg.ev(`(() => { const c = document.querySelector('#chips-cargo-persona input[value="coordinador"]'); if (c) { c.click(); c.dispatchEvent(new Event('change', {bubbles:true})); } const s = document.getElementById('select-cargo-persona'); if (s && s.value !== 'coordinador') { s.value = 'coordinador'; s.dispatchEvent(new Event('change', {bubbles:true})); } document.getElementById('select-tipo-cargo-persona').scrollIntoView({block:'center'}); })()`);
      await espera(800);
      const geo = await pg.ev(`(() => { const r = (id) => { const e = document.getElementById(id); const c = e && e.closest('.campo'); if (!c) return null; const b = c.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), visible: getComputedStyle(c).display !== 'none' }; }; return { tipo: r('select-tipo-cargo-persona'), meta: r('input-meta-votos-persona'), puede: r('select-puede-lideres-celular'), valor: document.getElementById('select-puede-lideres-celular').value, textoSi: document.getElementById('select-puede-lideres-celular').options[0].text }; })()`);
      ok(geo.puede && geo.puede.visible, `${vn}: la fila «Puede agregar líderes desde el celular» se ve en la ficha de coordinador`, geo);
      ok(geo.valor === '1' && geo.textoSi === 'Sí', `${vn}: por defecto «Sí»`, geo);
      if (!v.movil) ok(geo.tipo.y === geo.meta.y && geo.meta.y === geo.puede.y && geo.tipo.x < geo.meta.x && geo.meta.x < geo.puede.x, `${vn}: 3 columnas en la misma fila (Tipo | Meta de votos | Puede agregar…)`, geo);
      else ok(geo.tipo.y < geo.meta.y && geo.meta.y < geo.puede.y && geo.puede.w > 300, `${vn}: la fila se apila en el celular`, geo);
      const s = await pg.cmd('Page.captureScreenshot', { format: 'png' }); jpg(s.result.data, `B-ficha-coordinador-${vn}.png`);
      // una ficha de líder no la muestra
      await pg.ev(`(() => { const c = document.querySelector('#chips-cargo-persona input[value="lider"]'); if (c) { c.click(); c.dispatchEvent(new Event('change', {bubbles:true})); } })()`); await espera(500);
      const oculto = await pg.ev(`getComputedStyle(document.getElementById('campo-puede-lideres-celular')).display === 'none'`);
      ok(oculto === true, `${vn}: en la ficha de un líder la fila NO aparece`, oculto);
      pg.cerrar();
    }
    // El botón «Agregar líder» del inicio del coordinador (celular)
    for (const [tag, valor] of [['con-si', 1], ['con-no', 0]]) {
      await q("UPDATE estructura SET puede_agregar_lideres_celular = ? WHERE usuario_id = ? AND cargo = 'coordinador'", [valor, ids.coord1]);
      const pg = await nav.pagina('about:blank'); await fijarVista(pg, VISTAS.cel); await pg.cmd('Network.setBypassServiceWorker', { bypass: true });
      await poner(pg, cookies.coordinador);
      await pg.cmd('Page.navigate', { url: BASE + '/app/inicio.html' }); await espera(3500);
      const hay = await pg.ev(`!!Array.from(document.querySelectorAll('#menu-app a')).find(a => /Agregar líder/.test(a.textContent))`);
      ok(hay === (valor === 1), `inicio del coordinador ${tag}: el botón «Agregar líder» ${valor === 1 ? 'está' : 'NO está'}`, hay);
      const s = await pg.cmd('Page.captureScreenshot', { format: 'png' }); jpg(s.result.data, `B-inicio-coordinador-${tag}.png`);
      pg.cerrar();
    }

    console.log('\n=== C. Problemas comunitarios ===');
    { const pg = await nav.pagina('about:blank'); await fijarVista(pg, VISTAS.pc); await pg.cmd('Network.setBypassServiceWorker', { bypass: true }); await poner(pg, cookies.admin);
      await pg.cmd('Page.navigate', { url: BASE + '/solicitudes.html' }); await espera(3500);
      const t = await pg.ev(`document.body.innerText`);
      ok(/Problemas comunitarios/.test(t) && !/Solicitudes ciudadanas/i.test(t), 'escritorio: título «Problemas comunitarios»', t.slice(0, 120));
      const menu = await pg.ev(`Array.from(document.querySelectorAll('nav a, .menu a, aside a')).map(a => a.textContent.trim()).filter(x => /roblemas|olicitud/.test(x))`);
      ok(menu.every((x) => !/olicitudes ciudadanas/i.test(x)) && menu.some((x) => /Problemas comunitarios/.test(x)), 'menú de escritorio: «Problemas comunitarios»', menu);
      const s = await pg.cmd('Page.captureScreenshot', { format: 'png' }); jpg(s.result.data, 'C-escritorio-problemas.png'); pg.cerrar(); }
    { const pg = await nav.pagina('about:blank'); await fijarVista(pg, VISTAS.cel); await pg.cmd('Network.setBypassServiceWorker', { bypass: true }); await poner(pg, cookies.admin);
      await pg.cmd('Page.navigate', { url: BASE + '/app/solicitud-nueva.html' }); await espera(3500);
      const cats = await pg.ev(`Array.from(document.querySelectorAll('#categorias button')).map(b => b.textContent.trim())`);
      ok(JSON.stringify(cats) === JSON.stringify(['Acueducto', 'Alcantarillado', 'Educación', 'Empleo', 'Energía', 'Escenarios deportivos y recreación', 'Medio ambiente', 'Salud', 'Seguridad', 'Vías', 'Otras']), 'celular: categorías en orden alfabético, «Otras» al final', cats);
      const s = await pg.cmd('Page.captureScreenshot', { format: 'png' }); jpg(s.result.data, 'C-celular-reportar-un-problema.png');
      await pg.cmd('Page.navigate', { url: BASE + '/app/inicio.html' }); await espera(3500);
      const rot = await pg.ev(`Array.from(document.querySelectorAll('#menu-app a')).map(a => a.querySelector('.titulo, strong, h3') ? a.querySelector('.titulo, strong, h3').textContent.trim() : a.textContent.trim().slice(0, 40))`);
      const fuente = fs.readFileSync(path.join(RAIZ, 'public/app/inicio.html'), 'utf8');
      ok(rot.some((x) => /Reportar un problema/.test(x)) && rot.some((x) => /Problemas comunitarios/.test(x)) && !rot.some((x) => /Registrar una solicitud|Mis solicitudes|Solicitudes ciudadanas/.test(x)), 'inicio del celular (administrador): «Reportar un problema» y «Problemas comunitarios»', rot);
      ok(/titulo: 'Mis problemas reportados'/.test(fuente) && !/Mis solicitudes|Registrar una solicitud/.test(fuente), 'inicio del celular (líder): el botón es «Mis problemas reportados» (en el menú, se muestra con el módulo abierto en la matriz)');
      const s2 = await pg.cmd('Page.captureScreenshot', { format: 'png' }); jpg(s2.result.data, 'C-celular-inicio.png'); pg.cerrar(); }
  } catch (e) { fallos++; console.log('  EXCEPCIÓN', e); }
  finally { nav.cerrar(); servidor.kill('SIGKILL'); licencias.close(); await pool.end(); }
  console.log(fallos ? `\n${fallos} FALLO(S)` : '\nTODO BIEN'); console.log('Capturas en ' + SALIDA); process.exit(fallos ? 1 : 0);
})();
