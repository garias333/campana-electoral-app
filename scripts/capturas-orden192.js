#!/usr/bin/env node
// scripts/capturas-orden192.js — capturas del modal «Editar puesto de votación» (aumentar/disminuir mesas), orden 192.
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada192b SALIDA=/ruta node scripts/capturas-orden192.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba192';
const fs = require('fs'); const path = require('path'); const http = require('http');
const pool = require('../config/db');
const { sembrar, crearApp, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { lanzar, espera } = require('./capturas/navegador');
const SALIDA = process.env.SALIDA || '/tmp/capturas-orden192'; fs.mkdirSync(SALIDA, { recursive: true });
(async () => {
  const CAT = process.env.CATALOGO_DB; const q = async (s, p) => (await pool.query(s, p))[0];
  await q(`CREATE TABLE IF NOT EXISTS ${CAT}.ctc_territorios (id INT PRIMARY KEY, nombre VARCHAR(100), padre_id INT, nivel_id INT, estado VARCHAR(10) DEFAULT 'ACTIVO', codigo_dane VARCHAR(10))`);
  await q(`CREATE TABLE IF NOT EXISTS ${CAT}.ctc_alias (id INT AUTO_INCREMENT PRIMARY KEY, territorio_id INT, alias VARCHAR(100))`);
  await q(`CREATE TABLE IF NOT EXISTS ${CAT}.ctc_puestos_votacion (id INT PRIMARY KEY, nombre VARCHAR(100), municipio_id INT, estado VARCHAR(10) DEFAULT 'ACTIVO', total_mesas INT, direccion VARCHAR(100))`);
  await q(`DELETE FROM ${CAT}.ctc_territorios`); await q(`DELETE FROM ${CAT}.ctc_puestos_votacion`);
  await q(`INSERT INTO ${CAT}.ctc_territorios (id,nombre,padre_id,nivel_id) VALUES (1,'ANTIOQUIA',NULL,2),(2,'PUERTO BERRÍO',1,3)`);
  await q(`INSERT INTO ${CAT}.ctc_puestos_votacion (id,nombre,municipio_id,total_mesas) VALUES (911,'CARCEL',2,4),(912,'VIRGINIAS',2,6),(913,'COLEGIO NUEVO',2,5)`);
  const { ids } = await sembrar(pool);
  await q(`UPDATE configuracion_campana SET departamento='Antioquia', ciudad='Puerto Berrío' WHERE id=1`);
  await q(`DELETE FROM dia_d_puestos_votacion`);
  await q(`INSERT INTO dia_d_puestos_votacion (aspirante_id,nombre,cantidad_mesas,ctc_puesto_id) VALUES (0,'CARCEL',4,911),(0,'VIRGINIAS',6,912),(0,'CENTRO DÍA',7,NULL)`);
  const s = http.createServer(crearApp(pool)); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  const nav = await lanzar(); const pg = await nav.pagina('about:blank'); const { cmd, ev } = pg;
  const ir = async (u) => { await cmd('Page.navigate', { url: u }); await espera(2000); };
  const foto = async (n) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SALIDA, n + '.png'), Buffer.from(r.result.data, 'base64')); };
  const entrar = (c, k) => ev(`fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ${JSON.stringify(c)}, password: ${JSON.stringify(k)}, recordar: false }) }).then(r => r.status)`);
  let fallos = 0; const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? ' → ' + JSON.stringify(x) : '')); } };
  for (const [nom, w, h, mob] of [['1280', 1280, 900, false], ['390x844', 390, 844, true]]) {
    console.log('== ' + nom);
    await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: mob });
    await ir(base + '/login.html'); console.log('login', await entrar('admin.ej@ejemplo.co', CLAVE_ADMIN));
    // 1. Lista de Configuración → Día D: botón «Mesas: N ✎» visible sin desplazar horizontalmente
    await ir(base + '/configuracion.html#diad'); await espera(1500);
    const v = await ev(`(() => { const b = [...document.querySelectorAll('#tbody-puestos-votacion .btn-mesas-puesto')]; const r = b[0] && b[0].getBoundingClientRect(); return { n: b.length, textos: b.map(x => x.textContent.trim()), izq: r && Math.round(r.left), der: r && Math.round(r.right), ancho: window.innerWidth, scrollX: document.documentElement.scrollWidth, ayuda: (document.getElementById('ayuda-mesas-puestos')||{}).innerText }; })()`);
    console.log(JSON.stringify(v));
    ok(v.n === 3 && v.textos.includes('Mesas: 7 ✎'), 'botones «Mesas: N ✎» en las 3 filas', v);
    ok(v.der <= v.ancho && v.izq >= 0, 'el botón cae dentro de la pantalla sin desplazar', v);
    ok(/toque «Mesas» en su fila/.test(v.ayuda), 'línea de ayuda encima de la lista', v.ayuda);
    await ev(`document.getElementById('ayuda-mesas-puestos').scrollIntoView()`); await espera(300);
    await foto(`lista-puestos-${nom}`);
    await ev(`document.querySelectorAll('#tbody-puestos-votacion .btn-mesas-puesto')[0].click()`); await espera(500);
    ok(await ev(`document.getElementById('puesto-form-titulo').textContent === 'Editar puesto de votación' && document.getElementById('overlay-puesto-form').classList.contains('abierto')`), 'el botón abre «Editar puesto de votación»');
    await foto(`boton-abre-modal-${nom}`);
    await ev(`document.getElementById('cerrar-puesto-form').click()`);
    // 2. «Agregar puesto»: desplegable con «ya agregado»; elegir uno abre edición
    await ev(`document.getElementById('btn-nuevo-puesto').click()`); await espera(2500);
    const ops = await ev(`[...document.getElementById('puesto-form-puesto').options].map(o => o.textContent)`);
    console.log(JSON.stringify(ops));
    ok(ops.some(t => /CARCEL — ✓ ya agregado · 4 mesas/.test(t)), 'CARCEL marcado «✓ ya agregado · 4 mesas»', ops);
    ok(ops.some(t => /CENTRO DÍA \(agregado por la campaña\) — ✓ ya agregado · 7 mesas/.test(t)), 'CENTRO DÍA manual marcado en gris con su marca', ops);
    ok(ops.some(t => t === 'COLEGIO NUEVO'), 'COLEGIO NUEVO (sin agregar) sin marca', ops);
    await foto(`agregar-puesto-${nom}`);
    await ev(`(() => { const s = document.getElementById('puesto-form-puesto'); s.value = [...s.options].find(o => /CENTRO/.test(o.textContent)).value; s.dispatchEvent(new Event('change')); })()`); await espera(1200);
    ok(await ev(`document.getElementById('puesto-form-titulo').textContent === 'Editar puesto de votación' && document.getElementById('puesto-form-cantidad-mesas').value === '7' && document.getElementById('puesto-form-nombre').value === 'CENTRO DÍA'`), 'elegir un ya agregado abre «Editar puesto de votación» (7 mesas), no duplica');
    await foto(`elegir-ya-agregado-abre-edicion-${nom}`);
    await ev(`document.getElementById('cerrar-puesto-form').click()`);
    ok((await q('SELECT COUNT(*) n FROM dia_d_puestos_votacion'))[0].n === 3, 'ningún duplicado en la base');
    // 3. Formulario de votantes (escritorio): CENTRO DÍA con mesas 1-7
    await ir(base + '/votantes.html'); await espera(1000);
    await ev(`document.getElementById('btn-nuevo').click()`); await espera(800);
    await ev(`(() => { const d = document.getElementById('input-departamento-votacion-votante'); d.value = 'ANTIOQUIA'; d.dispatchEvent(new Event('change')); const m = document.getElementById('input-municipio-votacion-votante'); m.value = 'PUERTO BERRÍO'; m.dispatchEvent(new Event('change')); })()`); await espera(1500);
    await ev(`document.getElementById('input-puesto-votacion-votante').dispatchEvent(new Event('focus'))`); await espera(1200);
    const pv = await ev(`[...document.getElementById('input-puesto-votacion-votante').options].map(o => o.textContent)`);
    console.log(JSON.stringify(pv));
    ok(pv.includes('CENTRO DÍA (agregado por la campaña)'), 'formulario de votantes: CENTRO DÍA aparece con la marca', pv);
    await ev(`(() => { const s = document.getElementById('input-puesto-votacion-votante'); s.value = 'CENTRO DÍA'; s.dispatchEvent(new Event('change')); })()`); await espera(500);
    const mesa = await ev(`(() => { const m = document.getElementById('input-mesa-votacion-votante'); return { max: m.max, tipo: m.tagName, opciones: m.tagName === 'SELECT' ? [...m.options].map(o => o.value) : null, aviso: (document.getElementById('contador-mesas-votante')||{}).textContent }; })()`);
    console.log(JSON.stringify(mesa));
    ok(mesa.max === '7' || (mesa.opciones && mesa.opciones.filter(Boolean).join() === '1,2,3,4,5,6,7'), 'mesa limitada a 1-7', mesa);
    await ev(`document.getElementById('input-puesto-votacion-votante').scrollIntoView({block:'center'})`); await espera(300);
    await foto(`formulario-votantes-${nom}`);
    await cmd('Network.clearBrowserCookies');
  }
  // 4. Celular (390): formulario de registro
  await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await ir(base + '/login.html'); await entrar('admin.ej@ejemplo.co', CLAVE_ADMIN);
  await ir(base + '/app/registro-votante.html'); await espera(1500);
  const pc = await ev(`[...document.getElementById('f-puesto-votacion').options].map(o => o.textContent)`);
  console.log(JSON.stringify(pc));
  ok(pc.includes('CENTRO DÍA (agregado por la campaña)') && pc.includes('CARCEL'), 'celular: CENTRO DÍA aparece con la marca y CARCEL sin ella', pc);
  await ev(`(() => { const s = document.getElementById('f-puesto-votacion'); s.value = 'CENTRO DÍA'; s.dispatchEvent(new Event('change')); })()`); await espera(500);
  const mc = await ev(`(() => { const m = document.getElementById('f-mesa-votacion'); return m ? { max: m.max, op: m.tagName === 'SELECT' ? [...m.options].map(o => o.value) : null } : null; })()`);
  console.log(JSON.stringify(mc));
  await foto('celular-registro-puesto-manual');
  await nav.cerrar && nav.cerrar(); s.close(); await pool.end();
  console.log(fallos ? `\n${fallos} FALLO(S)` : '\nTODO OK'); process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
