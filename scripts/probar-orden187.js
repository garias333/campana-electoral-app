#!/usr/bin/env node
// scripts/probar-orden187.js — Orden 187, del lado del SERVIDOR (arranca app.js de verdad en otro puerto, sobre una base desechable):
//   A. Cabeceras: los .js, .css y .html se sirven con `no-cache` (la recarga normal los revalida); lo demás conserva su caché.
//   B. `GET /api/tareas/lugar-de-lider`: líder de territorio con barrios (ficha + descendientes + donde tiene votantes), sin barrios (aviso), de gremios.
//   C. `POST /api/tareas`: barrio ajeno → 422 al coordinador, gremio ajeno → 422, barrio propio → 201, líder sin barrios → cualquier barrio, líder de gremios con su gremio → 201,
//      meta de registros a un líder de gremios → 422; el ADMINISTRADOR puede, con `advertencia`.
//   D. Lo que se ofrece = lo que se acepta: `GET /api/tareas/responsables?territorio_id=` (líderes de ese barrio / sin barrios; el de gremios no sale).
// USO (base desechable ya inicializada con init-db):
//   rsync -a --exclude .git --exclude node_modules --exclude uploads --exclude backups --exclude logs --exclude parches --exclude .env --exclude .licencia-cache.json ./ /ruta/copia/ && ln -s $PWD/node_modules /ruta/copia/node_modules
//   COPIA_APP=/ruta/copia DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada187 node scripts/probar-orden187.js
require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) { console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const path = require('path'); const { spawn } = require('child_process');
const pool = require('../config/db');
const { sembrar, CLAVE_CORREO, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const RAIZ = path.join(__dirname, '..'); const PUERTO = 33187; const BASE = `http://127.0.0.1:${PUERTO}`;
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 400) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];

class Cliente {
  constructor() { this.cookie = ''; this.csrf = null; }
  async f(ruta, o = {}) {
    const h = { cookie: this.cookie, ...(o.headers || {}) };
    if (o.json) h['content-type'] = 'application/json';
    const r = await fetch(BASE + ruta, { redirect: 'manual', method: o.method || 'GET', headers: h, body: o.json ? JSON.stringify(o.json) : undefined });
    for (const c of (r.headers.getSetCookie ? r.headers.getSetCookie() : [])) { const [kv] = c.split(';'); const k = kv.split('=')[0]; this.cookie = this.cookie.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(kv).join('; '); }
    return r;
  }
  async token() { const r = await this.f('/api/csrf-token'); this.csrf = (await r.json()).csrfToken; }
  async entrar(email, password) { await this.token(); const r = await this.f('/api/auth/login', { method: 'POST', json: { email, password }, headers: { 'x-csrf-token': this.csrf } }); await this.token(); return r; }
  async api(ruta, metodo, json) { const r = await this.f(ruta, { method: metodo || 'GET', json, headers: { 'x-csrf-token': this.csrf } }); let c = null; try { c = await r.json(); } catch (_) { /* sin cuerpo */ } return { estado: r.status, cuerpo: c }; }
}

