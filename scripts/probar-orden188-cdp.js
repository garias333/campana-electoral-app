#!/usr/bin/env node
// scripts/probar-orden188-cdp.js — ORDEN 188: columna y filtro de semáforo en Estructura territorial; sublíderes sin semáforo; grupo «Problemas comunitarios».
//   A. API: /estructura trae `sem` solo para coordinadores y líderes (sublíderes null); Excel con «Semáforo» y «% al corte», y filtrado por ?semaforo=.
//   B. Tiempo de /estructura con 600+ personas (una consulta agrupada).
//   C. Chromium 1280 y 390×844: columna junto al nombre (coordinador/líder con color, sublíder «—»), filtro Rojo (y combinado con categoría), captura.
//   D. Menú del celular (inicio.html) como líder y como coordinador: el grupo se llama «Problemas comunitarios».
// USO (base desechable clonada de init-db): DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada188 SALIDA=~/capturas-orden188 node scripts/probar-orden188-cdp.js
// Sin otra prueba con Chromium a la vez.
require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) { console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const XLSX = require('xlsx');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN, CLAVE_CORREO } = require('./fixtures/coordinadores-celular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = 33297; const BASE = `http://127.0.0.1:${PUERTO}`;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden188'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 400) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const jpg = (b64, f) => fs.writeFileSync(path.join(SALIDA, f), Buffer.from(b64, 'base64'));

async function login(cuerpo, ruta = '/api/auth/login') {
  const jar = {}; const cookieTxt = () => Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
  const guardar = (r) => { for (const c of (r.headers.getSetCookie() || [])) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); } };
  let r = await fetch(BASE + '/api/csrf-token'); guardar(r); const csrf = (await r.json()).csrfToken;
  r = await fetch(BASE + ruta, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, cookie: cookieTxt() }, body: JSON.stringify(cuerpo) });
  guardar(r);
  const cuerpoLogin = await r.text();   // hay que leer el cuerpo: sin eso la sesión no queda lista para la siguiente petición
  if (process.env.DEPURA) console.log('  login', r.status, cuerpoLogin.slice(0, 200));
  if (r.status !== 200) throw new Error('login ' + (cuerpo.email || cuerpo.cedula) + ' → ' + r.status + ' ' + cuerpoLogin);
  if (process.env.DEPURA) console.log('  jar', Object.keys(jar));
  const sid = Object.keys(jar).find((k) => /sid/i.test(k)) || Object.keys(jar)[0];
  return sid + '=' + jar[sid];
}
const get = async (cookie, ruta) => { const t0 = Date.now(); const r = await fetch(BASE + ruta, { headers: { cookie } }); if (process.env.DEPURA && r.status === 401) console.log('  401 con cookie', cookie.slice(0, 80), ruta); return { r, ms: Date.now() - t0 }; };

