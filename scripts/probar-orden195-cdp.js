#!/usr/bin/env node
// scripts/probar-orden195-cdp.js — ORDEN 195: la META AL CORTE visible en la Lista de Estructura (bajo el semáforo y bajo la barra de Avance) y en el Excel.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada195 SALIDA=~/capturas-orden195 node scripts/probar-orden195-cdp.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 33497; const BASE = `http://127.0.0.1:${PUERTO}`;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden195'); fs.mkdirSync(SALIDA, { recursive: true });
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
  const hash = require('bcryptjs').hashSync('x', 4); const [rolL] = await pool.query("SELECT id FROM roles WHERE nombre = 'lider'");
  const fechaEn = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  await q('UPDATE configuracion_campana SET fecha_eleccion = ? WHERE id = 1', [fechaEn(400)]);   // corte 10 %
  // Lía: líder meta 100, 2 votantes verificados → 20 % de 10. Asp: aspirante meta 2000, 7 verificados → 7 de 200 = 3,5 → 4 %.
  async function lider(nombre, ced, meta, verif, sinVerif, aspirante) {
    const [u] = await pool.query("INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo, clave_celular_pregunta_hecha, tipo_cargo) VALUES (?, ?, ?, ?, ?, 1, 1, ?)", [nombre, ced, ced, hash, rolL[0].id, aspirante ? 'aspirante_concejo' : null]);
    await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo, meta_votos, meta_votos_base) VALUES (?, 'lider', NULL, 1, ?, ?)", [u.insertId, meta, meta]);
    for (let i = 0; i < verif + sinVerif; i++) {
      const ok1 = i < verif;
      await pool.query("INSERT INTO votantes (nombre, cedula, telefono, lider_id, origen, puesto_votacion, mesa_votacion, datos_verificados) VALUES (?, ?, ?, ?, 'manual', ?, ?, ?)", [`V ${nombre} ${i}`, `9${ced}${i}`.slice(0, 12), `31${ced}${i}`.slice(0, 10), u.insertId, ok1 ? 'Puesto 1' : null, ok1 ? 2 : null, ok1 ? 1 : 0]);
    }
    return u.insertId;
  }
  await lider('Lia Liderazgo', '2055000001', 100, 2, 0, false);
  await lider('Asp Aspirante', '2055000002', 2000, 7, 0, true);
  await lider('Sin Verificar Lider', '2055000003', 100, 2, 3, false);
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 1, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}` }, stdio: 'ignore' });
  let arriba = false; for (let i = 0; i < 80 && !arriba; i++) { try { arriba = !!(await fetch(BASE + '/login.html')).status; } catch (e) { await espera(500); } }
  if (!arriba) throw new Error('no arrancó app.js');
  const nav = await lanzar();
  try {
    const cAdmin = await login({ email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN });
    const pg = await nav.pagina('about:blank');
    const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await pg.ev(expr); if (v) return v; } catch (_) { /* */ } await espera(150); } return null; };
    const leer = () => pg.ev(`(() => {
      const R = (e) => e ? Math.round(e.getBoundingClientRect().left * 10) / 10 : null;
      return { scrollX: document.documentElement.scrollWidth - window.innerWidth, filas: [...document.querySelectorAll('#tbody-estructura .ficha-p')].map((f) => { const c = f.querySelector(':scope > .ficha-cuerpo');
        const s = c.querySelector(':scope > .sem-col'); const sp = s.querySelector('.sem-p'); const sm = s.querySelector('.sem-meta'); const mc = c.querySelector('.meta-corte-p'); const av = c.querySelector('.avance-cifra');
        const txt = sp && sp.lastChild ? document.createRange() : null; let pctX = null; if (sp) { const r = document.createRange(); r.selectNodeContents(sp); const t = [...sp.childNodes].find((n) => n.nodeType === 3); if (t) { r.selectNodeContents(t); pctX = Math.round(r.getBoundingClientRect().left * 10) / 10; } }
        return { nombre: c.querySelector('.nombre-p').textContent.trim(), cargo: f.dataset.cargo, sem: sp ? sp.textContent.trim() : '', sub: sm ? sm.textContent.trim() : null, subX: R(sm), pctX, semX: R(s), meta: mc ? mc.textContent.trim() : null, metaX: R(mc), avX: R(av), metaDebajoBarra: mc ? mc.getBoundingClientRect().top >= c.querySelector('.medidor-p').getBoundingClientRect().bottom - 1 : null,
          cat: R(c.querySelector(':scope > .territorio-p')), jefe: R(c.querySelector(':scope > .jefe-p')), estado: R(c.querySelector(':scope > .lateral-p .badge-p')) }; }) };
    })()`);
    const ir = async (ancho, alto, movil) => {
      await pg.cmd('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: movil });
      await pg.cmd('Network.clearBrowserCookies'); const kv = cAdmin.split('='); await pg.cmd('Network.setCookie', { name: kv[0], value: kv.slice(1).join('='), url: BASE });
      await pg.cmd('Page.navigate', { url: BASE + '/login.html' }); await espera(1000); await pg.ev('localStorage.clear()');
      await pg.cmd('Page.navigate', { url: BASE + '/territorial.html' });
      await hasta("typeof EstructuraVistas !== 'undefined' && (document.querySelector('.selector-vistas button[data-vista=\"lista\"]').click(), EstructuraVistas.vista() === 'lista')"); await espera(600);
      await hasta("document.querySelectorAll('#tbody-estructura .ficha-p').length >= 9"); await espera(800);
    };
    const shot = async (f) => { await pg.ev("document.getElementById('bloque-estructura').scrollIntoView()"); await espera(500); jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).result.data, f); };
    for (const [ancho, alto, movil, et] of [[1280, 900, false, '1280'], [390, 844, true, '390']]) {
      console.log('\n== ' + et + ' (corte 10 %)');
      await ir(ancho, alto, movil);
      const m = await leer(); const por = (n) => m.filas.find((f) => f.nombre.startsWith(n));
      ok(m.scrollX <= 0, 'sin desplazamiento horizontal', m.scrollX);
      const lia = por('Lia'); const asp = por('Asp'); const sv = por('Sin Verificar');
      ok(lia && /^20 %$/.test(lia.sem) && lia.sub === '2 de 10 al corte' && lia.meta === 'Meta al corte (10 %): 10', 'líder meta 100 con 2 verificados: «20 % / 2 de 10 al corte» y «Meta al corte (10 %): 10»', lia);
      ok(asp && /^4 %$/.test(asp.sem) && asp.sub === '7 de 200 al corte' && asp.meta === 'Meta al corte (10 %): 200', 'aspirante meta 2.000 con 7: «4 % / 7 de 200 al corte» y meta 200', asp);
      ok(sv && sv.sub === '2 de 10 al corte' && sv.meta === 'Meta al corte (10 %): 10 (2 verificados)', 'líder con registros sin verificar: «(2 verificados)» en la línea de la meta', sv);
      ok(m.filas.filter((f) => f.cargo === 'usuario').length > 0 && m.filas.filter((f) => f.cargo === 'usuario').every((f) => f.sem === '—' && f.sub === null && f.meta === null), 'sublíderes: «—» y sin líneas');
      ok(m.filas.filter((f) => /Sin meta/.test(f.sem)).every((f) => f.sub === null && f.meta === null) && m.filas.some((f) => /Sin meta/.test(f.sem)), '«Sin meta» sin líneas de meta al corte');
      ok(lia.metaDebajoBarra === true, 'la meta al corte queda DEBAJO de la barra');
      if (!movil) {
        ok(Math.abs(lia.subX - lia.pctX) <= 1, 'la línea del semáforo arranca en la x del texto del %, no del punto', [lia.subX, lia.pctX]);
        const cs = await pg.ev(`(() => { const e = document.querySelector('#tbody-estructura .sem-meta'); const s = getComputedStyle(e); const a = document.querySelector('#tbody-estructura .meta-corte-p'); const t = getComputedStyle(a); return [s.fontSize, s.color, t.fontSize, t.color]; })()`);
        ok(cs[0] === '12px' && cs[1] === 'rgb(74, 84, 104)' && cs[2] === '12px' && cs[3] === 'rgb(8, 66, 152)', 'tamaños 12 px y colores (gris oscuro / #084298)', cs);
        for (const col of ['semX', 'cat', 'jefe', 'avX', 'metaX', 'estado']) {
          const xs = m.filas.map((f) => f[col]).filter((v) => v !== null); const mn = Math.min(...xs), mx = Math.max(...xs);
          ok(xs.length >= 3 && mx - mn <= 1, `alineación 193 intacta, columna «${col}»: ${xs.length} fichas (${mn}…${mx})`);
        }
        ok(Math.abs(lia.metaX - lia.avX) <= 1, 'la meta al corte arranca en la x del número de Avance');
      }
      await shot(`lista-${et}.jpg`);
    }
    console.log('\n== sin fecha de elecciones');
    await q('UPDATE configuracion_campana SET fecha_eleccion = NULL WHERE id = 1');
    await ir(1280, 900, false);
    const m2 = await leer(); const lia2 = m2.filas.find((f) => f.nombre.startsWith('Lia'));
    ok(lia2.meta === 'Sin fecha de elecciones: se mide contra la meta total' && lia2.sub === '2 de 100 al corte', 'sin fecha: texto de meta total', lia2);
    await shot('lista-sin-fecha-1280.jpg');
    console.log('\n== Excel');
    await q('UPDATE configuracion_campana SET fecha_eleccion = ? WHERE id = 1', [fechaEn(400)]);
    const XLSX = require('xlsx');
    const resp = await fetch(BASE + '/api/territorial/estructura/exportar-excel', { headers: { cookie: cAdmin } }); ok(resp.status === 200, 'Excel responde 200', resp.status);
    const wb = XLSX.read(Buffer.from(await resp.arrayBuffer())); const filas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
    const ex = filas.find((r) => String(r['Nombre']).startsWith('Lia'));
    ok(ex && ex['Meta al corte'] === 10 && ex['% al corte'] === 20, 'Excel: columna «Meta al corte» = 10 junto a «% al corte» = 20', ex && [ex['Meta al corte'], ex['% al corte']]);
    const cols = Object.keys(filas[0]); ok(cols.indexOf('Meta al corte') === cols.indexOf('% al corte') + 1, 'Meta al corte va justo después de % al corte', cols.slice(-3));
  } finally {
    srv.kill('SIGTERM'); await new Promise((r) => { srv.on('exit', r); setTimeout(r, 4000); }); licencias.close(); try { nav.cerrar(); } catch (_) { /* */ }
  }
  console.log(fallos ? `\n${fallos} FALLAS` : '\nTODO OK'); await pool.end(); process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR en la prueba:', e); process.exit(1); });
