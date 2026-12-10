#!/usr/bin/env node
// scripts/probar-orden196-cdp.js — ORDEN 196: (A) «Agregar líder» del coordinador (celular) muestra «Autorización de datos»; (B) micrófonos en «Reportar un problema».
// El reconocimiento de voz se SIMULA (se inyecta un SpeechRecognition falso y se le entrega el resultado): no se prueba la voz real.
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada196 SALIDA=~/capturas-orden196 node scripts/probar-orden196-cdp.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 33521; const BASE = `http://127.0.0.1:${PUERTO}`;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden196'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 600) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];

/* Reconocedor falso: `start()` deja la instancia en window.__rec para entregarle el resultado desde la prueba. */
const VOZ_FALSA = `window.__abiertas = [];
  window.webkitSpeechRecognition = window.SpeechRecognition = function () { const r = this; r.start = () => { window.__rec = r; window.__abiertas.push(r.lang); setTimeout(() => r.onstart && r.onstart(), 0); }; r.stop = () => setTimeout(() => r.onend && r.onend(), 0); };
  window.__abrir = []; window.open = (u) => { const v = { location: { set href(x) { window.__abrir.push(x); } }, close() {} }; if (u) window.__abrir.push(u); return v; };`;
const SIN_VOZ = 'delete window.SpeechRecognition; delete window.webkitSpeechRecognition; window.SpeechRecognition = window.webkitSpeechRecognition = undefined;';

