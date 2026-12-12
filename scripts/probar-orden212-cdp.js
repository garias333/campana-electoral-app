#!/usr/bin/env node
// scripts/probar-orden212-cdp.js — ORDEN 212: «dar de baja» en la estructura cierra el acceso; y el aviso «Guarde primero» solo con cambios sin guardar.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada212 node scripts/probar-orden212-cdp.js   (base recién inicializada con init-db)
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN, CLAVE_CORREO } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 35120;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden212'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 600) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const MENSAJE = 'Su acceso está suspendido. Comuníquese con la campaña.';
const cookieDe = (r) => (r.headers.getSetCookie() || []).find((c) => c.startsWith('campana_sid='));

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
    return { s: r.status, j: await r.json().catch(() => ({})) };
  };
  return { pedir };
}

(async () => {
  const { ids } = await sembrar(pool);
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  // El administrador también está en la estructura (y de baja): NO se bloquea.
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, 'coordinador', NULL, 0)", [ids.admin]);
  for (const k of ['coord1', 'ana', 'beto', 'sara']) await sincronizarClaveCelular(pool, ids[k]);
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

    console.log('\n[Baja en la estructura]');
    const entrar = async (cedula, clave, instalada) => { const c = cliente(BASE); const r = await c.pedir('POST', '/api/auth/login-celular', { cedula, clave, instalada }); return { c, r }; };
    const viva = async (c) => (await c.pedir('GET', '/api/auth/me'));
    const instalada = await entrar('1055000001', '000001', true);   // Ana: sesión de 30 días
    const navegador = await entrar('1055000001', '000001', false);  // Ana: sesión de 8 horas (otro equipo)
    ok(instalada.r.s === 200 && navegador.r.s === 200, 'Ana entra (30 días y 8 horas)');
    ok((await viva(instalada.c)).s === 200 && (await viva(navegador.c)).s === 200, 'las dos sesiones están vivas');

    // La baja REAL: el PUT de la estructura, como administrador.
    const adm = cliente(BASE);
    let r = await adm.pedir('POST', '/api/auth/login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN });
    ok(r.s === 200, 'el administrador entra', r);
    const fichaAna = (await q('SELECT id FROM estructura WHERE usuario_id = ?', [ids.ana]))[0].id;
    const terrAna = (await q('SELECT territorio_id FROM estructura WHERE id = ?', [fichaAna]))[0].territorio_id;
    const cuerpoBaja = (activo) => ({ password: CLAVE_ADMIN, nombre: 'Ana Líder Alfa', numero_identificacion: '1055000001', cargo: 'lider', telefono: '3001112233',
      email: 'ana@ejemplo.co', supervisor_id: ids.coord1, meta_votos: 50, territorio_id: terrAna, activo });
    r = await adm.pedir('PUT', `/api/territorial/estructura/${fichaAna}`, cuerpoBaja(false));
    ok(r.s === 200, 'PUT de la estructura con activo=false', r);
    ok((await q('SELECT activo FROM estructura WHERE id = ?', [fichaAna]))[0].activo === 0, 'la ficha quedó de baja');
    ok((await q('SELECT activo FROM usuarios WHERE id = ?', [ids.ana]))[0].activo === 1, 'el usuario NO se borró ni se desactivó');
    ok((await q("SELECT COUNT(*) n FROM sessions WHERE data LIKE ?", [`%"usuario":{"id":${ids.ana},%`]))[0].n === 0, 'sus sesiones guardadas quedaron sin usuario');
    r = await viva(instalada.c); ok(r.s === 401 && r.j.error === MENSAJE && r.j.codigo === 'ACCESO_SUSPENDIDO', 'sesión de 30 días: la siguiente petición da 401 «suspendido»', r);
    r = await viva(navegador.c); ok(r.s === 401, 'sesión de 8 horas: también 401', r);
    r = await instalada.c.pedir('GET', '/api/territorial/estructura'); ok(r.s === 401 && r.j.error === MENSAJE, 'otra ruta de la API: 401 con el mismo mensaje', r);
    r = await entrar('1055000001', '000001', true); ok(r.r.s === 403 && r.r.j.error === MENSAJE, 'ingreso con cédula y clave: «Su acceso está suspendido…»', r.r);
    r = await entrar('1055000001', 'mal-mal', true); ok(r.r.s === 401 && r.r.j.error !== MENSAJE, 'con clave equivocada no se revela la baja', r.r);
    const dosBaja = cliente(BASE);
    r = await dosBaja.pedir('POST', '/api/auth/login', { email: '1055000001', password: '1055000001' });
    ok(r.s === 403 && r.j.error === MENSAJE, 'ingreso con usuario/clave: suspendido', r);

    r = await adm.pedir('PUT', `/api/territorial/estructura/${fichaAna}`, cuerpoBaja(true));
    ok(r.s === 200, 'reactivar en la estructura', r);
    r = await entrar('1055000001', '000001', true); ok(r.r.s === 200 && (await viva(r.c)).s === 200, 'reactivada: vuelve a entrar sin tocar Usuarios', r.r);

    // La misma cuenta con una sesión abierta al momento de la baja directa en la base (sin pasar por el PUT): cae en la siguiente petición.
    const otra = await entrar('1055000002', '000002', true);
    ok(otra.r.s === 200 && (await viva(otra.c)).s === 200, 'Beto entra');
    await q('UPDATE estructura SET activo = 0 WHERE usuario_id = ?', [ids.beto]);
    await new Promise((s) => setTimeout(s, 16000));   // el caché de la baja vale 15 s
    r = await viva(otra.c); ok(r.s === 401 && r.j.error === MENSAJE, 'baja hecha directo en la base: cae sola en la siguiente petición', r);
    await q('UPDATE estructura SET activo = 1 WHERE usuario_id = ?', [ids.beto]);

    // El administrador en la estructura (de baja) NO se bloquea.
    const admin2 = cliente(BASE);
    r = await admin2.pedir('POST', '/api/auth/login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN });
    ok(r.s === 200 && (await viva(admin2)).s === 200, 'administrador con ficha de estructura de baja: entra y sigue dentro', r);
    ok((await viva(adm)).s === 200, 'y su sesión de antes sigue viva');

    console.log('\n[«Guarde primero»]');
    nav = await lanzar();
    const p = await nav.pagina('about:blank');
    await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const f = window.fetch.bind(window);
      window.fetch = (u, o) => (String(u) === '/api/guardar-212') ? Promise.resolve(new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } })) : (String(u) === '/api/version' && sessionStorage.getItem('version_falsa')) ? Promise.resolve(new Response('{"version":"999","sw":"estrategia-v999"}', { headers: { 'content-type': 'application/json' } })) : f(u, o); })();` });
    const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const x = await p.ev(expr); if (x) return x; } catch (_) { /* cargando */ } await espera(100); } return null; };
    await p.cmd('Page.navigate', { url: BASE + '/login.html' }); await hasta("!!window.VersionNueva");
    await p.ev("sessionStorage.setItem('version_falsa', '1'); window.__recargas = 0; document.dispatchEvent(new Event('visibilitychange'))");
    ok(await hasta("!!document.getElementById('barra-version-nueva')"), 'sale la barra «Actualizar»');
    // Formulario con una ruta de guardado real: POST a /api/csrf-token no; se usa un endpoint que acepte POST y responda 2xx.
    await p.ev(`(() => { const f = document.createElement('form'); f.id = 'f212'; f.innerHTML = '<input id="i212" style="position:fixed;top:80px;left:10px;z-index:99999;visibility:visible"><input id="c212" type="checkbox" style="position:fixed;top:120px;left:10px;z-index:99999">'; document.body.appendChild(f); })()`);
    const boton = () => p.ev("document.querySelector('#barra-version-nueva button').click()");
    const texto = () => p.ev("document.querySelector('#barra-version-nueva span').innerText");
    // 1) Con cambios sin guardar: avisa.
    await p.ev("document.getElementById('i212').focus()"); await p.cmd('Input.insertText', { text: 'algo escrito' });
    await boton(); await espera(700);
    ok(/Guarde primero/.test(await texto()), 'formulario con cambios: avisa «Guarde primero»', await texto());
    // 2) Se guarda (petición de escritura que termina bien): el campo sigue lleno pero ya no hay cambios pendientes.
    await p.ev("fetch('/api/guardar-212', { method: 'POST' })"); await espera(1200);
    ok(await p.ev("document.getElementById('i212').value === 'algo escrito' && !window.VersionNueva.sinGuardar()"), 'tras guardar con éxito, el campo sigue lleno pero NO cuenta como sin guardar');
    await p.ev("window.__sentinela = 1; window.addEventListener('beforeunload', () => {})");
    await boton();
    ok(await hasta("window.__sentinela !== 1", 25000) !== null, 'formulario guardado: «Actualizar» recarga directo, sin «Guarde primero»');
    // 3) Un cambio nuevo después de guardar vuelve a contar.
    await p.cmd('Page.navigate', { url: BASE + '/login.html' }); await hasta("!!window.VersionNueva");
    await p.ev("sessionStorage.setItem('version_falsa', '1'); document.dispatchEvent(new Event('visibilitychange'))"); await hasta("!!document.getElementById('barra-version-nueva')");
    await p.ev(`(() => { const f = document.createElement('form'); f.innerHTML = '<input id="j212" style="position:fixed;top:80px;left:10px;z-index:99999;visibility:visible">'; document.body.appendChild(f); document.getElementById('j212').focus(); })()`);
    await p.cmd('Input.insertText', { text: 'uno' });
    ok(await p.ev('window.VersionNueva.sinGuardar()'), 'escribir cuenta como sin guardar');
    await p.ev("document.getElementById('j212').value = 'uno'"); await p.ev("document.getElementById('j212').value = ''");
    ok(await p.ev('!window.VersionNueva.sinGuardar()') === true, 'volver al valor original (vacío) ya no cuenta');
    await p.cmd('Input.insertText', { text: 'dos' });
    await boton(); await espera(600);
    ok(/Guarde primero/.test(await texto()), 'con cambios de nuevo: avisa', await texto());
    await p.ev("document.getElementById('j212').value = ''; document.getElementById('j212').closest('form').remove()");
    await p.ev("window.__s2 = 1"); await boton();
    ok(await hasta("window.__s2 !== 1", 25000) !== null, 'sin formulario pendiente «Actualizar» recarga');
  } catch (e) {
    fallos++; console.log('  FALLA la prueba se cortó: ' + (e && e.stack || e));
  } finally {
    if (nav) nav.cerrar(); srv.kill(); licencias.close(); await pool.end();
  }
  console.log(`\n${fallos ? fallos + ' FALLA(S)' : 'TODO BIEN'} · capturas en ${SALIDA}`);
  process.exit(fallos ? 1 : 0);
})();
