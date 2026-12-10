#!/usr/bin/env node
// scripts/probar-orden201-cdp.js — ORDEN 201, Chromium 390×844 contra el app.js real:
//   (A) franja, porcentaje y barra del semáforo en «Mis líderes» y «Tareas de mis líderes»; el filtro «Rojo» sigue;
//   (B) el complemento «Día D»: apagarlo oculta menú de escritorio y botones del celular y cierra la API; encenderlo lo devuelve;
//   (C) «Mis tareas de dirección» del coordinador (por coordinador y por nodo del organigrama), y el mensaje sin tareas;
//   (D) «Cerrar sesión» con rgba(255, 195, 0, 0.3) en los roles.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada201 node scripts/probar-orden201-cdp.js   (base recién inicializada con init-db)
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN, CLAVE_CORREO } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 33640;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden201'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 700) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const AMARILLO_30 = 'rgba(255, 195, 0, 0.3)';

(async () => {
  const { ids } = await sembrar(pool);
  // Semáforo: Ana 7/50 con las de Sara (rojo), Beto 5/7 = 71 % (amarillo), Diego 9/10 (verde), Carla sin meta. Todos verificados.
  await q('UPDATE votantes SET datos_verificados = 1');
  await q('UPDATE estructura SET meta_votos = 7, meta_votos_base = 7 WHERE usuario_id = ?', [ids.beto]);
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  const persona = async (nombre, r, cedula, email) => (await q('INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, es_candidato) VALUES (?,?,?,?,?,?,1,?)',
    [nombre, cedula, cedula, email, bcrypt.hashSync(CLAVE_CORREO, 4), await rol(r), r === 'candidato' ? 1 : 0])).insertId;
  ids.testigo = await persona('Teo Testigo Ejemplo', 'testigo', '1066000001', null);
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, 'testigo', ?, 1)", [ids.testigo, ids.coord1]);
  ids.candidato = await persona('Juana Candidata Ejemplo', 'candidato', '1066000002', 'cand@ejemplo.co');
  for (const k of ['coord1', 'coord2', 'ana', 'sara', 'testigo']) await sincronizarClaveCelular(pool, ids[k]);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1');
  await require('./fixtures/encender-complementos')(pool, ['tareas', 'alertas_dia_d', 'faltan_por_votar', 'transporte_dia_d', 'logistica_dia_d', 'resultados_dia_d', 'boton_testigos_celular']);
  // Tareas de dirección: una por coordinador y otra por un nodo del organigrama que es la misma persona (mismo celular). Pedro no tiene.
  const nodo = (await q("INSERT INTO organigrama_nodos (cargo, nombre, telefono) VALUES ('Jefe de logística', 'Marta C.', '3000000001')")).insertId;
  const tarea = (titulo, tipo, ref, dias) => q(`INSERT INTO tareas_direccion (titulo, responsable_tipo, responsable_ref_id, responsable_nombre, responsable_cargo, fecha_limite, aviso_activo)
    VALUES (?, ?, ?, 'Marta', 'Coordinadora', DATE_ADD(CURDATE(), INTERVAL ? DAY), 0)`, [titulo, tipo, ref, dias]);
  await tarea('Entregar el listado de sedes', 'coordinador', ids.coord1, 5);
  await tarea('Cotizar los refrigerios', 'organigrama', nodo, -2);

  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 2, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', COMPLEMENTOS_CACHE_MS: '0', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 2}` }, stdio: 'ignore' });
  const BASE = `http://127.0.0.1:${PUERTO}`;
  let nav;
  try {
    let arriba = false;
    for (let i = 0; i < 80 && !arriba; i++) { try { await fetch(BASE + '/login.html'); arriba = true; } catch (e) { await espera(500); } }
    if (!arriba) throw new Error('no arrancó app.js');
    nav = await lanzar();
    const p = await nav.pagina('about:blank');
    const pantalla = (width, height, mobile) => p.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await pantalla(390, 844, true);
    await p.cmd('Network.enable');
    await p.cmd('Network.setBypassServiceWorker', { bypass: true });
    const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await p.ev(expr); if (v) return v; } catch (_) { /* cargando */ } await espera(150); } return null; };
    const foto = async (f) => {
      const alto = await p.ev('document.documentElement.scrollHeight');
      const ancho = await p.ev('innerWidth');
      const r = await p.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80, captureBeyondViewport: true, clip: { x: 0, y: 0, width: ancho, height: alto, scale: 1 } });
      fs.writeFileSync(path.join(SALIDA, f), Buffer.from(r.result.data, 'base64'));
    };
    const ir = async (ruta, listo) => { await p.cmd('Page.navigate', { url: BASE + ruta }); await espera(500); const v = await hasta(listo || "document.readyState === 'complete'"); await espera(1300); return v; };
    const POST = (ruta, cuerpo, metodo = 'POST') => p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('${ruta}', { method: '${metodo}', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo))} })).then(async r => { await r.text(); return r.status; })`);
    const GET = (ruta) => p.ev(`fetch('${ruta}').then(async r => { const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {} return { s: r.status, m: j && j.motivo }; })`);
    const QUIEN = {
      coordinador: ['login-coordinador', { cedula: '1023456789', clave: '456789' }],
      coordinador2: ['login-coordinador', { cedula: '1034567891', clave: '567891' }],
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
    const menu = async () => {
      await ir('/app/inicio.html', "document.querySelectorAll('#menu-app .menu-boton').length > 0");
      return p.ev(`[...document.querySelectorAll('#menu-app .menu-grupo')].map(g => ({ titulo: g.querySelector('h2').textContent, botones: [...g.querySelectorAll('.menu-boton')].map(a => { const gl = a.querySelector('.globo-tareas');
        return { t: a.querySelector('strong').textContent, ic: a.querySelector('.icono').textContent, href: a.getAttribute('href'), globo: gl && !gl.hidden ? gl.textContent : null }; }) }))`);
    };
    const botones = (m) => m.flatMap((g) => g.botones.map((b) => b.t));
    const DIAD = /D[ií]a D|Faltan por votar/i;

    console.log('[A] Semáforo en las tarjetas');
    await entrar('coordinador');
    await ir('/app/mis-lideres.html', "document.querySelectorAll('#lista .lider-item').length > 3");
    const tarjetas = () => p.ev(`[...document.querySelectorAll('#lista .lider-item')].map(c => { const s = getComputedStyle(c), pc = c.querySelector('.sem-pct'), b = c.querySelector('.barra-relleno');
      return { n: c.querySelector('.nombre').textContent.split(' ')[0], franja: s.borderLeftWidth + ' ' + (parseFloat(s.borderLeftWidth) ? s.borderLeftColor : '-'), radio: s.borderTopLeftRadius,
        pct: pc ? getComputedStyle(pc).color + ' ' + getComputedStyle(pc).fontWeight : null, barra: b ? getComputedStyle(b).backgroundColor : null, ancho: b ? b.style.width : null }; })`);
    const t = await tarjetas(); const de = (n) => t.find((x) => x.n === n);
    for (const [n, franja, pct, barra] of [['Ana', 'rgb(214, 58, 58)', 'rgb(180, 35, 24)', 'rgb(214, 58, 58)'], ['Beto', 'rgb(224, 168, 0)', 'rgb(138, 109, 0)', 'rgb(224, 168, 0)'], ['Diego', 'rgb(31, 157, 85)', 'rgb(23, 112, 63)', 'rgb(31, 157, 85)']]) {
      ok(de(n) && de(n).franja === '8px ' + franja && de(n).pct === pct + ' 800' && de(n).barra === barra && de(n).radio === '16px', `Mis líderes, ${n}: franja, % en negrita y barra de su color (${de(n) && de(n).ancho})`, de(n));
    }
    ok(de('Carla') && de('Carla').franja === '8px rgb(154, 166, 184)' && de('Carla').pct === null, 'sin meta: franja gris', de('Carla'));
    ok(de('Sara') && de('Sara').franja === '0px -', 'sublíder: sin franja', de('Sara'));
    await foto('A-mis-lideres-390.jpg');
    await p.ev("document.querySelector('#chips [data-filtro=rojo]').click()"); await espera(400);
    ok((await tarjetas()).map((x) => x.n).join() === 'Ana', 'el filtro «Rojo» sigue funcionando', await tarjetas());
    await ir('/app/coordinador-tareas.html', "document.querySelectorAll('.lider-fila').length > 3");
    const f = await p.ev(`[...document.querySelectorAll('.lider-fila')].map(c => { const s = getComputedStyle(c), pc = c.querySelector('.sem-pct'), b = c.querySelector('.barra-relleno');
      return { n: c.querySelector('.nombre').textContent.split(' ')[0], franja: s.borderLeftWidth + ' ' + (parseFloat(s.borderLeftWidth) ? s.borderLeftColor : '-'), pct: pc ? pc.textContent + ' ' + getComputedStyle(pc).color : null, barra: b ? getComputedStyle(b).backgroundColor : null }; })`);
    const fd = (n) => f.find((x) => x.n === n) || {};
    ok(fd('Ana').franja === '8px rgb(214, 58, 58)' && fd('Ana').pct === '14 % rgb(180, 35, 24)' && fd('Ana').barra === 'rgb(214, 58, 58)', 'Tareas de mis líderes, Ana: rojo', fd('Ana'));
    ok(fd('Beto').franja === '8px rgb(224, 168, 0)' && fd('Diego').franja === '8px rgb(31, 157, 85)' && fd('Carla').franja === '8px rgb(154, 166, 184)' && fd('Sara').franja === '0px -', 'amarillo, verde, gris y sublíder sin franja', f);
    await foto('A-tareas-de-mis-lideres-390.jpg');

    console.log('\n[C] Mis tareas de dirección');
    let m = await menu();
    const g = m.find((x) => x.titulo === 'Tareas de dirección');
    ok(g && g.botones.length === 1 && g.botones[0].t === 'Mis tareas de dirección' && g.botones[0].ic === '📌' && g.botones[0].href === '/app/mis-tareas-direccion.html', 'el botón: nombre, 📌 y destino', g);
    ok(g && g.botones[0].globo === '2', 'globo con 2 (una vencida)', g && g.botones[0]);
    ok(m.some((x) => x.titulo === 'Tareas de campo' && x.botones[0].href === '/app/mis-tareas.html'), '«Mis tareas» (campo) sigue, en su grupo', m);
    const enInicio = await p.ev("[...document.querySelectorAll('#tm-card .tm-t')].map(e => e.textContent).sort()");
    await foto('C-inicio-coordinador-390.jpg');
    await ir('/app/mis-tareas-direccion.html', "document.querySelectorAll('#lista-pendientes .tm-t').length > 0");
    const enLista = await p.ev("[...document.querySelectorAll('#lista-pendientes .tm-t')].map(e => e.textContent).sort()");
    ok(enLista.length === 2 && JSON.stringify(enLista) === JSON.stringify(enInicio), 'la pantalla y la tarjeta del Inicio muestran las mismas dos', { enLista, enInicio });
    await foto('C-mis-tareas-direccion-390.jpg');
    await entrar('coordinador2');
    await ir('/app/mis-tareas-direccion.html', "document.getElementById('sin-tareas') && document.getElementById('sin-tareas').offsetHeight > 0");
    ok(await p.ev("document.getElementById('sin-tareas').textContent === 'La dirección no le ha asignado tareas' && !document.getElementById('contenido').offsetHeight"), 'sin tareas: el mensaje');
    await foto('C-sin-tareas-390.jpg');

    console.log('\n[D] Cerrar sesión');
    for (const [quien, ruta, sel] of [['lider', '/app/inicio.html', '#btn-cerrar-sesion'], ['sublider', '/app/mis-registros.html', '#btn-cerrar-sesion'], ['coordinador', '/app/inicio.html', '#btn-cerrar-sesion'],
      ['admin', '/app/inicio.html', '#btn-cerrar-sesion'], ['admin', '/app/admin-panel.html', '#nav-admin a[data-accion=salir]'], ['testigo', '/app/dia-d.html', '#btn-cerrar-sesion'],
      ['candidato', '/app/candidato-mas.html', '.menu-boton[data-accion=salir]'], ['candidato', '/app/candidato.html', '.btn-salir'], ['lider', '/app/registro-votante.html', '#btn-cerrar-sesion'], ['admin', '/dashboard.html', '#btn-logout']]) {
      await entrar(quien);
      await ir(ruta, `!!document.querySelector('${sel}')`);
      const e = await p.ev(`(() => { const b = document.querySelector('${sel}'); if (!b) return null; const s = getComputedStyle(b); return { bg: s.backgroundColor, img: s.backgroundImage, borde: s.borderTopColor + ' ' + s.borderTopStyle, color: s.color, peso: s.fontWeight }; })()`);
      const sobreAzul = sel === '.btn-salir' || sel === '#btn-logout';
      ok(e && (sobreAzul ? e.img.includes(AMARILLO_30) : e.bg === AMARILLO_30) && e.borde === 'rgb(255, 195, 0) solid' && e.color === 'rgb(8, 66, 152)' && e.peso === '700', `${quien} · ${ruta}${sobreAzul ? ' (amarillo sobre blanco)' : ''}`, e);
      await p.ev(`document.querySelector('${sel}') && document.querySelector('${sel}').scrollIntoView({ block: 'end' })`);
      await foto(`D-${quien}-${path.basename(ruta, '.html')}-390.jpg`);
    }

    console.log('\n[B] Complemento «Día D»');
    const dueno = async (activo) => {
      await entrar('admin');
      const st = await POST('/api/complementos/dia_d', { activo }, 'PUT');
      ok(st === 200, `el administrador ${activo ? 'enciende' : 'apaga'} «Día D»`, st);
    };
    const menuEscritorio = async () => {
      await pantalla(1280, 900, false); await entrar('admin');
      await ir('/dashboard.html', "document.querySelectorAll('.sidebar a, nav a').length > 3");
      const r = await p.ev("[...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')).filter(h => /dia-d|testigos\\.html|#diad|reportes-puesto/.test(h))");
      return r;
    };
    const celular = async () => { const r = {}; for (const quien of ['coordinador', 'lider', 'admin']) { await entrar(quien); r[quien] = await menu(); } return r; };
    const conDiaD = await celular();
    ok(botones(conDiaD.coordinador).some((x) => x === 'Ranking Día D') && conDiaD.coordinador.some((x) => x.titulo === 'Eventos y Día D'), 'encendido: coordinador con «Ranking Día D» y «Eventos y Día D»', botones(conDiaD.coordinador));
    const escAntes = await menuEscritorio();
    ok(escAntes.includes('/dia-d.html') && escAntes.includes('/testigos.html') && escAntes.includes('/configuracion.html#diad'), 'encendido: el menú de escritorio tiene Día D', escAntes);
    await pantalla(390, 844, true);

    await dueno(false);
    const sin = await celular();
    for (const quien of Object.keys(sin)) ok(!botones(sin[quien]).some((x) => DIAD.test(x)) && !sin[quien].some((x) => /Día D/.test(x.titulo)), `apagado: ${quien} sin botones de Día D`, botones(sin[quien]));
    ok(sin.coordinador.some((x) => x.titulo === 'Eventos'), 'apagado: el grupo se llama «Eventos»', sin.coordinador.map((x) => x.titulo));
    await entrar('coordinador'); await menu(); await foto('B-coordinador-sin-dia-d-390.jpg');
    const esc = await menuEscritorio();
    ok(esc.length === 0, 'apagado: el escritorio no tiene ningún enlace de Día D', esc);
    await foto('B-escritorio-sin-dia-d.jpg');
    await ir('/configuracion.html#complementos', "document.querySelectorAll('#complementos-lista .comp-card').length > 10");
    ok(await p.ev("!document.querySelector('#complementos-lista [data-complemento=dia_d]').checked && document.querySelector('#complementos-lista [data-complemento=transporte_dia_d]').disabled && !document.getElementById('btn-tab-diad').offsetHeight"),
      'Configuración: interruptor apagado, los hijos bloqueados y sin pestaña «Día D»');
    await foto('B-activar-complementos.jpg');
    for (const ruta of ['/api/dia-d/resumen', '/api/dia-d/reportes', '/api/dia-d/config/candidatos', '/api/dia-d/rescate/ranking', '/api/dia-d/rescate/faltantes', '/api/dia-d/cobertura/config', '/api/dia-d/checkin/mio',
      '/api/dia-d/alertas/mis-avisos', '/api/dia-d/transporte/contexto', '/api/dia-d/logistica/contexto', '/api/dia-d/resultados/pendientes']) {
      const r = await GET(ruta); ok(r.s === 403 && r.m === 'complemento_inactivo', `API apagada: ${ruta} → 403`, r);
    }
    for (const ruta of ['/api/dia-d/puestos-con-mesas', '/api/dia-d/puestos-para-reporte']) { const r = await GET(ruta); ok(r.s === 200, `lista de registro abierta: ${ruta}`, r); }
    for (const ruta of ['/dia-d.html', '/testigos.html', '/reportes-puesto.html', '/app/ranking-dia-d.html', '/app/faltantes.html', '/app/dia-d.html']) { const r = await GET(ruta); ok(r.s === 403, `pantalla apagada: ${ruta}`, r.s); }
    await pantalla(390, 844, true);
    await entrar('testigo');
    await ir('/app/dia-d.html', "!!document.getElementById('dia-d-apagado')");
    ok(await p.ev("!!document.getElementById('dia-d-apagado') && document.getElementById('btn-cerrar-sesion').offsetHeight > 0"), 'testigo: «no está activo» y «Cerrar sesión»');
    await foto('B-testigo-apagado-390.jpg');

    await dueno(true);
    const otra = await celular();
    const plano = (x) => JSON.stringify(x.map((y) => [y.titulo, y.botones.map((b) => b.t)]));
    for (const quien of Object.keys(otra)) ok(plano(otra[quien]) === plano(conDiaD[quien]), `encendido otra vez: ${quien} con el mismo menú de antes`, botones(otra[quien]));
    const hijos = await q("SELECT COUNT(*) AS n FROM complementos_campana WHERE activo = 1 AND clave IN ('alertas_dia_d','faltan_por_votar','transporte_dia_d','logistica_dia_d','resultados_dia_d')");
    ok(Number(hijos[0].n) === 5, 'los cinco complementos hijos quedaron como estaban', hijos);
    const vuelve = await menuEscritorio();
    ok(JSON.stringify(vuelve) === JSON.stringify(escAntes), 'encendido otra vez: el escritorio igual que antes', vuelve);
    ok(p.avisos.length === 0, 'sin excepciones de JavaScript', p.avisos);
  } catch (e) { fallos++; console.log('  EXCEPCIÓN', e); }
  finally { if (nav) nav.cerrar(); srv.kill('SIGKILL'); licencias.close(); await pool.end(); }
  console.log(fallos ? `\n${fallos} FALLO(S)` : '\nTODO BIEN'); console.log('Capturas en ' + SALIDA); process.exit(fallos ? 1 : 0);
})();
