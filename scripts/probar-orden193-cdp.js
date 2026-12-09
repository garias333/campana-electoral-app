#!/usr/bin/env node
// scripts/probar-orden193-cdp.js — ORDEN 193: en la Lista de Estructura el semáforo va en SU PROPIA columna y las columnas (semáforo, categoría, «Le reporta a», avance, estado)
// empiezan en la MISMA x en coordinador, líder y sublíder, aunque estén anidados. Se mide con getBoundingClientRect (tolerancia 1 px) a 1280, 1600 y 390×844.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada193 SALIDA=~/capturas-orden193 node scripts/probar-orden193-cdp.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 33397; const BASE = `http://127.0.0.1:${PUERTO}`;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden193'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 600) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const jpg = (b64, f) => fs.writeFileSync(path.join(SALIDA, f), Buffer.from(b64, 'base64'));
async function login(cuerpo) {
  const jar = {}; const txt = () => Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
  const guardar = (r) => { for (const c of (r.headers.getSetCookie() || [])) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); } };
  let r = await fetch(BASE + '/api/csrf-token'); guardar(r); const csrf = (await r.json()).csrfToken;
  r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, cookie: txt() }, body: JSON.stringify(cuerpo) });
  guardar(r); await r.text(); if (r.status !== 200) throw new Error('login ' + r.status);
  const sid = Object.keys(jar).find((k) => /sid/i.test(k)) || Object.keys(jar)[0]; return sid + '=' + jar[sid];
}
(async () => {
  const { ids } = await sembrar(pool);
  await q("INSERT INTO complementos_campana (clave, activo) VALUES ('solicitudes', 1), ('tareas', 1) ON DUPLICATE KEY UPDATE activo = 1");
  // Nombres de largo muy distinto, y un tercer nivel: coordinador → líder → sublíder.
  const nom = { coord1: 'Estefania Arias Barrientos de la Cruz Hernández', coord2: 'Erika Zapata', ana: 'José Luis Arboleda', beto: 'Beatriz Eugenia Valderrama Echeverri Gómez', carla: 'Ana', diego: 'Diego Armando Restrepo', sara: 'Sara Sublíder con un nombre larguísimo de verdad, de los de dos apellidos', tito: 'Tito' };
  for (const [k, v] of Object.entries(nom)) await q('UPDATE usuarios SET nombre = ? WHERE id = ?', [v, ids[k]]);
  // Un sublíder de un sublíder (nivel 4) para estresar la sangría.
  const hash = require('bcryptjs').hashSync('x', 4); const [rolS] = await pool.query("SELECT id FROM roles WHERE nombre = 'sublider'");
  const [u] = await pool.query("INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo, clave_celular_pregunta_hecha) VALUES ('Nivel Cuatro', '1055000099', '1055000099', ?, ?, 1, 1)", [hash, rolS[0].id]);
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo, meta_votos, meta_votos_base) VALUES (?, 'usuario', ?, 1, 0, 0)", [u.insertId, ids.sara]);
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 1, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}` }, stdio: 'ignore' });
  let arriba = false; for (let i = 0; i < 80 && !arriba; i++) { try { arriba = !!(await fetch(BASE + '/login.html')).status; } catch (e) { await espera(500); } }
  if (!arriba) throw new Error('no arrancó app.js');
  const nav = await lanzar();
  try {
    const cAdmin = await login({ email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN });
    const pg = await nav.pagina('about:blank');
    const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await pg.ev(expr); if (v) return v; } catch (_) { /* */ } await espera(150); } return null; };
    for (const [ancho, alto, movil, et] of [[1280, 900, false, '1280'], [1600, 900, false, '1600'], [390, 844, true, '390']]) {
      console.log('\n== ' + et);
      await pg.cmd('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: movil });
      await pg.cmd('Network.clearBrowserCookies'); const kv = cAdmin.split('='); await pg.cmd('Network.setCookie', { name: kv[0], value: kv.slice(1).join('='), url: BASE });
      await pg.cmd('Page.navigate', { url: BASE + '/login.html' }); await espera(1000); await pg.ev('localStorage.clear()');
      await pg.cmd('Page.navigate', { url: BASE + '/territorial.html' });
      await hasta("typeof EstructuraVistas !== 'undefined' && (document.querySelector('.selector-vistas button[data-vista=\"lista\"]').click(), EstructuraVistas.vista() === 'lista')"); await espera(600);
      ok(!!(await hasta("document.querySelectorAll('#tbody-estructura .ficha-p').length >= 9")), 'la lista carga');
      await espera(800);
      const m = await pg.ev(`(() => {
        const R = (e) => e ? Math.round(e.getBoundingClientRect().left * 10) / 10 : null;
        const fichas = [...document.querySelectorAll('#tbody-estructura .ficha-p')];
        const prof = (f) => { let n = 0, e = f.parentElement; while (e && e.id !== 'tbody-estructura') { if (e.classList.contains('hijos-p')) n++; e = e.parentElement; } return n; };
        return {
          scrollX: document.documentElement.scrollWidth - window.innerWidth,
          cab: [...document.querySelectorAll('#tbody-estructura .cab-est > span')].map((s) => ({ t: s.textContent, x: R(s), vis: getComputedStyle(s.parentElement).display })),
          filas: fichas.map((f) => { const c = f.querySelector(':scope > .ficha-cuerpo'); const n = c.querySelector('.nombre-p'); const s = c.querySelector(':scope > .sem-col'); return {
            nombre: n.textContent.trim().slice(0, 22), nivel: prof(f), cargo: f.dataset.cargo,
            sem: R(s), semTxt: s.textContent.trim(), semTop: Math.round(s.getBoundingClientRect().top), nomTop: Math.round(n.getBoundingClientRect().top), nomBottom: Math.round(n.getBoundingClientRect().bottom),
            nomIzq: R(n), plegarIzq: R(c.querySelector('.plegar-p, .hueco-plegar')), cat: R(c.querySelector(':scope > .territorio-p')), jefe: R(c.querySelector(':scope > .jefe-p')), avance: R(c.querySelector('.avance-cifra')), estado: R(c.querySelector(':scope > .lateral-p .badge-p')),
            nomCortado: n.scrollWidth > n.clientWidth, titulo: n.title === n.textContent.trim(), semDentroNombre: !!c.querySelector('.linea-nombre .sem-p'), semDer: Math.round(s.getBoundingClientRect().right), nomDer: Math.round(n.getBoundingClientRect().right) }; }) };
      })()`);
      console.log('  niveles:', [...new Set(m.filas.map((f) => f.nivel))].join(','), '· filas:', m.filas.length, '· desborde horizontal:', m.scrollX);
      ok(m.scrollX <= 0, 'sin desplazamiento horizontal de la página', m.scrollX);
      ok(new Set(m.filas.map((f) => f.nivel)).size >= 3, 'hay al menos 3 niveles de anidado', [...new Set(m.filas.map((f) => f.nivel))]);
      ok(m.filas.every((f) => !f.semDentroNombre), 'el semáforo ya no va dentro de la línea del nombre');
      ok(m.filas.some((f) => /\d+ %/.test(f.semTxt)) && m.filas.some((f) => /Sin meta/.test(f.semTxt)) && m.filas.some((f) => f.semTxt === '—'), 'hay «NN %», «Sin meta» y «—»', m.filas.map((f) => f.semTxt));
      if (!movil) {
        for (const col of ['sem', 'cat', 'jefe', 'avance', 'estado']) {
          const xs = m.filas.map((f) => f[col]).filter((v) => v !== null); const mn = Math.min(...xs), mx = Math.max(...xs);
          ok(xs.length >= 9 && mx - mn <= 1, `columna «${col}»: mismo borde izquierdo en ${xs.length} fichas (${mn}…${mx})`, m.filas.map((f) => f.nivel + ':' + f[col]));
        }
        ok(m.cab.length === 9 && m.cab.every((c) => c.vis === 'grid'), 'hay encabezado de columnas', m.cab);
        const cab = (t) => m.cab.find((c) => c.t === t); const ref = m.filas[0];
        ok(Math.abs(cab('Semáforo').x - ref.sem) <= 1 && Math.abs(cab('Le reporta a').x - ref.jefe) <= 1 && Math.abs(cab('Categoría y territorio').x - ref.cat) <= 1 && Math.abs(cab('Avance').x - ref.avance) <= 1 && Math.abs(cab('Estado').x - ref.estado) <= 1, 'los títulos del encabezado caen sobre sus columnas', { cab: m.cab.map((c) => c.t + ':' + c.x), ref });
        ok(m.filas.some((f) => f.nomCortado) && m.filas.filter((f) => f.nomCortado).every((f) => f.titulo), 'nombres largos cortados con «…» y con el nombre completo en title', m.filas.map((f) => f.nombre + ':' + f.nomCortado));
        ok(m.filas.every((f) => f.nomDer <= f.sem), 'el nombre nunca pisa la columna del semáforo');
      } else {
        ok(m.cab.every((c) => c.vis === 'none'), 'celular: el encabezado de columnas no se ve');
        ok(m.filas.every((f) => f.semTop >= f.nomBottom - 1), 'celular: el semáforo queda DEBAJO del nombre', m.filas.map((f) => [f.semTop, f.nomBottom]));
        ok(m.filas.every((f) => Math.abs(f.sem - f.plegarIzq) <= 1), 'celular: el semáforo arranca en el borde izquierdo de la ficha (alineado a la izquierda)', m.filas.map((f) => [f.sem, f.plegarIzq]));
      }
      await pg.ev("document.getElementById('bloque-estructura').scrollIntoView()"); await espera(500);
      jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).result.data, `lista-${et}.jpg`);
      if (!movil) {
        // Otras vistas que comparten las piezas de la ficha: no se rompen.
        for (const v of ['tarjetas', 'rol', 'ranking', 'explorador', 'pendientes']) {
          await pg.ev(`document.querySelector('.selector-vistas button[data-vista="${v}"]').click()`); await espera(700);
          const n = await pg.ev(`(() => { const c = document.getElementById('vistas-estructura'); return { h: c.offsetHeight, hijos: c.querySelectorAll('*').length, desborde: document.documentElement.scrollWidth - window.innerWidth, err: /undefined|NaN/.test(c.innerText) }; })()`);
          ok(n.hijos > 5 && n.h > 100 && n.desborde <= 0 && !n.err, `vista «${v}» se pinta sin romperse`, n);
          if (et === '1280' && (v === 'explorador' || v === 'rol')) jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, `vista-${v}-${et}.jpg`);
        }
        await pg.ev(`document.querySelector('.selector-vistas button[data-vista="lista"]').click()`);
      }
    }
  } finally {
    srv.kill('SIGTERM'); await new Promise((r) => { srv.on('exit', r); setTimeout(r, 4000); }); licencias.close(); try { nav.cerrar(); } catch (_) { /* */ }
  }
  console.log(fallos ? `\n${fallos} FALLAS` : '\nTODO OK'); await pool.end(); process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR en la prueba:', e); process.exit(1); });
