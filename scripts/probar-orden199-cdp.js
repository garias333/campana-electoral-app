#!/usr/bin/env node
// scripts/probar-orden199-cdp.js — ORDEN 199: «Nuevo registro» en 5 pasos (4 Territorio · 5 Autorización de datos), validación en el paso 4 y cola sin señal.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada199 SALIDA=~/capturas-orden199 node scripts/probar-orden199-cdp.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 33599; const BASE = `http://127.0.0.1:${PUERTO}`;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden199'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 600) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const GUION = `window.__abrir = []; window.open = (u) => { const v = { location: { set href(x) { window.__abrir.push(x); } }, close() {} }; if (u) window.__abrir.push(u); return v; };
  window.__copiado = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copiado.push(t); } } });`;
const TAMANOS = [[360, 740], [390, 844]];

(async () => {
  const { ids } = await sembrar(pool);
  await sincronizarClaveCelular(pool, ids.coord1);
  await sincronizarClaveCelular(pool, ids.ana);
  await sincronizarClaveCelular(pool, ids.sara);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1');
  await q('UPDATE estructura SET puede_agregar_lideres_celular = 1 WHERE usuario_id = ?', [ids.coord1]);
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 1, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}` }, stdio: 'ignore' });
  let arriba = false; for (let i = 0; i < 80 && !arriba; i++) { try { arriba = !!(await fetch(BASE + '/login.html')).status; } catch (e) { await espera(500); } }
  if (!arriba) throw new Error('no arrancó app.js');
  const nav = await lanzar();
  try {
    const p = await nav.pagina('about:blank');
    await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: GUION });
    const medidas = (w, h) => p.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await p.ev(expr); if (v) return v; } catch (_) { /* cargando */ } await espera(150); } return null; };
    const ir = async (u) => { await p.cmd('Page.navigate', { url: 'about:blank' }); await espera(250); await p.cmd('Page.navigate', { url: BASE + u }); await espera(900); };
    const foto = async (f) => fs.writeFileSync(path.join(SALIDA, f), Buffer.from((await p.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).result.data, 'base64'));
    const entrar = async (ruta, cuerpo) => { await p.cmd('Network.clearBrowserCookies'); await ir('/login.html');
      return p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/auth/${ruta}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo))} })).then(r => r.status)`); };
    const clic = async (sel) => { await p.ev(`document.querySelector(${JSON.stringify(sel)}).click()`); await espera(300); };

    const poner = (id, v) => p.ev(`(() => { const e = document.getElementById('${id}'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const ver = () => p.ev(`(() => { const v = (e) => !!e && e.offsetParent !== null; const s = document.querySelector('.pf-paso:not([hidden])');
      return { num: document.querySelector('.pf-num').textContent, titulo: document.querySelector('.pf-titulo').textContent, avance: document.querySelector('.pf-barra > i').style.width,
        campos: [...s.querySelectorAll('input, select, textarea, canvas')].filter(v).map((e) => e.id), autorizacion: v(document.getElementById('ap-raiz')),
        botones: [...document.querySelectorAll('.pf-pie button')].filter((b) => v(b) && getComputedStyle(b).visibility !== 'hidden').map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), dentro: r.bottom <= innerHeight + 0.5 }; }),
        error: [...s.querySelectorAll('.campo-error-texto, .error-campo, .aviso-app.visible')].filter(v).map((e) => e.textContent).join(' '), texto: s.innerText, marcados: [...document.querySelectorAll('.pf-error, .campo-error')].map((e) => e.id),
        ancho: document.documentElement.scrollWidth <= innerWidth + 1 }; })()`);
    const hastaPaso3 = async (cedula, nombre, tel, sublider) => {
      await ir('/app/registro-votante.html'); await hasta("!!document.querySelector('.pf-pie button') && !!document.getElementById('ap-raiz') && document.getElementById('form-registro').style.display === 'block'"); await espera(1200);
      if (sublider) await p.ev("elegirCategoria('sublider')");
      await clic('.pf-sig'); await poner('f-cedula', cedula); await espera(1200); await clic('.pf-sig');
      await poner('f-nombre', nombre); await poner('f-telefono', tel); await clic('.pf-sig');
    };
    const firmar = async () => {
      await clic('#aut-modo-aqui'); await clic('#f-consentimiento'); await clic('label.ap-medio:nth-child(3)');
      await p.ev("document.getElementById('lienzo-firma').scrollIntoView({ block: 'center' })"); await espera(300);
      const c = await p.ev("(() => { const r = document.getElementById('lienzo-firma').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()");
      const toque = (type, x, y) => p.cmd('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: c[0] + x, y: c[1] + y }] });
      await toque('touchStart', 20, c[3] / 2); for (let i = 1; i <= 12; i++) await toque('touchMove', 20 + i * 18, c[3] / 2 + (i % 2 ? 45 : -45)); await toque('touchEnd'); await espera(300);
    };
    const fila = (cedula) => q(`SELECT v.nombre, v.categoria, v.lider_id, v.sublider_id, v.telefono, v.area, t.nombre AS barrio, v.observaciones, v.consentimiento_autorizado AS aut, v.consentimiento_metodo AS metodo, v.consentimiento_whatsapp AS wa,
      (SELECT LENGTH(f.firma) FROM votante_firmas f WHERE f.votante_id = v.id) AS firma, a.estado, a.canal_envio FROM votantes v LEFT JOIN territorios t ON t.id = v.territorio_id LEFT JOIN autorizaciones_datos a ON a.persona_tipo = 'votante' AND a.persona_id = v.id WHERE v.cedula = ?`, [cedula]);
    const exito = () => hasta("document.getElementById('pantalla-exito').style.display === 'block' && document.getElementById('exito-detalle').textContent");

    let n = 0;
    for (const [rol, cedulaRol] of [['líder', '1055000001'], ['sublíder', null]]) {
      const cedula = cedulaRol || (await q('SELECT numero_identificacion c FROM usuarios WHERE id = ?', [ids.sara]))[0].c;
      console.log(`\n[${rol}]`);
      ok(await entrar('login-celular', { cedula, clave: cedula.slice(-6) }) === 200, 'entra');
      p.avisos.length = 0;
      for (const [w, h] of TAMANOS) {
        await medidas(w, h); n++;
        const sub = rol === 'líder' && w === 390;   // el líder además registra un sublíder
        await hastaPaso3(`9001990${n}`, 'Pepa Cinco Pasos', '3001234567', sub);
        let e = await ver();
        ok(/paso 4 de 5/i.test(e.num) && e.titulo === 'Territorio' && e.avance === '80%' && !e.autorizacion && e.campos.includes('f-observaciones') && e.botones.map((b) => b.t).join('|') === '← Atrás|Siguiente →' && e.botones.every((b) => b.dentro) && e.ancho, `${w}×${h}: paso 4 «Territorio», sin autorización`, e);
        await p.ev("elegirArea('urbano')"); await clic('.pf-sig'); e = await ver();
        ok(/paso 4 de 5/i.test(e.num) && /Selecciona un barrio/.test(e.texto) && e.marcados.includes('f-barrio'), `${w}×${h}: sin barrio, «Siguiente» avisa en el paso 4 y marca el Barrio`, e);
        await foto(`${rol === 'líder' ? 'lider' : 'sublider'}-paso4-error-${w}x${h}.jpg`);
        if (sub) {
          await p.ev("elegirTipoInfluencia('organizacion')"); await clic('.pf-sig'); e = await ver();
          ok(/paso 4 de 5/i.test(e.num) && /nombre de la organización/.test(e.texto) && e.marcados.includes('f-organizacion'), 'sublíder como organización sin nombre: avisa en el paso 4', e);
          await p.ev("elegirTipoInfluencia('territorio')");
        }
        await poner('f-barrio', 'Barrio Los Ejemplos'); await poner('f-observaciones', 'Nota de prueba'); await espera(300);
        await p.ev("window.scrollTo(0, 0)"); await espera(200); await foto(`${rol === 'líder' ? 'lider' : 'sublider'}-paso4-${w}x${h}.jpg`);
        await clic('.pf-sig'); e = await ver();
        ok(/paso 5 de 5/i.test(e.num) && e.titulo === 'Autorización de datos' && e.avance === '100%' && e.autorizacion && !e.campos.includes('f-observaciones') && !e.campos.includes('f-barrio') && e.botones.map((b) => b.t).join('|') === '← Atrás|Guardar registro' && e.botones.every((b) => b.dentro) && e.ancho, `${w}×${h}: paso 5 «Autorización de datos», solo autorización`, e);
        await p.ev("window.scrollTo(0, 0)"); await espera(200); await foto(`${rol === 'líder' ? 'lider' : 'sublider'}-paso5-${w}x${h}.jpg`);
        // Error en un paso anterior al Guardar: salta al paso 4 y marca el campo (aunque tampoco haya autorización todavía)
        await poner('f-barrio', ''); await clic('#btn-guardar'); await espera(500); e = await ver();
        ok(/paso 4 de 5/i.test(e.num) && e.marcados.includes('f-barrio'), `${w}×${h}: al Guardar con error de territorio vuelve al paso 4`, e);
        await poner('f-barrio', 'Barrio Los Ejemplos'); await clic('.pf-sig');
        await firmar(); await clic('#btn-guardar'); await exito();
        let v = (await fila(`9001990${n}`))[0];
        ok(v && v.nombre === 'Pepa Cinco Pasos' && v.telefono === '3001234567' && v.area === 'urbano' && v.barrio === 'Barrio Los Ejemplos' && v.observaciones === 'Nota de prueba' && v.aut === 1 && v.metodo === 'firma_en_pantalla' && v.wa === 1 && v.firma > 500 && !!v.lider_id, `${w}×${h}: con firma, guardado completo en la BD`, v);
        await clic('#btn-registrar-otro'); await espera(500); e = await ver();
        ok(/paso 1 de 5/i.test(e.num), '«Registrar otro» vuelve al paso 1', e.num);
      }
      n++;
      await hastaPaso3(`9001990${n}`, 'Wendy Whatsapp', '3001234569', false); await clic('.pf-sig'); await clic('#aut-modo-wa'); await clic('#aut-bloque-wa [data-aut=enviar]'); await exito();
      let v = (await fila(`9001990${n}`))[0];
      ok(v && v.aut === 0 && !v.firma && v.estado === 'pendiente' && v.canal_envio === 'whatsapp', 'por WhatsApp: guardado pendiente de firma', v);

      n++;
      await hastaPaso3(`9001990${n}`, 'Olga Sin Senal', '3001234570', false); await poner('f-observaciones', 'En la cola'); await p.ev("elegirArea('urbano')"); await poner('f-barrio', 'Barrio Los Ejemplos'); await clic('.pf-sig'); await firmar();
      const red = (offline) => p.cmd('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await red(true); await clic('#btn-guardar'); await exito();
      const cola = await p.ev("listarColaOffline('votantes_pendientes').then((c) => c.map((r) => r.payload.nombre))");
      ok(/Guardado en tu celular/.test(await p.ev("document.getElementById('exito-titulo').textContent")) && cola.join() === 'Olga Sin Senal' && !(await fila(`9001990${n}`)).length, 'sin señal: queda en la cola', cola);
      await red(false); await p.ev('sincronizarColaOffline()'); await espera(1200);
      v = (await fila(`9001990${n}`))[0];
      ok(v && v.barrio === 'Barrio Los Ejemplos' && v.observaciones === 'En la cola' && v.aut === 1 && v.firma > 500 && !(await p.ev("listarColaOffline('votantes_pendientes').then((c) => c.length)")), 'con señal: se envía y la cola queda vacía', v);
      ok(!p.avisos.length, 'sin excepciones de JavaScript', p.avisos);
    }

    for (const [quien, ruta, cuerpo] of [['coordinador', 'login-coordinador', { cedula: '1023456789', clave: '456789' }], ['admin', 'login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }]]) {
      ok(await entrar(ruta, cuerpo) === 200, `entra ${quien}`);
      await ir('/app/registro-votante.html'); await hasta("!!document.querySelector('.pf-num')"); await espera(1000);
      ok(/paso 1 de 5/i.test(await p.ev("document.querySelector('.pf-num').textContent")), `${quien}: también 5 pasos`);
    }
  } finally {
    srv.kill('SIGTERM'); await new Promise((r) => { srv.on('exit', r); setTimeout(r, 4000); }); licencias.close(); try { nav.cerrar(); } catch (_) { /* */ }
  }
  console.log(fallos ? `\n${fallos} FALLAS` : '\nTODO OK'); await pool.end(); process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR en la prueba:', e); process.exit(1); });