(async () => {
  const { ids } = await sembrar(pool);
  await sincronizarClaveCelular(pool, ids.coord1);
  await q("INSERT INTO complementos_campana (clave, activo) VALUES ('solicitudes', 1) ON DUPLICATE KEY UPDATE activo = 1");
  await q("UPDATE estructura SET puede_agregar_lideres_celular = 1 WHERE usuario_id = ?", [ids.coord1]);
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 1, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}` }, stdio: 'ignore' });
  let arriba = false; for (let i = 0; i < 80 && !arriba; i++) { try { arriba = !!(await fetch(BASE + '/login.html')).status; } catch (e) { await espera(500); } }
  if (!arriba) throw new Error('no arrancó app.js');
  const nav = await lanzar();
  try {
    const abrirPagina = async (guion) => {
      const pg = await nav.pagina('about:blank');
      await pg.cmd('Page.addScriptToEvaluateOnNewDocument', { source: guion });
      await pg.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      pg.hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await pg.ev(expr); if (v) return v; } catch (_) { /* cargando */ } await espera(150); } return null; };
      pg.ir = async (u) => { await pg.cmd('Page.navigate', { url: BASE + u }); await espera(900); };
      pg.foto = async (f) => fs.writeFileSync(path.join(SALIDA, f), Buffer.from((await pg.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).result.data, 'base64'));
      pg.entrar = async (ruta, cuerpo) => {
        await pg.cmd('Network.clearBrowserCookies'); await pg.ir('/login.html');
        return pg.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/auth/${ruta}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo))} })).then(r => r.status)`);
      };
      return pg;
    };
    const p = await abrirPagina(VOZ_FALSA);

    console.log('\n[A] Coordinador por cédula → Agregar líder');
    ok(await p.entrar('login-coordinador', { cedula: '1023456789', clave: '456789' }) === 200, 'entra por cédula y clave');
    const llenar = async (cedula, nombre, tel) => {
      await p.ir('/app/inicio.html');
      await p.ir('/territorial.html?app=1&volver=/app/mis-lideres.html#nuevo');
      await p.hasta("document.getElementById('overlay-form').classList.contains('abierto') && document.querySelector('.wz-paso') && document.getElementById('categoria-fija-coord')"); await espera(2000);
      await p.ev(`(() => { const f = document.getElementById('form-estructura'); const poner = (s, v) => { const e = f.querySelector(s); if (!e) return; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
        poner('[name=numero_identificacion]', '${cedula}'); poner('[name=nombre]', '${nombre}'); poner('[name=telefono]', '${tel}'); poner('[name=area]', 'urbano'); poner('#input-barrio-persona', 'Barrio Los Ejemplos'); })()`);
      for (let i = 0; i < 4; i++) {
        await p.ev("document.querySelectorAll('#form-estructura select').forEach((s) => { if (!s.value && s.offsetParent !== null && s.options.length > 1) { s.value = [...s.options].find((o) => o.value)?.value || ''; s.dispatchEvent(new Event('change', { bubbles: true })); } })");
        await espera(500); await p.ev("document.querySelector('.wz-sig').click()"); await espera(500);
      }
    };
    // Orden 198: la sección es ahora el bloque «Autorización de la persona»; el envío por WhatsApp está dentro de su panel.
    const leerSeccion = () => p.ev(`(() => { if (document.getElementById('aut-bloque-wa').hidden) document.getElementById('aut-modo-wa').click(); const t = document.querySelector('.ap-titulo'); const b = document.getElementById('bloque-autorizacion-datos-persona'); const v = (e) => !!e && e.offsetParent !== null;
      return { paso: document.getElementById('wz-num').innerText, titulo: v(t) ? t.innerText : null, estado: v(b) ? b.querySelector('[data-aut=estado]').innerText : null,
        botones: [...b.querySelectorAll('button')].filter(v).map((x) => x.innerText.trim()), ancho: document.documentElement.scrollWidth <= 391 }; })()`);
    p.respuestas.length = 0; p.avisos.length = 0;
    await llenar('1099000096', 'Lina Con Autorizacion', '3104712806');
    const s = await leerSeccion();
    ok(/paso 5 de 5/i.test(s.paso) && /autorización de la persona/i.test(s.titulo || ''), 'en el último paso se ve «Autorización de la persona»', s);
    ok(/Pendiente de firma/.test(s.estado || '') && s.botones.some((x) => /Abrir WhatsApp y enviar/.test(x)) && s.botones.includes('Copiar enlace'), 'con el estado y los botones del formulario completo', s);
    ok(s.ancho, 'sin desplazamiento horizontal');
    await p.ev("document.getElementById('bloque-autorizacion-datos-persona').scrollIntoView({ block: 'end' })"); await espera(400);
    await p.foto('1-coordinador-autorizacion-390.jpg');
    await p.ev("document.querySelector('#bloque-autorizacion-datos-persona [data-aut=enviar]').click()");
    const url = await p.hasta('window.__abrir.find((u) => /wa\\.me/.test(u))');
    ok(/^https:\/\/wa\.me\/573104712806\?text=/.test(url || ''), '«Enviar autorización» guarda al líder y abre WhatsApp a su celular', url);
    const fila = () => q(`SELECT e.id, e.supervisor_id, e.cargo, a.estado, a.canal_envio, a.enviada_en, a.enviado_por, a.enviado_por_nombre, a.firmada_en, a.politica_version, a.autoriza_whatsapp
                            FROM estructura e JOIN usuarios u ON u.id = e.usuario_id LEFT JOIN autorizaciones_datos a ON a.persona_tipo = 'estructura' AND a.persona_id = e.id WHERE u.numero_identificacion = '1099000096'`).then((r) => r[0]);
    let f = await fila();
    ok(f && f.cargo === 'lider' && f.supervisor_id === ids.coord1 && f.estado === 'pendiente' && f.canal_envio === 'whatsapp' && !!f.enviada_en && f.enviado_por === ids.coord1 && f.enviado_por_nombre === 'Marta Coordinadora Ejemplo',
      'en la BD: líder de Marta, enlace pendiente, con fecha y quién lo envió', f);
    const malos = p.respuestas.filter((x) => x.status >= 400 && !/\/api\/catalogo\//.test(x.url))   // el catálogo no existe en la base de prueba.map((x) => x.status + ' ' + x.url.replace(BASE, ''));
    ok(!malos.length && !p.avisos.length, 'sin errores de consola ni respuestas 4xx/5xx', { malos, avisos: p.avisos });

    console.log('\n[A2] La persona firma el enlace → Estructura deja de decir «Sin autorización»');
    const token = /\/a\/([A-Za-z0-9_-]{22})/.exec(decodeURIComponent(url || ''))[1];
    await p.ir('/a/' + token); await p.hasta("!!document.getElementById('btn-firmar')");
    const firmo = await p.ev(`(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 100; const x = c.getContext('2d'); x.lineWidth = 3; x.beginPath(); x.moveTo(10, 60); x.bezierCurveTo(80, 0, 160, 100, 290, 30); x.stroke();
      return fetch('/a/${token}', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ autoriza: true, whatsapp: true, firma: c.toDataURL('image/png') }) }).then((r) => r.text().then((t) => r.status + ' ' + t)); })()`);
    f = await fila();
    ok(f.estado === 'firmada' && !!f.firmada_en && !!f.politica_version && f.autoriza_whatsapp === 1, 'queda firmada, con fecha, versión de la política y canal WhatsApp', { firmo, f });
    const estado = await p.ev("fetch('/api/territorial/estructura').then((r) => r.json())");
    const enLista = (Array.isArray(estado) ? estado : estado.estructura || []).find((e) => e.id === f.id);
    ok(enLista && enLista.autorizacion_estado === 'firmada', 'la lista de Estructura la entrega como «Firmada»', enLista && enLista.autorizacion_estado);

    console.log('\n[A3] No es obligatoria (igual que para el administrador): Guardar sin enviarla crea al líder');
    await llenar('1099000097', 'Luis Sin Enlace', '3104712807');
    await p.ev("document.getElementById('btn-guardar-estructura').click()");
    ok(await p.hasta("!!document.querySelector('.wz-exito.visible')"), 'dice «Guardado»');
    const [sin] = await q("SELECT COUNT(a.id) n FROM estructura e JOIN usuarios u ON u.id = e.usuario_id LEFT JOIN autorizaciones_datos a ON a.persona_tipo = 'estructura' AND a.persona_id = e.id WHERE u.numero_identificacion = '1099000097' GROUP BY e.id");
    ok(sin && Number(sin.n) === 0, 'y queda sin autorización', sin);

    console.log('\n[A4] El administrador en el celular sigue como estaba; en el computador conserva su pestaña');
    ok(await p.entrar('login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }) === 200, 'entra el administrador');
    await p.ir('/territorial.html?app=1#nuevo'); await p.hasta("document.querySelector('.wz-paso')"); await espera(2000);
    ok(await p.ev("getComputedStyle(document.getElementById('bloque-autorizacion-datos-persona')).display === 'none'"), 'administrador en modo app: sin la sección');
    await p.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await p.ir('/territorial.html'); await p.hasta("document.querySelectorAll('[data-aut=enviar]').length === 1");
    ok(await p.ev("!document.documentElement.classList.contains('modo-app') && document.querySelectorAll('[data-aut=enviar]').length === 1"), 'computador: la pestaña sigue montada una sola vez');
    await p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

    console.log('\n[B] Micrófonos en «Reportar un problema»');
    ok(await p.entrar('login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }) === 200, 'sesión');
    const marcado = (sel) => p.ev(`(() => { const c = document.querySelector('${sel}'); const caja = c.parentElement; const b = caja.querySelector('.btn-dictado'); const e = getComputedStyle(b);
      return { caja: caja.className, primero: caja.firstElementChild === b, boton: b.outerHTML.replace(/ (title|aria-label)="[^"]*"/g, ''), aviso: caja.nextElementSibling.className,
        estilo: [e.width, e.height, e.backgroundColor, e.borderRadius, e.fontSize, e.borderTopWidth, e.boxShadow].join(' | ') }; })()`);
    await p.ir('/app/registro-votante.html'); await p.hasta("!!document.querySelector('#f-telefono') && !!document.querySelector('.btn-dictado')"); await espera(1500);
    await p.ev("(() => { let e = document.getElementById('f-nombre'); while (e) { if (e.hidden) e.hidden = false; e = e.parentElement; } })()");
    const patron = await marcado('#f-nombre');
    await p.ir('/app/solicitud-nueva.html'); await p.hasta("document.querySelectorAll('.btn-dictado').length === 3 && document.querySelectorAll('#categorias button').length > 0"); await espera(800);
    const dictar = async (sel, texto) => {
      await p.ev(`document.querySelector('${sel}').parentElement.querySelector('.btn-dictado').click()`); await espera(120);
      const oyendo = await p.ev(`document.querySelector('${sel}').parentElement.querySelector('.btn-dictado').classList.contains('oyendo')`);
      await p.ev(`window.__rec.onresult({ results: [[{ transcript: ${JSON.stringify(texto)} }]] }); window.__rec.onend()`); await espera(100);
      return { oyendo, valor: await p.ev(`document.querySelector('${sel}').value`), sigue: await p.ev(`!!document.querySelector('${sel}').parentElement.querySelector('.btn-dictado.oyendo')`) };
    };
    const comparar = async (sel, nombre) => { const m = await marcado(sel); ok(m.caja === patron.caja && m.primero && m.boton === patron.boton && m.aviso === patron.aviso && m.estilo === patron.estilo, `«${nombre}»: mismo marcado, clases y estilo que el de votantes`, { m, patron }); };
    await p.ev("document.querySelector('#categorias button').click()");
    await comparar('#f-descripcion', 'Cuenta la necesidad');
    await p.ev("document.getElementById('f-descripcion').value = 'Hay un hueco grande.'");
    let d = await dictar('#f-descripcion', 'queda frente a la escuela');
    ok(d.oyendo && !d.sigue && d.valor === 'Hay un hueco grande. Queda frente a la escuela', 'dictado AGREGA al texto; botón grabando → detenido', d);
    d = await dictar('#f-descripcion', 'de la vereda');
    ok(d.valor === 'Hay un hueco grande. Queda frente a la escuela de la vereda', 'a mitad de frase no pone mayúscula', d.valor);
    await p.foto('2-problema-microfono-necesidad-390.jpg');
    await p.ev("document.getElementById('btn-siguiente').click(); document.getElementById('btn-siguiente').click()"); await espera(300);
    await p.ev("(() => { const b = document.getElementById('f-barrio'); b.value = 'Barrio Los Ejemplos'; b.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('btn-siguiente').click(); })()"); await espera(300);
    await p.ev("document.getElementById('f-autoriza').click()"); await espera(300);
    await comparar('#f-nombre', 'Nombre');
    await comparar('#f-telefono', 'Teléfono celular');
    d = await dictar('#f-nombre', 'MARÍA DE LA CRUZ Y PEÑA');
    ok(d.valor === 'María de la Cruz y Peña', 'nombre en nombre propio (de, la, y en minúscula)', d.valor);
    d = await dictar('#f-telefono', 'tres uno cero cuatro siete uno dos ocho cero seis');
    ok(d.valor === '310 471 2806', 'celular dictado en palabras → solo cifras (con el formato de votantes)', d.valor);
    d = await dictar('#f-telefono', '310 471 2806');
    ok(d.valor === '310 471 2806', 'celular dictado en cifras', d.valor);
    d = await dictar('#f-telefono', '+57 310 471 2806');
    ok(d.valor === '310 471 2806', 'con el 57 delante, no se pierde la última cifra', d.valor);
    d = await dictar('#f-telefono', 'no sé el número');
    ok(d.valor === '310 471 2806' && /Se oyó/.test(await p.ev("document.getElementById('f-telefono').parentElement.nextElementSibling.textContent")), 'sin cifras: no borra y avisa lo que oyó', d.valor);
    await p.foto('3-problema-microfonos-nombre-celular-390.jpg');
    await p.ev("(() => { const t = document.getElementById('f-telefono'); t.value = '31047'; t.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('btn-siguiente').click(); })()"); await espera(500);
    ok(await p.ev("/celular de 10 dígitos/.test(document.getElementById('formulario').textContent)"), 'celular incompleto: pide 10 dígitos');
    await dictar('#f-telefono', '3104712806');
    await p.ev("document.getElementById('btn-siguiente').click()"); await p.hasta("document.getElementById('hecho').style.display === 'block'");
    const [sol] = await q('SELECT descripcion, ciudadano_nombre, ciudadano_telefono FROM solicitudes ORDER BY id DESC LIMIT 1');
    ok(sol && sol.ciudadano_nombre === 'María de la Cruz y Peña' && sol.ciudadano_telefono === '3104712806' && /escuela/.test(sol.descripcion), 'el problema se guarda con el nombre y el celular en 10 cifras', sol);

    console.log('\n[B2] Navegador sin dictado');
    const s2 = await abrirPagina(SIN_VOZ);
    await s2.ir('/app/solicitud-nueva.html'); await s2.hasta("document.querySelectorAll('#categorias button').length > 0"); await espera(800);
    ok(await s2.ev("document.querySelectorAll('.btn-dictado').length === 0 && !!document.getElementById('f-descripcion')"), 'no aparece ningún micrófono');
  } finally {
    srv.kill('SIGTERM'); await new Promise((r) => { srv.on('exit', r); setTimeout(r, 4000); }); licencias.close(); try { nav.cerrar(); } catch (_) { /* */ }
  }
  console.log(fallos ? `\n${fallos} FALLAS` : '\nTODO OK'); await pool.end(); process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR en la prueba:', e); process.exit(1); });