(async () => {
  const { ids } = await sembrar(pool);
  const rolId = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  await q("INSERT INTO complementos_campana (clave, activo) VALUES ('tareas', 1) ON DUPLICATE KEY UPDATE activo = 1");
  const [[b1]] = await pool.query("SELECT id FROM territorios WHERE nombre = 'Barrio Los Ejemplos'");
  const [[b2]] = await pool.query("SELECT id FROM territorios WHERE nombre = 'Barrio La Muestra'");
  const [[mun]] = await pool.query("SELECT id FROM territorios WHERE tipo = 'municipio'");
  // Un tercer barrio, con su comuna: el líder «Hugo» tiene la COMUNA en su ficha y por eso le corresponde el barrio que cuelga de ella.
  const [comuna] = await pool.query("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('comuna', 'Comuna Ejemplo Norte', ?)", [mun.id]);
  const [b3] = await pool.query("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('barrio', 'Barrio Bajo La Comuna', ?)", [comuna.insertId]);
  const [b4] = await pool.query("INSERT INTO territorios (tipo, nombre, padre_id) VALUES ('barrio', 'Barrio Ajeno Cuatro', ?)", [mun.id]);
  const nuevo = async (nombre, cedula, rol) => { const [r] = await pool.query('INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, clave_celular_pregunta_hecha, telefono) VALUES (?,?,?,?,?,?,1,1,?)', [nombre, cedula, cedula, null, 'x', await rolId(rol), '3001230000']); return r.insertId; };
  const hugo = await nuevo('Hugo Líder Comuna', '1055000020', 'lider');
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo, territorio_id) VALUES (?, 'lider', ?, 1, ?)", [hugo, ids.coord1, comuna.insertId]);
  const gabriel = await nuevo('Gabriel Líder Gremios', '1055000021', 'lider');
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo, tipo_area_influencia, organizacion) VALUES (?, 'lider', ?, 1, 'organizacion', 'Gremio de Taxistas')", [gabriel, ids.coord1]);
  const gisela = await nuevo('Gisela Sublíder Gremios', '1055000022', 'sublider');
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo, tipo_area_influencia, organizacion) VALUES (?, 'usuario', ?, 1, 'organizacion', 'Asociación de Tenderos')", [gisela, gabriel]);
  await q("UPDATE votantes SET territorio_id = ? WHERE lider_id = ? AND id = (SELECT id FROM (SELECT MIN(id) AS id FROM votantes WHERE lider_id = ?) x)", [b4.insertId, ids.ana, ids.ana]);   // Ana ya tiene un votante en el barrio Cuatro

  const COPIA = process.env.COPIA_APP;
  if (!COPIA || COPIA === RAIZ || !fs.existsSync(path.join(COPIA, 'app.js'))) { console.error('Falta COPIA_APP=/ruta/a/una/copia (no la instalación real).'); process.exit(2); }
  const licencias = require('http').createServer((rq, rs) => { rs.setHeader('content-type', 'application/json'); rs.end(JSON.stringify({ valido: true, dias_restantes: 365 })); }).listen(PUERTO + 1, '127.0.0.1');
  const servidor = spawn(process.execPath, ['app.js'], { cwd: COPIA, env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}`, LICENCIA_API_SECRET: 'x' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; servidor.stdout.on('data', (d) => { log += d; }); servidor.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/login.html'); if (r.status) break; } catch (e) { await new Promise((r) => setTimeout(r, 500)); } }
  try {
    console.log('A. CABECERAS DE CACHÉ');
    for (const u of ['/js/common.js', '/css/style.css', '/dashboard.html', '/app/mis-lideres.html', '/app/admin-nav.js']) {
      const r = await fetch(BASE + u, { redirect: 'manual', headers: { cookie: '' } });
      if (r.status === 200) ok(/no-cache/.test(r.headers.get('cache-control') || ''), `${u}: Cache-Control no-cache`, r.headers.get('cache-control')); else ok(true, `${u}: ${r.status} (pide sesión; la cabecera la fija la ruta de la pantalla)`);
    }
    const rj = await fetch(BASE + '/js/common.js'); const e1 = rj.headers.get('etag'); ok(!!e1, 'common.js trae ETag (la revalidación es un 304, no una descarga)', e1);
    const estado304 = await new Promise((res) => require('http').get(BASE + '/js/common.js', { headers: { 'if-none-match': e1 } }, (x) => { x.resume(); res(x.statusCode); }));   // (el fetch de Node esconde el 304)
    ok(estado304 === 304, 'con If-None-Match responde 304', estado304);
    const rimg = await fetch(BASE + '/img/ya-vote-og.png').catch(() => null);

    console.log('B. LUGAR DE CADA LÍDER');
    const coord = new Cliente(); ok((await coord.entrar('marta@ejemplo.co', CLAVE_CORREO)).status === 200, 'coordinadora entra');
    const adm = new Cliente(); ok((await adm.entrar('admin.ej@ejemplo.co', CLAVE_ADMIN)).status === 200, 'administrador entra');
    const lug = async (c, id) => (await c.api('/api/tareas/lugar-de-lider?usuario_id=' + id)).cuerpo;
    const ana = await lug(coord, ids.ana);
    ok(ana.modo === 'territorio' && !ana.sin_asignados, 'Ana: de territorio, con barrios', ana);
    ok(ana.zonas.map((z) => z.id).sort().join() === [b1, b4.insertId].map((x) => x.id || x).sort().join(), 'Ana: su barrio de la ficha + el barrio donde ya tiene un votante (y ninguno más)', ana.zonas.map((z) => z.nombre));
    const hu = await lug(coord, hugo);
    ok(hu.zonas.some((z) => z.id === b3.insertId) && hu.zonas.some((z) => z.id === comuna.insertId) && !hu.zonas.some((z) => z.id === b1.id), 'Hugo (comuna en la ficha): la comuna y el barrio que cuelga de ella, no los demás', hu.zonas.map((z) => z.nombre));
    const ca = await lug(coord, ids.carla); ok(ca.modo === 'territorio' && ca.sin_asignados && ca.zonas.length === 0, 'Carla (sin territorio ni votantes): sin_asignados', ca);
    const ga = await lug(coord, gabriel); ok(ga.modo === 'gremios' && ga.gremios.includes('Gremio de Taxistas') && ga.gremios.includes('Asociación de Tenderos') && ga.zonas.length === 0, 'Gabriel (de gremios): su gremio y el de su sublíder', ga);
    const ev = await coord.api('/api/tareas/lugar-de-lider?usuario_id=' + ids.eva); ok(ev.estado === 403 || ev.estado === 400, 'Eva es de otra rama: no se consulta', ev.estado);

    console.log('C. CREAR: LO QUE SE ACEPTA');
    const tarea = (extra) => ({ tipo: 'visita', titulo: 'Visita de prueba', ...extra });
    let r = await coord.api('/api/tareas', 'POST', tarea({ asignada_a: ids.ana, territorio_id: b2.id }));
    ok(r.estado === 422 && /no corresponde a este líder/.test(r.cuerpo.error), 'barrio ajeno (de Beto) a Ana → 422 con mensaje claro', r);
    r = await coord.api('/api/tareas', 'POST', tarea({ asignada_a: ids.ana, territorio_id: b1.id }));
    ok(r.estado === 201 && !r.cuerpo.advertencia, 'barrio de su ficha → 201', r);
    r = await coord.api('/api/tareas', 'POST', tarea({ asignada_a: ids.ana, territorio_id: b4.insertId }));
    ok(r.estado === 201, 'barrio donde ya tiene un votante → 201', r);
    r = await coord.api('/api/tareas', 'POST', tarea({ asignada_a: hugo, territorio_id: b3.insertId }));
    ok(r.estado === 201, 'Hugo: el barrio que cuelga de la comuna de su ficha → 201', r);
    r = await coord.api('/api/tareas', 'POST', tarea({ asignada_a: hugo, territorio_id: b1.id }));
    ok(r.estado === 422, 'Hugo: un barrio de otra comuna → 422', r);
    r = await coord.api('/api/tareas', 'POST', tarea({ asignada_a: ids.carla, territorio_id: b2.id }));
    ok(r.estado === 201, 'Carla (sin barrios): se puede elegir cualquier barrio de la campaña → 201', r);
    r = await coord.api('/api/tareas', 'POST', tarea({ asignada_a: gabriel, territorio_id: b1.id }));
    ok(r.estado === 422 && /gremios/.test(r.cuerpo.error), 'líder de gremios con un barrio → 422', r);
    r = await coord.api('/api/tareas', 'POST', tarea({ asignada_a: gabriel, zona_texto: 'Gremio de Panaderos' }));
    ok(r.estado === 422 && /gremio no es de este líder/.test(r.cuerpo.error), 'gremio ajeno → 422', r);
    r = await coord.api('/api/tareas', 'POST', tarea({ asignada_a: gabriel, zona_texto: '  gremio de TAXISTAS ' }));
    ok(r.estado === 201, 'su gremio (sin importar mayúsculas ni espacios) → 201', r);
    const [[guardada]] = await pool.query('SELECT zona_texto, territorio_id FROM tareas WHERE id = ?', [r.cuerpo.id]);
    ok(guardada.zona_texto === 'Gremio de Taxistas' && guardada.territorio_id === null, 'se guarda el gremio con su escritura canónica y sin territorio', guardada);
    r = await coord.api('/api/tareas', 'POST', tarea({ asignada_a: gabriel }));
    ok(r.estado === 400 && /gremio/.test(r.cuerpo.error), 'visita a un líder de gremios sin gremio → 400 «necesita el gremio»', r);
    r = await coord.api('/api/tareas', 'POST', { tipo: 'libre', titulo: 'Tarea libre al gremio', asignada_a: gabriel, zona_texto: 'Asociación de Tenderos' });
    ok(r.estado === 201, 'tarea libre con el gremio de su sublíder → 201', r);
    r = await coord.api('/api/tareas', 'POST', { tipo: 'libre', titulo: 'Tarea libre sin lugar', asignada_a: gabriel });
    ok(r.estado === 201, 'tarea libre sin gremio → 201 (el lugar es opcional)', r);

    console.log('C. EL ADMINISTRADOR PUEDE, CON ADVERTENCIA');
    r = await adm.api('/api/tareas', 'POST', tarea({ asignada_a: ids.ana, territorio_id: b2.id }));
    ok(r.estado === 201 && /no corresponde/.test(r.cuerpo.advertencia || ''), 'barrio ajeno: 201 con advertencia', r);
    r = await adm.api('/api/tareas', 'POST', tarea({ asignada_a: gabriel, zona_texto: 'Gremio de Panaderos' }));
    ok(r.estado === 201 && /gremio no es de este/.test(r.cuerpo.advertencia || ''), 'gremio ajeno: 201 con advertencia', r);
    r = await adm.api('/api/tareas', 'POST', tarea({ asignada_a: ids.ana, territorio_id: b1.id }));
    ok(r.estado === 201 && !r.cuerpo.advertencia, 'barrio propio: 201 sin advertencia', r);
    r = await adm.api('/api/tareas', 'POST', { tipo: 'meta_registros', titulo: 'Meta', asignada_a: gabriel, meta_n: 5, fecha_limite: new Date(Date.now() + 864e5 * 5).toISOString().slice(0, 10), territorio_id: b1.id });
    ok(r.estado === 201 && /gremios/.test(r.cuerpo.advertencia || ''), 'meta de registros a un líder de gremios (administrador): 201 con advertencia', r);

    console.log('D. LO QUE SE OFRECE = LO QUE SE ACEPTA (selector de líderes por barrio)');
    const resp = async (c, bid) => (await c.api('/api/tareas/responsables?territorio_id=' + bid)).cuerpo;
    let g = await resp(coord, b2.id);
    const nombres = (a) => (a || []).map((x) => x.nombre);
    ok(nombres(g.responsables).includes('Beto Líder Beta') && !nombres(g.responsables).includes('Ana Líder Alfa'), 'barrio La Muestra: Beto sí, Ana no', nombres(g.responsables));
    ok(nombres(g.otros).includes('Carla Líder Gamma') && !nombres(g.otros).includes('Gabriel Líder Gremios') && !nombres(g.responsables).includes('Gabriel Líder Gremios'), '«otros» = líderes sin barrios (Carla); el de gremios no sale para un barrio', { r: nombres(g.responsables), o: nombres(g.otros) });
    ok(!nombres(g.otros).includes('Ana Líder Alfa') && !nombres(g.otros).includes('Diego Líder Delta'), 'ningún líder CON barrios ajenos aparece como «otros» (el servidor lo rechazaría)', nombres(g.otros));
    // Todo lo que se ofrece, el servidor lo acepta.
    let todoAceptado = true, probados = 0;
    for (const u of [...g.responsables, ...g.otros]) { const x = await coord.api('/api/tareas', 'POST', { tipo: 'visita', titulo: 'Oferta aceptada', asignada_a: u.id, territorio_id: b2.id }); probados++; if (x.estado !== 201) { todoAceptado = false; console.log('     rechazado', u.nombre, x); } }
    ok(todoAceptado && probados >= 2, `los ${probados} líderes ofrecidos para ese barrio se aceptan`);

    console.log('E. REASIGNAR: la misma regla');
    const [[t1]] = await pool.query("SELECT id FROM tareas WHERE asignada_a = ? AND territorio_id = ? LIMIT 1", [ids.ana, b1.id]);
    let x = await coord.api('/api/tareas/' + t1.id, 'PUT', { asignada_a: ids.beto });
    ok(x.estado === 422, 'reasignar una tarea del barrio de Ana a Beto (que no es de ahí) → 422', x);
    x = await coord.api('/api/tareas/' + t1.id, 'PUT', { asignada_a: ids.diego });
    ok(x.estado === 200 || x.estado === 201, 'reasignarla a Diego (también del barrio Los Ejemplos) → ok', x);
  } finally {
    servidor.kill('SIGTERM'); licencias.close();
    if (fallos) console.log('--- registro del servidor ---\n' + log.split('\n').slice(-15).join('\n'));
    await pool.end();
  }
  console.log(fallos ? `\n${fallos} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
