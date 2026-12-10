#!/usr/bin/env node
// scripts/probar-orden202-cdp.js — ORDEN 202, Chromium contra el app.js real:
//   (celular 390×844) un solo grupo «Tareas y Eventos» (Mis tareas de dirección · Mis tareas · Eventos) y el grupo «Día D» aparte, rol por rol;
//   (escritorio 1366×768 y 1280×720) la barra lateral: cada renglón en una sola línea, sin recortes ni barra horizontal.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada202 node scripts/probar-orden202-cdp.js   (base recién inicializada con init-db)
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN, CLAVE_CORREO } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 33660;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden202'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0, conocidas = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 900) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];

(async () => {
  const { ids } = await sembrar(pool);
  const rol = async (n) => (await q('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id;
  const persona = async (nombre, r, cedula, email) => (await q('INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, email, password_hash, rol_id, activo, es_candidato) VALUES (?,?,?,?,?,?,1,?)',
    [nombre, cedula, cedula, email, bcrypt.hashSync(CLAVE_CORREO, 4), await rol(r), r === 'candidato' ? 1 : 0])).insertId;
  ids.testigo = await persona('Teo Testigo Ejemplo', 'testigo', '1066000001', null);
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, 'testigo', ?, 1)", [ids.testigo, ids.coord1]);
  ids.candidato = await persona('Juana Candidata Ejemplo', 'candidato', '1066000002', 'cand@ejemplo.co');
  ids.aspirante = await persona('Ruth Aspirante Ejemplo', 'lider', '1066000003', 'asp@ejemplo.co');
  await q("INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, 'lider', ?, 1)", [ids.aspirante, ids.coord2]);
  await q("INSERT INTO sublicencias (usuario_id, cargo, nombre, activa) VALUES (?, 'concejo', 'Aspirante Prueba', 1)", [ids.aspirante]);
  await q('UPDATE usuarios SET es_superadmin = 0');
  await q('UPDATE usuarios SET es_superadmin = 1 WHERE id = ?', [ids.admin]);   // para que el menú de escritorio salga completo
  for (const k of ['coord1', 'ana', 'sara', 'testigo', 'aspirante']) await sincronizarClaveCelular(pool, ids[k]);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1');
  await q('UPDATE complementos_campana SET activo = 1');                        // TODO encendido: el menú más largo posible
  await q(`INSERT INTO tareas_direccion (titulo, responsable_tipo, responsable_ref_id, responsable_nombre, responsable_cargo, fecha_limite, aviso_activo)
    VALUES ('Entregar el listado de sedes', 'coordinador', ?, 'Marta', 'Coordinadora', DATE_ADD(CURDATE(), INTERVAL 5 DAY), 0)`, [ids.coord1]);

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
    const foto = async (f, completa = true) => {
      const alto = completa ? await p.ev('document.documentElement.scrollHeight') : await p.ev('innerHeight');
      const ancho = await p.ev('innerWidth');
      const r = await p.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80, captureBeyondViewport: completa, clip: { x: 0, y: 0, width: ancho, height: alto, scale: 1 } });
      fs.writeFileSync(path.join(SALIDA, f), Buffer.from(r.result.data, 'base64'));
    };
    const ir = async (ruta, listo) => { await p.cmd('Page.navigate', { url: BASE + ruta }); await espera(500); const v = await hasta(listo || "document.readyState === 'complete'"); await espera(1200); return v; };
    const POST = (ruta, cuerpo, metodo = 'POST') => p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('${ruta}', { method: '${metodo}', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo))} })).then(async r => { await r.text(); return r.status; })`);
    const QUIEN = {
      coordinador: ['login-coordinador', { cedula: '1023456789', clave: '456789' }],
      lider: ['login-celular', { cedula: '1055000001', clave: '000001' }],
      sublider: ['login-celular', { cedula: '1055000006', clave: '000006' }],
      aspirante: ['login-celular', { cedula: '1066000003', clave: '000003' }],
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
      return p.ev(`[...document.querySelectorAll('#menu-app .menu-grupo')].map(g => ({ titulo: g.querySelector('h2').textContent, botones: [...g.querySelectorAll('.menu-boton')].map(a => { const gl = a.querySelector('.globo-tareas'), r = a.getBoundingClientRect();
        return { t: a.querySelector('strong').textContent, href: a.getAttribute('href'), y: Math.round(r.top), x: Math.round(r.left), globo: gl && !gl.hidden ? gl.textContent : null }; }) }))`);
    };
    const nombres = (g) => (g ? g.botones.map((b) => b.t) : []);
    const VIEJOS = ['Tareas de dirección', 'Tareas de campo', 'Eventos', 'Eventos y Día D'];
    const ROLES = ['coordinador', 'lider', 'sublider', 'aspirante', 'admin'];
    const ver = async (marca) => {
      const r = {};
      for (const quien of ROLES) {
        await entrar(quien); const m = await menu(); r[quien] = m;
        const g = m.find((x) => x.titulo === 'Tareas y Eventos'), d = m.find((x) => x.titulo === 'Día D');
        console.log(`  ·    ${marca} ${quien}: «Tareas y Eventos» = [${nombres(g).join(' · ')}]  «Día D» = [${nombres(d).join(' · ')}]  grupos: ${m.map((x) => x.titulo).join(' / ')}`);
        ok(!m.some((x) => VIEJOS.includes(x.titulo)), `${quien}: sin los títulos viejos`, m.map((x) => x.titulo));
        if (g) ok(new Set(g.botones.map((b) => b.y)).size === 1 && g.botones.every((b, i) => !i || b.x > g.botones[i - 1].x), `${quien}: el grupo en una sola fila`, g);
        if (['coordinador', 'lider'].includes(quien)) await foto(`${marca}-${quien}-390.jpg`);
      }
      return r;
    };

    console.log('[Celular] Día D encendido');
    const con = await ver('con-dia-d');
    const grupo = (m, t) => m.find((x) => x.titulo === t);
    ok(nombres(grupo(con.coordinador, 'Tareas y Eventos')).join('|') === 'Mis tareas de dirección|Mis tareas|Eventos', 'coordinador: los tres en orden', con.coordinador);
    ok(grupo(con.coordinador, 'Tareas y Eventos').botones[0].globo === '1', 'coordinador: el globo de dirección sigue', grupo(con.coordinador, 'Tareas y Eventos'));
    const tit = con.coordinador.map((x) => x.titulo);
    ok(tit[0] === 'Líderes' && tit[1] === 'Tareas y Eventos' && tit[2] === 'Día D' && tit.indexOf('Material de apoyo') > 2, 'coordinador: Líderes · Tareas y Eventos · Día D · … · Material de apoyo', tit);
    for (const quien of ['lider', 'sublider']) ok(nombres(grupo(con[quien], 'Tareas y Eventos')).join('|') === 'Mis tareas|Eventos', `${quien}: dos botones`, con[quien]);
    ok(nombres(grupo(con.admin, 'Tareas y Eventos')).join('|') === 'Eventos', 'admin: solo «Eventos»', con.admin);
    for (const quien of ['coordinador', 'admin']) ok(!!grupo(con[quien], 'Día D') && !nombres(grupo(con[quien], 'Tareas y Eventos')).some((x) => /Día D|votar/.test(x)), `${quien}: «Día D» aparte`);
    await entrar('testigo'); await ir('/app/inicio.html', "location.pathname === '/app/dia-d.html'");
    ok(await p.ev("location.pathname === '/app/dia-d.html' && !document.getElementById('menu-app')"), 'testigo: va a su pantalla, sin menú');
    await entrar('candidato'); await ir('/app/inicio.html', "location.pathname === '/app/candidato.html'");
    await ir('/app/candidato-mas.html', "document.querySelectorAll('.menu-grupo').length > 1");
    const cand = await p.ev("[...document.querySelectorAll('.menu-grupo h2')].map(h => h.textContent)");
    ok(!cand.includes('Tareas y Eventos'), 'candidato: su app propia, sin el grupo', cand);

    console.log('\n[Celular] Día D apagado');
    await q("UPDATE complementos_campana SET activo = 0 WHERE clave = 'dia_d'");
    const sin = await ver('sin-dia-d');
    for (const quien of ROLES) ok(!grupo(sin[quien], 'Día D') && nombres(grupo(sin[quien], 'Tareas y Eventos')).join() === nombres(grupo(con[quien], 'Tareas y Eventos')).join(), `${quien}: sin «Día D» y el grupo igual`, sin[quien].map((x) => x.titulo));
    console.log('\n[Celular] «Tareas» apagado');
    await q("UPDATE complementos_campana SET activo = 0 WHERE clave = 'tareas'");
    await entrar('coordinador'); let m = await menu();
    ok(nombres(grupo(m, 'Tareas y Eventos')).join('|') === 'Mis tareas de dirección|Eventos', 'coordinador sin «Tareas»: quedan los otros dos', m);
    await q('UPDATE complementos_campana SET activo = 1');

    console.log('\n[Escritorio] la barra lateral');
    for (const [w, h] of [[1366, 768], [1280, 720]]) {
      await pantalla(w, h, false); await entrar('admin');
      await ir('/configuracion.html#permisos', "document.querySelectorAll('.sidebar nav a').length > 10");
      const barra = await p.ev("document.querySelector('.sidebar').getBoundingClientRect().width");
      // Se abre cada grupo y se mide cada renglón en reposo, activo (negrita) y con el cursor encima (sangría mayor); 15 px de más para la barra de desplazamiento de Windows.
      const medir = await p.ev(`(() => {
        const s = document.querySelector('.sidebar'); s.style.width = (s.getBoundingClientRect().width - 15) + 'px';
        const est = document.createElement('style'); est.textContent = '*{transition:none!important} .sidebar nav a.nav-sub-link{padding-left:36px!important} .sidebar .nav-grupo-titulo{padding-left:12px!important}'; document.head.appendChild(est);
        document.querySelectorAll('.nav-submenu').forEach(x => x.classList.add('abierto'));
        const filas = [...s.querySelectorAll('nav a, .nav-grupo-titulo')];
        const ref = filas.find(a => a.textContent.trim() === 'Usuarios'), altoSub = ref.getBoundingClientRect().height;
        const r = filas.map(a => { const antes = a.classList.contains('activo'); a.classList.add('activo'); const t = a.querySelector('.nav-texto, .nav-grupo-texto');
          const rg = document.createRange(); rg.selectNodeContents(t);
          const x = { t: t.textContent.trim(), sub: a.classList.contains('nav-sub-link'), alto: a.getBoundingClientRect().height, falta: t.scrollWidth - t.clientWidth, pide: Math.ceil(rg.getBoundingClientRect().width + (t.getBoundingClientRect().left - a.getBoundingClientRect().left) + parseFloat(getComputedStyle(a).paddingRight)), title: a.title };
          if (!antes) a.classList.remove('activo'); return x; });
        s.style.width = ''; est.remove();
        return { altoSub, r, caben: r.reduce((m, x) => Math.max(m, x.pide), 0), margen: parseFloat(getComputedStyle(s).paddingLeft) * 2, fuente: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ' ' + f.weight) };
      })()`);
      const largo = medir.r.slice().sort((a, b) => b.pide - a.pide)[0];
      console.log(`  ·    ${w}×${h}: barra ${barra}px; renglón más ancho «${largo.t}» pide ${largo.pide}px + ${medir.margen}px de márgenes + 15px = ${largo.pide + medir.margen + 15}px; ${medir.r.length} renglones`);
      console.log('  ·    fuentes cargadas: ' + [...new Set(medir.fuente)].join(', '));
      const dobles = medir.r.filter((x) => x.sub && Math.abs(x.alto - medir.altoSub) > 1);
      ok(dobles.length === 0, `${w}: cada ítem de submenú mide lo mismo que «Usuarios» (${medir.altoSub}px)`, dobles);
      ok(medir.r.filter((x) => !x.sub).every((x) => x.alto < medir.altoSub + 6), `${w}: los renglones principales en una línea`, medir.r.filter((x) => !x.sub));
      ok(medir.r.every((x) => x.falta <= 0), `${w}: ninguno recortado con «…»`, medir.r.filter((x) => x.falta > 0));
      ok(medir.r.every((x) => x.title), `${w}: todos con title`);
      await ir('/configuracion.html#permisos', "!!document.querySelector('.sidebar nav a.activo')");
      ok(await p.ev("document.querySelector('.sidebar nav a.activo').textContent.trim() === 'Asignación de permisos' && !!document.querySelector('.nav-submenu.abierto a.activo')"), `${w}: «Asignación de permisos» activo con CONFIGURACIÓN abierta`);
      await p.ev("document.querySelector('.sidebar nav a.activo').scrollIntoView({ block: 'center' })"); await espera(300);
      await foto(`barra-configuracion-${w}.jpg`, false);
      const paginas = await p.ev("[...new Set([...document.querySelectorAll('.sidebar nav a[data-nav-href]')].map(a => a.getAttribute('href')))]");
      const anchas = [];
      for (const ruta of paginas) {
        const n0 = p.avisos.length, r0 = p.respuestas.length;
        await ir(ruta, "!!document.querySelector('.app-shell.con-barra')");
        if (p.avisos.length > n0 && /^\/(configuracion\.html#diad|testigos\.html)$/.test(ruta)) conocidas += p.avisos.length - n0;
        else if (p.avisos.length > n0) console.log('  ·    excepción en ' + ruta + ': ' + JSON.stringify(p.respuestas.slice(r0).filter(y => y.status >= 400).map(y => y.status + ' ' + y.url.replace(BASE, ''))));
        const x = await p.ev("({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth })");
        if (x.s > x.c) anchas.push({ ruta, ...x });
      }
      ok(anchas.length === 0, `${w}: sin barra horizontal en las ${paginas.length} pantallas del menú`, anchas);
    }
    ok(await p.ev("(() => { const d = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /^menu-cache:.*:\\d+$/.test(k)))); return d.v.startsWith('202.1/') && d.nav.includes('nav-texto'); })()"), 'la barra guardada en localStorage lleva la versión nueva (202.1)');
    // Sin catálogo territorial en la base de prueba, «Puestos de votación» y «Testigos» reciben 500/503: son las únicas excepciones admitidas.
    const raras = p.avisos.length - conocidas;
    ok(raras === 0, 'sin otras excepciones de JavaScript', p.avisos);
  } catch (e) { fallos++; console.log('  EXCEPCIÓN', e); }
  finally { if (nav) nav.cerrar(); srv.kill('SIGKILL'); licencias.close(); await pool.end(); }
  console.log(fallos ? `\n${fallos} FALLO(S)` : '\nTODO BIEN'); console.log('Capturas en ' + SALIDA); process.exit(fallos ? 1 : 0);
})();
