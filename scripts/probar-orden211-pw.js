#!/usr/bin/env node
// scripts/probar-orden211-pw.js — ORDEN 211, el candidato en el celular, con Playwright: WebKit (Safari de iPhone, 390×844) y Chromium (Android, 390×844) contra el app.js real.
//   · «+ Coordinador» y «+ Líder» en Mi equipo → Coordinadores y líderes, lado a lado, con el tipo ya escogido.
//   · el formulario «Agregar a la estructura» sale POR PASOS (tarjetas por sección) y su paso 5 trae «Autorización de la persona»; firmar deja el registro igual que en un votante.
//   · «Enviar autorización por WhatsApp» crea el enlace; el candidato NO puede editar ni borrar ni pedir la constancia.
//   · un teléfono SIN ?app=1 y sin la app instalada también ve los pasos (antes: todo seguido, a lo largo).
//   · un solo «Salir», aunque se vuelva a montar.
// REQUIERE Playwright (no es dependencia del repositorio): NODE_PATH=<carpeta con node_modules/playwright> y PLAYWRIGHT_BROWSERS_PATH. En un servidor sin las librerías de WebKit del sistema, ver ESTADO.md (orden 211).
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada211 [PUERTO_PRUEBA=36700] [CHROMIUM=/snap/bin/chromium] node scripts/probar-orden211-pw.js   (base recién inicializada)
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const pw = require('playwright');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 36700;
const BASE = `http://127.0.0.1:${PUERTO}`;
const RAIZ = path.join(__dirname, '..');
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 600) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const CLAVE = 'clave-cand-ej';

async function sembrar() {
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  await q('INSERT IGNORE INTO configuracion_campana (id) VALUES (1)');
  await q("UPDATE configuracion_campana SET nombre_candidato = 'Juan Pérez', marca_titulo = 'Campaña de ejemplo', departamento = 'Departamento de ejemplo', ciudad = 'Ciudad de ejemplo' WHERE id = 1");
  await q(`INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, telefono, password_hash, rol_id, activo, clave_celular_pregunta_hecha)
    VALUES ('Juan Pérez', '1099000001', 'candidato.prueba', 'candidato.prueba@ejemplo.co', '3001230000', ?, ?, 1, 1)`, [bcrypt.hashSync(CLAVE, 4), await rol('candidato')]);
  await q(`INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, telefono, password_hash, rol_id, activo, clave_celular_pregunta_hecha)
    VALUES ('Admin Ejemplo', '1000000001', 'admin.ej', 'admin.ej@ejemplo.co', '3001230001', ?, ?, 1, 1)`, [bcrypt.hashSync('clave-adm-ej', 4), await rol('admin')]);
  const [m] = await pool.query("INSERT INTO territorios (tipo, nombre) VALUES ('municipio', 'Ciudad de ejemplo')");
  const [c] = await pool.query("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('comuna', 'Comuna 1 Ejemplo', ?)", [m.insertId]);
  await pool.query("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('barrio', 'Barrio Los Ejemplos', ?)", [c.insertId]);
  await require('./fixtures/encender-complementos')(pool, ['solicitudes', 'tareas']);
}

