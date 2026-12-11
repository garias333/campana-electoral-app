#!/usr/bin/env node
// scripts/probar-orden204-cdp.js — ORDEN 204, Chromium contra el app.js real: (A) zoom en las pantallas fuera de /app/ (390×844), (B) «Tipo (opcional)» según el
// perfil (1366×768 y 390×844), (C) ventana «Tipos de perfil», Excel y service worker.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada204 node scripts/probar-orden204-cdp.js   (base recién inicializada con init-db)
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN, CLAVE_CORREO } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 34920;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden204'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 900) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];

(async () => {
  console.log('[Archivos y service worker]');
  const raiz = path.join(__dirname, '..', 'public');
  const FUERA = ['territorial', 'tareas', 'solicitudes', 'ayuda', 'dia-d', 'puerta-listas', 'contenido', 'configuracion'];
  const sin = FUERA.filter((f) => { const t = fs.readFileSync(path.join(raiz, f + '.html'), 'utf8'); return !(t.includes('/app/js/transiciones.js') && t.includes('id="tr-fin"') && t.includes('/app/transiciones-fuera.css')); });
  ok(!sin.length, 'las 8 pantallas de fuera de /app/ cargan el módulo y los estilos', sin);
  const swCon = (ua) => { const vm = require('vm'); const ctx = { self: { navigator: { userAgent: ua }, addEventListener() {}, location: { origin: 'x' } }, URL }; vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(raiz, 'service-worker.js'), 'utf8') + ';this.f = esPantallaApp; this.v = CACHE_NAME;', ctx); return ctx; };
  const tel = swCon('Mozilla/5.0 (Linux; Android 14) Mobile'); const pc = swCon('Mozilla/5.0 (Windows NT 10.0)');
  ok(tel.v === 'estrategia-v287', 'service worker v285', tel.v);
  ok(FUERA.every((f) => tel.f('/' + f + '.html')) && !FUERA.some((f) => pc.f('/' + f + '.html')) && pc.f('/app/inicio.html'), 'en el teléfono salen de la copia; en el computador siguen red primero');

  const { ids } = await sembrar(pool);
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  const persona = async (nombre, r, cedula, email) => (await q('INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, es_candidato) VALUES (?,?,?,?,?,?,1,?)',
    [nombre, cedula, cedula, email, bcrypt.hashSync(CLAVE_CORREO, 4), await rol(r), r === 'candidato' ? 1 : 0])).insertId;
  ids.testigo = await persona('Teo Testigo Ejemplo', 'testigo', '1066000001', null);
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, 'testigo', ?, 1)", [ids.testigo, ids.coord1]);
  ids.candidato = await persona('Juana Candidata Ejemplo', 'candidato', '1066000002', 'cand@ejemplo.co');
  for (const k of ['coord1', 'ana', 'sara', 'testigo']) await sincronizarClaveCelular(pool, ids[k]);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1');
  await q('UPDATE complementos_campana SET activo = 1');

  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 2, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', COMPLEMENTOS_CACHE_MS: '0', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 2}` }, stdio: 'ignore' });
  const BASE = `http://127.0.0.1:${PUERTO}`;
  let nav;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(BASE + '/login.html'); break; } catch (e) { await espera(500); } }
    nav = await lanzar();
    const p = await nav.pagina('about:blank');
    await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await p.cmd('Animation.enable');
    // En cada documento: se anotan los errores de consola, las animaciones de la transición, el fondo y la barra en el primer cuadro.
    await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `
      (function () {
        var anota = function (k, v) { try { var a = JSON.parse(sessionStorage.getItem(k) || '[]'); a.push(v); sessionStorage.setItem(k, JSON.stringify(a)); } catch (e) {} };
        var ce = console.error; console.error = function () { anota('p_err', location.pathname + ' ' + Array.from(arguments).map(String).join(' ')); return ce.apply(console, arguments); };
        addEventListener('error', function (e) { anota('p_err', location.pathname + ' ' + e.message); });
        addEventListener('unhandledrejection', function (e) { anota('p_err', location.pathname + ' rechazo ' + (e.reason && e.reason.message || e.reason)); });
        addEventListener('pagereveal', function (e) {
          var b = document.getElementById('app-barra'), o = document.getElementById('app-oculta-hasta-sesion');
          window.__primero = { fondo: getComputedStyle(document.documentElement).backgroundColor, barraTop: b ? Math.round(b.getBoundingClientRect().top) : null,
            barraAlto: b ? Math.round(b.getBoundingClientRect().height) : null, titulo: b ? (b.querySelector('h1') || {}).textContent : null, oculta: !!o, vt: !!e.viewTransition, anim: [] };
          if (e.viewTransition) e.viewTransition.ready.then(function () {
            window.__primero.anim = document.getAnimations().filter(function (a) { return a.effect && a.effect.pseudoElement; }).map(function (a) {
              return { n: a.animationName, de: a.effect.pseudoElement, ms: a.effect.getTiming().duration }; });
            window.__primero.origen = getComputedStyle(document.documentElement, '::view-transition-' + (document.documentElement.dataset.tr === 'volver' ? 'old' : 'new') + '(root)').transformOrigin;
            window.__primero.tr = document.documentElement.dataset.tr;
          }, function (err) { window.__primero.fallo = String(err); });
        });
      })();` });
    const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await p.ev(expr); if (v) return v; } catch (_) { /* cargando */ } await espera(100); } return null; };
    const foto = async (f) => { const r = await p.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); fs.writeFileSync(path.join(SALIDA, f), Buffer.from(r.result.data, 'base64')); };
    const ir = async (ruta, listo) => { await p.cmd('Page.navigate', { url: BASE + ruta }); await espera(400); const v = await hasta(listo || "document.readyState === 'complete'"); await espera(900); return v; };
    const POST = (ruta, cuerpo) => p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('${ruta}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo))} })).then(async r => { await r.text(); return r.status; })`);
    const QUIEN = {
      coordinador: ['login-coordinador', { cedula: '1023456789', clave: '456789' }],
      lider: ['login-celular', { cedula: '1055000001', clave: '000001' }],
      sublider: ['login-celular', { cedula: '1055000006', clave: '000006' }],
      testigo: ['login-celular', { cedula: '1066000001', clave: '000001' }],
      admin: ['login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }],
      candidato: ['login', { email: 'cand@ejemplo.co', password: CLAVE_CORREO }],
    };
    const entrar = async (quien) => {
      await p.cmd('Network.clearBrowserCookies');
      await ir('/login.html'); await p.ev('localStorage.clear(); sessionStorage.clear()');
      const st = await POST('/api/auth/' + QUIEN[quien][0], QUIEN[quien][1]);
      if (st !== 200) throw new Error('ingreso ' + quien + ' ' + st);
    };
    const MENU = "location.pathname === '/app/inicio.html' && !!document.querySelector('#menu-app a[href=\"/app/mis-lideres.html\"]') && !document.querySelector('#menu-app[data-tr-copia]')";
    const centro = (sel) => p.ev(`(() => { const e = document.querySelector('${sel}'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    const tocar = (sel) => p.ev(`document.querySelector('${sel}').click()`);
    const llego = async (ruta) => { await hasta(`location.pathname === '${ruta}' && !!window.__primero && (!window.__primero.vt || window.__primero.anim.length > 0)`); return p.ev('window.__primero'); };
    const capturar = async (nombre, accion) => {     // la transición a 1/20 de velocidad: 260 ms → 5,2 s
      await p.cmd('Animation.setPlaybackRate', { playbackRate: 0.05 });
      await accion(); await espera(500); await foto(`${nombre}-1-inicio.jpg`);
      await espera(1500); await foto(`${nombre}-2-mitad.jpg`);
      await p.cmd('Animation.setPlaybackRate', { playbackRate: 1 }); await espera(1200); await foto(`${nombre}-3-final.jpg`);
    };
    const hay = (r, nombre, pseudo) => (r.anim || []).some((a) => a.n === nombre && a.de === pseudo);

    console.log('\n[A · Zoom en las pantallas de fuera de /app/ · 390×844]');
    const barrio = (await q("SELECT id FROM territorios WHERE nombre = 'Barrio Los Ejemplos'"))[0].id;
    const zoom = async (quien, origen, sel, ruta, nombre) => {
      await ir(origen, `!!document.querySelector('${sel}') && !document.querySelector('#menu-app[data-tr-copia]')`);
      const c = await centro(sel); await espera(200);
      await p.ev('window.__primero = null');   // si el origen vuelve de la memoria del navegador, que no quede el dato viejo
      await capturar(`A-${nombre}-entrar`, () => tocar(sel));
      const r = await llego(ruta);
      ok(!!r && r.tr === 'entrar' && hay(r, 'tr-crecer', '::view-transition-new(root)') && r.origen === `${c.x}px ${c.y}px`, `${nombre}: crece desde el botón`, r);
      ok(!!r && r.fondo === 'rgb(244, 246, 251)' && !(r.anim || []).some((a) => /app-barra/.test(a.de)), `${nombre}: sin destello blanco y sin animar la barra`, r);
      await espera(1500);
      const barra = await p.ev("(() => { const b = [...document.querySelectorAll('.menu-movil-barra, #barra-volver-app')].filter(x => x.offsetHeight); return b.map(x => ({ t: Math.round(x.getBoundingClientRect().top), n: getComputedStyle(x).viewTransitionName })); })()");
      if (nombre !== 'agregar-lider') ok(barra.length === 1 && barra[0].t === 0 && barra[0].n === 'app-barra', `${nombre}: una sola barra arriba, fuera del zoom`, barra);
      await p.ev('window.__primero = null; history.back()');
      const v = await llego(origen);
      ok(!!v && v.tr === 'volver' && v.origen === `${c.x}px ${c.y}px`, `${nombre}: atrás encoge hacia el botón`, v);
    };
    await entrar('coordinador'); await ir('/app/inicio.html', MENU);
    await zoom('coordinador', '/app/inicio.html', '#menu-app a[href^="/territorial.html"]', '/territorial.html', 'agregar-lider');
    await zoom('coordinador', '/app/inicio.html', '#menu-app a[href="/ayuda.html"]', '/ayuda.html', 'ayuda');
    await ir('/app/inicio.html', MENU);
    await tocar('#menu-app a[href^="/territorial.html"]'); await llego('/territorial.html');
    await hasta("!!document.querySelector('#overlay-form.abierto') && !!document.getElementById('categoria-fija-coord')"); await espera(1200);
    const celular = await p.ev("({ campo: getComputedStyle(document.getElementById('campo-tipo-cargo-persona')).display, n: document.querySelectorAll('#select-tipo-cargo-persona option:not([hidden])').length, boton: getComputedStyle(document.getElementById('btn-tipos-perfil')).display })");
    ok(celular.campo !== 'none' && celular.n === 13 && celular.boton === 'none', 'B · celular «Agregar líder»: 12 tipos y «Sin especificar»; sin botón de administrar', celular);
    await foto('B-celular-agregar-lider.jpg');
    await entrar('admin'); await ir('/app/inicio.html', "!!document.querySelector('#menu-app a[href=\"/tareas.html\"]')");
    for (const [sel, ruta, nombre] of [['/tareas.html', '/tareas.html', 'tareas'], ['/solicitudes.html', '/solicitudes.html', 'solicitudes'], ['/puerta-listas.html', '/puerta-listas.html', 'puerta'],
      ['/contenido.html?clave=politica_privacidad', '/contenido.html', 'contenido'], ['/dia-d.html#transporte', '/dia-d.html', 'transporte'], ['/ayuda.html', '/ayuda.html', 'ayuda-admin']]) {
      if (await p.ev(`!!document.querySelector('#menu-app a[href="${sel}"]')`)) await zoom('admin', '/app/inicio.html', `#menu-app a[href="${sel}"]`, ruta, nombre);
      else ok(false, `${nombre}: no está en el menú del administrador`);
    }
    await p.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await ir('/app/inicio.html', "!!document.querySelector('#menu-app a[href=\"/tareas.html\"]')");
    await tocar('#menu-app a[href="/tareas.html"]'); await hasta("location.pathname === '/tareas.html' && !!window.__primero"); await espera(500);
    ok(!(await p.ev('window.__primero.vt')), 'reducir movimiento: cambio directo');
    await p.cmd('Emulation.setEmulatedMedia', { features: [] });

    console.log('\n[B · Tipo según el perfil · 1366×768]');
    await p.cmd('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await entrar('admin');
    const LISTO = "!!document.getElementById('btn-tipos-perfil') && !document.getElementById('btn-tipos-perfil').hidden && document.querySelectorAll('.ficha-p').length > 0";
    await ir('/territorial.html', LISTO);
    ok(!(await p.ev('window.__primero && window.__primero.vt')), 'en el computador no hay transición');
    const editar = async (id) => { await p.ev(`window.confirmarConPasswordPropia = async () => '${CLAVE_ADMIN}'; abrirEdicion(${id}); 1`); await espera(1500); };
    const opciones = () => p.ev("[...document.querySelectorAll('#select-tipo-cargo-persona option:not([hidden])')].slice(1).map(o => o.textContent)");
    const visible = () => p.ev("getComputedStyle(document.getElementById('campo-tipo-cargo-persona')).display !== 'none'");
    const categoria = (v) => p.ev(`document.querySelector('#chips-cargo-persona input[value="${v}"]').click()`);
    const TERR = ['Concejal', 'Edil', 'Aspirante a JAL', 'Presidente de JAL', 'Presidente de JAC', 'Miembro de JAL', 'Miembro de JAC'];
    const GREM = ['Presidente de gremio', 'Presidente de asociación', 'Organizaciones sociales', 'Organizaciones religiosas', 'Empresario – Comerciante'];
    await p.ev("document.getElementById('btn-nuevo').click()"); await espera(1500);
    for (const [cat, lista] of [['coordinador', TERR], ['coordinador_organizaciones', GREM], ['lider', TERR.concat(GREM)], ['usuario', TERR.concat(GREM)]]) {
      await categoria(cat); await espera(200);
      const o = await opciones();
      ok((await visible()) && JSON.stringify([...o].sort()) === JSON.stringify([...lista].sort()), `${cat}: exactamente su lista`, o);
    }
    await categoria('aspirante_concejo'); await espera(200);
    ok(!(await visible()) && (await p.ev("document.getElementById('select-tipo-cargo-persona').value")) === 'aspirante_concejo', 'aspirante al Concejo: sin campo y con su marca interna');
    await categoria('lider'); await espera(200);
    const elegir = (v) => p.ev(`(() => { const s = document.getElementById('select-tipo-cargo-persona'); s.value = '${v}'; s.dispatchEvent(new Event('change')); return s.value; })()`);
    await elegir('presidente_gremio'); await categoria('coordinador'); await espera(200);
    const limp = await p.ev("({ v: document.getElementById('select-tipo-cargo-persona').value, a: document.getElementById('aviso-tipo-cargo').textContent, h: document.getElementById('aviso-tipo-cargo').hidden })");
    ok(limp.v === '' && !limp.h && limp.a.includes('Presidente de gremio'), 'cambiar de perfil limpia el tipo y avisa', limp);
    await foto('B-escritorio-limpia.jpg');

    const PEDIR = (metodo, ruta, cuerpo) => p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('${ruta}', { method: '${metodo}', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo || {}))} })).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) }))`);
    const base = (n, cargo, tipo, extra) => Object.assign({ nombre: n, numero_identificacion: '10770' + String(n.length * 997 + n.charCodeAt(n.length - 1)).padStart(5, '0'), cargo, tipo_cargo: tipo, territorio_id: barrio, telefono: '3000000000', password: CLAVE_ADMIN }, extra || {});
    let r = await PEDIR('POST', '/api/territorial/estructura', base('Mala Uno A', 'coordinador', 'presidente_gremio'));
    ok(r.s === 400 && /no corresponde al perfil/.test(r.j.error), 'el servidor rechaza un tipo de otro perfil', r);
    r = await PEDIR('POST', '/api/territorial/estructura', base('Mala Dos BB', 'lider', 'inventado'));
    ok(r.s === 400, 'y uno que no existe', r);
    r = await PEDIR('POST', '/api/territorial/estructura', base('Vieja Persona C', 'lider', 'presidente_gremio'));
    ok(r.s === 200, 'líder con tipo permitido: se crea', r);
    const vieja = r.j.estructura_id;
    r = await PEDIR('POST', '/api/territorial/estructura', base('Aspirante Persona DD', 'lider', 'aspirante_concejo'));
    ok(r.s === 200, 'el aspirante al Concejo se crea como siempre', r);
    // El «registro viejo»: coordinador con un tipo de gremios (como si viniera de antes).
    await q("UPDATE estructura SET cargo = 'coordinador' WHERE id = ?", [vieja]);
    r = await PEDIR('PUT', '/api/territorial/estructura/' + vieja, base('Vieja Persona C', 'coordinador', 'presidente_gremio'));
    ok(r.s === 200, 'editar sin cambiar su tipo viejo: se acepta', r);
    r = await PEDIR('PUT', '/api/territorial/estructura/' + vieja, base('Vieja Persona C', 'coordinador', 'presidente_asociacion'));
    ok(r.s === 400, 'cambiarlo por otro que no corresponde: 400', r);
    await ir('/territorial.html', LISTO);
    await editar(vieja);
    const marcado = () => p.ev("({ v: document.getElementById('select-tipo-cargo-persona').value, t: (document.getElementById('select-tipo-cargo-persona').selectedOptions[0] || {}).textContent })");
    let m = await marcado();
    ok(m.v === 'presidente_gremio' && m.t === 'Presidente de gremio (no corresponde a este perfil)', 'al editar, el valor viejo sale seleccionado y marcado', m);
    await foto('B-escritorio-no-corresponde.jpg');
    await categoria('aspirante_concejo'); await categoria('coordinador'); await espera(300);
    m = await marcado();
    ok((await q('SELECT tipo_cargo FROM usuarios u JOIN estructura e ON e.usuario_id = u.id WHERE e.id = ?', [vieja]))[0].tipo_cargo === 'presidente_gremio', 'nada cambió en la base');
    await p.ev("document.getElementById('cerrar-modal').click()");

    console.log('\n[C · Tipos de perfil]');
    const orden = await p.ev("(() => { const a = document.getElementById('btn-eliminar-masivo'), b = document.getElementById('btn-tipos-perfil'); const todos = [...document.querySelectorAll('.acciones-cabecera button, .acciones-cabecera a')]; return todos.indexOf(b) - todos.indexOf(a); })()");
    ok(orden === 1, 'el botón va justo después de «Eliminar registros»', orden);
    await foto('C-1-barra.jpg');
    await p.ev("document.getElementById('btn-tipos-perfil').click()"); await hasta("document.querySelectorAll('.tp-fila').length === 12");
    ok(true, 'la ventana lista los 12 tipos');
    await foto('C-2-ventana.jpg');
    await p.ev("document.getElementById('btn-agregar-tipo').click()");
    const marcadas = await p.ev("[...document.querySelectorAll('#form-nuevo-tipo input:checked')].map(c => c.value)");
    ok(JSON.stringify(marcadas) === '["lider","usuario"]', 'Líder y Sublíder vienen marcados', marcadas);
    const guardarTipo = (nombre, perfiles) => p.ev(`(() => { document.getElementById('nombre-nuevo-tipo').value = ${JSON.stringify(nombre)}; const m = ${JSON.stringify(perfiles)}; document.querySelectorAll('#form-nuevo-tipo input[type=checkbox]').forEach(c => c.checked = m.includes(c.value)); document.querySelector('#form-nuevo-tipo button[type=submit]').click(); })()`);
    await guardarTipo('Empresario – Comerciante 2', []); await espera(900);
    const err = await p.ev("document.getElementById('error-tipos-perfil').textContent");
    ok(/al menos uno/.test(err) && (await q('SELECT COUNT(*) n FROM estructura_tipos'))[0].n === 12, 'sin perfil no deja guardar', err);
    await foto('C-3-sin-perfil.jpg');
    await guardarTipo('  EMPRESARIO - comerciante ', ['lider']); await espera(900);
    ok(/Ya existe/.test(await p.ev("document.getElementById('error-tipos-perfil').textContent")), 'nombre repetido (mayúsculas y guion): error');
    await guardarTipo('Presidente de asociacion', ['lider']); await espera(900);
    ok(/Ya existe/.test(await p.ev("document.getElementById('error-tipos-perfil').textContent")), 'nombre repetido (sin tilde): error');
    await guardarTipo('Empresario – Comerciante 2', ['lider']);
    await hasta("document.querySelectorAll('.tp-fila').length === 13");
    ok((await q('SELECT COUNT(*) n FROM estructura_tipos'))[0].n === 13, 'se agrega solo para Líder');
    await foto('C-4-agregado.jpg');
    await p.ev("document.getElementById('cerrar-modal-tipos-perfil').click(); document.getElementById('btn-nuevo').click()"); await espera(1500);
    await categoria('lider'); await espera(200);
    ok((await opciones()).includes('Empresario – Comerciante 2'), 'sale en Líder');
    await categoria('coordinador'); await espera(200);
    ok(!(await opciones()).includes('Empresario – Comerciante 2'), 'no sale en Coordinador de territorio');
    await p.ev("document.getElementById('cerrar-modal').click(); document.getElementById('btn-tipos-perfil').click()"); await hasta("document.querySelectorAll('.tp-fila').length === 13");
    ok(await p.ev("!document.querySelector('.tp-fila[data-clave=presidente_gremio] .tp-eliminar')"), 'un tipo en uso no ofrece «Eliminar»');
    const idGremio = (await q("SELECT id FROM estructura_tipos WHERE clave = 'presidente_gremio'"))[0].id;
    r = await PEDIR('DELETE', '/api/territorial/tipos-perfil/' + idGremio);
    ok(r.s === 409, 'y el servidor no lo borra', r);
    await p.ev("document.querySelector('.tp-fila[data-clave=presidente_gremio] .tp-ocultar').click()"); await hasta("!!document.querySelector('.tp-fila[data-clave=presidente_gremio].tp-oculto')");
    ok((await q("SELECT COUNT(*) n FROM usuarios WHERE tipo_cargo = 'presidente_gremio'"))[0].n === 1, 'ocultar no toca los registros');
    await p.ev("document.getElementById('cerrar-modal-tipos-perfil').click(); document.getElementById('btn-nuevo').click()"); await espera(1500);
    await categoria('lider'); await espera(200);
    ok(!(await opciones()).includes('Presidente de gremio'), 'el oculto sale de la lista');
    await p.ev("document.getElementById('cerrar-modal').click()");
    await q("UPDATE estructura SET cargo = 'lider' WHERE id = ?", [vieja]);
    await ir('/territorial.html', LISTO); await editar(vieja);
    m = await marcado();
    ok(m.t === 'Presidente de gremio (tipo oculto)', 'quien lo tenía lo sigue viendo', m);
    await p.ev("document.getElementById('cerrar-modal').click(); document.getElementById('btn-tipos-perfil').click()"); await hasta("document.querySelectorAll('.tp-fila').length === 13");
    await p.ev("(() => { const f = document.querySelector('.tp-fila[data-clave=edil]'); const i = f.querySelector('input[type=text]'); i.value = 'Edil de comuna'; i.dispatchEvent(new Event('input', { bubbles: true })); f.querySelector('.tp-guardar').click(); })()");
    await espera(900);
    ok((await q("SELECT nombre FROM estructura_tipos WHERE clave = 'edil'"))[0].nombre === 'Edil de comuna', 'renombrar');
    await p.ev("document.querySelector('.tp-fila[data-clave=empresario_comerciante_2] .tp-eliminar').click()"); await hasta("document.querySelectorAll('.tp-fila').length === 12");
    ok((await q('SELECT COUNT(*) n FROM estructura_tipos'))[0].n === 12, 'eliminar uno sin uso');

    console.log('\n[Excel]');
    const XLSX = require('xlsx');
    const b64 = await p.ev("fetch('/api/territorial/estructura/exportar-excel').then(r => r.arrayBuffer()).then(b => btoa(String.fromCharCode(...new Uint8Array(b))))");
    const filas = XLSX.utils.sheet_to_json(XLSX.read(Buffer.from(b64, 'base64')).Sheets.Estructura, { defval: '' });
    ok(filas.some((f) => f.Tipo === 'Presidente de gremio') && filas.some((f) => f.Tipo === 'Aspirante al concejo'), 'la exportación trae el nombre del tipo', filas.map((f) => f.Tipo));
    const hoja = XLSX.utils.json_to_sheet([{ Nombre: 'Importada Ejemplo', 'Número de identificación': '1088000001', Cargo: 'Coordinador', Tipo: 'presidente de asociacion', Área: 'Urbano', Comuna: '', Barrio: '' , 'Meta votos': '' }]);
    const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, hoja, 'Estructura');
    const filaVieja = filas.find((f) => f.ID === vieja);
    const hoja2 = XLSX.utils.json_to_sheet([{ ID: vieja, Tipo: 'Concejal' }, { ID: vieja, Cargo: 'Coordinador', Tipo: 'Organizaciones sociales' }]);
    const libro2 = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro2, hoja2, 'Estructura');
    const subir = (lib) => p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => { const f = new FormData(); f.append('archivo', new Blob([Uint8Array.from(atob('${XLSX.write(lib, { type: 'base64', bookType: 'xlsx' })}'), c => c.charCodeAt(0))]), 'e.xlsx'); return fetch('/api/territorial/estructura/importar-excel', { method: 'POST', headers: { 'x-csrf-token': t.csrfToken }, body: f }).then(x => x.json()); })`);
    const imp = await subir(libro2);
    ok(imp.actualizados === 2 && imp.avisos.length === 1 && /no corresponde al perfil «Coordinador de territorio»; entró igual/.test(imp.avisos[0].aviso), 'importar: el tipo ajeno entra con aviso', imp);
    ok((await q('SELECT tipo_cargo FROM usuarios u JOIN estructura e ON e.usuario_id = u.id WHERE e.id = ?', [vieja]))[0].tipo_cargo === 'organizaciones_sociales' && !!filaVieja, 'y quedó guardado');

    console.log('\n[Permisos]');
    await entrar('coordinador'); await ir('/territorial.html', "document.querySelectorAll('.ficha-p').length > 0"); await espera(1200);
    ok(await p.ev("getComputedStyle(document.getElementById('btn-tipos-perfil')).display === 'none'"), 'el coordinador no ve el botón');
    r = await PEDIR('POST', '/api/territorial/tipos-perfil', { nombre: 'Otro', perfiles: ['lider'] });
    ok(r.s === 403, 'ni puede crear tipos por la API', r);

    const errores = await p.ev("JSON.parse(sessionStorage.getItem('p_err') || '[]')");
    ok(!errores.length && !p.avisos.length, 'sin errores de consola', errores.concat(p.avisos));
  } finally {
    if (nav) nav.cerrar();
    srv.kill(); licencias.close(); await pool.end();
  }
  console.log(fallos ? `\n${fallos} FALLAS` : '\nTODO BIEN');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