(async () => {
  const { ids, votantes } = await sembrar(pool);
  const rolId = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  await q("INSERT INTO complementos_campana (clave, activo) VALUES ('solicitudes', 1), ('tareas', 1) ON DUPLICATE KEY UPDATE activo = 1");
  await q("INSERT INTO permisos_rol (rol, modulo, permitido, editar, agregar) VALUES ('lider', 'solicitudes', 1, 1, 1), ('coordinador', 'solicitudes', 1, 1, 1) ON DUPLICATE KEY UPDATE permitido = 1, agregar = 1");
  // Verificación: Diego 9/9 verde; Beto 3 de 5 verificados; Ana 4 de 7; Carla sin meta. Elección a 10 días → corte 100 %.
  for (const v of votantes.diego) await q("UPDATE votantes SET puesto_votacion = 'Puesto 1', mesa_votacion = 4 WHERE id = ?", [v]);
  for (const v of votantes.beto.slice(0, 3)) await q("UPDATE votantes SET puesto_votacion = 'Puesto 1', mesa_votacion = 2 WHERE id = ?", [v]);
  for (const v of [...votantes.ana.slice(0, 2), ...votantes.sara]) await q('UPDATE votantes SET datos_verificados = 1 WHERE id = ?', [v]);
  // Un coordinador de organizaciones y un líder amarillo (Eva 3 de 20 verificados se queda rojo; se le sube a 12/20 → 60 % amarillo).
  const [org] = await pool.query("INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, clave_celular_pregunta_hecha) VALUES ('Olga Coord Organizaciones', '1055000090', '1055000090', 'olga@ejemplo.co', ?, ?, 1, 1)",
    [require('bcryptjs').hashSync('1055000090', 4), await rolId('coordinador')]);
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo, meta_votos, meta_votos_base, tipo_area_influencia, organizacion) VALUES (?, 'coordinador_organizaciones', NULL, 1, 0, 0, 'organizacion', 'Gremios')", [org.insertId]);
  for (let i = 0; i < 12; i++) {
    const [v] = await pool.query("INSERT INTO votantes (nombre, cedula, telefono, lider_id, origen, puesto_votacion, mesa_votacion) VALUES (?, ?, ?, ?, 'manual', 'Puesto 2', 3)", [`Votante Eva ${i}`, `7800${String(i).padStart(6, '0')}`, `3200${String(i).padStart(6, '0')}`, ids.eva]);
  }
  await q("UPDATE estructura SET meta_votos = 20, meta_votos_base = 20 WHERE usuario_id = ?", [ids.eva]);
  await q("UPDATE usuarios SET departamento_residencia = NULL WHERE id = ?", [ids.eva]);

  // Servidor real
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 1, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}` }, stdio: 'ignore' });
  let arriba = false;
  for (let i = 0; i < 80 && !arriba; i++) { try { const r = await fetch(BASE + '/login.html'); arriba = !!r.status; } catch (e) { await espera(500); } }
  if (!arriba) throw new Error('no arrancó app.js');
  const nav = await lanzar();
  try {
    const cAdmin = await login({ email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN });

    console.log('\nA. API de /estructura y Excel');
    /* ORDEN 191: Eva pasa a ser Aspirante al Concejo (cargo lider + tipo_cargo aspirante_concejo); su semáforo (amarillo) NO debe cambiar. */
    await pool.query(`UPDATE usuarios SET tipo_cargo = 'aspirante_concejo' WHERE nombre LIKE 'Eva%'`);
    const { r } = await get(cAdmin, '/api/territorial/estructura');
    const lista = await r.json(); if (!Array.isArray(lista)) console.log('  /estructura devolvió', r.status, JSON.stringify(lista).slice(0, 300));
    const por = (n) => lista.find((f) => (f.nombre || '').startsWith(n));
    ok(por('Marta').sem && por('Marta').sem.color, 'el coordinador trae semáforo', por('Marta') && por('Marta').sem);
    ok(por('Olga').sem && por('Olga').sem.color, 'el coordinador de organizaciones trae semáforo');
    ok(por('Diego').sem.color === 'verde' && por('Beto').sem.color === 'rojo' && por('Carla').sem.color === 'sin_meta' && por('Eva').sem.color === 'amarillo', 'líderes: Diego verde, Beto rojo, Carla sin meta, Eva amarillo', ['Diego', 'Beto', 'Carla', 'Eva'].map((n) => por(n).sem.color));
    ok(por('Eva').tipo_cargo === 'aspirante_concejo' && por('Eva').sem && por('Eva').sem.color === 'amarillo', 'ORDEN 191: el aspirante (Eva) trae semáforo, igual que un líder', por('Eva').tipo_cargo);
    ok(por('Sara').sem === null && por('Tito').sem === null, 'los sublíderes llegan con sem null');
    ok(Number(por('Sara').registros) === 2, 'y siguen con sus registros (suman al líder)');
    ok(Number(por('Ana').registros) === 7, 'Ana (líder) sigue contando los de su sublíder: 7', por('Ana').registros);

    let x = await get(cAdmin, '/api/territorial/estructura/exportar-excel');
    ok(x.r.status === 200, 'Excel responde 200', x.r.status);
    const libro = XLSX.read(Buffer.from(await x.r.arrayBuffer()), { type: 'buffer' });
    let filas = XLSX.utils.sheet_to_json(libro.Sheets.Estructura);
    const col = (n) => filas.find((f) => (f.Nombre || '').startsWith(n));
    ok('Semáforo' in filas[0] && '% al corte' in filas[0], 'trae las columnas «Semáforo» y «% al corte»', Object.keys(filas[0]).slice(-4));
    ok(col('Diego')['Semáforo'] === 'Verde' && col('Beto')['Semáforo'] === 'Rojo' && col('Eva')['Semáforo'] === 'Amarillo' && col('Carla')['Semáforo'] === 'Sin meta', 'Verde/Rojo/Amarillo/Sin meta en texto', ['Diego', 'Beto', 'Eva', 'Carla'].map((n) => col(n)['Semáforo']));
    ok(col('Diego')['% al corte'] === 90 && !col('Sara')['Semáforo'] && !col('Sara')['% al corte'], '«% al corte» de Diego = 90; Sara (sublíder) vacío', [col('Diego')['% al corte'], col('Sara')['Semáforo']]);
    ok(col('Eva')['Semáforo'] === 'Amarillo' && typeof col('Eva')['% al corte'] === 'number', 'ORDEN 191: Excel con «Semáforo» y «% al corte» llenos para el aspirante', [col('Eva')['Semáforo'], col('Eva')['% al corte']]);
    x = await get(cAdmin, '/api/territorial/estructura/exportar-excel?semaforo=amarillo');
    ok(XLSX.utils.sheet_to_json(XLSX.read(Buffer.from(await x.r.arrayBuffer()), { type: 'buffer' }).Sheets.Estructura).some((f) => (f.Nombre || '').startsWith('Eva')), 'ORDEN 191: ?semaforo=amarillo incluye al aspirante');
    x = await get(cAdmin, '/api/territorial/estructura/exportar-excel?semaforo=rojo');
    filas = XLSX.utils.sheet_to_json(XLSX.read(Buffer.from(await x.r.arrayBuffer()), { type: 'buffer' }).Sheets.Estructura);
    ok(filas.length > 0 && filas.every((f) => f['Semáforo'] === 'Rojo'), 'con ?semaforo=rojo el Excel trae solo rojos (sin sublíderes)', filas.map((f) => f.Nombre + ':' + f['Semáforo']));

    console.log('\nB. Tiempo de /estructura con muchas personas');
    const rolLider = await rolId('lider'); const rolSub = await rolId('sublider');
    const hash = require('bcryptjs').hashSync('x', 4);
    const N = 650;
    const usu = []; for (let i = 0; i < N; i++) usu.push([`Persona Masiva ${i}`, `9${String(i).padStart(8, '0')}`, `9${String(i).padStart(8, '0')}`, hash, i % 5 === 0 ? rolLider : rolSub, 1, 1]);
    await pool.query('INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo, clave_celular_pregunta_hecha) VALUES ?', [usu]);
    const [masivos] = await pool.query("SELECT id FROM usuarios WHERE numero_identificacion LIKE '9________' ORDER BY id");
    console.log('  masivos creados:', masivos.length);
    console.log('  en estructura antes:', (await q('SELECT COUNT(*) n FROM estructura'))[0].n);
    const est = masivos.map((u, i) => [u.id, i % 5 === 0 ? 'lider' : 'usuario', i % 5 === 0 ? ids.coord1 : masivos[i - (i % 5)].id, 1, 10, 10]);
    await pool.query('INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo, meta_votos, meta_votos_base) VALUES ?', [est]);
    const vot = []; for (let i = 0; i < 4000; i++) vot.push([`Votante Masivo ${i}`, `6${String(i).padStart(9, '0')}`, `3300${String(i).padStart(6, '0')}`, masivos[i % masivos.length].id, 'manual']);
    await pool.query('INSERT INTO votantes (nombre, cedula, telefono, lider_id, origen) VALUES ?', [vot]);
    console.log('  en estructura después:', (await q('SELECT COUNT(*) n FROM estructura'))[0].n, ' activos:', (await q('SELECT COUNT(*) n FROM estructura WHERE activo = 1'))[0].n);
    if (process.env.DEPURA) { const t = await get(cAdmin, '/api/territorial/estructura'); const j = await t.r.json(); console.log('  dbg', t.r.status, Array.isArray(j) ? j.length : JSON.stringify(j).slice(0, 200), t.r.headers.get('x-cache') || '', t.r.headers.get('etag') || ''); }
    const tiempos = []; let filasN = 0;
    for (let i = 0; i < 6; i++) { const t = await get(cAdmin, '/api/territorial/estructura'); filasN = (await t.r.json()).length; tiempos.push(t.ms); }
    const medio = Math.round(tiempos.slice(1).reduce((a, b) => a + b, 0) / (tiempos.length - 1));
    console.log(`  /estructura con ${filasN} personas y 4.000+ votantes: ${tiempos.join(' · ')} ms (medio sin la primera: ${medio} ms)`);
    ok(filasN >= 650 && medio < 1000, `tarda ${medio} ms (< 1 s) con ${filasN} personas`, tiempos);

    // Para las capturas se quitan los masivos (la pantalla debe verse legible).
    await q("DELETE FROM votantes WHERE cedula LIKE '6_________'");
    await q("DELETE FROM estructura WHERE usuario_id IN (SELECT id FROM usuarios WHERE numero_identificacion LIKE '9________')");
    await q("DELETE FROM usuarios WHERE numero_identificacion LIKE '9________'");

    console.log('\nC. Chromium: Estructura territorial');
    const hasta = async (pg, expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await pg.ev(expr); if (v) return v; } catch (_) { /* navegando */ } await espera(150); } return null; };
    const poner = async (pg, cookie) => { await pg.cmd('Network.clearBrowserCookies'); const kv = cookie.split('='); await pg.cmd('Network.setCookie', { name: kv[0], value: kv.slice(1).join('='), url: BASE }); };
    const pg = await nav.pagina('about:blank');
    for (const [ancho, alto, movil, etiqueta] of [[1280, 900, false, '1280'], [390, 844, true, '390']]) {
      await pg.cmd('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: movil });
      await poner(pg, cAdmin);
      await pg.cmd('Page.navigate', { url: BASE + '/login.html' }); await espera(1200); await pg.ev('localStorage.clear()');   // el Chromium de snap recuerda la vista elegida entre corridas
      await pg.cmd('Page.navigate', { url: BASE + '/territorial.html' });
      await hasta(pg, "typeof EstructuraVistas !== 'undefined' && (document.querySelector('.selector-vistas button[data-vista=\"lista\"]').click(), EstructuraVistas.vista() === 'lista')"); await espera(500);
      ok(!!(await hasta(pg, "document.querySelectorAll('#tbody-estructura .ficha-p').length > 4")), `[${etiqueta}] la lista de Estructura carga`);
      await espera(800);
      if (!(await pg.ev("document.querySelectorAll('#tbody-estructura .ficha-p').length"))) console.log('  DEBUG', await pg.ev('location.href'), JSON.stringify(pg.avisos).slice(0, 400), (await pg.ev('document.body.innerText')).slice(300, 1400).replace(/\n/g, ' | '), await pg.ev("[EstructuraVistas.vista(), document.getElementById('tbody-estructura').innerHTML.length, document.getElementById('tbody-estructura').children.length, typeof listaEstructura !== 'undefined' ? listaEstructura.length : 'sin lista', document.getElementById('contador-estructura').textContent]"), JSON.stringify(pg.respuestas.filter(x => x.status >= 400)).slice(0, 400));
      const celdas = await pg.ev("Array.from(document.querySelectorAll('#tbody-estructura .ficha-p')).map(f => ({ nombre: f.querySelector('.nombre-p').textContent.trim(), cargo: f.getAttribute('data-cargo'), sem: (f.querySelector('.linea-nombre .sem-p')||{}).textContent || null, color: ((f.querySelector('.linea-nombre .punto-sem')||{}).style||{}).background || null, junto: !!f.querySelector('.linea-nombre .nombre-p + .sem-p') }))");
      const de = (n) => celdas.find((c) => c.nombre.startsWith(n));
      ok(de('Diego').junto && /90 %/.test(de('Diego').sem) && /25, 135, 84|#198754/i.test(de('Diego').color), `[${etiqueta}] Diego (líder): «● 90 %» verde, pegado al nombre`, de('Diego'));
      ok(/rojo|220, 53, 69|#dc3545/i.test(de('Beto').color) && /%/.test(de('Beto').sem), `[${etiqueta}] Beto: rojo con %`, de('Beto'));
      ok(/Sin meta/.test(de('Carla').sem), `[${etiqueta}] Carla: gris «Sin meta»`, de('Carla'));
      ok(de('Marta').junto && /%|Sin meta/.test(de('Marta').sem), `[${etiqueta}] el coordinador lleva su punto`, de('Marta'));
      ok(/%|Sin meta/.test(de('Olga').sem), `[${etiqueta}] el coordinador de organizaciones lleva su punto`, de('Olga'));
      ok(/%/.test(de('Eva').sem) && de('Eva').junto, `[${etiqueta}] ORDEN 191: el aspirante (Eva) lleva punto + %`, de('Eva'));
      ok(de('Sara').sem.trim() === '—' && de('Tito').sem.trim() === '—', `[${etiqueta}] los sublíderes llevan «—»`, [de('Sara').sem, de('Tito').sem]);
      const tip = await pg.ev("Array.from(document.querySelectorAll('#tbody-estructura .ficha-p')).find(f => f.querySelector('.nombre-p').textContent.startsWith('Beto')).querySelector('.sem-p').title");
      ok(/^Corte de .+: 3 de 10 verificados al corte · Sin verificar 2/.test(tip) && /20 %/.test(tip), `[${etiqueta}] el tooltip trae corte, verificados, sin verificar y el motivo en rojo`, tip);
      await pg.ev("document.querySelector('#tbody-estructura').scrollIntoView()"); await espera(300);
      jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 72 })).result.data, `C-${etiqueta}-1-lista-con-columna.jpg`);

      const fichas = await pg.ev("Array.from(document.querySelectorAll('#fichas-semaforo-estructura button')).map(b => b.textContent.trim())");
      ok(fichas.length === 5 && /^Todos \(\d+\)/.test(fichas[0]) && /^Verde \(1\)/.test(fichas[1]) && /^Amarillo \(\d+\)/.test(fichas[2]) && /^Rojo \(\d+\)/.test(fichas[3]) && /^Sin meta \(\d+\)/.test(fichas[4]), `[${etiqueta}] filtro: Todos · Verde · Amarillo · Rojo · Sin meta con contador`, fichas);
      await pg.ev("document.querySelector('#fichas-semaforo-estructura button[data-sem-filtro=\"rojo\"]').click()"); await espera(500);
      if (process.env.DEPURA) console.log('  render:', await pg.ev("(() => { try { renderizarEstructura(); return 'ok ' + document.querySelectorAll('#tbody-estructura .ficha-p').length; } catch (e) { return 'EXC ' + e.stack.slice(0, 400); } })()"), JSON.stringify(pg.avisos));
      let vis = await pg.ev("Array.from(document.querySelectorAll('#tbody-estructura .ficha-p')).map(f => ({ n: f.querySelector('.nombre-p').textContent.trim(), c: f.getAttribute('data-cargo'), s: (f.querySelector('.sem-p')||{}).getAttribute && f.querySelector('.sem-p').getAttribute('data-sem') }))");
      ok(vis.length > 0 && vis.every((v) => v.s === 'rojo') && !vis.some((v) => /^(Sara|Tito)/.test(v.n)), `[${etiqueta}] filtro Rojo: solo rojos y ningún sublíder`, vis);
      const cont = await pg.ev("document.getElementById('contador-estructura').textContent");
      ok(new RegExp('^' + vis.length + ' registro').test(cont), `[${etiqueta}] el contador dice ${vis.length}`, cont);
      const href = await pg.ev("document.getElementById('btn-exportar-estructura').getAttribute('href')");
      ok(/semaforo=rojo$/.test(href), `[${etiqueta}] el botón de Excel lleva el filtro`, href);
      await pg.ev("document.getElementById('fichas-semaforo-estructura').scrollIntoView()"); await espera(300);
      jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 72 })).result.data, `C-${etiqueta}-2-filtro-rojo.jpg`);
      // Combinado con categoría: Rojo + Líder  (y Coordinador → solo coordinadores rojos).
      await pg.ev("(() => { const s = document.getElementById('filtro-estructura-cargo'); s.value = 'lider'; s.dispatchEvent(new Event('change')); })()"); await espera(500);
      vis = await pg.ev("Array.from(document.querySelectorAll('#tbody-estructura .ficha-p')).map(f => ({ n: f.querySelector('.nombre-p').textContent.trim(), c: f.getAttribute('data-cargo'), s: f.querySelector('.sem-p').getAttribute('data-sem') }))");
      ok(vis.length > 0 && vis.every((v) => v.s === 'rojo' && v.c === 'lider'), `[${etiqueta}] Rojo + categoría Líder: solo líderes rojos`, vis);
      await pg.ev("document.getElementById('btn-quitar-filtros-estructura').click()"); await espera(500);
      const todos = await pg.ev("document.querySelectorAll('#tbody-estructura .ficha-p').length");
      ok(todos > vis.length, `[${etiqueta}] «Quitar filtros» limpia también el semáforo`, todos);
      // Las otras vistas con sublíderes.
      await pg.ev("document.querySelector('.selector-vistas button[data-vista=\"ranking\"]').click()"); await espera(700);
      const rank = await pg.ev("document.getElementById('vistas-estructura').textContent");
      ok(!/Sara Sublíder|Tito Sublíder/.test(rank) && !/Sublíderes/.test(await pg.ev("Array.from(document.querySelectorAll('.ev-fichas-filtro button')).map(b => b.textContent).join('|')")), `[${etiqueta}] Ranking: sin sublíderes ni su botón`);
      jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 72 })).result.data, `C-${etiqueta}-3-ranking.jpg`);
      if (!movil) {
        await pg.ev("document.querySelector('.selector-vistas button[data-vista=\"pendientes\"]').click()"); await espera(700);
        const pend = await pg.ev("Array.from(document.querySelectorAll('.ev-pend')).map(s => ({ g: s.getAttribute('data-grupo'), t: s.textContent, n: Number(s.querySelector('.ev-contador').textContent) }))");
        const sinSem = pend.filter((p) => p.g === 'avance-bajo' || p.g === 'al-dia');
        ok(sinSem.every((p) => !/Sara|Tito/.test(p.t)), 'Pendientes: «En rojo» y «Al día» sin sublíderes');
        const total = await pg.ev('listaEstructura.filter(f => f.cargo !== "testigo").length');
        ok((pend.find((p) => p.g === 'sin-autorizacion') || {}).n === total, 'Pendientes: «Sin autorización» cuenta a TODOS, sublíderes incluidos (sin color)', [pend.map((p) => p.g + ':' + p.n), total]);
        jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 72 })).result.data, `C-${etiqueta}-4-pendientes.jpg`);
        await pg.ev("document.querySelector('.selector-vistas button[data-vista=\"tarjetas\"]').click()"); await espera(700);
        const tj = await pg.ev("Array.from(document.querySelectorAll('.ev-tarjeta')).find(t => /Sara/.test(t.textContent)).textContent");
        ok(!/sin meta|Sin meta/i.test(tj), 'Tarjetas: la de un sublíder no dice «sin meta»', tj.slice(0, 200));
      }
      await pg.ev("document.querySelector('.selector-vistas button[data-vista=\"lista\"]').click()"); await espera(500);
    }

    console.log('\nD. Mis líderes, Mi equipo, tareas y menú del celular');
    const cMarta = await login({ cedula: '1023456789', clave: '456789' }, '/api/auth/login-celular');
    const ml = await (await get(cMarta, '/api/coordinador/mis-lideres')).r.json();
    const sara = ml.miembros.find((m) => m.nombre.startsWith('Sara'));
    ok(sara && sara.sem === null && sara.semaforo === null && sara.sin_semaforo && sara.registros === 2, 'mis-lideres: Sara sin semáforo, con sus registros', sara && sara.semaforo);
    ok(ml.miembros.filter((m) => m.rol === 'lider').every((m) => m.sem), 'mis-lideres: los líderes conservan su semáforo');
    const ta = await (await get(cMarta, '/api/tareas/coordinador')).r.json().catch(() => null);
    if (ta && ta.lideres) ok(ta.lideres.filter((l) => l.rol === 'sublider').every((l) => l.semaforo === null), 'tareas (coordinador): los sublíderes sin semáforo');
    const cAna = await login({ cedula: '1055000001', clave: '000001' }, '/api/auth/login-celular');
    const panel = await (await get(cAna, '/api/panel-lider')).r.json().catch(() => null);
    const eqL = panel && (panel.equipo || (panel.datos && panel.datos.equipo));
    if (!Array.isArray(eqL)) console.log('  panel-lider claves:', panel && Object.keys(panel), JSON.stringify(panel).slice(0, 300));
    ok(Array.isArray(eqL) && eqL.length > 0 && eqL.every((e) => e.sem === null && e.meta === 0), 'Mi equipo del líder: sus sublíderes sin semáforo ni meta', eqL);
    ok(panel && panel.meta && panel.meta.sem !== undefined, 'el líder conserva su propio semáforo en «Mi meta»', panel && panel.meta && Object.keys(panel.meta));
    for (const [quien, cookie] of [['coordinador', cMarta], ['líder', cAna]]) {
      const pg2 = await nav.pagina('about:blank');
      await pg2.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await poner(pg2, cookie);
      await pg2.cmd('Page.navigate', { url: BASE + '/app/inicio.html' });
      await hasta(pg2, "document.querySelectorAll('a, button').length > 8");
      await espera(2500);
      const titulos = await pg2.ev("Array.from(document.querySelectorAll('h2, h3, .grupo-titulo, .menu-grupo-titulo, [class*=\"grupo\"] > *:first-child')).map(e => e.textContent.trim()).filter(Boolean)");
      const cuerpo = await pg2.ev('document.body.innerText');
      ok(/Problemas comunitarios/.test(cuerpo) && !/Trabajo de campo y solicitudes/.test(cuerpo), `menú del celular (${quien}): el grupo se llama «Problemas comunitarios»`, titulos.slice(0, 12));
      await pg2.ev("(() => { const e = Array.from(document.querySelectorAll('*')).filter((x) => x.children.length === 0 && x.textContent.trim() === 'Problemas comunitarios')[0]; if (e) e.scrollIntoView({ block: 'start' }); })()"); await espera(400);
      jpg((await pg2.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 72 })).result.data, `D-menu-celular-${quien === 'líder' ? 'lider' : quien}.jpg`);
    }
  } finally {
    srv.kill('SIGTERM'); await new Promise((r) => { srv.on('exit', r); setTimeout(r, 4000); }); licencias.close(); try { nav.cerrar(); } catch (_) { /* */ }
  }
  console.log(fallos ? `\nFALLAS: ${fallos}` : '\nTODO BIEN');
  await pool.end(); process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR en la prueba:', e); process.exit(1); });