async function entrar(ctx, correo, clave) {
  const t = (await (await ctx.request.get(BASE + '/api/csrf-token')).json()).csrfToken;
  const r = await ctx.request.post(BASE + '/api/auth/login', { headers: { 'X-CSRF-Token': t }, data: { email: correo, password: clave } });
  return r.status();
}
/** Visible de verdad (un `position: fixed` no tiene offsetParent, así que se mide el rectángulo y el estilo). */
const VISIBLES_SALIR = () => [...document.querySelectorAll('.btn-salir')].filter((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden'; }).length;
const ESTADO_PASOS = () => ({
  modoApp: document.documentElement.classList.contains('modo-app'),
  pasos: document.querySelectorAll('.wz-paso').length,
  visibles: [...document.querySelectorAll('.wz-paso')].filter((s) => s.getBoundingClientRect().height > 0).map((s) => s.dataset.paso),
  numero: (document.getElementById('wz-num') || {}).textContent || ''
});

/** Un toque sobre el elemento. En WebKit de Playwright, `click()` sobre el botón de la barra de pasos se queda esperando sin motivo; el toque por el DOM es el mismo `click` que recibe la página. */
/** La primera vez que se abre la app en un navegador nuevo, el service worker se instala y la página puede recargarse sola: se espera a que lleve 3 s quieta antes de escribir en ella. */
async function asentar(p) {
  let ultima = Date.now(); const alNavegar = () => { ultima = Date.now(); };
  p.on('framenavigated', alNavegar);
  for (let i = 0; i < 60 && Date.now() - ultima < 3000; i++) await espera(250);
  p.off('framenavigated', alNavegar);
  await p.waitForSelector('#wz-num', { state: 'attached' });
}
/** «Siguiente →» hasta estar en el paso `n` (la cédula se verifica en el servidor mientras se escribe: el primer toque puede llegar antes de esa respuesta). */
async function avanzar(p, n) {
  for (let i = 0; i < 12; i++) {
    await tocar(p, '.wz-sig'); await p.waitForTimeout(500);
    if (new RegExp('Paso ' + n + ' de').test(await p.textContent('#wz-num'))) return;
  }
  throw new Error('no se pudo llegar al paso ' + n);
}
/** Pasa de paso sin llenar nada, solo para llegar a mirar el paso `n` (el servidor no se toca). */
async function avanzarSinValidar(p, n) { await p.evaluate((k) => { document.querySelectorAll('.wz-paso').forEach((x) => { x.hidden = x.dataset.paso !== String(k); }); }, n); }
const tocar = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);

async function firmar(p) {
  const c = await p.locator('#lienzo-firma').boundingBox();
  await p.mouse.move(c.x + 20, c.y + 30); await p.mouse.down(); await p.mouse.move(c.x + 90, c.y + 70, { steps: 6 }); await p.mouse.move(c.x + 160, c.y + 25, { steps: 6 }); await p.mouse.up();
}
/** Recorre los pasos 1→5 de «Agregar a la estructura» dejando lo mínimo escrito. */
async function llenarHastaElPaso5(p, cedula, nombre) {
  await avanzar(p, 2);
  await p.fill('#input-numero-persona', cedula); await p.waitForTimeout(900);
  await avanzar(p, 3);
  await p.fill('#form-estructura input[name="nombre"]', nombre);
  await p.fill('#form-estructura input[name="telefono"]', '3001234567');
  await avanzar(p, 4);
  const op = await p.$$eval('#select-area-persona option', (o) => o.map((x) => ({ v: x.value, t: x.textContent })).filter((x) => x.v));
  await p.selectOption('#select-area-persona', op[op.length - 1].v); await p.waitForTimeout(600);
  const barrio = await p.$$eval('#select-area-persona ~ * select, #bloque-territorio-geografico-persona select', (ss) => ss.filter((s) => s.offsetParent).map((s) => s.id));
  for (const id of barrio) { const v = await p.$$eval('#' + id + ' option', (o) => o.map((x) => x.value).filter(Boolean).pop()); if (v) { await p.selectOption('#' + id, v).catch(() => {}); await p.waitForTimeout(400); } }
  await avanzar(p, 5);
}

async function recorrido(nombreMotor, tipo, ua, base) {   // `base`: cada navegador usa cédulas distintas (la base es la misma)
  const CED_COORD = String(1055111000 + base * 10 + 1), CED_LIDER = String(1055111000 + base * 10 + 2);
  console.log(`\n== ${nombreMotor} 390×844`);
  const b = await tipo.launch(nombreMotor === 'WebKit' ? {} : { executablePath: process.env.CHROMIUM || '/snap/bin/chromium', args: ['--no-sandbox'] });
  try {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, /* WebKit de Playwright (build WPE sin cabeza) NO manda la cookie de sesión cuando el service worker pide una NAVEGACIÓN en 127.0.0.1 y el servidor le abre otra sesión: se cierra la del candidato. Con Chromium no pasa y es el SW de siempre, así que se mide sin SW en WebKit. */ ...(nombreMotor === 'WebKit' ? { serviceWorkers: 'block' } : {}), ...(ua ? { userAgent: ua } : {}) });
    const p = await ctx.newPage(); const errores = []; p.on('pageerror', (e) => errores.push(e.message));
    ok(await entrar(ctx, 'candidato.prueba@ejemplo.co', CLAVE) === 200, 'el candidato entra');

    /* ---- Mi equipo: botones y un solo «Salir» ---- */
    await p.goto(BASE + '/app/candidato-equipo.html'); await p.waitForSelector('#mas-coordinador'); await p.waitForTimeout(2500);
    const cajas = await p.evaluate(() => { const r = (id) => { const e = document.getElementById(id); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, fondo: getComputedStyle(e).backgroundColor, t: e.textContent.trim() }; };
      const chips = document.getElementById('chips').getBoundingClientRect(); return { c: r('mas-coordinador'), l: r('mas-lider'), chipsAbajo: chips.bottom }; });
    ok(cajas.c.t === '+ Coordinador' && cajas.l.t === '+ Líder', 'botones «+ Coordinador» y «+ Líder»', [cajas.c.t, cajas.l.t]);
    ok(Math.abs(cajas.c.y - cajas.l.y) < 1 && cajas.l.x > cajas.c.x + cajas.c.w - 1, 'van lado a lado', cajas);
    ok(cajas.c.y >= cajas.chipsAbajo - 1, 'debajo de la fila de filtros', cajas);
    ok(cajas.c.h >= 48 && cajas.l.h >= 48, 'alto de dedo (≥ 48 px)', [cajas.c.h, cajas.l.h]);
    ok(cajas.c.fondo === 'rgb(11, 94, 215)', 'color #0B5ED7', cajas.c.fondo);
    ok(await p.evaluate(VISIBLES_SALIR) === 1, 'un solo «Salir» en Mi equipo');
    await p.evaluate(() => { cMontarSalir(); cMontarSalir(); });
    ok(await p.evaluate(VISIBLES_SALIR) === 1, 'un solo «Salir» aunque se vuelva a montar');
    await p.screenshot({ path: path.join(RAIZ, 'capturas-211', `equipo-${nombreMotor.toLowerCase()}.png`) });

    /* ---- «+ Coordinador»: por pasos, tipo escogido, paso 5 con la autorización ---- */
    await p.click('#mas-coordinador'); await asentar(p);
    let st = await p.evaluate(ESTADO_PASOS);
    ok(st.modoApp && st.pasos === 5 && st.visibles.length === 1 && st.visibles[0] === '1' && /Paso 1 de 5/.test(st.numero), 'formulario por pasos (una tarjeta a la vez)', st);
    ok(await p.inputValue('#select-cargo-persona') === 'coordinador' && await p.isChecked('input[name="cargo_visual"][value="coordinador"]'), '«Coordinador» ya viene escogido');
    ok(await p.evaluate(VISIBLES_SALIR) === 1, 'un solo «Salir» con el formulario abierto');
    await p.screenshot({ path: path.join(RAIZ, 'capturas-211', `paso1-${nombreMotor.toLowerCase()}.png`) });
    await llenarHastaElPaso5(p, CED_COORD, 'Carlos Coordinador Prueba');
    st = await p.evaluate(ESTADO_PASOS);
    ok(st.visibles.length === 1 && st.visibles[0] === '5' && /Paso 5 de 5/.test(st.numero), 'paso 5 de 5', st);
    const aut = await p.evaluate(() => ({ titulo: (document.querySelector('.ap-titulo') || {}).textContent, botones: [...document.querySelectorAll('.ap-btn')].map((b) => b.textContent.trim()), guia: (document.querySelector('.ap-guia') || {}).textContent,
      vis: !!document.querySelector('.ap') && document.querySelector('.ap').getBoundingClientRect().height > 0, reporta: !!document.getElementById('select-supervisor') && document.getElementById('select-supervisor').getBoundingClientRect().height > 0 }));
    ok(aut.vis && aut.titulo === 'Autorización de la persona', 'el paso 5 trae «Autorización de la persona»', aut);
    ok(aut.botones.join('|') === 'Firmar aquí ahora|Enviar autorización por WhatsApp|Leer la política de tratamiento de datos' && aut.guia === 'Toque una opción para continuar', 'los tres botones y «Toque una opción para continuar»', aut);
    ok(aut.reporta, 'sigue «Reporta a» arriba de la autorización');
    await p.screenshot({ path: path.join(RAIZ, 'capturas-211', `paso5-${nombreMotor.toLowerCase()}.png`) });
    await p.click('#aut-modo-aqui'); await p.waitForTimeout(500);
    await p.check('#f-consentimiento'); await p.check('#f-consentimiento-whatsapp');
    await firmar(p);
    await p.screenshot({ path: path.join(RAIZ, 'capturas-211', `firma-${nombreMotor.toLowerCase()}.png`) });
    await p.click('#btn-guardar-estructura'); await p.waitForSelector('.wz-exito.visible', { timeout: 15000 });
    const texto = await p.textContent('#wz-exito-texto');
    ok(/Registro creado/.test(texto) && /Autorización firmada y guardada/.test(texto), 'guarda y dice «Autorización firmada y guardada ✓»', texto);
    const fila = (await q("SELECT e.id, e.cargo, u.nombre FROM estructura e JOIN usuarios u ON u.id = e.usuario_id WHERE u.numero_identificacion = ?", [CED_COORD]))[0];
    ok(fila && fila.cargo === 'coordinador', 'quedó creado como coordinador', fila);
    const reg = fila ? (await q("SELECT * FROM autorizaciones_datos WHERE persona_tipo = 'estructura' AND persona_id = ? AND estado = 'firmada'", [fila.id]))[0] : null;
    ok(reg && reg.firmada_en && reg.firma_png && reg.politica_version && reg.politica_version_ok !== 0 && reg.autoriza_whatsapp === 1, 'registro de autorización: fecha, firma, versión del texto y canales', reg && { f: reg.firmada_en, v: reg.politica_version, ok: reg.politica_version_ok, wa: reg.autoriza_whatsapp });
    ok(reg && reg.enviado_por && /Juan/.test(reg.enviado_por_nombre || ''), 'queda quién lo registró (el candidato)', reg && [reg.enviado_por, reg.enviado_por_nombre]);
    ok(reg && /iPhone|Android|Mozilla/.test(reg.firma_agente || ''), 'queda el método/navegador de la firma', reg && reg.firma_agente);
    ok((await p.textContent('.wz-lista')) === 'Volver al equipo', 'el botón de salida dice «Volver al equipo»');
    await p.click('.wz-lista'); await p.waitForURL('**/app/candidato-equipo.html'); await p.waitForTimeout(2500);
    const lista = await p.textContent('#lista');
    ok(/Carlos Coordinador Prueba/.test(lista), 'al volver, la lista se refresca y trae al coordinador nuevo');

    /* ---- «+ Líder» con envío por WhatsApp ---- */
    await p.click('#mas-lider'); await asentar(p);
    ok(await p.inputValue('#select-cargo-persona') === 'lider', '«Líder» ya viene escogido');
    await llenarHastaElPaso5(p, CED_LIDER, 'Laura Lider Prueba');
    await p.click('#aut-modo-wa'); await p.waitForTimeout(500);
    ok(await p.evaluate(() => { const e = document.getElementById('aut-bloque-wa'); return !e.hidden && e.getBoundingClientRect().height > 0; }), 'el panel de WhatsApp se abre');
    await p.click('#btn-guardar-estructura'); await p.waitForSelector('.wz-exito.visible', { timeout: 15000 });
    ok(/Registro creado/.test(await p.textContent('#wz-exito-texto')), 'guarda sin autorización (la regla de siempre: no es obligatoria)');
    const lid = (await q("SELECT e.id FROM estructura e JOIN usuarios u ON u.id = e.usuario_id WHERE u.numero_identificacion = ?", [CED_LIDER]))[0];
    // Lo que hace el botón «Abrir WhatsApp y enviar» en el servidor, con la sesión del candidato:
    const t = (await (await ctx.request.get(BASE + '/api/csrf-token')).json()).csrfToken;
    const enl = await ctx.request.post(`${BASE}/api/territorial/estructura/${lid.id}/autorizacion/enlace`, { headers: { 'X-CSRF-Token': t }, data: {} });
    ok(enl.status() === 200 && (await enl.json()).enlace, 'el candidato puede crear el enlace de WhatsApp de su persona', enl.status());
    const est = await ctx.request.get(`${BASE}/api/territorial/estructura/${lid.id}/autorizacion`);
    ok(est.status() === 200 && (await est.json()).estado === 'pendiente', 'y ver que queda pendiente de firma');

    /* ---- lo que el candidato NO puede (sigue solo «agregar») ---- */
    const prohibidos = [
      ['PUT', `/api/territorial/estructura/${lid.id}`], ['DELETE', `/api/territorial/estructura/${lid.id}`],
      ['GET', `/api/territorial/estructura/${lid.id}/autorizacion/constancia`]];
    for (const [m, ruta] of prohibidos) {
      const r = await ctx.request.fetch(BASE + ruta, { method: m, headers: { 'X-CSRF-Token': t }, data: m === 'GET' ? undefined : {} });
      ok([401, 403].includes(r.status()), `${m} ${ruta.replace(/\d+/g, 'N')} sigue cerrado para el candidato`, r.status());
    }

    /* ---- el flujo normal (menú «Más») y el teléfono SIN ?app=1 ---- */
    await p.goto(BASE + '/app/candidato-mas.html'); await p.waitForTimeout(2500);
    await p.click('a[href*="territorial.html"]'); await p.waitForSelector('#wz-num'); await p.waitForTimeout(1500);
    st = await p.evaluate(ESTADO_PASOS);
    ok(st.pasos === 5 && st.visibles.length === 1, 'flujo normal («Más → Registrar en la estructura»): por pasos', st);
    ok(errores.length === 0, 'sin errores de JavaScript', errores.slice(0, 3));
    await ctx.close();

    /* ---- el ADMINISTRADOR en el celular: también ve la autorización, y un teléfono SIN ?app=1 ni app instalada también ve los pasos ---- */
    const c2 = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...(nombreMotor === 'WebKit' ? { serviceWorkers: 'block' } : {}), ...(ua ? { userAgent: ua } : {}) });
    const a = await c2.newPage();
    ok(await entrar(c2, 'admin.ej@ejemplo.co', 'clave-adm-ej') === 200, 'el administrador entra');
    await a.goto(BASE + '/territorial.html'); await a.waitForSelector('#wz-num', { state: 'attached', timeout: 20000 }); await a.waitForTimeout(2500);
    st = await a.evaluate(ESTADO_PASOS);
    ok(st.modoApp && st.pasos === 5, 'teléfono sin ?app=1 y sin la app instalada: también por pasos (antes: todo seguido)', st);
    await a.evaluate(() => document.getElementById('btn-nuevo').click()); await a.waitForTimeout(800);
    for (let n = 2; n <= 5; n++) await avanzarSinValidar(a, n);
    ok(await a.evaluate(() => { const e = document.querySelector('.ap'); return !!e && e.getBoundingClientRect().height > 0 && document.querySelectorAll('.ap-btn').length === 3; }), 'el administrador ve «Autorización de la persona» en el paso 5');
    /* «Registro de votantes» (otro formulario por pasos de /app): una tarjeta a la vez, y la autorización en el último paso. */
    await a.goto(BASE + '/app/registro-votante.html'); await a.waitForSelector('.pf-paso', { state: 'attached', timeout: 20000 }); await a.waitForTimeout(2500);
    ok(await a.evaluate(() => { const v = [...document.querySelectorAll('.pf-paso')]; return v.length === 5 && v.filter((x) => x.getBoundingClientRect().height > 0).length === 1; }), 'Registro de votantes: cinco pasos, una tarjeta a la vez');
    await c2.close();
  } finally { await b.close(); }
}

(async () => {
  require('fs').mkdirSync(path.join(RAIZ, 'capturas-211'), { recursive: true });
  await sembrar();
  const lic = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 2, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'ignore'],
    env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', COMPLEMENTOS_CACHE_MS: '0', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 2}` } });
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(BASE + '/login.html'); break; } catch (e) { await espera(500); } }
    await recorrido('WebKit', pw.webkit, IPHONE, 0);
    await recorrido('Chromium', pw.chromium, null, 1);
  } finally { srv.kill(); lic.close(); await pool.end(); }
  console.log(fallos ? `\n${fallos} FALLA(S)` : '\nTodo en orden.');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
