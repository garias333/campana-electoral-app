#!/usr/bin/env node
// scripts/probar-orden198-cdp.js — ORDEN 198: el bloque único «Autorización de la persona» en «Agregar líder» (coordinador) y «Nuevo registro» (líder: votante y sublíder).
// USO: DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada198 SALIDA=~/capturas-orden198 node scripts/probar-orden198-cdp.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = 'secreto-de-prueba'; process.env.LICENCIA_DOMINIO = 'campana.prueba'; process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn } = require('child_process');
const pool = require('../config/db');
const { sembrar, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');
const { sincronizarClaveCelular } = require('../lib/claveCelular');
const { lanzar, espera } = require('./capturas/navegador');
const PUERTO = Number(process.env.PUERTO_PRUEBA) || 33598; const BASE = `http://127.0.0.1:${PUERTO}`;
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden198'); fs.mkdirSync(SALIDA, { recursive: true });
let fallos = 0;
const ok = (c, t, x) => { if (c) console.log('  ok   ' + t); else { fallos++; console.log('  FALLA ' + t + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 600) : '')); } };
const q = async (s, p) => (await pool.query(s, p))[0];
const GUION = `window.__abrir = []; window.open = (u) => { const v = { location: { set href(x) { window.__abrir.push(x); } }, close() {} }; if (u) window.__abrir.push(u); return v; };
  window.__copiado = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copiado.push(t); } } });`;
const TAMANOS = [[360, 740], [390, 844]];

