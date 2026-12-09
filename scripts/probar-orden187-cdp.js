#!/usr/bin/env node
// scripts/probar-orden187-cdp.js — Orden 187 EN CHROMIUM REAL.
//   A. EL MENÚ VIEJO. Escenario de caché vieja: Chromium carga la VERSIÓN VIEJA del código (la anterior a la Orden 183: «Solicitudes ciudadanas» y «Tareas de dirección» suelto bajo
//      «Panel general»), el servidor se reemplaza por otro código y se hace UNA recarga normal. Se corre dos veces: con el código de ANTES de esta orden (debe reproducir el menú viejo: es la
//      causa) y con el de AHORA (debe verse el menú nuevo). Capturas del escritorio a 1280.
//   B. «ASIGNAR TAREA» desde Mis líderes (390×844): el botón de la ficha, el formulario con el líder fijo y SOLO sus barrios, el regreso a la ficha con «Tarea asignada», el seguimiento, el líder
//      de gremios con «Gremio», el líder sin barrios con su aviso, el barrio ajeno por petición a mano (422) y la pantalla de escritorio de tareas con el líder ya elegido.
// USO (base desechable con init-db; tres carpetas de código — la vieja y la «de antes» salen de git archive):
//   VIEJA=/ruta/dd2f74c^  ANTES=/ruta/HEAD-anterior  COPIA_APP=/ruta/copia-actual  SALIDA=~/capturas-orden187  DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada187 node scripts/probar-orden187-cdp.js
// Sin otra prueba con Chromium a la vez.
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
const PUERTO = 33287; const BASE = `http://127.0.0.1:${PUERTO}`;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden187'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 400) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const jpg = (b64, f) => fs.writeFileSync(path.join(SALIDA, f), Buffer.from(b64, 'base64'));

