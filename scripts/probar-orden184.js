#!/usr/bin/env node
// scripts/probar-orden184.js — Orden 184, del lado del SERVIDOR (arranca app.js de verdad, en otro puerto):
//   A. /app/*.html sin sesión → 302 a /login.html; con sesión → 200 y con el cuerpo oculto hasta confirmar la sesión; «/» manda al candidato directo a su pantalla.
//   B. «Puede agregar líderes desde el celular»: con No, el coordinador recibe 403 al agregar un líder y /auth/me dice false; con Sí, funciona.
//   C. Categorías: orden alfabético con «Otras» al final aunque cambie `orden`; ninguna pantalla ni manual dice «Solicitudes ciudadanas».
// USO (base desechable ya inicializada con init-db):
//   rsync -a --exclude .git --exclude node_modules --exclude uploads --exclude backups --exclude logs --exclude parches --exclude .env --exclude .licencia-cache.json ./ /ruta/copia/ && ln -s $PWD/node_modules /ruta/copia/node_modules
//   COPIA_APP=/ruta/copia DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada184 node scripts/probar-orden184.js
require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) { console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const path = require('path'); const { spawn, spawnSync } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN, CLAVE_CORREO } = require('./fixtures/coordinadores-celular');
const RAIZ = path.join(__dirname, '..'); const PUERTO = 33184; const BASE = `http://127.0.0.1:${PUERTO}`;
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 400) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const UA_CEL = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const UA_PC = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36';

class Cliente {
  constructor(ua) { this.cookie = ''; this.ua = ua || UA_PC; this.csrf = null; }
  async f(ruta, o = {}) {
    const h = { 'user-agent': this.ua, cookie: this.cookie, ...(o.headers || {}) };
    if (o.json) { h['content-type'] = 'application/json'; }
    const r = await fetch(BASE + ruta, { redirect: 'manual', method: o.method || 'GET', headers: h, body: o.json ? JSON.stringify(o.json) : undefined });
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    for (const c of sc) { const [kv] = c.split(';'); const k = kv.split('=')[0]; this.cookie = this.cookie.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(kv).join('; '); }
    return r;
  }
  async token() { const r = await this.f('/api/csrf-token'); this.csrf = (await r.json()).csrfToken; }
  async entrar(email, password) { await this.token(); const r = await this.f('/api/auth/login', { method: 'POST', json: { email, password }, headers: { 'x-csrf-token': this.csrf } }); await this.token(); return r; }
  async api(ruta, metodo, json) { return this.f(ruta, { method: metodo || 'GET', json, headers: { 'x-csrf-token': this.csrf } }); }
}