(async () => {
  const { ids } = await sembrar(pool);
  await sincronizarClaveCelular(pool, ids.coord1);
  await sincronizarClaveCelular(pool, ids.ana);
  await q('UPDATE usuarios SET clave_celular_pregunta_hecha = 1');
  await q('UPDATE estructura SET puede_agregar_lideres_celular = 1 WHERE usuario_id = ?', [ids.coord1]);
  const licencias = http.createServer((a, b) => { b.setHeader('content-type', 'application/json'); b.end('{"valido":true,"dias_restantes":365}'); }).listen(PUERTO + 1, '127.0.0.1');
  const srv = spawn(process.execPath, ['app.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PUERTO), NODE_ENV: 'development', LICENCIA_SERVIDOR_URL: `http://127.0.0.1:${PUERTO + 1}` }, stdio: 'ignore' });
  let arriba = false; for (let i = 0; i < 80 && !arriba; i++) { try { arriba = !!(await fetch(BASE + '/login.html')).status; } catch (e) { await espera(500); } }
  if (!arriba) throw new Error('no arrancó app.js');
  const nav = await lanzar();
  try {
    const p = await nav.pagina('about:blank');
    await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: GUION });
    const medidas = (w, h) => p.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    const hasta = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await p.ev(expr); if (v) return v; } catch (_) { /* cargando */ } await espera(150); } return null; };
    const ir = async (u) => { await p.cmd('Page.navigate', { url: 'about:blank' }); await espera(250); await p.cmd('Page.navigate', { url: BASE + u }); await espera(900); };
    const foto = async (f) => fs.writeFileSync(path.join(SALIDA, f), Buffer.from((await p.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).result.data, 'base64'));
    const entrar = async (ruta, cuerpo) => { await p.cmd('Network.clearBrowserCookies'); await ir('/login.html');
      return p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/auth/${ruta}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: ${JSON.stringify(JSON.stringify(cuerpo))} })).then(r => r.status)`); };
    const clic = async (sel) => { await p.ev(`document.querySelector(${JSON.stringify(sel)}).click()`); await espera(300); };

    const estado = () => p.ev(`(() => { const r = document.getElementById('ap-raiz'); const caja = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.width * 10) / 10, Math.round(b.height * 10) / 10]; };
      const v = (e) => !!e && e.offsetParent !== null;
      return { titulo: r.querySelector('.ap-titulo').innerText, color: getComputedStyle(r.querySelector('.ap-titulo')).color,
        paneles: [...r.querySelectorAll('.ap-panel')].filter(v).map((x) => x.dataset.apPanel), guia: v(r.querySelector('.ap-guia')),
        botones: [...r.querySelectorAll('.ap-btn')].map((b) => ({ t: b.innerText.trim(), caja: caja(b), activo: b.classList.contains('activo'), opacidad: getComputedStyle(b).opacity, fondo: getComputedStyle(b).backgroundColor, sombra: getComputedStyle(b).boxShadow, letra: getComputedStyle(b).fontSize, radio: getComputedStyle(b).borderRadius, corta: b.querySelector('span').scrollHeight > b.clientHeight })),
        medios: [...r.querySelectorAll('.ap-medio')].filter(v).map(caja), ancho: document.documentElement.scrollWidth <= innerWidth + 1 }; })()`);
    const iguales = (cajas) => cajas.every((c) => Math.abs(c[0] - cajas[0][0]) <= 1 && Math.abs(c[1] - cajas[0][1]) <= 1);

    /* Los cuatro estados del bloque, con sus medidas y capturas. `pie` es la barra Atrás/Guardar. */
    const cuatroEstados = async (quien, w, h, pie) => {
      const verArriba = async () => { await p.ev("document.querySelector('.ap-titulo').scrollIntoView({ block: 'start' })"); await espera(250); };
      const barra = () => p.ev(`(() => { const bs = [...document.querySelectorAll('${pie} button')].filter((b) => b.offsetParent !== null && getComputedStyle(b).visibility !== 'hidden');
        return bs.length > 0 && bs.every((b) => { const r = b.getBoundingClientRect(); const en = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.top >= 0 && r.bottom <= innerHeight + 0.5 && (en === b || b.contains(en)); }); })()`);
      await verArriba();
      let e = await estado();
      ok(e.titulo === 'Autorización de la persona' && e.color === 'rgb(8, 66, 152)' && !e.paneles.length && e.guia, `${quien} ${w}: inicial sin panel, con «Toque una opción»`, e);
      ok(e.botones.length === 3 && iguales(e.botones.map((b) => b.caja)) && Math.abs(e.botones[0].caja[1] - 62) <= 1 && e.botones.every((b) => b.letra === '17px' && b.radio === '14px' && !b.corta), `${quien} ${w}: tres botones iguales de 62 px`, e.botones);
      ok(e.botones[0].fondo === 'rgb(255, 195, 0)' && e.botones[1].fondo === 'rgb(37, 211, 102)' && e.botones[2].fondo === 'rgb(255, 255, 255)', `${quien} ${w}: colores (WhatsApp rgb(37, 211, 102))`, e.botones.map((b) => b.fondo));
      ok(e.ancho && await barra(), `${quien} ${w}: sin desplazamiento horizontal y barra visible`);
      await foto(`${quien}-1-inicial-${w}x${h}.jpg`);
      for (const [i, id, panel, nombre] of [[0, '#aut-modo-aqui', 'firmar', 'firmar'], [1, '#aut-modo-wa', 'whatsapp', 'whatsapp'], [2, '#btn-ver-politica', 'politica', 'politica']]) {
        await clic(id); await verArriba(); e = await estado();
        ok(e.paneles.join() === panel && e.botones[i].activo && /inset/.test(e.botones[i].sombra) && e.botones.every((b, j) => j === i ? b.opacidad === '1' : b.opacidad === '0.55'), `${quien} ${w}: «${nombre}» abre solo su panel y marca el botón`, e);
        ok(await barra(), `${quien} ${w}: barra visible con el panel «${nombre}»`);
        if (panel === 'firmar') ok(e.medios.length === 3 && iguales(e.medios) && Math.abs(e.medios[0][1] - 64) <= 1, `${quien} ${w}: tres medios iguales de 64 px`, e.medios);
        await foto(`${quien}-${i + 2}-${nombre}-${w}x${h}.jpg`);
      }
      const pol = await p.ev("(() => { const t = document.getElementById('texto-politica'); return { largo: t.textContent.length, alto: t.getBoundingClientRect().height, rueda: t.scrollHeight > t.clientHeight }; })()");
      ok(pol.largo > 500 && pol.alto <= 231 && pol.rueda, `${quien} ${w}: la política va en su caja con scroll propio`, pol);
      await clic('#ap-ya-lei'); e = await estado();
      ok(e.paneles.join() === 'firmar' && e.botones[0].activo, `${quien} ${w}: «Ya la leí · Volver» abre Firmar`, e.paneles);
      await clic('#aut-modo-aqui'); e = await estado();
      ok(!e.paneles.length && e.guia, `${quien} ${w}: tocar el mismo botón lo cierra`, e.paneles);
    };

    const firmar = async (quien, pie) => {
      await p.ev("document.getElementById('lienzo-firma').scrollIntoView({ block: 'center' })"); await espera(300);
      const caja = () => p.ev("(() => { const r = document.getElementById('lienzo-firma').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })()");
      const c = await caja();
      const toque = (type, x, y) => p.cmd('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: c[0] + x, y: c[1] + y }] });
      await toque('touchStart', 20, c[3] / 2);
      for (let i = 1; i <= 12; i++) await toque('touchMove', 20 + i * 18, c[3] / 2 + (i % 2 ? 45 : -45));
      await toque('touchEnd'); await espera(300);
      const d = await caja();
      const e = await p.ev("(() => ({ t: document.getElementById('firma-estado').textContent, abajo: document.querySelector('" + pie + "').getBoundingClientRect().bottom, alto: innerHeight }))()");
      ok(/Firmado/.test(e.t) && Math.abs(c[1] - d[1]) <= 1 && e.abajo <= e.alto + 0.5, `${quien}: firma con el dedo, la caja no se mueve y la barra sigue a la vista`, { c, d, e });
    };

    /* ---------------- coordinador → Agregar líder ---------------- */
    const abrirLider = async (cedula, nombre, tel) => {
      await ir('/territorial.html?app=1&volver=/app/mis-lideres.html#nuevo');
      await hasta("document.getElementById('overlay-form').classList.contains('abierto') && !!document.querySelector('.wz-paso') && !!document.getElementById('categoria-fija-coord')"); await espera(2000);
      await p.ev(`(() => { const f = document.getElementById('form-estructura'); const poner = (s, v) => { const e = f.querySelector(s); if (!e) return; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
        poner('[name=numero_identificacion]', '${cedula}'); poner('[name=nombre]', '${nombre}'); poner('[name=telefono]', '${tel}'); poner('[name=area]', 'urbano'); poner('#input-barrio-persona', 'Barrio Los Ejemplos'); })()`);
      for (let i = 0; i < 4; i++) {
        await p.ev("document.querySelectorAll('#form-estructura select').forEach((s) => { if (!s.value && s.offsetParent !== null && s.options.length > 1) { s.value = [...s.options].find((o) => o.value)?.value || ''; s.dispatchEvent(new Event('change', { bubbles: true })); } })");
        await espera(500); await clic('.wz-sig');
      }
    };
    const filaEst = (cedula) => q(`SELECT e.id, e.cargo, e.supervisor_id, a.estado, a.canal_envio, a.enviada_en, a.enviado_por, a.firmada_en, a.politica_version, a.politica_version_ok, a.autoriza_whatsapp, a.autoriza_sms, a.autoriza_email, LENGTH(a.firma_png) AS firma
      FROM estructura e JOIN usuarios u ON u.id = e.usuario_id LEFT JOIN autorizaciones_datos a ON a.persona_tipo = 'estructura' AND a.persona_id = e.id WHERE u.numero_identificacion = ?`, [cedula]);
    const guardado = () => hasta("!!document.querySelector('.wz-exito.visible') && document.getElementById('wz-exito-texto').textContent");

    console.log('\n[A] Coordinador → Agregar líder');
    ok(await entrar('login-coordinador', { cedula: '1023456789', clave: '456789' }) === 200, 'entra el coordinador');
    p.avisos.length = 0;
    for (const [w, h] of TAMANOS) {
      await medidas(w, h); await abrirLider(`10990${w}1`, 'Lina Firma Aqui', '3104712806');
      ok(/paso 5 de 5/i.test(await p.ev("document.getElementById('wz-num').innerText")), `coordinador ${w}: está en el paso 5`);
      await cuatroEstados('coordinador', w, h, '.wz-pie');
    }
    // A medias: casilla sin firma → no guarda y abre Firmar
    await clic('#aut-modo-aqui'); await clic('#f-consentimiento'); await clic('#aut-modo-aqui'); await clic('#btn-guardar-estructura'); await espera(500);
    let a = await p.ev("({ aviso: document.getElementById('form-error').textContent, paso: document.getElementById('wz-num').innerText, firmar: !document.getElementById('aut-bloque-aqui').hidden })");
    ok(/Falta la firma/.test(a.aviso) && a.firmar && /5 de 5/i.test(a.paso) && !(await filaEst('109903901')).length, 'casilla sin firma: avisa, abre Firmar y no guarda', a);
    await clic('label.ap-medio:nth-child(3)'); await clic('label.ap-medio:nth-child(1)');
    ok(await p.ev("getComputedStyle(document.querySelector('label.ap-medio:nth-child(3)')).backgroundColor === 'rgb(231, 239, 252)' && getComputedStyle(document.querySelector('label.ap-medio:nth-child(3)')).borderColor === 'rgb(11, 94, 215)'"), 'medio marcado: borde y fondo azules (toda la caja se toca)');
    await firmar('coordinador', '.wz-pie');
    await foto('coordinador-5-firmado-390x844.jpg');
    await clic('#btn-guardar-estructura');
    let texto = await guardado();
    ok(/^Registro creado/.test(texto || '') && /Autorización firmada y guardada/.test(texto || ''), '«Guardado» con la autorización firmada', texto);
    let f = (await filaEst('109903901'))[0];
    ok(f && f.cargo === 'lider' && f.supervisor_id === ids.coord1 && f.estado === 'firmada' && !!f.firmada_en && !!f.politica_version && f.politica_version_ok === 1 && f.autoriza_whatsapp === 1 && f.autoriza_email === 1 && f.autoriza_sms === 0 && f.firma > 500 && f.enviada_en === null && f.enviado_por === ids.coord1,
      'en la BD: firmada, con versión, medios y firma; sin fecha de envío', f);
    const lista = await p.ev(`fetch('/api/territorial/estructura/${f.id}/autorizacion').then((r) => r.json())`);
    ok(lista.estado === 'firmada' && lista.via === 'pantalla', 'estado: firmada en pantalla', lista);
    const constancia = await p.ev(`fetch('/api/territorial/estructura/${f.id}/autorizacion/constancia').then((r) => r.text())`);
    ok(/Firma en pantalla al registrar/.test(constancia) && !/Enlace enviado/.test(constancia) && /<img src="data:image\/png/.test(constancia), 'la constancia dice «Firma en pantalla», no «enlace»');
    const repetida = await p.ev(`fetch('/api/csrf-token').then(r => r.json()).then(t => fetch('/api/territorial/estructura/${f.id}/autorizacion/firma', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': t.csrfToken }, body: '{"autoriza":true}' })).then((r) => r.status)`);
    ok(repetida === 409, 'no se firma dos veces (409)', repetida);

    console.log('\n[A2] «Agregar otra persona» empieza en blanco');
    await clic('.wz-otra'); await espera(1500);
    ok(await p.ev("!document.getElementById('f-consentimiento').checked && [...document.querySelectorAll('.ap-medio input')].every((c) => !c.checked) && !/Firmado/.test(document.getElementById('firma-estado').textContent) && [...document.querySelectorAll('.ap-panel')].every((x) => x.hidden)"), 'casilla, medios, firma y paneles limpios');

    console.log('\n[A3] WhatsApp y Copiar enlace, como hoy');
    await abrirLider('109900042', 'Luis Por Whatsapp', '3104712807'); await clic('#aut-modo-wa');
    const wa = await p.ev("(() => { const b = document.querySelector('#aut-bloque-wa [data-aut=enviar]'); return { t: b.textContent, fondo: getComputedStyle(b).backgroundColor, copiar: !!document.querySelector('#aut-bloque-wa [data-aut=copiar]').offsetParent, estado: document.querySelector('#aut-bloque-wa [data-aut=estado]').textContent }; })()");
    ok(wa.t === 'Abrir WhatsApp y enviar' && wa.fondo === 'rgb(37, 211, 102)' && wa.copiar && wa.estado === 'Pendiente de firma', 'panel: botón verde, Copiar enlace y estado', wa);
    await clic('#aut-bloque-wa [data-aut=enviar]');
    const url = await hasta('window.__abrir.find((u) => /wa\\.me/.test(u))');
    f = (await filaEst('109900042'))[0];
    ok(/^https:\/\/wa\.me\/573104712807\?text=.*%2Fa%2F/.test(url || '') && f && f.estado === 'pendiente' && f.canal_envio === 'whatsapp' && !!f.enviada_en, 'guarda, crea el enlace y abre WhatsApp', { url, f });
    await abrirLider('109900043', 'Lola Copia Enlace', '3104712808'); await clic('#aut-modo-wa'); await clic('#aut-bloque-wa [data-aut=copiar]');
    const copiado = await hasta('window.__copiado[0]'); f = (await filaEst('109900043'))[0];
    ok(/\/a\/[A-Za-z0-9_-]{22}$/.test(copiado || '') && f && f.estado === 'pendiente' && f.canal_envio === 'copiado' && !!f.enviada_en, '«Copiar enlace» guarda y copia el enlace', { copiado, f });

    console.log('\n[A4] Sin autorización: sigue sin ser obligatoria');
    await abrirLider('109900044', 'Lalo Sin Nada', '3104712809'); await clic('#btn-guardar-estructura');
    texto = await guardado(); f = (await filaEst('109900044'))[0];
    ok(/^Registro creado/.test(texto || '') && !/firma/i.test(texto) && f && f.estado === null, 'se crea sin autorización', { texto, f });
    ok(!p.avisos.length, 'coordinador: sin excepciones de JavaScript', p.avisos);

    /* ---------------- líder → Nuevo registro ---------------- */
    const abrirRegistro = async (cedula, nombre, tel, sublider) => {
      await ir('/app/registro-votante.html'); await hasta("!!document.querySelector('.pf-pie button') && !!document.getElementById('ap-raiz')"); await espera(1500);
      if (sublider) await p.ev("elegirCategoria('sublider')");
      await p.ev(`(() => { const set = (i, x) => { const e = document.getElementById(i); e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; set('f-cedula', '${cedula}'); })()`);
      await espera(1200);
      for (let i = 0; i < 3; i++) {
        if (i === 2) await p.ev(`(() => { const set = (i, x) => { const e = document.getElementById(i); e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); }; set('f-nombre', '${nombre}'); set('f-telefono', '${tel}'); })()`);
        await clic('.pf-sig');
      }
      await p.ev("elegirArea('urbano'); (() => { const b = document.getElementById('f-barrio'); b.value = 'Barrio Los Ejemplos'; b.dispatchEvent(new Event('input', { bubbles: true })); b.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await espera(400);
      await clic('.pf-sig');   // orden 199: la autorización es el paso 5
    };
    const filaVot = (cedula) => q(`SELECT v.id, v.categoria, v.lider_id, v.consentimiento_autorizado AS aut, v.consentimiento_metodo AS metodo, v.consentimiento_email AS email, v.consentimiento_sms AS sms, v.consentimiento_whatsapp AS wa, v.consentimiento_version AS version,
      (SELECT LENGTH(f.firma) FROM votante_firmas f WHERE f.votante_id = v.id) AS firma, a.estado, a.canal_envio FROM votantes v LEFT JOIN autorizaciones_datos a ON a.persona_tipo = 'votante' AND a.persona_id = v.id WHERE v.cedula = ?`, [cedula]);
    const exito = () => hasta("document.getElementById('pantalla-exito').style.display === 'block' && document.getElementById('exito-detalle').textContent");

    console.log('\n[B] Líder → Nuevo registro (votante y sublíder)');
    ok(await entrar('login-celular', { cedula: '1055000001', clave: '000001' }) === 200, 'entra la líder');
    p.avisos.length = 0;
    for (const [w, h] of TAMANOS) {
      await medidas(w, h); await abrirRegistro(`90019${w}1`, 'Vera Votante', '3001234567', false);
      await cuatroEstados('votante', w, h, '.pf-pie');
      await abrirRegistro(`90019${w}2`, 'Sofia Sublider', '3001234568', true);
      await cuatroEstados('sublider', w, h, '.pf-pie');
    }
    for (const [rol, cedula, sub] of [['votante', '900198001', false], ['sublider', '900198002', true]]) {
      await abrirRegistro(cedula, `Firma ${rol}`, '3001234567', sub);
      await clic('#btn-guardar'); await espera(500);
      a = await p.ev("({ aviso: document.getElementById('aviso-error').textContent, firmar: !document.getElementById('aut-bloque-aqui').hidden })");
      ok(/autorizó/.test(a.aviso) && a.firmar && !(await filaVot(cedula)).length, `${rol}: sin autorización no guarda y abre Firmar`, a);
      await clic('#f-consentimiento'); await clic('label.ap-medio:nth-child(2)'); await clic('label.ap-medio:nth-child(3)');
      await firmar(rol, '.pf-pie');
      await clic('#btn-guardar'); await exito();
      const v = (await filaVot(cedula))[0];
      const cuenta = (await q('SELECT COUNT(*) n FROM usuarios u JOIN estructura e ON e.usuario_id = u.id WHERE u.numero_identificacion = ?', [cedula]))[0].n;
      ok(v && v.categoria === 'votante' && Number(cuenta) === (sub ? 1 : 0) && v.lider_id === ids.ana && v.aut === 1 && v.metodo === 'firma_en_pantalla' && v.sms === 1 && v.wa === 1 && v.email === 0 && !!v.version && v.firma > 500, `${rol}: autorización guardada igual que antes`, v);
    }
    await clic('#btn-registrar-otro'); await espera(500);
    ok(await p.ev("!document.getElementById('f-consentimiento').checked && !/Firmado/.test(document.getElementById('firma-estado').textContent) && [...document.querySelectorAll('.ap-panel')].every((x) => x.hidden)"), '«Registrar otro» empieza en blanco');

    console.log('\n[B2] WhatsApp y Copiar enlace desde el registro');
    await abrirRegistro('900198003', 'Walter Whatsapp', '3001234569', false); await clic('#aut-modo-wa'); await clic('#aut-bloque-wa [data-aut=enviar]');
    await exito();
    let v = (await filaVot('900198003'))[0];
    const urlV = await p.ev('window.__abrir.find((u) => /wa\\.me/.test(u))');
    ok(/^https:\/\/wa\.me\/573001234569\?text=.*%2Fa%2F/.test(urlV || '') && v && v.aut === 0 && !v.firma && v.estado === 'pendiente' && v.canal_envio === 'whatsapp', 'guarda sin autorización, enlace pendiente y WhatsApp', { urlV, v });
    await abrirRegistro('900198004', 'Carla Copia', '', false); await clic('#aut-modo-wa'); await clic('#aut-bloque-wa [data-aut=copiar]');
    const det = await exito(); v = (await filaVot('900198004'))[0];
    ok(/Enlace copiado/.test(det || '') && v && v.aut === 0 && v.estado === 'pendiente' && v.canal_envio === 'copiado' && /\/a\//.test(await p.ev('window.__copiado[0] || ""')), '«Copiar enlace» (sin celular) guarda y copia', { det, v });
    await abrirRegistro('900198005', 'Nora Sin Celular', '', false); await clic('#aut-modo-wa'); await clic('#aut-bloque-wa [data-aut=enviar]'); await espera(500);
    a = await p.ev("({ aviso: document.getElementById('aviso-error').textContent, campo: document.getElementById('f-telefono').offsetParent !== null })");
    ok(/celular de 10/.test(a.aviso) && a.campo && !(await filaVot('900198005')).length, 'sin celular: lleva al campo del teléfono', a);
    ok(!p.avisos.length, 'líder: sin excepciones de JavaScript', p.avisos);

    console.log('\n[C] El computador no cambia');
    ok(await entrar('login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN }) === 200, 'entra el administrador');
    await p.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await ir('/territorial.html'); await hasta("document.querySelectorAll('[data-aut=enviar]').length === 1");
    ok(await p.ev("!document.getElementById('ap-raiz') && document.querySelectorAll('[data-aut=enviar]').length === 1 && /Enviar autorización/.test(document.querySelector('[data-aut=enviar]').textContent)"), 'pestaña «Autorización de datos» como antes');
  } finally {
    srv.kill('SIGTERM'); await new Promise((r) => { srv.on('exit', r); setTimeout(r, 4000); }); licencias.close(); try { nav.cerrar(); } catch (_) { /* */ }
  }
  console.log(fallos ? `\n${fallos} FALLAS` : '\nTODO OK'); await pool.end(); process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR en la prueba:', e); process.exit(1); });
