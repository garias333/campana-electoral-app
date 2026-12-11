#!/usr/bin/env node
// scripts/probar-orden208-cdp.js — ORDEN 208, Chromium (390×844, user agents FALSOS) contra el app.js real: el panel solo para instalar, antes del menú.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada208 node scripts/probar-orden208-cdp.js   (base recién inicializada con init-db)
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { sembrar, CLAVE_CORREO } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 35080;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden208'); fs.mkdirSync(SALIDA, { recursive: true });
// La app que se sirve (para la prueba de «Actualizar» se le pasa una copia del parche anterior).
const RAIZ = path.join(__dirname, '..');
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 600) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];

const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const WHATSAPP = 'Mozilla/5.0 (Linux; Android 14; SM-A155M; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.0.0 Mobile Safari/537.36 WhatsApp/2.24.20.89';

// El panel: si está, si cubre toda la pantalla y qué trae. `encima` mira qué hay de verdad en varios puntos (nada del menú detrás).
const PANEL = `(() => { const d = document.getElementById('ia-panel'); if (!d) return null; const r = d.getBoundingClientRect();
  return { ancho: r.width, alto: r.height, t: d.innerText, boton: !!d.querySelector('.ia-instalar'), pasos: d.querySelectorAll('.ia-paso').length, logo: !!d.querySelector('.ia-logo') && d.querySelector('.ia-logo').naturalWidth > 0,
    flecha: !!document.getElementById('ia-panel-flecha'), encima: [[20, 20], [195, 420], [370, 800], [30, 780]].every(([x, y]) => d.contains(document.elementFromPoint(x, y))) }; })()`;
const EVENTO = "(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = () => { window.__pidio = 1; }; e.userChoice = Promise.resolve({ outcome: 'RESULTADO' }); window.dispatchEvent(e); })()";

