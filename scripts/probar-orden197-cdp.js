#!/usr/bin/env node
// scripts/probar-orden197-cdp.js — ORDEN 197: la barra de «Agregar a la estructura» (Siguiente/Guardar) se ve ENTERA en los 5 pasos, y la del registro de votantes en sus 5 (orden 199).
// La barra del sistema y el teclado se SIMULAN (headless no los tiene): se achica `visualViewport.height` SIN achicar la página, que es como se comportan cuando tapan el borde inferior.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada197 SALIDA=~/capturas-orden197 node scripts/probar-orden197-cdp.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 33571; const BASE = `http://127.0.0.1:${PUERTO}`;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden197'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 500) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const TAMANOS = [[360, 740], [390, 844], [412, 915]];
/* [nombre, parte de la altura que se pierde (px o fracción), ¿la página también se achica?] */
const CASOS = [['sin nada', () => 0, false], ['barra del sistema 48 px (la página se achica)', () => 48, true], ['barra del sistema 48 px (tapa sin achicar)', () => 48, false], ['teclado 50 %', (h) => Math.round(h / 2), false], ['zona segura 48 px (env safe-area-inset-bottom)', () => 48, 'zona']];

(async () => {
  const { ids } = await sembrar(pool);
  await sincronizarClaveCelular(pool, ids.coord1);
  await q('UPDATE estructura SET puede_agregar_lideres_celular = 1 WHERE usuario_id = ?', [ids.coord1]);
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 1, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}` }, stdio: 'ignore' });
  let arriba = false; for (let i = 0; i < 80 && !arriba; i++) { try { arriba = !!(await fetch(BASE + '/login.html')).status; } catch (e) { await espera(500); } }
  if (!arriba) throw new Error('no arrancó app.js');
  const nav = await lanzar();
  try {
    const p = await nav.pagina('about:blank');
    await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `if (window.visualViewport) { const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height').get;
      Object.defineProperty(window.visualViewport, 'height', { configurable: true, get() { return real.call(this) - (window.__tapado || 0); } }); }` });
    const medidas = (w, h) => p.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await p.ev(expr); if (v) return v; } catch (_) { /* cargando */ } await espera(150); } return null; };
    const ir = async (u) => { await p.cmd('Page.navigate', { url: BASE + u }); await espera(900); };
    const foto = async (f) => fs.writeFileSync(path.join(SALIDA, f), Buffer.from((await p.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).result.data, 'base64'));
    const entrar = async (ruta, cuerpo) => { await p.cmd('Network.clearBrowserCookies'); await ir('/login.html');
      return p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/auth/${ruta}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo))} })).then(r => r.status)`); };
    const tapar = (px) => p.ev(`window.__tapado = ${px}; window.visualViewport.dispatchEvent(new Event('resize'));`);
    const zona = (px) => p.cmd('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: px } });
    /* Mide los botones visibles del pie: enteros dentro de lo visible y sin nada encima. */
    const medirPie = (pie, limite) => p.ev(`(() => { const bs = [...document.querySelectorAll('${pie} button')].filter((b) => b.offsetParent !== null && getComputedStyle(b).visibility !== 'hidden');
      return bs.map((b) => { const r = b.getBoundingClientRect(); const en = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { t: b.innerText.trim(), arriba: Math.round(r.top), abajo: Math.round(r.bottom), entero: r.top >= 0 && r.bottom <= ${limite} + 0.5 && r.left >= 0 && r.right <= innerWidth + 0.5, libre: en === b || b.contains(en) }; }); })()`);

    const recorrer = async ({ quien, ruta, listo, pie, avance, pasos, numPaso, foto360, sinTapar }) => {
      for (const [w, h] of TAMANOS) {
        await medidas(w, h);
        await p.cmd('Page.navigate', { url: 'about:blank' }); await espera(300); await ir(ruta); ok(await hasta(listo), `${quien} ${w}×${h}: abre el formulario`); await espera(1800);
        await p.ev(`(() => { const poner = (s, v) => { const e = document.querySelector(s); if (!e) return; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
          poner('[name=numero_identificacion]', '10${w}${h}7'); poner('[name=nombre]', 'Persona De Prueba'); poner('[name=telefono]', '3104712806'); poner('[name=area]', 'urbano'); poner('#input-barrio-persona', 'Barrio Los Ejemplos'); poner('#f-nombre', 'Persona De Prueba'); poner('#f-telefono', '3104712806'); })()`);
        for (let paso = 1; paso <= pasos; paso++) {
          const lineas = []; let bien = true;
          for (const [caso, cuanto, achica] of CASOS.filter((c) => !(sinTapar && c[0].includes('sin achicar')))) {
            const px = cuanto(h);
            if (achica === 'zona') await zona(px); else if (achica) await medidas(w, h - px); else await tapar(px);
            await espera(250);
            const m = await medirPie(pie, h - px);
            const sigue = m.some((b) => /Siguiente|Guardar|Continuar|Registrar/i.test(b.t));
            if (!sigue || !m.every((b) => b.entero && b.libre)) { bien = false; lineas.push({ caso, limite: h - px, m }); }
            else lineas.push(`${caso}: ${m.map((b) => b.arriba + '–' + b.abajo).slice(-1)}/${h - px}`);
            if (foto360 && w === 360 && (paso === 1 || paso === pasos) && caso === 'sin nada') await foto(`${foto360}-paso${paso}-360x740.jpg`);
            if (foto360 && w === 360 && paso === 1 && px && !achica && caso !== 'x') await foto(`${foto360}-paso1-360x740-${caso.startsWith('teclado') ? 'teclado' : 'barra48'}.jpg`);   // la franja tapada queda fuera de la hoja
            if (achica === 'zona') await zona(0); else if (achica) await medidas(w, h); else await tapar(0);
            await espera(150);
          }
          ok(bien, `${quien} ${w}×${h} paso ${paso}/${pasos}`, bien ? undefined : lineas.filter((l) => typeof l !== 'string'));
          if (bien && w === 360) console.log('         ' + lineas.join(' · '));
          if (paso < pasos) {
            await p.ev("document.querySelectorAll('form select').forEach((s) => { if (!s.value && s.offsetParent !== null && s.options.length > 1) { s.value = [...s.options].find((o) => o.value)?.value || ''; s.dispatchEvent(new Event('change', { bubbles: true })); } })");
            await espera(500); await p.ev(avance); await espera(600);
            const va = await p.ev(numPaso);
            if (!new RegExp(`${paso + 1} de`, 'i').test(va || '')) { ok(false, `${quien} ${w}×${h}: no avanzó al paso ${paso + 1}`, va); break; }
          }
        }
      }
    };
    const estructura = { listo: "document.getElementById('overlay-form').classList.contains('abierto') && !!document.querySelector('.wz-paso')", pie: '.wz-pie', avance: "document.querySelector('.wz-sig').click()", pasos: 5, numPaso: "document.getElementById('wz-num').innerText" };

    console.log('\n[1] Coordinador → Agregar líder');
    ok(await entrar('login-coordinador', { cedula: '1023456789', clave: '456789' }) === 200, 'entra');
    await recorrer({ ...estructura, quien: 'coordinador', ruta: '/territorial.html?app=1&volver=/app/mis-lideres.html#nuevo', foto360: 'coordinador' });

    console.log('\n[2] Administrador');
    ok(await entrar('login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }) === 200, 'entra');
    await recorrer({ ...estructura, quien: 'admin', ruta: '/territorial.html?app=1&volver=/app/admin-estructura.html#nuevo' });

    console.log('\n[3] Administrador que es el candidato');
    await q('UPDATE usuarios SET es_candidato = 1 WHERE id = ?', [ids.admin]);
    ok(await entrar('login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }) === 200, 'entra');
    await recorrer({ ...estructura, quien: 'candidato', ruta: '/territorial.html?app=1&volver=/app/candidato.html#nuevo' });

    console.log('\n[4] Teclado en «Meta de votos» (50 %)');
    await medidas(360, 740); await p.cmd('Page.navigate', { url: 'about:blank' }); await espera(300); await ir('/territorial.html?app=1#nuevo'); await hasta(estructura.listo); await espera(1800);
    await p.ev("document.getElementById('input-meta-votos-persona').disabled = false; document.getElementById('input-meta-votos-persona').focus()"); await tapar(370); await espera(500);
    const campo = await p.ev("(() => { const r = document.getElementById('input-meta-votos-persona').getBoundingClientRect(); return { campo: [Math.round(r.top), Math.round(r.bottom)], barra: Math.round(document.querySelector('.wz-pie').getBoundingClientRect().top) }; })()");
    ok(campo.campo[0] >= 0 && campo.campo[1] <= campo.barra, 'el campo enfocado queda a la vista, encima de la barra', campo);
    await tapar(0);

    console.log('\n[5] Sin modo app (computador) nada cambia');
    await medidas(1366, 800); await ir('/territorial.html'); await espera(2500);
    const pc = await p.ev("({ meta: document.querySelector('meta[name=viewport]').content, alto: document.getElementById('overlay-form').style.getPropertyValue('--wz-alto'), app: document.documentElement.classList.contains('modo-app') })");
    ok(!pc.app && !pc.alto && !/cover/.test(pc.meta), 'sin viewport-fit ni altura puesta por JS', pc);

    // Votantes usa zona segura y --teclado (que ignora recortes de menos de 80 px): el caso «48 px sin achicar ni zona segura» no se le exige.
    console.log('\n[6] Registro de votantes (5 pasos)');
    ok(await entrar('login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }) === 200, 'entra');
    await recorrer({ quien: 'votantes', sinTapar: true, ruta: '/app/registro-votante.html', listo: "!!document.querySelector('.pf-pie button')", pie: '.pf-pie', pasos: 5,
      avance: "[...document.querySelectorAll('.pf-pie button')].filter((b) => b.offsetParent !== null).pop().click()", numPaso: "(document.body.innerText.match(/paso \\d de \\d/i) || [''])[0]" });
    ok(!p.avisos.length, 'sin excepciones de JavaScript', p.avisos);
  } finally { nav.cerrar(); srv.kill(); licencias.close(); await pool.end(); }
  console.log(fallos ? `\n${fallos} FALLA(S)` : '\nTODO OK'); process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
