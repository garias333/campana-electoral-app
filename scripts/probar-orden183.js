#!/usr/bin/env node
// scripts/probar-orden183.js — orden 183: «Tareas de dirección» en el menú ELECTORAL (tras Organigrama), tarjeta «Mis tareas de dirección» en el Inicio del coordinador
// y selector de responsable con TODOS los coordinadores y el organigrama.
//   SERVIDOR: selector (coordinador sin rol coordinador, coordinador de organizaciones, nodo de nombre parecido sin esconder a nadie, fusión solo por correo/celular, vacantes
//   contadas, sin duplicar cédula), POST/PUT validan contra la misma lista, GET /mias y POST /mias/:id/realizada (por coordinador y por nodo con su correo; una ajena = 404;
//   un líder, el candidato y el superadministrador = 403), /api/tareas-direccion sigue 403 para el coordinador.
//   PANTALLAS (Chromium): el ítem bajo Organigrama (1280) y la tarjeta + «Ver todas» (390×844).
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada183 SALIDA=$HOME/capturas-orden183 node scripts/probar-orden183.js
// SE NIEGA A CORRER si DB_NAME no empieza por «simulada» o «prueba». Sale con código 1 si algo no cuadra.
require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) { console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
process.env.SMS_PROVIDER = 'none';

const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const pool = require('../config/db');
const { lanzar, espera } = require('./capturas/navegador');
const { crear: crearServidor } = require('./capturas/servidor');
const R = require('../public/js/tareas-direccion-reglas');
const T = require('../lib/tareasDireccion');

const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden183');
fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
function ok(cond, texto, extra) { if (cond) console.log('  ok   ' + texto); else { fallos++; console.log('  FALLA ' + texto + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 900) : '')); } }
const q = async (sql, p) => (await pool.query(sql, p))[0];
const MARCA = 'PRUEBA183';