(async () => {
  const { ids } = await sembrar(pool);
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  const persona = async (nombre, r, cedula, email) => (await q('INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, es_candidato) VALUES (?,?,?,?,?,?,1,?)',
    [nombre, cedula, cedula, email, bcrypt.hashSync(CLAVE_CORREO, 4), await rol(r), r === 'candidato' ? 1 : 0])).insertId;
  ids.testigo = await persona('Teo Testigo Ejemplo', 'testigo', '1066000001', null);
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, 'testigo', ?, 1)", [ids.testigo, ids.coord1]);
  ids.candidato = await persona('Juana Candidata Ejemplo', 'candidato', '1066000002', 'cand@ejemplo.co');
  for (const k of ['coord1', 'ana', 'testigo']) await sincronizarClaveCelular(pool, ids[k]);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1, debe_cambiar_password = 0');
  await q('UPDATE complementos_campana SET activo = 1');

  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 2, '127.0.0.1');
  const entorno = { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', COMPLEMENTOS_CACHE_MS: '0', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 2}` };
  const srv = spawn(process.execPath, ['app.js'], { cwd: RAIZ, env: entorno, stdio: ['ignore', 'ignore', 'inherit'] });
  const BASE = `http://127.0.0.1:${PUERTO}`;
  let nav;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(BASE + '/login.html'); break; } catch (e) { await espera(500); } }
    nav = await lanzar();

    const abrir = async (ua, { instalada = false, relacionada = false } = {}) => {
      const p = await nav.pagina('about:blank');
      await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await p.cmd('Emulation.setTouchEmulationEnabled', { enabled: true });
      await p.cmd('Network.setUserAgentOverride', { userAgent: ua, platform: /iPhone/.test(ua) ? 'iPhone' : 'Linux armv8l' });
      await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
        ${instalada ? "const mm = window.matchMedia.bind(window); window.matchMedia = (q) => /display-mode:\\s*standalone/.test(q) ? { matches: true, addEventListener() {}, addListener() {} } : mm(q);" : ''}
        navigator.getInstalledRelatedApps = () => Promise.resolve(${relacionada ? "[{ platform: 'webapp' }]" : '[]'});
        window.__errores = []; addEventListener('error', (e) => window.__errores.push(e.message));
        addEventListener('beforeinstallprompt', (e) => { if (e.isTrusted) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
      })();` });
      const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const r = await p.ev(expr); if (r) return r; } catch (_) { /* cargando */ } await espera(100); } return null; };
      const ir = async (ruta, listo) => { await p.cmd('Page.navigate', { url: BASE + ruta }); await espera(500); const r = await hasta(listo || "document.readyState === 'complete'"); await espera(900); return r; };
      const foto = async (f) => { const r = await p.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 72 }); fs.writeFileSync(path.join(SALIDA, f), Buffer.from(r.result.data, 'base64')); };
      const limpiar = async () => { await p.cmd('Network.clearBrowserCookies'); await ir('/login.html'); await p.ev('localStorage.clear(); sessionStorage.clear()'); };
      // Ingreso real por el formulario del celular: pasa por login.html como una persona.
      const ingresarLider = async () => {
        await ir('/login.html');
        await p.ev("(() => { const g = document.querySelector('#ia-guia .ia-cerrar'); if (g) g.click(); document.getElementById('campo-cedula-coord').value = '1055000001'; document.getElementById('campo-clave-coord').value = '000001'; document.getElementById('form-coordinador').requestSubmit(); })()");
        await hasta("location.pathname === '/app/inicio.html' && !!document.querySelector('#menu-app .menu-boton')"); await espera(1000);
      };
      const entrar = async (quien) => {
        const QUIEN = { testigo: ['login-celular', { cedula: '1066000001', clave: '000001' }], candidato: ['login', { email: 'cand@ejemplo.co', password: CLAVE_CORREO }] };
        await limpiar();
        const st = await p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/auth/${QUIEN[quien][0]}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(QUIEN[quien][1]))} })).then(r => r.status)`);
        if (st !== 200) throw new Error('ingreso ' + quien + ' ' + st);
      };
      return { p, hasta, ir, foto, limpiar, entrar, ingresarLider };
    };
    const sinPanel = "!document.getElementById('ia-panel')";

    console.log('\n[Manifest]');
    {
      const n = await abrir(ANDROID); await n.ir('/login.html');
      const m = (await n.p.cmd('Page.getAppManifest')).result;
      const leido = JSON.parse(m.data).related_applications;
      ok(!m.errors.length && leido[0].platform === 'webapp' && leido[0].url === '/app/manifest.json', 'related_applications y Chromium lo lee sin errores', { e: m.errors, leido });
      n.p.cerrar();
    }

    console.log('\n[Android sin instalar]');
    {
      const n = await abrir(ANDROID); await n.limpiar(); await n.ingresarLider();
      await n.hasta("/⋮/.test((document.getElementById('ia-panel') || {}).innerText || '')");
      let d = await n.p.ev(PANEL);
      ok(!!d && d.ancho === 390 && d.alto === 844 && d.encima && d.logo, 'primera vez: panel solo, de pantalla completa, con el ícono', d);
      ok(!!d && /Instale la aplicación en este celular/.test(d.t) && /Entra más rápido, sin clave cada día, y recibe avisos/.test(d.t) && /Ya la instalé/.test(d.t) && /Ahora no/.test(d.t), 'título, motivo y los dos enlaces', d && d.t);
      ok(!!d && !d.boton && /⋮/.test(d.t) && /Instalar app/.test(d.t), 'sin aviso del navegador: ayuda del menú ⋮', d);
      await n.foto('1-android-ayuda.jpg');
      await n.p.ev(EVENTO.replace('RESULTADO', 'dismissed'));
      d = await n.p.ev(PANEL);
      ok(!!d && d.boton, 'con el aviso del navegador: botón «Instalar la aplicación»', d);
      ok(await n.p.ev("getComputedStyle(document.querySelector('.ia-instalar')).backgroundColor === 'rgb(255, 195, 0)'"), 'el botón es amarillo');
      await n.foto('1-android-boton.jpg');
      await n.p.ev("document.querySelector('.ia-instalar').click()"); await espera(300);
      ok(await n.p.ev("window.__pidio === 1 && !!document.getElementById('ia-panel')"), 'abre el diálogo del navegador; si lo rechaza, el panel sigue');
      await n.p.ev("document.querySelector('.ia-ahora-no').click()");
      ok(await n.p.ev(sinPanel), '«Ahora no»: se ve el menú');
      ok(await n.p.ev("!document.getElementById('zona-instalar-app')"), 'el recuadro viejo ya no está al final de Inicio');
      const tarjeta = await n.p.ev("(() => { const t = document.querySelector('#menu-app [data-instalar-app]'); return t && { t: t.innerText, grupo: t.closest('.menu-grupo').querySelector('h2').textContent }; })()");
      ok(!!tarjeta && /📲/.test(tarjeta.t) && /Instalar la aplicación/.test(tarjeta.t) && tarjeta.grupo === 'Mi cuenta y ayuda', 'tarjeta 📲 en «Mi cuenta y ayuda»', tarjeta);
      await n.p.ev("document.querySelector('#menu-app [data-instalar-app]').scrollIntoView({ block: 'center' })"); await espera(300); await n.foto('2-menu-tarjeta.jpg');
      await n.p.ev("document.querySelector('#menu-app [data-instalar-app]').click()"); await espera(500);
      ok(await n.p.ev("!!document.getElementById('ia-panel') && location.hash === ''"), 'la tarjeta vuelve a abrir el panel');
      await n.p.ev("document.querySelector('.ia-ahora-no').click()");
      await n.ir('/app/inicio.html', "!!document.querySelector('#menu-app .menu-boton')");
      ok(await n.p.ev(sinPanel), 'en el mismo ingreso, volver a Inicio no lo repite');
      await n.p.cmd('Network.clearBrowserCookies'); await n.ingresarLider();
      ok(await n.p.ev("!!document.getElementById('ia-panel')"), 'en el próximo ingreso sale otra vez (misma pestaña)');
      await n.p.ev("document.querySelector('.ia-ya-instale').click()");
      ok(await n.p.ev(sinPanel + " && !document.querySelector('[data-instalar-app]')"), '«Ya la instalé»: se cierra y quita la tarjeta');
      await n.p.cmd('Network.clearBrowserCookies'); await n.p.ev('sessionStorage.clear()'); await n.ingresarLider();
      ok(await n.p.ev(sinPanel + " && !document.querySelector('[data-instalar-app]')"), '«Ya la instalé»: no vuelve ni panel ni tarjeta');
      n.p.cerrar();
    }

    console.log('\n[Android: instalar]');
    {
      const n = await abrir(ANDROID); await n.limpiar(); await n.ingresarLider();
      await n.p.ev(EVENTO.replace('RESULTADO', 'accepted'));
      await n.p.ev("document.querySelector('.ia-instalar').click()"); await espera(300);
      await n.p.ev("window.dispatchEvent(new Event('appinstalled'))"); await espera(200);
      const d = await n.p.ev(PANEL);
      ok(!!d && /Listo\. Abra la app desde el ícono en su pantalla de inicio/.test(d.t), 'tras instalar: «Listo. Abra la app desde el ícono…»', d && d.t);
      await n.foto('3-android-listo.jpg');
      await n.p.ev("document.querySelector('.ia-seguir-aqui').click()");
      ok(await n.p.ev(sinPanel + " && localStorage.getItem('instalar_ya') === 'navegador'"), 'queda la marca de instalada');
      await n.p.ev('sessionStorage.clear()'); await n.ir('/app/inicio.html', "!!document.querySelector('#menu-app .menu-boton')");
      ok(await n.p.ev(sinPanel), 'y no vuelve a salir');
      n.p.cerrar();
    }

    console.log('\n[Android: ya instalada, abierta en el navegador]');
    {
      const n = await abrir(ANDROID, { relacionada: true }); await n.limpiar(); await n.ingresarLider();
      const d = await n.p.ev(PANEL);
      ok(!!d && /Ya tiene la app instalada: ábrala desde el ícono/.test(d.t) && /Seguir aquí/.test(d.t) && !d.boton, 'aviso corto con «Seguir aquí»', d);
      await n.foto('4-android-ya-instalada.jpg');
      await n.p.ev("document.querySelector('.ia-seguir-aqui').click()");
      ok(await n.p.ev(sinPanel), '«Seguir aquí» deja usar el menú');
      n.p.cerrar();
    }

    console.log('\n[Abierta desde el ícono]');
    for (const [nombre, ua] of [['android', ANDROID], ['iphone', IPHONE]]) {
      const n = await abrir(ua, { instalada: true }); await n.limpiar(); await n.ingresarLider(); await espera(2000);
      ok(await n.p.ev(sinPanel + " && !document.querySelector('[data-instalar-app]')"), `${nombre} instalada: nunca sale (ni la tarjeta)`);
      n.p.cerrar();
    }

    console.log('\n[iPhone Safari]');
    {
      const n = await abrir(IPHONE); await n.limpiar(); await n.ingresarLider();
      // Orden 209: ese ingreso pasó por la guía («Ingresar sin instalar»), así que el panel sale desde el siguiente.
      ok(await n.p.ev(sinPanel), 'orden 209: tras la guía del ingreso el panel no se repite');
      await n.p.cmd('Network.clearBrowserCookies'); await n.ingresarLider();
      const d = await n.p.ev(PANEL);
      ok(!!d && d.alto === 844 && d.encima && d.pasos === 3 && d.flecha && !d.boton && /Agregar a inicio/.test(d.t), 'panel con la guía de 3 pasos y la flecha', d);
      await n.foto('5-iphone-panel.jpg');
      await n.p.ev("document.getElementById('ia-panel').scrollTop = 9999"); await espera(300); await n.foto('5-iphone-panel-final.jpg');
      await n.p.ev("document.querySelector('.ia-ahora-no').click()");
      ok(await n.p.ev(sinPanel + " && !document.getElementById('ia-panel-flecha') && !!document.querySelector('#menu-app [data-instalar-app]')"), '«Ahora no»: menú, sin flecha y con la tarjeta');
      n.p.cerrar();
    }

    console.log('\n[Testigo, candidato, administrador]');
    for (const [quien, ruta] of [['testigo', '/app/dia-d.html'], ['candidato', '/app/candidato.html']]) {
      const n = await abrir(ANDROID); await n.entrar(quien); await n.ir('/app/inicio.html', `location.pathname === '${ruta}' && !!document.getElementById('ia-panel') && !document.getElementById('app-oculta-hasta-sesion')`);
      const d = await n.p.ev(PANEL);
      ok(!!d && d.alto === 844 && d.encima, `${quien}: panel solo en su primera pantalla`, d);
      ok(await n.p.ev("!document.getElementById('zona-instalar-app')"), `${quien}: sin recuadro en la pantalla`);
      await n.foto(`6-${quien}.jpg`);
      await n.p.ev("document.querySelector('.ia-ahora-no').click()");
      if (quien === 'candidato') {
        await n.ir('/app/candidato-mas.html', "!!document.querySelector('#menu-app [data-instalar-app]')");
        await n.p.ev("document.querySelector('#menu-app [data-instalar-app]').click()"); await espera(400);
        ok(await n.p.ev("!!document.getElementById('ia-panel')"), 'candidato: tarjeta en «Más › Mi cuenta y ayuda» abre el panel');
      }
      ok(await n.p.ev('window.__errores.length === 0'), `${quien}: sin errores de JavaScript`, await n.p.ev('window.__errores'));
      n.p.cerrar();
    }
    {
      const n = await abrir(ANDROID); await n.limpiar();
      await n.p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify({ email: 'admin.ej@ejemplo.co', password: require('./fixtures/coordinadores-celular').CLAVE_ADMIN }))} })).then(r => r.status)`);
      await n.ir('/app/admin-panel.html', "!!document.getElementById('ia-panel')");
      ok(await n.p.ev("!!document.getElementById('ia-panel')"), 'administrador: panel en su Panel general');
      n.p.cerrar();
    }

    console.log('\n[WhatsApp y computador]');
    {
      const n = await abrir(WHATSAPP); await n.limpiar(); await n.ingresarLider();
      ok(await n.p.ev("!!document.getElementById('ia-otra-app') && " + sinPanel), 'dentro de WhatsApp: «Abrir en Chrome», no el panel');
      await n.p.ev("document.querySelector('.ia-seguir').click()"); await n.ir('/app/inicio.html', "!!document.querySelector('#menu-app .menu-boton')");
      ok(await n.p.ev(sinPanel + " && !document.querySelector('[data-instalar-app]')"), '«Continuar aquí»: tampoco sale el panel');
      n.p.cerrar();
    }
    {
      const n = await abrir('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'); await n.limpiar(); await n.ingresarLider();
      ok(await n.p.ev(sinPanel + " && !document.querySelector('[data-instalar-app]')"), 'computador: nada');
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