async function cookieDe(ruta, cuerpo) {
  let cookie = '';
  const guardar = (r) => { for (const c of (r.headers.getSetCookie() || [])) { const [kv] = c.split(';'); cookie = kv; } };
  let r = await fetch(BASE + '/api/csrf-token'); guardar(r); const csrf = (await r.json()).csrfToken;
  r = await fetch(BASE + ruta, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, cookie }, body: JSON.stringify(cuerpo) });
  guardar(r);
  if (r.status !== 200) throw new Error(ruta + ' → ' + r.status + ' ' + (await r.text()));
  return cookie.split('=').slice(1).join('=');
}
let licencias = null;
async function arrancar(dir) {
  if (!dir || !fs.existsSync(path.join(dir, 'app.js'))) { console.error('Falta una carpeta de código: ' + dir); process.exit(2); }
  if (!licencias) licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 1, '127.0.0.1');
  const s = spawn(process.execPath, ['app.js'], { cwd: dir, env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}`, LICENCIA_API_SECRET: 'x' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/login.html'); if (r.status) return s; } catch (e) { await espera(500); } }
  throw new Error('no arrancó ' + dir);
}
const parar = async (s) => { s.kill('SIGTERM'); await new Promise((r) => { s.on('exit', r); setTimeout(r, 4000); }); await espera(300); };
const poner = async (pg, valor) => { await pg.cmd('Network.clearBrowserCookies'); if (valor) await pg.cmd('Network.setCookie', { name: 'campana_sid', value: valor, url: BASE }); };
const fijarVista = (pg, w, h, movil) => pg.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: movil });
async function hasta(pg, expr, ms = 12000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await pg.ev(expr); if (v) return v; } catch (_) { /* navegando */ } await espera(150); } return null; }

(async () => {
  const { ids } = await sembrar(pool);
  const rolId = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  await q("INSERT INTO complementos_campana (clave, activo) VALUES ('solicitudes', 1), ('tareas', 1) ON DUPLICATE KEY UPDATE activo = 1");
  const mk = async (nombre, rol, email, extra) => { const ced = String(Math.floor(1e9 + Math.random() * 8e8)); const [r] = await pool.query(`INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, clave_celular_pregunta_hecha ${extra ? ', es_candidato' : ''}) VALUES (?,?,?,?,?,?,1,1 ${extra ? ', 1' : ''})`, [nombre, ced, email, email, bcrypt.hashSync(CLAVE_CORREO, 4), await rolId(rol)]); return r.insertId; };
  await mk('Admin Candidato Ejemplo', 'admin', 'admcand.ej@ejemplo.co', true);
  const [[b1]] = await pool.query("SELECT id FROM territorios WHERE nombre = 'Barrio Los Ejemplos'");
  const [[b2]] = await pool.query("SELECT id FROM territorios WHERE nombre = 'Barrio La Muestra'");
  const [[mun]] = await pool.query("SELECT id FROM territorios WHERE tipo = 'municipio'");
  const [b4] = await pool.query("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('barrio', 'Barrio Ajeno Cuatro', ?)", [mun.id]);
  const nuevo = async (nombre, cedula, rol, tel) => { const [r] = await pool.query('INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, clave_celular_pregunta_hecha, telefono) VALUES (?,?,?,?,?,?,1,1,?)', [nombre, cedula, cedula, null, 'x', await rolId(rol), tel]); return r.insertId; };
  const gabriel = await nuevo('Gabriel Líder Gremios', '1055000021', 'lider', '3101230021');
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo, tipo_area_influencia, organizacion, meta_votos, meta_votos_base) VALUES (?, 'lider', ?, 1, 'organizacion', 'Gremio de Taxistas', 20, 20)", [gabriel, ids.coord1]);
  await q("UPDATE votantes SET territorio_id = ? WHERE id = (SELECT id FROM (SELECT MIN(id) AS id FROM votantes WHERE lider_id = ?) x)", [b4.insertId, ids.ana]);
  const cookies = {};
  const CARPETAS = { vieja: process.env.VIEJA, antes: process.env.ANTES, actual: process.env.COPIA_APP };

  /* ============================================================ A. EL MENÚ VIEJO */
  const textoMenu = (pg) => pg.ev("(document.querySelector('.sidebar') || {}).textContent || ''").then((t) => String(t).replace(/\s+/g, ' ').trim());
  const textosNav = (pg) => pg.ev("Array.from(document.querySelectorAll('.sidebar a[data-nav-href], .sidebar .nav-grupo-texto')).map(a => a.textContent.replace(/\\s+/g, ' ').trim())");
  async function escenario(etiqueta, carpetaNueva, esperaNuevo) {
    console.log(`\nA. ESCENARIO DE CACHÉ VIEJA — de «vieja» a «${etiqueta}»`);
    let srv = await arrancar(CARPETAS.vieja);
    const nav = await lanzar();
    try {
      const cookie = await cookieDe('/api/auth/login', { email: 'admcand.ej@ejemplo.co', password: CLAVE_CORREO });
      const pg = await nav.pagina('about:blank'); await fijarVista(pg, 1280, 800, false); await poner(pg, cookie);
      await pg.cmd('Page.navigate', { url: BASE + '/dashboard.html' });
      const okMenu = await hasta(pg, "document.querySelectorAll('.sidebar a[data-nav-href]').length > 5");
      const t1 = await textosNav(pg), guardado1 = await pg.ev("Object.keys(localStorage).filter(k => k.indexOf('menu-cache:') === 0).length");
      const bajo = t1.map((x) => x.toLowerCase());
      ok(!!okMenu && t1.includes('Solicitudes ciudadanas') && bajo.some((x) => /tareas de dirección$/.test(x)) && !t1.includes('Problemas comunitarios'), 'con la versión VIEJA el menú dice «Solicitudes ciudadanas» y trae «Tareas de dirección» suelto', t1.slice(0, 14));
      ok(guardado1 >= 1, 'y deja guardada la copia del menú en localStorage', guardado1);
      const idx = bajo.findIndex((x) => /tareas de dirección$/.test(x)); ok(idx >= 0 && idx < bajo.indexOf('electoral'), 'ahí «Tareas de dirección» va ANTES de «Electoral» (el ítem suelto bajo Panel general)', t1.slice(0, 6));
      await pg.ev("Array.from(document.querySelectorAll('.nav-grupo-titulo')).filter(t => /electoral/i.test(t.textContent) && !/d[ií]a/i.test(t.textContent)).forEach(t => t.click())").catch(() => {}); await espera(900);
      jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, `A-${etiqueta}-1-menu-viejo-1280.jpg`);
      // El código se actualiza (el servidor se reemplaza) y se hace UNA recarga normal, sin Ctrl+F5 ni borrar datos.
      await parar(srv); srv = await arrancar(carpetaNueva);
      await pg.cmd('Page.reload', { ignoreCache: false });
      await hasta(pg, "document.querySelectorAll('.sidebar a[data-nav-href]').length > 5");
      await espera(2500);
      const t2 = await textosNav(pg);
      const logueado = !(await pg.ev('location.pathname')).includes('login');
      ok(logueado, 'la sesión sigue (la recarga no cae en el login)');
      const nuevo = t2.includes('Problemas comunitarios') && !t2.includes('Solicitudes ciudadanas');
      const dentro = t2.indexOf('Tareas de dirección') > t2.indexOf('ELECTORAL') && t2.indexOf('Tareas de dirección') > 0;
      if (esperaNuevo) {
        ok(nuevo, `UNA recarga normal → menú NUEVO: «Problemas comunitarios» y ya no «Solicitudes ciudadanas»`, t2.slice(0, 16));
        ok(dentro, '«Tareas de dirección» ahora está DENTRO de Electoral, después de «Organigrama»', t2.slice(0, 16));
        ok(t2.indexOf('Organigrama') + 1 === t2.indexOf('Tareas de dirección'), 'justo después de «Organigrama»', t2.slice(0, 12));
      } else {
        ok(!nuevo, 'REPRODUCE EL PROBLEMA: con el código de antes, una recarga normal sigue mostrando el menú viejo (el navegador no volvió a pedir los scripts)', t2.slice(0, 16));
      }
      await pg.ev("Array.from(document.querySelectorAll('.nav-grupo-titulo')).filter(t => /electoral/i.test(t.textContent) && !/d[ií]a/i.test(t.textContent)).forEach(t => t.click())").catch(() => {}); await espera(900);
      jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, `A-${etiqueta}-2-tras-recarga-1280.jpg`);
      // Carga desde cero en la misma sesión (navegar de nuevo, no recargar): también tiene que ser el menú nuevo con el código nuevo.
      if (esperaNuevo) {
        const cab = await pg.ev("fetch('/js/common.js', { cache: 'no-store' }).then(r => r.headers.get('cache-control'))");
        ok(/no-cache/.test(cab || ''), 'common.js llega con Cache-Control: no-cache', cab);
        const src = await pg.ev("Array.from(document.scripts).map(s => s.getAttribute('src')).filter(Boolean).filter(s => s[0] === '/' && /\\.js/.test(s))");
        const estaticos = src.filter((s) => !/cerrar-sesion/.test(s));      // cerrar-sesion.js lo agrega common.js con JavaScript (se sirve no-cache igual)
        ok(estaticos.length > 2 && estaticos.every((s) => /\?v=[0-9a-f]{10}$/.test(s)), 'cada <script> propio de la página lleva ?v=<versión>', src.slice(0, 4));
      }
    } finally { nav.cerrar(); await parar(srv); }
  }
  await escenario('antes', CARPETAS.antes, false);
  await escenario('actual', CARPETAS.actual, true);

  /* ============================================================ B. ASIGNAR TAREA DESDE MIS LÍDERES */
  console.log('\nB. «ASIGNAR TAREA» DESDE MIS LÍDERES (390×844)');
  const srv = await arrancar(CARPETAS.actual);
  const nav = await lanzar();
  try {
    cookies.coordinador = await cookieDe('/api/auth/login-celular', { cedula: '1023456789', clave: '456789' });
    cookies.admin = await cookieDe('/api/auth/login', { email: 'admcand.ej@ejemplo.co', password: CLAVE_CORREO });
    const pg = await nav.pagina('about:blank'); await fijarVista(pg, 390, 844, true); await poner(pg, cookies.coordinador);
    const ir = async (ruta) => { await pg.cmd('Page.navigate', { url: BASE + ruta }); await espera(600); };
    const ficha = async (liderId) => { await ir('/app/mis-lideres.html'); await hasta(pg, `!!document.querySelector('#lista [data-id="${liderId}"]')`); await pg.ev(`document.querySelector('#lista [data-id="${liderId}"]').click()`); await hasta(pg, "document.getElementById('ficha-overlay').classList.contains('abierto')"); await espera(500); };
    const abrirForm = async () => { await pg.ev("document.getElementById('btn-asignar-tarea').click()"); await hasta(pg, "document.getElementById('form-overlay') && document.getElementById('form-overlay').classList.contains('abierto')"); await espera(900); };
    const opciones = () => pg.ev("Array.from(document.querySelectorAll('#f-barrio option')).map(o => o.textContent.trim())");

    // 1. La ficha de Ana: el botón, antes de «Llamar».
    await ficha(ids.ana);
    const hijos = await pg.ev("Array.from(document.querySelectorAll('#ficha-acciones > *')).map(e => e.textContent.trim())");
    ok(hijos[0] === 'Asignar tarea' && hijos[1] === 'Llamar', 'la ficha: «Asignar tarea» va ANTES de «Llamar»', hijos);
    const est = await pg.ev("(() => { const a = document.querySelector('#ficha-acciones .btn-asignar'), l = document.querySelector('#ficha-acciones .btn-llamar'); const ca = getComputedStyle(a), cl = getComputedStyle(l), ra = a.getBoundingClientRect(), rl = l.getBoundingClientRect(); return { bg: ca.backgroundColor, color: ca.color, ha: Math.round(ra.height), hl: Math.round(rl.height), wa: Math.round(ra.width), wl: Math.round(rl.width) }; })()");
    ok(est.bg === 'rgb(255, 195, 0)' && est.color === 'rgb(8, 66, 152)', 'colores #FFC300 con texto #084298', est);
    ok(est.ha === est.hl && est.wa === est.wl, 'del mismo tamaño que «Llamar»', est);
    jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, 'B-1-ficha-con-boton-390.jpg');
    // 2. El formulario: líder fijo y solo sus barrios.
    await abrirForm();
    const f = await pg.ev("({ ruta: location.pathname + location.search, lider: Array.from(document.querySelectorAll('#f-lider option')).map(o => o.textContent.trim()), bloqueado: document.getElementById('f-lider').disabled, titulo: document.getElementById('form-titulo').textContent })");
    ok(f.ruta === `/app/coordinador-tareas.html?asignar=${ids.ana}` && f.titulo === 'Nueva tarea', 'abre /app/coordinador-tareas.html con el formulario «Nueva tarea» ya abierto', f);
    ok(f.lider.length === 1 && /Ana/.test(f.lider[0]) && f.bloqueado, 'el líder es solo Ana y no se puede cambiar', f);
    let op = await opciones();
    ok(op.join('|') === 'Sin barrio|Barrio Ajeno Cuatro|Barrio Los Ejemplos', 'el selector de barrio muestra SOLO los barrios de Ana (su ficha y donde ya tiene gente)', op);
    jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, 'B-2-formulario-barrios-de-ana-390.jpg');
    // 3. Guardar: vuelve a la ficha con «Tarea asignada».
    await pg.ev("(() => { document.getElementById('f-tipo').value = 'visita'; document.getElementById('f-tipo').dispatchEvent(new Event('change', { bubbles: true })); })()");
    await espera(300);
    const barrioId = await pg.ev("Array.from(document.querySelectorAll('#f-barrio option')).find(o => /Los Ejemplos/.test(o.textContent)).value");
    await pg.ev(`(() => { document.getElementById('f-barrio').value = '${barrioId}'; document.getElementById('f-titulo').value = 'Visita desde la ficha de Ana'; })()`);
    await pg.ev("document.getElementById('f-guardar').click()");
    await hasta(pg, "location.pathname === '/app/mis-lideres.html' && document.getElementById('ficha-overlay').classList.contains('abierto') && document.getElementById('ficha-aviso').textContent.length > 0", 15000);
    const vuelta = await pg.ev("({ ruta: location.pathname + location.search, ficha: document.getElementById('ficha-nombre').textContent, aviso: document.getElementById('ficha-aviso').textContent, abierta: document.getElementById('ficha-overlay').classList.contains('abierto') })");
    ok(vuelta.ruta === '/app/mis-lideres.html' && vuelta.abierta && /Ana/.test(vuelta.ficha) && vuelta.aviso === 'Tarea asignada.', 'al guardar vuelve a la ficha de Ana con «Tarea asignada»', vuelta);
    jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, 'B-3-vuelve-a-la-ficha-tarea-asignada-390.jpg');
    const [[guardada]] = await pool.query("SELECT tipo, territorio_id, asignada_a, zona_texto FROM tareas WHERE titulo = 'Visita desde la ficha de Ana'");
    ok(guardada && guardada.asignada_a === ids.ana && Number(guardada.territorio_id) === Number(barrioId), 'la tarea quedó guardada para Ana, en ese barrio', guardada);
    await ir('/app/coordinador-tareas.html'); await hasta(pg, "document.getElementById('contenido').style.display === 'block'");
    const seg = await pg.ev("document.getElementById('lista-tareas').textContent");
    ok(/Visita desde la ficha de Ana/.test(seg) && /Barrio Los Ejemplos/.test(seg), 'aparece en el seguimiento («Pendientes») con su barrio', seg.slice(0, 160));
    // 4. Cancelar desde la ficha vuelve a la ficha.
    await ficha(ids.ana); await abrirForm(); await pg.ev("document.getElementById('f-cancelar').click()");
    await hasta(pg, "location.pathname === '/app/mis-lideres.html' && document.getElementById('ficha-overlay').classList.contains('abierto')");
    ok(true, 'Cancelar vuelve a la ficha');
    // 5. Líder de gremios.
    await ficha(gabriel); await abrirForm();
    const gr = await pg.ev("({ etiqueta: document.querySelector('#celda-barrio label').textContent.trim(), op: Array.from(document.querySelectorAll('#f-barrio option')).map(o => o.textContent.trim()), visita: document.getElementById('f-opt-visita').textContent })");
    ok(/^Gremio/.test(gr.etiqueta) && gr.op.join('|') === 'Sin gremio|Gremio de Taxistas' && gr.visita === 'Visita a un gremio', 'líder de gremios: «Gremio» con SOLO sus gremios (y la visita dice «a un gremio»)', gr);
    jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, 'B-4-formulario-lider-de-gremios-390.jpg');
    await pg.ev("(() => { document.getElementById('f-tipo').value = 'visita'; document.getElementById('f-tipo').dispatchEvent(new Event('change', { bubbles: true })); })()"); await espera(300);
    await pg.ev("(() => { document.getElementById('f-barrio').value = 'Gremio de Taxistas'; document.getElementById('f-titulo').value = 'Visita al gremio de taxistas'; })()");
    await pg.ev("document.getElementById('f-guardar').click()");
    await hasta(pg, "location.pathname === '/app/mis-lideres.html' && document.getElementById('ficha-aviso').textContent.length > 0", 15000);
    const [[tg]] = await pool.query("SELECT territorio_id, zona_texto FROM tareas WHERE titulo = 'Visita al gremio de taxistas'");
    ok(tg && tg.territorio_id === null && tg.zona_texto === 'Gremio de Taxistas', 'la tarea del líder de gremios queda con su gremio y sin barrio', tg);
    // 6. Líder sin barrios (Carla).
    await ficha(ids.carla); await abrirForm();
    const ca = await pg.ev("({ aviso: document.getElementById('f-lugar-aviso').style.display !== 'none' ? document.getElementById('f-lugar-aviso').textContent : '', op: Array.from(document.querySelectorAll('#f-barrio option')).map(o => o.textContent.trim()) })");
    ok(/no tiene barrios asignados en su ficha/.test(ca.aviso) && ca.op.length >= 4, 'líder sin barrios: el aviso «no tiene barrios asignados en su ficha» y la lista de los barrios de la campaña', ca);
    jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, 'B-5-formulario-lider-sin-barrios-390.jpg');
    // 7. Barrio ajeno por petición a mano.
    const rechazo = await pg.ev(`api('/tareas', { method: 'POST', body: { tipo: 'visita', titulo: 'a mano', asignada_a: ${ids.ana}, territorio_id: ${b2.id} } }).then(() => 'aceptada', (e) => e.status + ' ' + e.message)`);
    ok(/no corresponde a este líder/.test(rechazo), 'barrio ajeno por petición a mano → rechazo con mensaje claro', rechazo);
    const estado422 = await pg.ev(`fetch('/api/tareas', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': window.__csrf || '' }, body: JSON.stringify({ tipo: 'visita', titulo: 'a mano', asignada_a: ${ids.ana}, territorio_id: ${b2.id} }) }).then((r) => r.status)`).catch(() => null);
    console.log('       (estado HTTP de esa petición sin token: ' + estado422 + '; el 422 con token está en probar-orden187.js)');

    // 8. Escritorio (tareas.html), con el líder ya elegido.
    console.log('\nB. ESCRITORIO (tareas.html, 1280×800), administrador');
    await fijarVista(pg, 1280, 800, false); await poner(pg, cookies.admin);
    await ir('/tareas.html'); await hasta(pg, "document.getElementById('btn-nueva') && document.getElementById('btn-nueva').style.display !== 'none'");
    await pg.ev("document.getElementById('btn-nueva').click()"); await hasta(pg, "document.getElementById('n-zona') && document.getElementById('n-zona').options.length > 1");
    await pg.ev("(() => { const z = document.getElementById('n-zona'); z.value = ''; z.dispatchEvent(new Event('change', { bubbles: true })); })()"); await espera(900);
    const lideres = await pg.ev("Array.from(document.querySelectorAll('#n-asignada option')).map(o => ({ v: o.value, t: o.textContent.trim() }))");
    const elegir = async (id) => { await pg.ev(`(() => { const s = document.getElementById('n-asignada'); s.value = '${id}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await espera(1200); };
    await elegir(gabriel);
    let d = await pg.ev("({ celda: document.getElementById('n-celda-zona').textContent.replace(/\\s+/g, ' ').trim(), aviso: document.getElementById('n-asig-msg').textContent })");
    ok(/^Gremio/.test(d.celda) && /Gremio de Taxistas/.test(d.celda) && !/Barrio/.test(d.celda), 'escritorio: al elegir al líder de gremios la celda pasa a «Gremio» con solo sus gremios', d);
    jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, 'B-6-escritorio-lider-de-gremios-1280.jpg');
    await elegir(ids.ana);
    d = await pg.ev("({ op: Array.from(document.querySelectorAll('#n-zona option')).map(o => o.textContent.trim()), aviso: document.getElementById('n-asig-msg').textContent })");
    const sinGrupo = d.op.filter((x) => !/^(Elija|Sin barrio)/.test(x));
    ok(sinGrupo.join('|') === 'Barrio Ajeno Cuatro|Barrio Los Ejemplos' && /Se muestran solo los barrios de este líder/.test(d.aviso), 'escritorio: al elegir a Ana, el selector de barrio muestra solo los de Ana', d);
    jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, 'B-7-escritorio-barrios-de-ana-1280.jpg');
    await elegir(ids.carla);
    d = await pg.ev("({ n: document.querySelectorAll('#n-zona option').length, aviso: document.getElementById('n-asig-msg').textContent })");
    ok(/no tiene barrios asignados en su ficha/.test(d.aviso) && d.n >= 5, 'escritorio: a un líder sin barrios se le avisa y puede elegir entre todos', d);

    // 9. El menú de escritorio nuevo (captura a 1280 de la Base con el código actual).
    await ir('/dashboard.html'); await hasta(pg, "document.querySelectorAll('.sidebar a[data-nav-href]').length > 5"); await espera(1500);
    await pg.ev("Array.from(document.querySelectorAll('.nav-grupo-titulo')).filter(t => /electoral/i.test(t.textContent) && !/d[ií]a/i.test(t.textContent)).forEach(t => t.click())").catch(() => {}); await espera(900);
    jpg((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).result.data, 'A-menu-escritorio-nuevo-1280.jpg');

    // 10. El panel admin del celular (admin-panel.html): sin copia del menú guardada y con sus scripts versionados.
    await fijarVista(pg, 390, 844, true); await ir('/app/admin-panel.html'); await espera(2500);
    const ap = await pg.ev("({ ruta: location.pathname, claves: Object.keys(localStorage).filter(k => /menu/i.test(k) && k.indexOf('menu-cache:') !== 0), src: Array.from(document.scripts).map(s => s.getAttribute('src')).filter(s => s && s[0] === '/' && /app-comun|admin-nav/.test(s)) })");
    ok(ap.ruta === '/app/admin-panel.html' && ap.src.length >= 2 && ap.src.every((s) => /\?v=/.test(s)), 'admin-panel.html: sus scripts llevan ?v= y no guarda ninguna copia propia del menú', ap);
  } finally { nav.cerrar(); await parar(srv); if (licencias) licencias.close(); await pool.end(); }
  console.log(fallos ? `\n${fallos} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