function cliente(base, usuarioId) {
  const pedir = async (metodo, ruta, cuerpo) => {
    const r = await fetch(base + '/api' + ruta, { method: metodo, headers: { 'Content-Type': 'application/json', ...(usuarioId ? { Cookie: `ej_usuario=${usuarioId}` } : {}) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
    const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch (_) { d = t; }
    return { status: r.status, datos: d };
  };
  return { get: (r) => pedir('GET', r), post: (r, b) => pedir('POST', r, b || {}), put: (r, b) => pedir('PUT', r, b || {}) };
}

(async () => {
  await q('DELETE FROM tareas_direccion');
  await q('DELETE FROM organigrama_nodos WHERE funciones = ?', [MARCA]);
  await q("DELETE FROM estructura WHERE usuario_id IN (SELECT id FROM usuarios WHERE numero_identificacion LIKE '7183%' OR numero_identificacion LIKE '7.183%')");
  await q("DELETE FROM usuarios WHERE (numero_identificacion LIKE '7183%' OR numero_identificacion LIKE '7.183%') AND es_superadmin = 0");
  const rolId = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  let ced = 7183000;
  const usuario = async (nombre, rol, extra = {}) => {
    ced++;
    const [r] = await pool.query(`INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, telefono, password_hash, rol_id, activo, es_candidato) VALUES (?, ?, ?, ?, ?, 'x', ?, ?, 0)`,
      [nombre, extra.cedula || String(ced), String(ced), extra.email === undefined ? `p${ced}@ejemplo.co` : extra.email, extra.telefono === undefined ? null : extra.telefono, await rolId(rol), extra.activo === 0 ? 0 : 1]);
    return r.insertId;
  };
  await q("DELETE FROM territorios WHERE nombre = 'Zona183'");
  const terr = (await pool.query("INSERT INTO territorios (tipo, nombre) VALUES ('municipio', 'Zona183')"))[0].insertId;
  const est = async (uid, cargo, conTerr) => pool.query('INSERT INTO estructura (usuario_id, territorio_id, cargo, activo) VALUES (?, ?, ?, 1)', [uid, conTerr ? terr : null, cargo]);
  const nodo = async (cargo, nombres, apellidos, telefono, nivel, email) => (await pool.query(
    'INSERT INTO organigrama_nodos (cargo, nombres, apellidos, telefono, email, nivel, funciones) VALUES (?, ?, ?, ?, ?, ?, ?)', [cargo, nombres, apellidos, telefono, email || null, nivel, MARCA]))[0].insertId;

  const sup = (await q('SELECT id FROM usuarios WHERE es_superadmin = 1 LIMIT 1'))[0];
  const ids = {
    super: sup.id, cand: await usuario('Candidato Prueba', 'candidato', { telefono: '3009990000' }),
    admin: await usuario('Admin Normal', 'admin'),
    ana: await usuario('Ana Coordinadora', 'coordinador', { email: 'ana@ejemplo.co', telefono: '3105550001' }),               // rol coordinador, con territorio
    beto: await usuario('Beto Sin Rol Coord', 'lider', { telefono: '3105550002' }),                                          // persona de la estructura con cargo coordinador pero SIN rol coordinador
    orga: await usuario('Olga Organizaciones', 'lider', { telefono: '3105550003' }),                                         // coordinador de organizaciones
    similar: await usuario('Carlos Gómez', 'coordinador', { telefono: '3105550004' }),                                     // un nodo se llama casi igual, con otro correo y celular
    inactivo: await usuario('Inactiva Coord', 'coordinador', { activo: 0 }),
    lider: await usuario('Líder Ejemplo', 'lider', { telefono: '3105550006' }),
    ajeno: await usuario('Dario Ajeno', 'coordinador', { telefono: '3105550007' }),
  };
  const cedAna = (await q('SELECT numero_identificacion c FROM usuarios WHERE id = ?', [ids.ana]))[0].c;
  ids.anaDup = await usuario('Ana Coordinadora Repetida', 'lider', { cedula: cedAna.replace(/^(\d)(\d{3})(\d{3})$/, '$1.$2.$3') });   // la misma cédula, con puntos   // la misma cédula que Ana (7183001), formateada: es la misma persona
  await est(ids.ana, 'coordinador', true); await est(ids.beto, 'coordinador', true); await est(ids.orga, 'coordinador_organizaciones', false);
  await est(ids.anaDup, 'coordinador', true); await est(ids.lider, 'lider', true);
  await q("UPDATE estructura SET supervisor_id = ?, meta_votos = 50, meta_votos_base = 50 WHERE usuario_id = ? AND cargo = 'lider'", [ids.ana, ids.lider]);   // Ana tiene un líder: sale su semáforo await est(ids.inactivo, 'coordinador', true);
  const N = {
    deAna: await nodo('Directora jurídica', 'Ana', 'Jurídica', null, 'nivel_2', 'ANA@ejemplo.co'),        // mismo correo que Ana → es ella
    parecido: await nodo('Jefe de prensa', 'Carlos', 'Gómez', '3201119999', 'nivel_3', 'otro@ejemplo.co'),  // el mismo NOMBRE que el coordinador Carlos Gómez, otro correo y celular: NO se fusionan
    deBeto: await nodo('Tesorero', 'Bernardo', 'Tesoro', '310 555 0002', 'nivel_2'),                         // mismo celular que Beto → es él
    otro: await nodo('Secretaria', 'Sara', 'Secre', null, 'nivel_1'),
    vacante: await nodo('Cargo vacante', null, null, null, 'nivel_2'),
  };
  const salidas = []; T.deps.firma = async () => ' - Equipo'; T.deps.enviarSms = async (c, t, o) => { salidas.push({ c, t }); return 'sid'; };
  const servidor = http.createServer(crearServidor(pool, { soloLecturaCandidato: true }));
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const C = (id) => cliente(base, id);
  const hoy = R.enColombia(new Date()).hoy;
  const dia = (n) => R.sumarDias(hoy, n);
  const crear = async (extra) => { const r = await C(ids.cand).post('/tareas-direccion', Object.assign({ titulo: 'Tarea', fecha_limite: dia(5), prioridad: 'normal', aviso_activo: true }, extra)); return r; };
  const fila = async (id) => (await q('SELECT * FROM tareas_direccion WHERE id = ?', [id]))[0];

  let navegador = null;
  try {
    console.log('\n[1] El selector');
    const rp = (await C(ids.cand).get('/tareas-direccion/responsables')).datos;
    const coord = (id) => rp.coordinadores.find((x) => x.ref_id === id);
    ok(!!coord(ids.ana) && coord(ids.ana).cargo === 'Coordinador' && coord(ids.ana).territorio === 'Zona183', 'Ana (rol coordinador) sale con su territorio', coord(ids.ana));
    ok(!!coord(ids.beto) && coord(ids.beto).cargo === 'Coordinador' && coord(ids.beto).celular === '3105550002', 'Beto, coordinador de la estructura SIN rol coordinador, sale y trae el celular de su ficha', coord(ids.beto));
    ok(!!coord(ids.orga) && coord(ids.orga).cargo === 'Coord. organizaciones' && !coord(ids.orga).territorio, 'Olga, coordinadora de organizaciones, sale como «Coord. organizaciones» (sin territorio)', coord(ids.orga));
    ok(!!coord(ids.similar), 'Carlos Gómez (coordinador) NO se esconde aunque un nodo se llame igual', rp.coordinadores.map((x) => x.nombre));
    ok(!rp.coordinadores.some((x) => x.ref_id === ids.inactivo) && !rp.coordinadores.some((x) => x.ref_id === ids.lider) && !rp.coordinadores.some((x) => x.ref_id === ids.super), 'no salen el inactivo, un líder común ni el superadministrador');
    ok(rp.coordinadores.filter((x) => /Ana Coordinadora/.test(x.nombre)).length === 1, 'la misma cédula (con y sin puntos) sale una sola vez');
    ok(coord(ids.ana).tambien_organigrama === true && coord(ids.beto).tambien_organigrama === true && !coord(ids.similar).tambien_organigrama && !coord(ids.orga).tambien_organigrama, 'la marca «también en Organigrama» solo donde coincide correo (Ana) o celular (Beto), no por nombre (Carlos)');
    const org = (id) => rp.organigrama.find((x) => x.ref_id === id);
    ok([N.deAna, N.parecido, N.deBeto, N.otro].every((id) => !!org(id)) && !org(N.vacante), 'el organigrama trae todos los nodos con nombre y deja fuera la vacante');
    ok(org(N.deAna).tambien_coordinador && org(N.deBeto).tambien_coordinador && !org(N.parecido).tambien_coordinador, 'el nodo marca «también Coordinador» solo por correo o celular exactos');
    ok(rp.vacantes >= 1, 'se informa cuántas vacantes quedaron fuera', rp.vacantes);
    ok(rp.coordinadores.every((x) => x.celular === null || /^\d{10}$/.test(x.celular)), 'celulares normalizados');
    console.log('\n[2] POST y PUT validan contra la misma lista');
    const base0 = { titulo: 'Entregar informe', fecha_limite: dia(5), prioridad: 'normal', aviso_activo: true };
    const rBeto = await C(ids.cand).post('/tareas-direccion', Object.assign({ responsable_tipo: 'coordinador', responsable_ref_id: ids.beto }, base0));
    ok(rBeto.status === 201 && rBeto.datos.tarea.responsable.celular === '3105550002' && rBeto.datos.tarea.responsable.cargo === 'Coordinador', 'se puede asignar a Beto (coordinador de la estructura)', rBeto);
    const rOrg = await C(ids.cand).post('/tareas-direccion', Object.assign({ responsable_tipo: 'coordinador', responsable_ref_id: ids.orga }, base0));
    ok(rOrg.status === 201 && rOrg.datos.tarea.responsable.cargo === 'Coord. organizaciones', 'se puede asignar a la coordinadora de organizaciones', rOrg);
    ok((await C(ids.cand).post('/tareas-direccion', Object.assign({ responsable_tipo: 'coordinador', responsable_ref_id: ids.lider }, base0))).status === 400, 'un líder común: 400');
    ok((await C(ids.cand).post('/tareas-direccion', Object.assign({ responsable_tipo: 'coordinador', responsable_ref_id: ids.inactivo }, base0))).status === 400, 'un coordinador inactivo: 400');
    const rPut = await C(ids.cand).put('/tareas-direccion/' + rBeto.datos.tarea.id, { responsable_tipo: 'coordinador', responsable_ref_id: ids.similar });
    ok(rPut.status === 200 && rPut.datos.tarea.responsable.nombre === 'Carlos Gómez', 'el PUT acepta a Carlos y lo cambia', rPut.status);
    ok((await C(ids.cand).put('/tareas-direccion/' + rBeto.datos.tarea.id, { responsable_tipo: 'coordinador', responsable_ref_id: ids.lider })).status === 400, 'el PUT rechaza a un líder: 400');

    console.log('\n[3] /mias del coordinador');
    await q('DELETE FROM tareas_direccion');
    const t1 = (await crear({ titulo: 'Por coordinador', responsable_tipo: 'coordinador', responsable_ref_id: ids.ana, fecha_limite: dia(-2), prioridad: 'urgente' })).datos.tarea;
    const t2 = (await crear({ titulo: 'Por nodo con su correo', responsable_tipo: 'organigrama', responsable_ref_id: N.deAna, fecha_limite: dia(0) })).datos.tarea;
    const t3 = (await crear({ titulo: 'De otro coordinador', responsable_tipo: 'coordinador', responsable_ref_id: ids.ajeno, fecha_limite: dia(1) })).datos.tarea;
    const t4 = (await crear({ titulo: 'Nodo con su nombre pero no su correo', responsable_tipo: 'organigrama', responsable_ref_id: N.parecido, fecha_limite: dia(2) })).datos.tarea;
    const t5 = (await crear({ titulo: 'Por nodo, tercera', responsable_tipo: 'organigrama', responsable_ref_id: N.otro, fecha_limite: dia(3) })).datos.tarea;
    const t6 = (await crear({ titulo: 'Futura', responsable_tipo: 'coordinador', responsable_ref_id: ids.ana, fecha_limite: dia(9) })).datos.tarea;
    const t7 = (await crear({ titulo: 'Otra más', responsable_tipo: 'coordinador', responsable_ref_id: ids.ana, fecha_limite: dia(12) })).datos.tarea;
    const mias = await C(ids.ana).get('/tareas-direccion/mias');
    ok(mias.status === 200 && mias.datos.pendientes.map((t) => t.titulo).join('|') === 'Por coordinador|Por nodo con su correo|Futura|Otra más', 'Ana ve las suyas (por coordinador y por nodo con su correo), por fecha, y no las ajenas ni la del nodo de nombre parecido', mias.datos);
    ok(mias.datos.total_pendientes === 4 && mias.datos.pendientes[0].prioridad === 'urgente', 'total y prioridad');
    ok(!JSON.stringify(mias.datos).includes('3105') && !('responsable' in mias.datos.pendientes[0]), 'no revela celulares ni responsables');
    ok((await C(ids.ana).post(`/tareas-direccion/mias/${t3.id}/realizada`)).status === 404, 'una tarea ajena (de Darío): 404');
    ok((await C(ids.ana).post(`/tareas-direccion/mias/${t4.id}/realizada`)).status === 404, 'la del nodo con su nombre pero otro correo: 404');
    ok((await fila(t3.id)).estado === 'pendiente' && (await fila(t4.id)).estado === 'pendiente', 'y siguen pendientes');
    const antes = await fila(t1.id);
    const m1 = await C(ids.ana).post(`/tareas-direccion/mias/${t1.id}/realizada`);
    const d1 = await fila(t1.id);
    ok(m1.status === 200 && d1.estado === 'hecha' && d1.realizada_en && d1.aviso_estado !== 'programado', 'marca realizada la suya por coordinador (guarda realizada_en y cancela el aviso)', { antes: antes.aviso_estado, despues: d1.aviso_estado });
    ok((await q('SELECT tipo FROM tareas_direccion_eventos WHERE tarea_id = ? AND tipo = ?', [t1.id, 'realizada'])).length === 1, 'queda en el historial «realizada»');
    ok((await C(ids.ana).post(`/tareas-direccion/mias/${t2.id}/realizada`)).status === 200 && (await fila(t2.id)).estado === 'hecha', 'marca realizada la suya por nodo con su correo');
    const m2 = await C(ids.ana).get('/tareas-direccion/mias');
    ok(m2.datos.hechas.length === 2 && m2.datos.pendientes.length === 2, 'las hechas pasan a «hechas»', { h: m2.datos.hechas.length, p: m2.datos.pendientes.length });
    ok((await C(ids.ana).post(`/tareas-direccion/mias/99999999/realizada`)).status === 404 && (await C(ids.ana).post(`/tareas-direccion/mias/abc/realizada`)).status === 404, 'id inexistente o basura: 404');
    ok((await C(ids.lider).get('/tareas-direccion/mias')).status === 403 && (await C(ids.cand).get('/tareas-direccion/mias')).status === 403 && (await C(ids.super).get('/tareas-direccion/mias')).status === 403 && (await C(ids.admin).get('/tareas-direccion/mias')).status === 403, 'líder, candidato, superadministrador y administrador: 403 en /mias');
    ok((await C(null).get('/tareas-direccion/mias')).status === 401, 'sin sesión: 401');
    ok((await C(ids.ana).get('/tareas-direccion')).status === 403 && (await C(ids.ana).get('/tareas-direccion/resumen')).status === 403 && (await C(ids.ana).post('/tareas-direccion', { titulo: 'x' })).status === 403, 'el resto de /api/tareas-direccion sigue 403 para el coordinador (no crea, no edita, no borra)');
    ok((await C(ids.ana).put(`/tareas-direccion/${t6.id}`, { titulo: 'x' })).status === 403 && [403, 404].includes((await C(ids.ana).post(`/tareas-direccion/mias`, {})).status), 'no edita por la puerta de /mias');
    const ded = await C(ids.ana).get('/tareas-direccion/mias');
    ok(ded.datos.pendientes.length === 2, 'Darío no ve las de Ana', (await C(ids.ajeno).get('/tareas-direccion/mias')).datos.pendientes.map((t) => t.titulo));

    console.log('\n[4] Pantallas');
    // Tres pendientes más próximas: Ana tiene 2; se le añade una vencida y una de hoy.
    await crear({ titulo: 'Entregar la rendición de cuentas del mes pasado a la tesorería central', responsable_tipo: 'coordinador', responsable_ref_id: ids.ana, fecha_limite: dia(-3), prioridad: 'urgente' });
    await crear({ titulo: 'Reunión con los líderes', responsable_tipo: 'coordinador', responsable_ref_id: ids.ana, fecha_limite: dia(0) });
    navegador = await lanzar();
    const p = await navegador.pagina('about:blank');
    const entrarComo = async (id) => { await p.cmd('Network.clearBrowserCookies'); await p.cmd('Network.setCookie', { name: 'ej_usuario', value: String(id), url: base }); };
    const vista = (w, h, movil) => p.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: movil ? 2 : 1, mobile: movil });
    const ir = async (ruta, ms = 2800) => { await p.cmd('Page.navigate', { url: base + ruta }); await espera(ms); };
    const foto = async (n) => { const r = await p.cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SALIDA, n + '.png'), Buffer.from(r.result.data, 'base64')); };
    const ev = (x) => p.ev(x);
    const menu = async () => { for (let i = 0; i < 40; i++) { if (await ev(`!!document.querySelector('a[data-nav-href="/dashboard.html"]')`)) break; await espera(250); } await espera(400);
      return ev(`(() => { const a = [...document.querySelectorAll('a[data-nav-href]')]; const i = a.findIndex((x) => x.dataset.navHref === '/tareas-direccion.html'); return { esta: i >= 0, antes: i > 0 ? a[i - 1].textContent.trim() : null, grupo: i >= 0 ? (a[i].closest('.nav-submenu') || {}).dataset && a[i].closest('.nav-submenu').dataset.submenu : null, titulo: i >= 0 && a[i].closest('.nav-submenu') ? document.querySelector('[data-grupo="' + a[i].closest('.nav-submenu').dataset.submenu + '"]').textContent.trim() : null, suelto: i >= 0 && a[i].classList.contains('nav-link-principal'), primeroDelGrupo: i >= 0 && !a[i].previousElementSibling }; })()`); };
    await vista(1280, 900, false);
    for (const [nom, id, debe] of [['superadministrador', ids.super, true], ['candidato', ids.cand, true], ['administrador normal', ids.admin, false], ['coordinador', ids.ana, false]]) {
      await entrarComo(id); await ir('/dashboard.html', 2200); const m = await menu();
      // El candidato no ve «Organigrama» en su menú: ahí el ítem es el primero (y único) del grupo ELECTORAL.
      if (debe) ok(m.esta && (/Organigrama/i.test(m.antes) || (nom === 'candidato' && m.primeroDelGrupo)) && /ELECTORAL/i.test(m.titulo) && !m.suelto, `${nom}: «Tareas de dirección» sale en ELECTORAL ${nom === 'candidato' ? '(sin Organigrama en su menú: único del grupo)' : 'justo después de Organigrama'}`, m);
      else ok(!m.esta, `${nom}: el ítem NO sale`, m);
      if (nom === 'superadministrador') {
        await ev(`document.querySelector('.nav-grupo-titulo[data-grupo="${m.grupo}"]') && document.querySelector('.nav-grupo-titulo[data-grupo="${m.grupo}"]').click()`); await espera(400);
        await foto('01-menu-superadmin-1280');
      }
    }
    await vista(390, 844, true);
    await entrarComo(ids.ana); await ir('/app/inicio.html', 4200);
    const tj = await ev(`(() => { const c = document.querySelector('#tm-card'); if (!c) return { sinTarjeta: true, html: document.querySelector('#panel-coordinador') ? document.querySelector('#panel-coordinador').innerHTML.slice(0, 300) : 'sin panel' };
      const card = document.querySelector('.pc-card'); const filas = [...c.querySelectorAll('.tm-fila')]; const est = document.querySelector('.pc-estado'); const rojo = c.querySelector('.tm-venc.rojo'); const urg = c.querySelector('.tm-fila.urgente'); const bt = c.querySelector('.tm-boton');
      return { primeraDelCard: card.firstElementChild === c, antesSemaforo: !!est && (c.compareDocumentPosition(est) & 4) === 4, n: filas.length, titulo: c.querySelector('.tm-tit').textContent.trim(), todas: c.querySelector('.tm-todas').textContent, href: c.querySelector('.tm-todas').getAttribute('href'),
        venc: filas.map((f) => f.querySelector('.tm-venc').textContent), rojo: rojo && getComputedStyle(rojo).color, urg: filas.map((f) => f.classList.contains('urgente')), franja: urg && getComputedStyle(urg).borderLeftColor, botones: c.querySelectorAll('.tm-boton').length,
        desborde: document.documentElement.scrollWidth > window.innerWidth, boton: bt && getComputedStyle(bt).height }; })()`);
    ok(tj && tj.n === 3 && tj.primeraDelCard && tj.antesSemaforo && /Mis tareas de dirección/.test(tj.titulo), 'la tarjeta sale arriba del semáforo con 3 tareas', tj);
    const vv = (tj.venc || []).map((x) => x.replace(/\u00a0/g, ' '));
    ok(tj && vv[0] === 'Vencida hace 3 días' && vv[1] === 'Vence hoy' && vv[2] === 'Vence en 9 días', 'etiquetas «Vencida hace 3 días», «Vence hoy», «Vence en 9 días»', tj && tj.venc);
    ok(tj && tj.rojo === 'rgb(214, 58, 58)' && tj.franja === 'rgb(255, 195, 0)' && tj.urg[0] === true && tj.botones === 3, 'vencida en rojo #d63a3a, urgente con franja #FFC300, botón en cada una', tj);
    ok(tj && !tj.desborde && parseFloat(tj.boton) >= 44, 'sin desborde horizontal y botón de al menos 44 px', tj);
    ok(tj && tj.todas.indexOf('Ver todas (') === 0 && tj.href === '/app/mis-tareas-direccion.html', 'enlace «Ver todas (N)»', tj);
    await foto('02-coordinador-inicio-390');
    // marcar: primer toque pide confirmar, segundo marca
    await ev(`document.querySelector('#tm-card .tm-boton').click()`); await espera(300);
    const conf = await ev(`document.querySelector('#tm-card .tm-boton').textContent`);
    ok(/otra vez/.test(conf), 'el primer toque pide confirmar', conf);
    await foto('03-coordinador-confirmar-390');
    await ev(`document.querySelector('#tm-card .tm-boton').click()`); await espera(1800);
    const despues = await ev(`[...document.querySelectorAll('#tm-card .tm-fila')].map((f) => f.querySelector('.tm-t').textContent.slice(0, 20))`);
    ok(!despues.some((t) => /Entregar la rendici/.test(t)) && (await q("SELECT estado FROM tareas_direccion WHERE titulo LIKE 'Entregar la rendición%'"))[0].estado === 'hecha', 'al confirmar queda realizada y sale de la tarjeta', despues);
    await ir('/app/mis-tareas-direccion.html', 2600);
    const vt = await ev(`({ pend: document.querySelectorAll('#lista-pendientes .tm-fila').length, hechas: document.querySelectorAll('#lista-hechas .tm-fila').length, botones: document.querySelectorAll('.tm-boton').length, txt: document.querySelector('#lista-hechas').textContent.replace(/\\s+/g, ' ') })`);
    ok(vt.pend >= 3 && vt.hechas >= 3 && vt.botones === 0 && /Realizada/.test(vt.txt), '«Ver todas»: solo lectura, con pendientes y hechas (sin botones)', vt);
    await foto('04-ver-todas-390');
    // sin tareas: no hay tarjeta
    await q('DELETE FROM tareas_direccion');
    await ir('/app/inicio.html', 3800);
    ok(await ev(`!document.querySelector('#tm-card') && !!document.querySelector('.pc-estado, .pl-vacio')`), 'sin tareas: no se muestra la tarjeta (el resto del Inicio sigue)');
    await foto('05-coordinador-sin-tareas-390');
    // 1280
    await crear({ titulo: 'Reunión con los líderes', responsable_tipo: 'coordinador', responsable_ref_id: ids.ana, fecha_limite: dia(1) });
    await vista(1280, 900, false); await ir('/app/inicio.html', 3500); await foto('06-coordinador-inicio-1280');
    // selector en escritorio, con el menú abierto
    await entrarComo(ids.super); await ir('/tareas-direccion.html', 3000);
    await ev(`(document.querySelector('[data-nueva], #btn-nueva, .td-nueva, button.nueva') || [...document.querySelectorAll('button')].find((b) => /Nueva tarea/.test(b.textContent))).click()`); await espera(900);
    await ev(`document.querySelector('#tdf-resp').click()`); await espera(500);
    const lista = await ev(`[...document.querySelectorAll('#tdf-lista li')].map((l) => l.textContent.trim())`);
    ok(lista.includes('Coord. organizaciones · Olga Organizaciones') && lista.some((l) => /^Coordinador · Ana Coordinadora · Zona183 \(también en Organigrama\)$/.test(l)) && lista.includes('Coordinador · Carlos Gómez') && lista.some((l) => /Carlos Gómez$/.test(l) && /Jefe de prensa/.test(l)), 'el selector muestra los rótulos «Coordinador · Nombre · territorio», «Coord. organizaciones · Nombre» y la marca', lista);
    await foto('07-selector-1280');
  } finally {
    if (navegador) navegador.cerrar();
    await q('DELETE FROM tareas_direccion'); await q('DELETE FROM organigrama_nodos WHERE funciones = ?', [MARCA]);
    await q("DELETE FROM estructura WHERE usuario_id IN (SELECT id FROM usuarios WHERE numero_identificacion LIKE '7183%' OR numero_identificacion LIKE '7.183%')");
    await q("DELETE FROM usuarios WHERE (numero_identificacion LIKE '7183%' OR numero_identificacion LIKE '7.183%') AND es_superadmin = 0"); await q("DELETE FROM territorios WHERE nombre = 'Zona183'");
    servidor.close(); await pool.end();
  }
  console.log(fallos ? `\n${fallos} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