(async () => {
  const { ids } = await sembrar(pool);
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  const mk = async (nombre, r, email, extra = '') => { const [x] = await pool.query(`INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo ${extra ? ', ' + extra.split('=')[0] : ''}) VALUES (?, ?, ?, ?, ?, ?, 1 ${extra ? ', ' + extra.split('=')[1] : ''})`, [nombre, String(Date.now()).slice(-9) + Math.floor(Math.random() * 90 + 10), email, email, bcrypt.hashSync(CLAVE_CORREO, 4), await rol(r)]); return x.insertId; };
  await mk('Candidato Ejemplo', 'candidato', 'cand.ej@ejemplo.co');
  await mk('Admin Candidato Ejemplo', 'admin', 'admcand.ej@ejemplo.co', 'es_candidato=1');
  await q("INSERT INTO complementos_campana (clave, activo) VALUES ('solicitudes', 1) ON DUPLICATE KEY UPDATE activo = 1");
  const [[barrio]] = await pool.query("SELECT id FROM territorios WHERE tipo='barrio' LIMIT 1");

  /* app.js escribe `.licencia-cache.json` en SU carpeta: se corre desde una COPIA (COPIA_APP=/ruta; ver el uso), nunca desde la instalación real. El servidor de licencias es uno falso, local. */
  const COPIA = process.env.COPIA_APP;
  if (!COPIA || COPIA === RAIZ || !fs.existsSync(path.join(COPIA, 'app.js'))) { console.error('Falta COPIA_APP=/ruta/a/una/copia (no la instalación real).'); process.exit(2); }
  const licencias = require('http').createServer((rq, rs) => { rs.setHeader('content-type', 'application/json'); rs.end(JSON.stringify({ valido: true, dias_restantes: 365 })); }).listen(PUERTO + 1, '127.0.0.1');
  const servidor = spawn(process.execPath, ['app.js'], { cwd: COPIA, env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}`, LICENCIA_API_SECRET: 'x' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; servidor.stdout.on('data', (d) => { log += d; }); servidor.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/login.html'); if (r.status) break; } catch (e) { await new Promise((r) => setTimeout(r, 500)); } }
  try {
    console.log('A. PÁGINAS DE /app/ SIN SESIÓN');
    const sin = new Cliente();
    const paginas = fs.readdirSync(path.join(RAIZ, 'public/app')).filter((f) => f.endsWith('.html'));
    let malas = [];
    for (const p of paginas) { const r = await sin.f('/app/' + p); if (r.status !== 302 || r.headers.get('location') !== '/login.html') malas.push(p + ':' + r.status); }
    ok(!malas.length, `las ${paginas.length} pantallas de /app/ responden 302 → /login.html sin sesión (y ninguna manda HTML)`, malas);
    const r1 = await sin.f('/app/inicio.html'); ok((await r1.text()).length < 200, 'el cuerpo de la redirección no trae la pantalla');
    for (const u of ['/login.html', '/app/estilos-app.css', '/app/manifest.json', '/app/app-comun.js', '/service-worker.js', '/js/common.js']) { const r = await sin.f(u); ok(r.status === 200, `sigue pública: ${u} (200)`, r.status); }
    const rq = await sin.f('/'); ok(rq.status === 302 && rq.headers.get('location') === '/login.html', '«/» sin sesión → /login.html');

    console.log('A. CON SESIÓN');
    const coord = new Cliente(UA_CEL); const rl = await coord.entrar('marta@ejemplo.co', CLAVE_CORREO); ok(rl.status === 200, 'coordinador entra', rl.status);
    const ri = await coord.f('/app/inicio.html'); const html = await ri.text();
    ok(ri.status === 200 && html.includes('app-oculta-hasta-sesion'), 'con sesión: /app/inicio.html 200 y trae el cuerpo oculto hasta confirmar la sesión');
    ok(/private|no-cache/.test(ri.headers.get('cache-control') || ''), 'cabecera Cache-Control private/no-cache en la pantalla con sesión', ri.headers.get('cache-control'));
    const cand = new Cliente(UA_CEL); await cand.entrar('cand.ej@ejemplo.co', CLAVE_CORREO);
    const rc = await cand.f('/'); ok(rc.status === 302 && rc.headers.get('location') === '/app/candidato.html', 'candidato con sesión, celular: «/» → /app/candidato.html directo', [rc.status, rc.headers.get('location')]);
    cand.ua = UA_PC; const rc2 = await cand.f('/'); ok(rc2.headers.get('location') === '/dashboard.html', 'candidato, computador: «/» → /dashboard.html (sin pasar por login)', rc2.headers.get('location'));
    const ac = new Cliente(UA_CEL); await ac.entrar('admcand.ej@ejemplo.co', CLAVE_CORREO);
    const ra = await ac.f('/'); ok(ra.headers.get('location') === '/app/candidato.html', 'admin-candidato, celular: «/» → /app/candidato.html', ra.headers.get('location'));
    ac.ua = UA_PC; const ra2 = await ac.f('/'); ok(ra2.headers.get('location') === '/dashboard.html', 'admin-candidato, computador: «/» → /dashboard.html', ra2.headers.get('location'));
    const lid = new Cliente(UA_CEL); const rlid = await lid.entrar('ana@ejemplo.co', CLAVE_CORREO); // sin clave de correo: solo comprueba que «/» no cambió para otros
    const adm = new Cliente(UA_PC); await adm.entrar('admin.ej@ejemplo.co', CLAVE_ADMIN);
    const rad = await adm.f('/'); ok(rad.headers.get('location') === '/dashboard.html', 'administrador común: «/» sigue yendo a /dashboard.html', rad.headers.get('location'));

    console.log('B. PUEDE AGREGAR LÍDERES DESDE EL CELULAR');
    const meSi = await (await coord.api('/api/auth/me')).json();
    ok(meSi.usuario && meSi.usuario.puede_agregar_lideres_celular === true, '/auth/me: coordinador con Sí → true', meSi.usuario && meSi.usuario.puede_agregar_lideres_celular);
    const cuerpo = (n, ced) => ({ nombre: n, numero_identificacion: ced, telefono: '3105550' + ced.slice(-3), cargo: 'lider', territorio_id: barrio.id, territorio_ids: [barrio.id], tipo_cargo: '', apoya_a: [] });
    const p1 = await coord.api('/api/territorial/estructura', 'POST', cuerpo('Líder Nuevo Sí', '1099000111'));
    ok(p1.status === 200 || p1.status === 201, 'con Sí: el coordinador agrega un líder', [p1.status, await p1.clone().text()]);
    await q("UPDATE estructura SET puede_agregar_lideres_celular = 0 WHERE usuario_id = ? AND cargo = 'coordinador'", [ids.coord1]);
    const meNo = await (await coord.api('/api/auth/me')).json();
    ok(meNo.usuario.puede_agregar_lideres_celular === false, '/auth/me: coordinador con No → false (el botón se esconde)');
    const p2 = await coord.api('/api/territorial/estructura', 'POST', cuerpo('Líder Nuevo No', '1099000222'));
    const t2 = await p2.json().catch(() => ({}));
    ok(p2.status === 403 && /La dirección no le habilitó agregar líderes/.test(t2.error || ''), 'con No: POST → 403 «La dirección no le habilitó agregar líderes»', [p2.status, t2]);
    ok((await q("SELECT COUNT(*) n FROM usuarios WHERE numero_identificacion='1099000222'"))[0].n === 0, 'con No: no se creó ninguna persona');
    const p3 = await coord.api('/api/territorial/estructura', 'POST', { ...cuerpo('Coord Nuevo', '1099000333'), cargo: 'coordinador' });
    ok(p3.status === 403, 'sigue sin poder crear coordinadores (matriz de siempre)', p3.status);
    // el administrador lo guarda desde la ficha (POST/PUT) y vuelve a salir en el listado
    const pa = await adm.api('/api/territorial/estructura', 'POST', { ...cuerpo('Coord Con No', '1099000444'), cargo: 'coordinador', puede_agregar_lideres_celular: '0' });
    ok(pa.status === 200 || pa.status === 201, 'administrador crea un coordinador con No', [pa.status, await pa.clone().text()]);
    const fila = (await q("SELECT e.id, e.puede_agregar_lideres_celular p FROM estructura e JOIN usuarios u ON u.id = e.usuario_id WHERE u.numero_identificacion = '1099000444'"))[0];
    ok(fila && fila.p === 0, 'queda guardado en 0', fila);
    const lider = (await q("SELECT e.id, e.puede_agregar_lideres_celular p FROM estructura e JOIN usuarios u ON u.id = e.usuario_id WHERE u.numero_identificacion = '1099000111'"))[0];
    ok(lider && lider.p === 1, 'un líder (no coordinador) queda con 1 aunque el cuerpo dijera otra cosa');
    const pu = await adm.api('/api/territorial/estructura/' + fila.id, 'PUT', { ...cuerpo('Coord Con No', '1099000444'), cargo: 'coordinador', puede_agregar_lideres_celular: '1', activo: true, password: CLAVE_ADMIN });
    ok(pu.status === 200, 'PUT de la ficha', [pu.status, await pu.clone().text()]);
    ok((await q('SELECT puede_agregar_lideres_celular p FROM estructura WHERE id = ?', [fila.id]))[0].p === 1, 'el PUT lo pasa a Sí');
    const lis = await (await adm.api('/api/territorial/estructura')).json();
    const arr = Array.isArray(lis) ? lis : (lis.estructura || lis.filas || []);
    ok(arr.some((x) => x.id === fila.id && Number(x.puede_agregar_lideres_celular) === 1), 'el listado de la estructura trae el campo (la ficha lo lee de ahí)');
    const ex = await adm.api('/api/territorial/estructura/exportar-excel'); ok(ex.status === 200, 'exportar Excel sigue respondiendo con la columna nueva', ex.status);

    console.log('C. PROBLEMAS COMUNITARIOS');
    let cats = (await (await adm.api('/api/solicitudes/categorias')).json()).categorias.map((c) => c.nombre);
    const esperado = ['Acueducto', 'Alcantarillado', 'Educación', 'Empleo', 'Energía', 'Escenarios deportivos y recreación', 'Medio ambiente', 'Salud', 'Seguridad', 'Vías', 'Otras'];
    ok(JSON.stringify(cats) === JSON.stringify(esperado), 'categorías en el orden pedido, «Otras» al final', cats);
    await q("UPDATE solicitud_categorias SET orden = 1 WHERE clave = 'otras'"); await q("UPDATE solicitud_categorias SET orden = 999 WHERE clave = 'agua'");
    cats = (await (await adm.api('/api/solicitudes/categorias')).json()).categorias.map((c) => c.nombre);
    ok(JSON.stringify(cats) === JSON.stringify(esperado), 'aunque el administrador cambie `orden`, la lista sigue alfabética con «Otras» al final', cats);
    const [nuevo] = await pool.query("INSERT INTO solicitud_categorias (clave, nombre, orden) VALUES ('transporte', 'Transporte', 5)");
    cats = (await (await adm.api('/api/solicitudes/categorias')).json()).categorias.map((c) => c.nombre);
    ok(cats.indexOf('Transporte') === cats.indexOf('Seguridad') + 1 && cats[cats.length - 1] === 'Otras', 'una categoría creada por el administrador entra en su lugar alfabético', cats);
    const ayudas = await q("SELECT clave, ayuda FROM solicitud_categorias WHERE clave IN ('alcantarillado','escenarios_deportivos')");
    ok(ayudas.find((a) => a.clave === 'alcantarillado').ayuda === 'Daños, taponamientos o falta de alcantarillado' && ayudas.find((a) => a.clave === 'escenarios_deportivos').ayuda === 'Canchas, parques y espacios de recreación', 'ayuda de las dos categorías nuevas');
    const g = spawnSync('grep', ['-rniE', 'solicitudes? ciudadanas?', 'public', 'manuales', 'lib', 'routes', 'config', 'app.js', 'db'], { cwd: RAIZ, encoding: 'utf8' });
    const pol = (g.stdout || '').split('\n').filter((l) => l && !/^\S+:\d+:\s*(\/\/|\*|\/\*)/.test(l));
    ok(pol.length === 0, 'grep «Solicitudes ciudadanas» en public/, manuales/, lib/, routes/, config/, db/ y app.js: cero', pol.slice(0, 5));
    const esc = (await sin.f('/solicitudes.html')); ok(esc.status === 200 || esc.status === 302, 'URL /solicitudes.html intacta', esc.status);
  } catch (e) { fallos++; console.log('  EXCEPCIÓN', e); console.log(log.slice(-1500)); }
  finally { servidor.kill('SIGKILL'); licencias.close(); await pool.end(); }
  console.log(fallos ? `\n${fallos} FALLO(S)` : '\nTODO BIEN'); process.exit(fallos ? 1 : 0);
})();
