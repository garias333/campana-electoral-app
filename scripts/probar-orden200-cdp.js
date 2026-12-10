#!/usr/bin/env node
// scripts/probar-orden200-cdp.js — ORDEN 200: en el celular del coordinador «Resumen» pasa a «Líderes» (Agregar líder · Mis líderes · Tareas de mis líderes),
// «Mis tareas» queda en el grupo «Tareas de dirección» debajo y no hay «Registro». Líder, sublíder y administrador: el mismo menú que antes. Chromium 390×844.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada200 CARPETA_ANTES=/copia/del/repo/de/antes SALIDA=~/capturas-orden200 node scripts/probar-orden200-cdp.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 33620;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden200'); fs.mkdirSync(SALIDA, { recursive: true });
const ANTES = process.env.CARPETA_ANTES;
if (!ANTES || !fs.existsSync(path.join(ANTES, 'app.js'))) { console.error('Falta CARPETA_ANTES (copia del repo anterior a la orden).'); process.exit(2); }
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 600) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];

(async () => {
  const { ids } = await sembrar(pool);
  for (const k of ['coord1', 'ana', 'sara']) await sincronizarClaveCelular(pool, ids[k]);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1');
  await require('./fixtures/encender-complementos')(pool, ['solicitudes', 'tareas', 'puerta_a_puerta']);
  await q("INSERT INTO tareas (titulo, creada_por, asignada_a) VALUES ('Tarea de ejemplo', ?, ?)", [ids.admin, ids.coord1]);
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 2, '127.0.0.1');
  const arrancar = async (carpeta, puerto) => {
    const s = spawn(process.execPath, ['app.js'], { cwd: carpeta, env: { ...process.env, PORT: String(puerto), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 2}` }, stdio: 'ignore' });
    for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${puerto}/login.html`); return s; } catch (e) { await espera(500); } }
    throw new Error('no arrancó app.js en ' + carpeta);
  };
  const AHORA = `http://127.0.0.1:${PUERTO}`; const VIEJO = `http://127.0.0.1:${PUERTO + 1}`;
  const srv = [await arrancar(path.join(__dirname, '..'), PUERTO), await arrancar(ANTES, PUERTO + 1)];
  const nav = await lanzar();
  try {
    const p = await nav.pagina('about:blank');
    await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await p.cmd('Network.setBypassServiceWorker', { bypass: true });
    const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await p.ev(expr); if (v) return v; } catch (_) { /* cargando */ } await espera(150); } return null; };
    const foto = async (f) => {
      const alto = await p.ev('document.documentElement.scrollHeight');
      const r = await p.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80, captureBeyondViewport: true, clip: { x: 0, y: 0, width: 390, height: alto, scale: 1 } });
      fs.writeFileSync(path.join(SALIDA, f), Buffer.from(r.result.data, 'base64'));
    };
    const ver = async (base, ruta, cuerpo, captura) => {
      await p.cmd('Network.clearBrowserCookies');
      await p.cmd('Page.navigate', { url: base + '/login.html' }); await espera(900);
      const st = await p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/auth/${ruta}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo))} })).then(r => r.status)`);
      if (st !== 200) throw new Error('ingreso ' + ruta + ' ' + st);
      await p.cmd('Page.navigate', { url: base + '/app/inicio.html' });
      await hasta("location.pathname === '/app/inicio.html' && document.querySelectorAll('#menu-app .menu-boton').length > 0"); await espera(1800);
      if (captura) await foto(captura);
      return p.ev(`[...document.querySelectorAll('#menu-app .menu-grupo')].map(g => ({ titulo: g.querySelector('h2').textContent, botones: [...g.querySelectorAll('.menu-boton')].map(a => { const r = a.getBoundingClientRect(); const gl = a.querySelector('.globo-tareas');
        return { t: a.querySelector('strong').textContent, x: Math.round(r.left), y: Math.round(r.top + scrollY), href: a.getAttribute('href'), globo: gl && !gl.hidden ? gl.textContent : null }; }) }))`);
    };
    const COORD = ['login-coordinador', { cedula: '1023456789', clave: '456789' }];
    const titulos = (m) => m.map((g) => g.titulo);
    const nombres = (g) => (g ? g.botones.map((b) => b.t) : []);
    const plano = (m) => m.map((g) => [g.titulo, g.botones.map((b) => [b.t, b.href])]);

    for (const [tag, valor, esperados] of [['si', 1, ['Agregar líder', 'Mis líderes', 'Tareas de mis líderes']], ['no', 0, ['Mis líderes', 'Tareas de mis líderes']]]) {
      console.log(`\n[coordinador, «Puede agregar líderes» = ${tag}]`);
      await q("UPDATE estructura SET puede_agregar_lideres_celular = ? WHERE usuario_id = ? AND cargo = 'coordinador'", [valor, ids.coord1]);
      const m = await ver(AHORA, ...COORD, `coordinador-${tag}-390x844.jpg`);
      console.log('     ' + m.map((g) => `${g.titulo}: ${nombres(g).join(' | ')}`).join('\n     '));
      ok(m[0].titulo === 'Líderes' && JSON.stringify(nombres(m[0])) === JSON.stringify(esperados), '«Líderes» primero, con sus botones en ese orden', m[0]);
      const b = m[0].botones;
      ok(b.every((x) => x.y === b[0].y) && b.every((x, i) => i === 0 || x.x > b[i - 1].x), 'misma fila, de izquierda a derecha', b.map((x) => [x.t, x.x, x.y]));
      ok(m[1].titulo === 'Tareas de dirección' && nombres(m[1]).join() === 'Mis tareas' && m[1].botones[0].y > b[0].y, '«Tareas de dirección» justo debajo, con «Mis tareas»', m[1]);
      ok(m[1].botones[0].globo === '1', 'con su globo de pendientes', m[1].botones[0]);
      ok(!titulos(m).includes('Registro') && !titulos(m).includes('Resumen'), 'sin «Registro» ni «Resumen»', titulos(m));
      if (valor === 1) ok(b[0].x === m[1].botones[0].x, 'columnas alineadas');
      const a = await ver(VIEJO, ...COORD, `coordinador-${tag}-antes-390x844.jpg`);
      const resto = (x) => plano(x).filter(([t]) => !['Resumen', 'Registro', 'Líderes', 'Tareas de dirección'].includes(t));
      ok(JSON.stringify(resto(a)) === JSON.stringify(resto(m)), 'los demás grupos, iguales que antes', { antes: resto(a), ahora: resto(m) });
      const todos = (x) => x.flatMap((g) => g.botones.map((y) => y.href)).sort();
      ok(JSON.stringify(todos(a)) === JSON.stringify(todos(m)), 'ningún botón se pierde ni aparece', { antes: todos(a), ahora: todos(m) });
    }

    const cedulaSara = (await q('SELECT numero_identificacion c FROM usuarios WHERE id = ?', [ids.sara]))[0].c;
    for (const [rol, ruta, cuerpo] of [['lider', 'login-celular', { cedula: '1055000001', clave: '000001' }], ['sublider', 'login-celular', { cedula: cedulaSara, clave: cedulaSara.slice(-6) }], ['admin', 'login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }]]) {
      console.log(`\n[${rol}]`);
      const d = await ver(AHORA, ruta, cuerpo, `${rol}-390x844.jpg`);
      const a = await ver(VIEJO, ruta, cuerpo);
      ok(d.length > 0 && JSON.stringify(plano(a)) === JSON.stringify(plano(d)), `mismo menú que antes (${titulos(d).join(', ')})`, { antes: plano(a), ahora: plano(d) });
    }
    ok(p.avisos.length === 0, 'sin excepciones de JavaScript', p.avisos);
  } catch (e) { fallos++; console.log('  EXCEPCIÓN', e); }
  finally { nav.cerrar(); srv.forEach((s) => s.kill('SIGKILL')); licencias.close(); await pool.end(); }
  console.log(fallos ? `\n${fallos} FALLO(S)` : '\nTODO BIEN'); console.log('Capturas en ' + SALIDA); process.exit(fallos ? 1 : 0);
})();
