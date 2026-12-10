#!/usr/bin/env node
// scripts/probar-whatsapp-celular.js
//
// Prueba de «WHATSAPP DESDE EL CELULAR» (parche 392, orden 177): el líder arma una lista de SUS votantes, elige un mensaje con marcadores y abre el chat
// de cada persona desde su propio WhatsApp, marcando «enviado». Nada se envía: la prueba arma los enlaces wa.me y NO los abre (se frena el clic).
//   · Complemento «whatsapp_celular» APAGADO: sin menú, sin pantalla y la API da 403 (administrador incluido). Encendido: sin el permiso, 403; rol ajeno, 403.
//   · Los marcadores y las revisiones del texto (módulo compartido): tildes, saltos de línea, el cargo (precampaña), corchetes sin completar, {enlace}.
//   · La lista: alcance, filtros (barrio, puesto, apoya a, «aún no les he escrito», «Solo quienes aceptaron WhatsApp masivo») y quién queda siempre fuera (baja,
//     «No quieren WhatsApp», sin celular, número de una ficha dada de baja, sin confirmar, sin puesto o mesa cuando el mensaje los pide, repetidos).
//     ORDEN 179 (parche 394): la casilla viene DESMARCADA, así que quien está en NULL («Sin respuesta» al masivo) SÍ aparece; con ella marcada, solo los = 1.
//   · La campaña que nace es `borrador` sin `programado_para` y el despachador y la reanudación NO la tocan (se esperan dos ciclos).
//   · Marcar: idempotente, solo lo propio (403 con lo de otro, también el administrador), omitir y deshacer, relectura de bajas al abrir.
//   · En el CRM de escritorio las listas salen como «WhatsApp (celular)», con su avance por líder y en solo lectura.
//   · Chromium real a 390×844 y 1366×768: pasos, vista previa, enlace correcto, «Enviado ✓ hh:mm» al final, retomar tras recargar, sin desborde ni errores.
//
// USO (base desechable ya inicializada con init-db; hace falta Chromium, ver scripts/capturas/navegador.js):
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada392 node scripts/probar-whatsapp-celular.js
// SALIDA=/home/<usuario>/capturas-orden177 cambia dónde van las capturas (por omisión ~/capturas-orden177; el Chromium de snap solo escribe bajo $HOME).
// SE NIEGA A CORRER si DB_NAME no empieza por «simulada» o «prueba». Sale con código 1 si algo no cuadra. Al final borra lo que creó.

require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) {
  console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`);
  process.exit(2);
}
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
process.env.COMPLEMENTOS_CACHE_MS = '0';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const C = require('../lib/complementos');
const M = require('../public/js/marcadores-whatsapp');
const crm = require('../routes/comunicaciones.routes');
const { lanzar, espera } = require('./capturas/navegador');
const { crear } = require('./capturas/servidor');

const RAIZ = path.join(__dirname, '..');
const SALIDA = process.env.SALIDA || path.join(os.homedir(), 'capturas-orden177');
let fallos = 0;
function ok(cond, texto, extra) {
  if (cond) console.log('  ok   ' + texto);
  else { fallos++; console.log('  FALLA ' + texto + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 700) : '')); }
}
async function q(sql, p) { const [f] = await pool.query(sql, p); return f; }
const sello = String(Date.now()).slice(-6);
const T = (k) => '31' + sello + String(k).padStart(2, '0');            // celular de 10 dígitos que empieza por 3, único de esta corrida
const nuevosUsuarios = []; const nuevosVotantes = []; const nuevosTerritorios = [];

async function persona(nombre, rol, { supervisor = null, estructura = true, cargo = null } = {}) {
  const [r] = await pool.query(
    `INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo, telefono)
     VALUES (?, ?, ?, ?, (SELECT id FROM roles WHERE nombre = ?), 1, ?)`,
    [nombre, `77${sello}${nuevosUsuarios.length}`, `u77${sello}${nuevosUsuarios.length}`, bcrypt.hashSync('clave-ejemplo', 4), rol, T(80 + nuevosUsuarios.length)]);
  nuevosUsuarios.push(r.insertId);
  if (estructura) {
    await pool.query('INSERT INTO estructura (usuario_id, cargo, supervisor_id, activo) VALUES (?, ?, ?, 1)',
      [r.insertId, cargo || (rol === 'coordinador' ? 'coordinador' : rol === 'lider' ? 'lider' : 'usuario'), supervisor]);
  }
  return r.insertId;
}
async function votante(v) {
  const [r] = await pool.query(
    `INSERT INTO votantes (nombre, telefono, territorio_id, lider_id, sublider_id, apoya_a, puesto_votacion, mesa_votacion,
                           consentimiento_whatsapp, no_contactar, origen, consentimiento_confirmado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [v.nombre, v.telefono === undefined ? null : v.telefono, v.territorio || null, v.lider, v.sublider || null,
      v.apoya ? JSON.stringify(v.apoya) : null, v.puesto || null, v.mesa || null,
      v.wa === undefined ? null : v.wa, v.baja ? 1 : 0, v.origen || 'manual', v.confirmado || null]);
  nuevosVotantes.push(r.insertId);
  return r.insertId;
}

(async () => {
  let servidor; let navegador;
  const respaldoPermisos = await q(`SELECT rol, modulo, permitido, editar, agregar, importar_exportar FROM permisos_rol WHERE modulo = 'enviar_whatsapp_celular'`);
  let respaldoConfig = null;
  try {
    await q('INSERT IGNORE INTO configuracion_campana (id) VALUES (1)');
    [respaldoConfig] = await q('SELECT nombre_candidato, slogan_campana, cargo_aspira FROM configuracion_campana WHERE id = 1');
    await q(`UPDATE configuracion_campana SET nombre_candidato = 'Candidata Ejemplo', slogan_campana = 'Juntos por Manizales', cargo_aspira = 'concejo' WHERE id = 1`);
    await q(`UPDATE complementos_campana SET activo = 0 WHERE clave = 'whatsapp_celular'`); C.invalidar();

    const [admin] = await q(`SELECT u.id FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE r.nombre = 'admin' AND u.es_superadmin = 0 ORDER BY u.id LIMIT 1`)
      .then((f) => (f.length ? f : q(`SELECT u.id FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE r.nombre = 'admin' ORDER BY u.id LIMIT 1`)));

    /* ---------------------------------------------------------------- personas y votantes */
    const coord = await persona('Coordinadora Ejemplo ' + sello, 'coordinador');
    const lidA = await persona('Lider Uno ' + sello, 'lider', { supervisor: coord });
    const lidB = await persona('Lider Dos ' + sello, 'lider');
    const lidSinEnlace = await persona('Lider Sin Estructura ' + sello, 'lider', { estructura: false });
    const subl = await persona('Sublider Ejemplo ' + sello, 'sublider', { supervisor: lidA });
    const testigo = await persona('Testigo Ejemplo ' + sello, 'testigo', { estructura: false });
    const asistente = await persona('Asistente Ejemplo ' + sello, 'asistente_administrativo', { estructura: false });

    const [tA] = await pool.query(`INSERT INTO territorios (tipo, nombre) VALUES ('barrio', ?)`, ['Barrio Prueba A ' + sello]);
    const [tB] = await pool.query(`INSERT INTO territorios (tipo, nombre) VALUES ('barrio', ?)`, ['Barrio Prueba B ' + sello]);
    nuevosTerritorios.push(tA.insertId, tB.insertId);
    const bA = tA.insertId; const bB = tB.insertId;

    const v1 = await votante({ nombre: `Ana María Ruiz ${sello}`, telefono: T(1), territorio: bA, lider: lidA, apoya: ['alcaldia'], puesto: 'Colegio Central', mesa: 5, wa: 1 });
    const v2 = await votante({ nombre: `Bruno Díaz ${sello}`, telefono: T(2), territorio: bA, lider: lidA, apoya: ['concejo'], puesto: 'Colegio Central', mesa: 6, wa: 1 });
    const v3 = await votante({ nombre: `Carla Gómez ${sello}`, telefono: T(3), territorio: bB, lider: lidA, apoya: ['alcaldia', 'concejo'], puesto: 'Escuela Norte', wa: 1 });   // sin mesa
    const v4 = await votante({ nombre: `Diego Pérez ${sello}`, telefono: T(4), territorio: bB, lider: lidA, wa: null });                                  // «no consta»
    const v5 = await votante({ nombre: `Elena Soto ${sello}`, telefono: T(5), territorio: bA, lider: lidA, wa: 0 });                                       // retiró WhatsApp
    const v6 = await votante({ nombre: `Fabio Ruiz ${sello}`, telefono: T(6), territorio: bA, lider: lidA, wa: 1, baja: true });                          // no_contactar
    const v7 = await votante({ nombre: `Gloria Sin Telefono ${sello}`, telefono: null, territorio: bA, lider: lidA, wa: 1 });
    const v8 = await votante({ nombre: `Hugo Telefono Malo ${sello}`, telefono: '12345', territorio: bA, lider: lidA, wa: 1 });
    const v9 = await votante({ nombre: `Inés Por Enlace ${sello}`, telefono: T(9), territorio: bA, lider: lidA, wa: 1, origen: 'enlace_lider' });          // sin confirmar
    const v10 = await votante({ nombre: `Julio Mismo Numero ${sello}`, telefono: T(10), territorio: bA, lider: lidA, wa: 1 });                              // su número lo comparte una ficha de baja
    const v13 = await votante({ nombre: `Mario Repetido ${sello}`, telefono: T(1), territorio: bA, lider: lidA, wa: 1 });                                  // mismo celular que Ana
    const vS = await votante({ nombre: `Sofía De La Sublider ${sello}`, telefono: T(14), territorio: bB, lider: lidA, sublider: subl, puesto: 'Colegio Central', mesa: 7, wa: 1 });
    const v11 = await votante({ nombre: `Karla De Baja ${sello}`, telefono: T(10), territorio: bA, lider: lidB, wa: 1, baja: true });                      // de OTRO líder
    const v12 = await votante({ nombre: `Luis Del Otro Lider ${sello}`, telefono: T(12), territorio: bA, lider: lidB, wa: 1, puesto: 'Colegio Central', mesa: 1 });

    /* ---------------------------------------------------------------- servidor */
    const app = crear(pool);
    servidor = http.createServer(app);
    await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${servidor.address().port}`;
    const api = (metodo, ruta, cuerpo, como) => new Promise((res, rej) => {
      const datos = cuerpo ? JSON.stringify(cuerpo) : null;
      const req = http.request(base + ruta, { method: metodo, headers: { Cookie: `ej_usuario=${como}`, 'Content-Type': 'application/json', ...(datos ? { 'Content-Length': Buffer.byteLength(datos) } : {}) } }, (r) => {
        let t = ''; r.on('data', (c) => { t += c; }); r.on('end', () => { try { res({ status: r.statusCode, cuerpo: JSON.parse(t), crudo: t }); } catch (_) { res({ status: r.statusCode, cuerpo: null, crudo: t }); } });
      });
      req.on('error', rej); if (datos) req.write(datos); req.end();
    });
    const W = '/api/whatsapp-celular';
    const M1 = 'Hola {primer_nombre}, te escribo del equipo de {candidato}. ¿Nos vemos mañana?\nSaludos & abrazos';
    const M2 = 'Hola {primer_nombre}, te cuento de la semana.';
    // Desde el parche 394 la casilla «Solo quienes aceptaron WhatsApp masivo» viene DESMARCADA. Casi todo lo de abajo se escribió con ella marcada (4 personas, sin Diego, que está en NULL):
    // se pide explícito, y lo que cambia con el valor por omisión se prueba aparte (sección [5] y la [13]).
    const MARCADA = { solo_autorizados: true };

    console.log(`WHATSAPP DESDE EL CELULAR — base «${nombreBase}»\n`);

    /* ======================================================================================================================= 1 */
    console.log('[1] Estático y módulo compartido');
    const sw = fs.readFileSync(path.join(RAIZ, 'public/service-worker.js'), 'utf8');
    ok(/CACHE_NAME = 'estrategia-v261'/.test(sw), 'el service worker subió uno: estrategia-v261');
    ok(sw.includes("'/app/enviar-whatsapp.html'") && sw.indexOf("'/app/enviar-whatsapp.html'") > sw.indexOf('PANTALLAS_DE_COMPLEMENTOS'), 'la pantalla nueva va en PANTALLAS_DE_COMPLEMENTOS (fuera del precache atómico)');
    ok(sw.includes("'/js/marcadores-whatsapp.js'"), 'el módulo compartido va en la coraza (Votantes y Estructura lo cargan)');
    const inicio = fs.readFileSync(path.join(RAIZ, 'public/app/inicio.html'), 'utf8');
    ok(/href: '\/app\/enviar-whatsapp\.html'[^}]*modulo: 'enviar_whatsapp_celular'[^}]*complemento: 'whatsapp_celular'/.test(inicio), 'Inicio tiene la entrada con su módulo y su complemento');
    ok(require('../middleware/complemento').PAGINAS['/app/enviar-whatsapp.html'] === 'whatsapp_celular', 'la pantalla está atada al complemento en middleware/complemento.js');
    const ASP = require('../middleware/aspirante');
    ok(!ASP.PERMITIDOS.some((p) => '/whatsapp-celular'.startsWith(p)), 'un aspirante con sublicencia no alcanza /whatsapp-celular (no está en PERMITIDOS)');
    ok(C.CLAVES.length === 14 && C.CLAVES.includes('whatsapp_celular'), 'el catálogo trae catorce complementos, uno es whatsapp_celular');
    const def = C.CATALOGO.find((c) => c.clave === 'whatsapp_celular');
    ok(def && def.modulos.join() === 'enviar_whatsapp_celular' && def.descripcion.length > 20 && def.descripcion.length < 140, 'su módulo es enviar_whatsapp_celular y la descripción cabe en la tarjeta');
    for (const [archivo, frases] of [['routes/comunicaciones.routes.js', ['Meta no permite campañas políticas', 'Meta prohíbe las campañas']],
      ['public/js/whatsapp-lote.js', ['descartó a propósito', 'mete a la campaña en su política']], ['public/js/common.js', ['mete a la campaña en su política de contenido']]]) {
      const texto = fs.readFileSync(path.join(RAIZ, archivo), 'utf8').replace(/\s+/g, ' ').replace(/\/\/ ?|\* ?/g, '');
      ok(frases.every((f) => !texto.includes(f)), `${archivo}: ya no dice que Meta prohíbe WhatsApp a las campañas`);
    }
    ok(/El envío masivo por WhatsApp todavía no está disponible/.test(fs.readFileSync(path.join(RAIZ, 'routes/comunicaciones.routes.js'), 'utf8')), 'el rechazo del canal whatsapp en el masivo por API SE QUEDA (con un mensaje que no culpa a Meta)');

    const camp = { candidato: 'Candidata Ejemplo', slogan: 'Juntos por Manizales', enlace: 'https://campana.prueba/i/ABC123' };
    const dicho = M.reemplazarMarcadores(M1, { nombre: 'Ana María Ruiz', puesto: 'Colegio Central', mesa: 5 }, camp);
    ok(dicho === 'Hola Ana, te escribo del equipo de Candidata Ejemplo. ¿Nos vemos mañana?\nSaludos & abrazos', 'reemplazo: {primer_nombre} y {candidato}, con el salto de línea intacto', dicho);
    const url = M.urlWhatsapp('3001112233', dicho);
    ok(url === 'https://wa.me/573001112233?text=' + encodeURIComponent(dicho) && url.includes('%C2%BF') && url.includes('%C3%B1') && url.includes('%0A') && url.includes('%26') && !url.includes(' '),
      'el enlace lleva el 57, «ñ», «¿», «&» y el salto de línea codificados', url);
    ok(M.aInternacional('573001112233') === '573001112233' && M.aInternacional('3001112233') === '573001112233' && M.aInternacional('') === null, 'el 57 no se duplica');
    ok(M.reemplazarMarcadores('Hola {nombre}, {slogan} {slogan}', { nombre: 'Ana' }, {}) === 'Hola Ana,', 'un marcador de campaña vacío no deja doble espacio ni el marcador crudo');
    ok(M.palabraDeCargo('Vota por la Alcaldía', camp, 'concejo') === 'Alcaldía' || /alcald/i.test(M.palabraDeCargo('Vota por la Alcaldía', camp, 'concejo')), 'precampaña: «Alcaldía» se detecta');
    ok(['concejo', 'concejal', 'gobernación', 'Asamblea', 'diputada', 'senador', 'edil', 'ediles', 'JAL', 'alcalde'].every((c) => M.palabraDeCargo(`mensaje de ${c} hoy`, camp, '')), 'precampaña: las nueve raíces del cargo se detectan');
    ok(M.palabraDeCargo('Hola Edilberto y Edilson, nos vemos', camp, '') === null, 'precampaña: «Edilberto» no es «edil»');
    ok(M.palabraDeCargo('Hola {primer_nombre}, gracias', camp, 'concejo') === null, 'precampaña: el nombre de la persona no cuenta');
    ok(/alcald/i.test(M.palabraDeCargo('Hola, {slogan}', { slogan: 'Por la alcaldía del cambio' }, '') || ''), 'precampaña: el eslogan de la campaña SÍ cuenta si trae el cargo');
    ok(M.huecosSinCompletar('el [día] a las [hora]').length === 2 && M.huecosSinCompletar('sin huecos').length === 0, 'los [corchetes] sin completar se detectan');
    ok(M.marcadoresDesconocidos('Hola {nombre} {baja} {municipio}').join() === '{baja},{municipio}', 'los marcadores que nadie llena se detectan');

    /* ======================================================================================================================= 2 */
    console.log('\n[2] Complemento APAGADO: ni pantalla ni API, para nadie');
    for (const [quien, id] of [['administrador', admin.id], ['líder', lidA], ['coordinador', coord]]) {
      const r = await api('GET', `${W}/contexto`, null, id);
      ok(r.status === 403 && r.cuerpo && r.cuerpo.motivo === 'complemento_inactivo', `${quien}: /contexto → 403 «complemento_inactivo»`, { s: r.status, c: r.cuerpo });
    }
    const crearApagado = await api('POST', `${W}/campanas`, { mensaje: M2, filtros: {} }, admin.id);
    ok(crearApagado.status === 403, 'el administrador tampoco crea listas con el complemento apagado', crearApagado.status);
    const pagApagada = await api('GET', '/app/enviar-whatsapp.html', null, lidA);
    ok(pagApagada.status === 403 && /Este complemento no está activo/.test(pagApagada.crudo), 'la pantalla dice «Este complemento no está activo»', pagApagada.status);
    const miosApagado = await api('GET', '/api/permisos/mios', null, lidA);
    ok(miosApagado.status === 200 && miosApagado.cuerpo.complementos.whatsapp_celular === false && !miosApagado.cuerpo.modulos.includes('enviar_whatsapp_celular'), 'el líder no recibe el módulo ni el complemento encendido', miosApagado.cuerpo && miosApagado.cuerpo.complementos);
    ok((await q(`SELECT COUNT(*) AS n FROM comunicaciones_campanas WHERE canal = 'whatsapp'`))[0].n === 0, 'ninguna campaña de WhatsApp se creó');

    console.log('\n    Se enciende desde «Activar complementos» (la API real)');
    const lista12 = await api('GET', '/api/complementos', null, admin.id);
    ok(lista12.status === 200 && lista12.cuerpo.complementos.length === 14, 'el administrador lista los catorce');
    const nuevo = (lista12.cuerpo.complementos || []).find((c) => c.clave === 'whatsapp_celular');
    ok(nuevo && nuevo.activo === false && nuevo.nombre === 'WhatsApp desde el celular', 'nace APAGADO y con su nombre', nuevo);
    const enc = await api('PUT', '/api/complementos/whatsapp_celular', { activo: true }, admin.id);
    ok(enc.status === 200 && enc.cuerpo.cambiadas.join() === 'whatsapp_celular', 'se enciende', enc.cuerpo);

    /* ======================================================================================================================= 3 */
    console.log('\n[3] Encendido: permiso y rol, también en el servidor');
    const filaPerm = (rol) => q(`SELECT permitido FROM permisos_rol WHERE rol = ? AND modulo = 'enviar_whatsapp_celular'`, [rol]);
    const de = {}; for (const f of respaldoPermisos) de[f.rol] = f;
    ok(['admin', 'coordinador', 'lider', 'sublider'].every((r) => de[r] && de[r].permitido === 1) && ['asistente_administrativo', 'testigo', 'invitado', 'candidato', 'administrativo'].every((r) => de[r] && de[r].permitido === 0),
      'sembrado de fábrica: admin, coordinador, líder y sublíder sí; asistente, testigo, invitado, candidato y administrativo no', respaldoPermisos);
    for (const [quien, id] of [['administrador', admin.id], ['coordinador', coord], ['líder', lidA], ['sublíder', subl]]) {
      const r = await api('GET', `${W}/contexto`, null, id);
      ok(r.status === 200, `${quien}: entra`, r.status);
    }
    const asis = await api('GET', `${W}/contexto`, null, asistente);
    ok(asis.status === 403, 'el asistente administrativo (sin el permiso) → 403', asis.status);
    await q(`UPDATE permisos_rol SET permitido = 0 WHERE rol = 'lider' AND modulo = 'enviar_whatsapp_celular'`);
    const sinPermiso = await api('GET', `${W}/plantillas`, null, lidA);
    ok(sinPermiso.status === 403 && /no tiene acceso/.test((sinPermiso.cuerpo || {}).error || ''), 'el líder con la casilla apagada → 403 (el servidor lo exige, no solo el menú)', sinPermiso.cuerpo);
    const sinPermisoCrear = await api('POST', `${W}/campanas`, { mensaje: M2, filtros: {} }, lidA);
    ok(sinPermisoCrear.status === 403, 'y tampoco puede crear', sinPermisoCrear.status);
    await q(`UPDATE permisos_rol SET permitido = 1 WHERE rol = 'lider' AND modulo = 'enviar_whatsapp_celular'`);
    await q(`UPDATE permisos_rol SET permitido = 1 WHERE rol = 'testigo' AND modulo = 'enviar_whatsapp_celular'`);
    const rolAjeno = await api('GET', `${W}/contexto`, null, testigo);
    ok(rolAjeno.status === 403, 'un rol que la ruta no admite (testigo) → 403 aunque la casilla esté encendida', rolAjeno.status);
    await q(`UPDATE permisos_rol SET permitido = 0 WHERE rol = 'testigo' AND modulo = 'enviar_whatsapp_celular'`);
    const mios = await api('GET', '/api/permisos/mios', null, lidA);
    ok(mios.cuerpo.complementos.whatsapp_celular === true && mios.cuerpo.modulos.includes('enviar_whatsapp_celular'), 'ahora el líder recibe el módulo y el complemento', mios.cuerpo.modulos);
    const matriz = await api('GET', '/api/permisos/matriz', null, admin.id);
    ok(matriz.status === 200 && matriz.cuerpo.modulos.some((m) => m.clave === 'enviar_whatsapp_celular' && m.etiqueta === 'WhatsApp desde el celular'), 'la matriz de «Asignación de permisos» trae el módulo', matriz.status);

    /* ======================================================================================================================= 4 */
    console.log('\n[4] Contexto, plantillas y filtros');
    const ctxA = await api('GET', `${W}/contexto`, null, lidA);
    ok(ctxA.cuerpo.candidato === 'Candidata Ejemplo' && ctxA.cuerpo.slogan === 'Juntos por Manizales', 'el contexto trae el candidato y el eslogan', ctxA.cuerpo);
    ok(/^https:\/\/campana\.prueba\/i\/[A-Za-z0-9_-]+$/.test(ctxA.cuerpo.enlace || ''), 'el líder con estructura trae SU enlace de inscripción', ctxA.cuerpo.enlace);
    ok(ctxA.cuerpo.ejemplo && ctxA.cuerpo.ejemplo.nombre && ctxA.cuerpo.tope === 500, 'trae una persona real de su lista y el tope de 500', ctxA.cuerpo.ejemplo);
    const ctxSin = await api('GET', `${W}/contexto`, null, lidSinEnlace);
    ok(ctxSin.status === 200 && ctxSin.cuerpo.enlace === null && ctxSin.cuerpo.ejemplo === null, 'un líder sin estructura no tiene enlace ni personas de ejemplo', ctxSin.cuerpo);
    const pl = await api('GET', `${W}/plantillas`, null, lidA);
    const nombresPl = (pl.cuerpo || []).map((p) => p.nombre);
    ok(['WhatsApp · Saludo e invitación a inscribirse', 'WhatsApp · Invitación a un encuentro', 'WhatsApp · Recordatorio de dónde vota'].every((n) => nombresPl.includes(n)), 'las tres plantillas sembradas están', nombresPl);
    ok(!nombresPl.includes('WhatsApp · Ya voté'), 'la de «Ya voté» (usa {enlace_ya_vote}) no se ofrece en el celular');
    const sembradas = (pl.cuerpo || []).filter((p) => /Saludo e invitación|Invitación a un encuentro|Recordatorio de dónde vota/.test(p.nombre));
    ok(sembradas.length === 3 && sembradas.every((p) => !M.palabraDeCargo(p.cuerpo, camp, 'alcaldia')), 'ninguna de las tres menciona el cargo (precampaña)');
    ok(sembradas.filter((p) => !/dónde vota/.test(p.nombre)).every((p) => !/vot|elecci|urna|electoral/i.test(p.cuerpo)), 'las dos primeras no hablan de voto ni de elecciones');
    ok(sembradas.find((p) => /Saludo/.test(p.nombre)).usa_enlace === true, 'la del saludo usa {enlace} y viene marcada');
    const fil = await api('GET', `${W}/filtros`, null, lidA);
    ok(fil.cuerpo.territorios.length === 2 && fil.cuerpo.puestos.map((p) => p.nombre).sort().join() === 'Colegio Central,Escuela Norte', 'los filtros salen solo de SU gente (2 barrios, 2 puestos)', fil.cuerpo);
    ok(fil.cuerpo.apoya_a.includes('concejo') && fil.cuerpo.apoya_a.includes('alcaldia'), '«Apoya a» ofrece los cargos de la campaña', fil.cuerpo.apoya_a);
    const filB = await api('GET', `${W}/filtros`, null, lidB);
    ok(filB.cuerpo.puestos.length === 1 && filB.cuerpo.puestos[0].nombre === 'Colegio Central', 'otro líder solo ve lo suyo', filB.cuerpo.puestos);

    /* ======================================================================================================================= 5 */
    console.log('\n[5] La lista de personas: alcance, filtros y quién queda fuera');
    const prev = (cuerpo, como = lidA) => api('POST', `${W}/destinatarios`, cuerpo, como);
    const p0 = await prev({ mensaje: M1, filtros: {} });
    const x0 = p0.cuerpo.excluidos || {};
    ok(p0.status === 200 && p0.cuerpo.total === 5 && p0.cuerpo.en_alcance === 11, 'por omisión (casilla desmarcada): 5 personas de 11 con celular en su alcance, Diego («Sin respuesta») incluido', { t: p0.cuerpo.total, a: p0.cuerpo.en_alcance });
    ok(x0.sin_celular === 1 && x0.dado_de_baja === 2 && x0.no_autoriza === 1 && x0.sin_autorizacion_registrada === 0 && x0.pendiente_confirmar === 1 && x0.repetidos === 1,
      'quedan fuera, contados aparte: 1 sin celular válido, 2 de baja (una por el número que comparte), 1 «No quiere WhatsApp» (=0), 0 por «sin respuesta», 1 sin confirmar, 1 repetido', x0);
    ok(p0.cuerpo.filtros.solo_autorizados === false, 'sin decir nada, el servidor deja «Solo quienes aceptaron WhatsApp masivo» DESMARCADA', p0.cuerpo.filtros);
    ok(p0.cuerpo.ejemplo && /Ana/.test(p0.cuerpo.ejemplo.nombre), 'trae un ejemplo real de la lista', p0.cuerpo.ejemplo);
    const p0m = await prev({ mensaje: M1, filtros: MARCADA });
    const x0m = p0m.cuerpo.excluidos || {};
    ok(p0m.cuerpo.total === 4 && x0m.sin_autorizacion_registrada === 1 && x0m.no_autoriza === 1 && x0m.dado_de_baja === 2 && x0m.pendiente_confirmar === 1 && x0m.repetidos === 1 && x0m.sin_celular === 1,
      'con la casilla MARCADA solo quedan los = 1 (4): Diego, que no ha respondido, pasa a «sin respuesta» (1); a quien dijo que no se le sigue contando aparte', x0m);
    const p1 = await prev({ mensaje: M1, filtros: { solo_autorizados: false } });
    ok(p1.cuerpo.total === 5 && p1.cuerpo.excluidos.sin_autorizacion_registrada === 0 && p1.cuerpo.excluidos.no_autoriza === 1, 'desmarcada a propósito da lo mismo que por omisión (5), y NUNCA entra quien dijo que no', p1.cuerpo);
    const pb = await prev({ mensaje: M1, filtros: { territorio_id: bA } });
    ok(pb.cuerpo.total === 2, 'filtro por barrio A: Ana y Bruno', pb.cuerpo.total);
    const pp = await prev({ mensaje: M1, filtros: { puesto: 'Colegio Central' } });
    ok(pp.cuerpo.total === 3, 'filtro por puesto «Colegio Central»: Ana, Bruno y la de la sublíder', pp.cuerpo.total);
    const pc = await prev({ mensaje: M1, filtros: { apoya_a: 'concejo' } });
    ok(pc.cuerpo.total === 2, 'filtro «Apoya a: concejo»: Bruno y Carla', pc.cuerpo.total);
    const pa = await prev({ mensaje: M1, filtros: { apoya_a: 'alcaldia' } });
    ok(pa.cuerpo.total === 2, 'filtro «Apoya a: alcaldía»: Ana y Carla', pa.cuerpo.total);
    const pl2 = await prev({ mensaje: 'Recuerda: votas en {puesto}, mesa {mesa}.', filtros: {} });
    ok(pl2.cuerpo.total === 3 && pl2.cuerpo.excluidos.sin_lugar === 3, 'si el mensaje pide {puesto} y {mesa}, quien no los tiene (Carla sin mesa, Diego y Mario sin puesto) queda fuera y se cuenta', pl2.cuerpo);
    const pSoloB = await prev({ mensaje: M1, filtros: {} }, lidB);
    ok(pSoloB.cuerpo.total === 1 && pSoloB.cuerpo.en_alcance === 2 && pSoloB.cuerpo.excluidos.dado_de_baja === 1, 'el otro líder: solo Luis (Karla pidió la baja)', pSoloB.cuerpo);
    const pCoord = await prev({ mensaje: M1, filtros: {} }, coord);
    ok(pCoord.cuerpo.total === 5, 'el coordinador alcanza a la gente de su líder (la misma lista) y no a la del otro', pCoord.cuerpo.total);
    const pSub = await prev({ mensaje: M1, filtros: {} }, subl);
    ok(pSub.cuerpo.total === 1, 'el sublíder alcanza solo lo que él registró', pSub.cuerpo.total);
    const gv = await api('GET', '/api/votantes?puesto=' + encodeURIComponent('Colegio Central') + '&limit=50', null, lidA);
    ok(gv.status === 200 && Number(gv.cuerpo.total) === 3 && gv.cuerpo.data.map((v) => v.id).sort((a, b) => a - b).join() === [v1, v2, vS].join(),
      '/api/votantes ahora filtra por puesto (?puesto=): solo las 3 personas de «Colegio Central» de su alcance', { s: gv.status, t: gv.cuerpo && gv.cuerpo.total });
    const gv2 = await api('GET', '/api/votantes?puesto=&limit=50', null, lidA);
    ok(gv2.status === 200 && Number(gv2.cuerpo.total) === 12, 'y un puesto vacío no filtra (sus 12 fichas, con o sin celular)', { t: gv2.cuerpo && gv2.cuerpo.total });
    const pRaros = await prev({ mensaje: M1, filtros: { territorio_id: '1 OR 1=1', apoya_a: 'cosa_inventada' } });
    ok(pRaros.status === 200 && pRaros.cuerpo.total === 5, 'un barrio o un «apoya a» inventados no entran al SQL: se ignoran', pRaros.cuerpo);
    const pRaros2 = await prev({ mensaje: M1, filtros: { puesto: "x' OR '1'='1" } });
    ok(pRaros2.status === 200 && pRaros2.cuerpo.total === 0, 'un puesto con comillas se compara como texto (parametrizado): no filtra de más', pRaros2.cuerpo);

    /* ======================================================================================================================= 6 */
    console.log('\n[6] Crear la lista: las revisiones del texto');
    const crearL = (cuerpo, como = lidA) => api('POST', `${W}/campanas`, cuerpo, como);
    const marcasAntes = (await q('SELECT COUNT(*) AS n FROM comunicaciones_campanas'))[0].n;
    const cAlc = await crearL({ mensaje: 'Hola {primer_nombre}, la Alcaldía nos necesita.', filtros: {} });
    ok(cAlc.status === 400 && /cargo/.test(cAlc.cuerpo.error), 'precampaña: un texto con «Alcaldía» no deja crear', cAlc.cuerpo);
    const cHuecos = await crearL({ mensaje: 'Hola {primer_nombre}, nos vemos el [día] a las [hora].', filtros: {} });
    ok(cHuecos.status === 400 && /corchetes/.test(cHuecos.cuerpo.error), 'los [corchetes] sin completar no dejan crear', cHuecos.cuerpo);
    const cRaro = await crearL({ mensaje: 'Hola {primer_nombre} {baja}', filtros: {} });
    ok(cRaro.status === 400 && /marcadores/.test(cRaro.cuerpo.error), 'un marcador que nadie llena no deja crear', cRaro.cuerpo);
    const cVacio = await crearL({ mensaje: '   ', filtros: {} });
    ok(cVacio.status === 400, 'un mensaje vacío no deja crear', cVacio.cuerpo);
    const cEnlaceSin = await crearL({ mensaje: 'Inscríbete aquí: {enlace}', filtros: {} }, lidSinEnlace);
    ok(cEnlaceSin.status === 400 && /enlace/.test(cEnlaceSin.cuerpo.error), '{enlace} sin enlace propio no deja crear', cEnlaceSin.cuerpo);
    await q(`UPDATE configuracion_campana SET slogan_campana = 'Por la alcaldía del cambio' WHERE id = 1`);
    const cSlogan = await crearL({ mensaje: 'Hola {primer_nombre}. {slogan}', filtros: {} });
    ok(cSlogan.status === 400 && /cargo/.test(cSlogan.cuerpo.error), 'el eslogan con el cargo bloquea cuando el mensaje lo usa', cSlogan.cuerpo);
    const cSloganOk = await crearL({ mensaje: 'Hola {primer_nombre}.', filtros: { puesto: 'No existe este puesto' } });
    ok(cSloganOk.status === 400 && /No hay a quién/.test(cSloganOk.cuerpo.error), 'y no bloquea un mensaje que no usa el eslogan (llega hasta la lista y ahí no encuentra a nadie)', cSloganOk.cuerpo);
    await q(`UPDATE configuracion_campana SET slogan_campana = 'Juntos por Manizales' WHERE id = 1`);
    const cNada = await crearL({ mensaje: M1, filtros: { puesto: 'No existe este puesto' } });
    ok(cNada.status === 400 && /No hay a quién/.test(cNada.cuerpo.error), 'sin personas no se crea la lista', cNada.cuerpo);
    ok((await q('SELECT COUNT(*) AS n FROM comunicaciones_campanas'))[0].n === marcasAntes, 'ningún rechazo dejó una campaña a medias');

    /* ======================================================================================================================= 7 */
    console.log('\n[7] Crear la lista de verdad');
    const c1 = await crearL({ mensaje: M1, filtros: MARCADA, plantilla_id: null });
    ok(c1.status === 201 && c1.cuerpo.total === 4 && c1.cuerpo.campana_id > 0, 'se crea con 4 personas', c1.cuerpo);
    const idL = c1.cuerpo.campana_id;
    const [fila] = await q('SELECT * FROM comunicaciones_campanas WHERE id = ?', [idL]);
    ok(fila.canal === 'whatsapp' && fila.estado === 'borrador' && fila.programado_para === null && Number(fila.created_by) === lidA && fila.total_destinatarios === 4, 'campaña canal whatsapp, borrador, SIN programado_para, de este líder', fila);
    const marca = typeof fila.filtros === 'string' ? JSON.parse(fila.filtros) : fila.filtros;
    ok(marca.origen === 'whatsapp_celular' && marca.segmento && marca.segmento.solo_autorizados === true, 'lleva la marca filtros.origen = whatsapp_celular y el segmento', marca);
    const envios = await q('SELECT * FROM comunicaciones_envios WHERE campana_id = ? ORDER BY id', [idL]);
    ok(envios.length === 4 && envios.every((e) => e.estado === 'pendiente' && e.destinatario_tipo === 'votante' && /^57\d{10}$/.test(e.destinatario_contacto)), 'cuatro filas pendientes, con el celular en formato 57…', envios.map((e) => e.destinatario_contacto));
    ok(envios.map((e) => e.destinatario_id).join() === [v1, v2, v3, vS].join(), 'en el orden barrio → nombre', envios.map((e) => e.destinatario_id));
    const dup = await crearL({ mensaje: M1, filtros: MARCADA });
    ok(dup.status === 200 && dup.cuerpo.campana_id === idL && dup.cuerpo.repetida === true, 'repetir lo mismo en un minuto devuelve la misma lista (un doble toque no la duplica)', dup.cuerpo);
    ok((await q(`SELECT COUNT(*) AS n FROM comunicaciones_campanas WHERE canal = 'whatsapp'`))[0].n === 1, 'hay una sola campaña de WhatsApp');
    const aud = await q(`SELECT detalle, usuario_id FROM auditoria WHERE accion = 'crear_lista_whatsapp_celular' AND entidad_id = ?`, [idL]);
    ok(aud.length === 1 && Number(aud[0].usuario_id) === lidA && /4 personas/.test(aud[0].detalle), 'la creación queda en la auditoría, a nombre del líder', aud);

    console.log('\n    El despachador y la reanudación NO la tocan (dos ciclos)');
    const smsAntes = (await q('SELECT COUNT(*) AS n FROM sms_envios'))[0].n;
    await crm.despacharCampanasProgramadas(); await crm.reanudarCampanasPendientes(); await espera(1300);
    await crm.despacharCampanasProgramadas(); await crm.cerrarCampanasSinFilasAbiertas(); await crm.reconciliarEnviando({ todas: true }); await espera(1300);
    const [despues] = await q('SELECT estado, programado_para, enviados, fallidos FROM comunicaciones_campanas WHERE id = ?', [idL]);
    const enviosDespues = await q('SELECT estado FROM comunicaciones_envios WHERE campana_id = ?', [idL]);
    ok(despues.estado === 'borrador' && despues.programado_para === null && despues.enviados === 0 && despues.fallidos === 0, 'sigue en borrador, sin fecha, sin contadores tocados', despues);
    ok(enviosDespues.every((e) => e.estado === 'pendiente') && (await q('SELECT COUNT(*) AS n FROM sms_envios'))[0].n === smsAntes, 'las cuatro filas siguen pendientes y no salió ningún mensaje', enviosDespues);

    /* ======================================================================================================================= 8 */
    console.log('\n[8] Abrir, marcar, omitir, deshacer');
    const ab = await api('GET', `${W}/campanas/${idL}`, null, lidA);
    ok(ab.status === 200 && ab.cuerpo.envios.length === 4 && ab.cuerpo.lista.mensaje === M1 && ab.cuerpo.lista.pendientes === 4, 'se abre con sus 4 personas pendientes', ab.cuerpo.lista);
    ok(ab.cuerpo.envios[0].nombre.startsWith('Ana') && ab.cuerpo.envios[0].barrio === 'Barrio Prueba A ' + sello && ab.cuerpo.envios[0].puesto === 'Colegio Central' && String(ab.cuerpo.envios[0].mesa) === '5', 'cada persona trae nombre, barrio, puesto y mesa para armar su mensaje', ab.cuerpo.envios[0]);
    ok(ab.cuerpo.contexto.candidato === 'Candidata Ejemplo' && ab.cuerpo.contexto.enlace === null, 'trae lo de la campaña (y sin {enlace} no manda enlace)', ab.cuerpo.contexto);
    const [e1, e2, e3, e4] = ab.cuerpo.envios;
    const marcar = (e, accion, como = lidA, idCamp = idL) => api('POST', `${W}/campanas/${idCamp}/envios/${e.id}/${accion}`, {}, como);
    const m1 = await marcar(e1, 'enviado');
    ok(m1.status === 200 && m1.cuerpo.envio.estado === 'enviado' && m1.cuerpo.envio.enviado_en && m1.cuerpo.resumen.enviados === 1 && m1.cuerpo.resumen.pendientes === 3, 'marcar enviado: queda con su hora y la campaña cuenta 1', m1.cuerpo);
    await espera(1100);
    const m1b = await marcar(e1, 'enviado');
    ok(m1b.status === 200 && m1b.cuerpo.envio.enviado_en === m1.cuerpo.envio.enviado_en && m1b.cuerpo.resumen.enviados === 1, 'marcar dos veces es idempotente y conserva la primera hora', m1b.cuerpo);
    const m1c = await marcar(e1, 'omitido');
    ok(m1c.status === 409, 'lo ya enviado no se puede omitir', m1c.status);
    const m2 = await marcar(e2, 'omitido');
    ok(m2.status === 200 && m2.cuerpo.envio.estado === 'omitido' && m2.cuerpo.resumen.omitidos === 1, 'omitir', m2.cuerpo);
    const m2b = await marcar(e2, 'enviado');
    ok(m2b.status === 409, 'una persona omitida no se marca enviada sin deshacer antes', m2b.status);
    const m2c = await marcar(e2, 'deshacer');
    ok(m2c.status === 200 && m2c.cuerpo.envio.estado === 'pendiente', 'deshacer una omisión propia', m2c.cuerpo);
    await marcar(e2, 'omitido');

    console.log('\n    Un líder solo toca lo suyo');
    const otro1 = await marcar(e3, 'enviado', lidB);
    ok(otro1.status === 403, 'otro líder NO puede marcar un envío ajeno → 403', otro1.status);
    const otro2 = await api('GET', `${W}/campanas/${idL}`, null, lidB);
    ok(otro2.status === 403, 'ni abrir la lista ajena → 403', otro2.status);
    const otro3 = await marcar(e3, 'enviado', admin.id);
    ok(otro3.status === 403, 'ni el administrador → 403', otro3.status);
    const otro4 = await marcar(e3, 'enviado', coord);
    ok(otro4.status === 403, 'ni el coordinador desde esta pantalla → 403', otro4.status);
    const noExiste = await api('POST', `${W}/campanas/99999999/envios/${e3.id}/enviado`, {}, lidA);
    ok(noExiste.status === 404, 'una lista que no existe → 404', noExiste.status);
    const [{ id: idOtraCamp }] = [{ id: (await q(`INSERT INTO comunicaciones_campanas (nombre, canal, mensaje, estado, created_by) VALUES ('Otra campaña de SMS', 'sms', 'x', 'borrador', ?)`, [lidA])).insertId }];
    const cruzada = await api('POST', `${W}/campanas/${idOtraCamp}/envios/${e3.id}/enviado`, {}, lidA);
    ok(cruzada.status === 404, 'una campaña que NO es una lista del celular no se puede marcar → 404', cruzada.status);
    await q('DELETE FROM comunicaciones_campanas WHERE id = ?', [idOtraCamp]);
    const envioAjeno = await api('POST', `${W}/campanas/${idL}/envios/999999999/enviado`, {}, lidA);
    ok(envioAjeno.status === 404, 'un envío que no está en la lista → 404', envioAjeno.status);
    ok((await q('SELECT estado FROM comunicaciones_envios WHERE id = ?', [e3.id]))[0].estado === 'pendiente', 'ningún intento ajeno cambió nada');

    await marcar(e3, 'enviado'); await marcar(e4, 'enviado');
    const [cierre] = await q('SELECT estado, enviados, enviado_en FROM comunicaciones_campanas WHERE id = ?', [idL]);
    ok(cierre.estado === 'enviado' && cierre.enviados === 3 && cierre.enviado_en, 'sin pendientes la campaña se cierra: enviado, 3 enviados', cierre);
    const mis = await api('GET', `${W}/campanas`, null, lidA);
    ok(mis.status === 200 && mis.cuerpo.length === 1 && mis.cuerpo[0].enviados === 3 && mis.cuerpo[0].omitidos === 1 && mis.cuerpo[0].pendientes === 0 && mis.cuerpo[0].total === 4, '«Mis envíos» muestra el avance', mis.cuerpo);
    const misB = await api('GET', `${W}/campanas`, null, lidB);
    ok(misB.cuerpo.length === 0, 'el otro líder no ve listas ajenas', misB.cuerpo);

    console.log('\n    «Aún no les he escrito con este mensaje»');
    const pNo = await prev({ mensaje: M1, filtros: { aun_no_escritos: true, ...MARCADA } });
    ok(pNo.cuerpo.total === 1 && pNo.cuerpo.excluidos.ya_escrito === 4, 'queda solo Bruno (lo omitiste, no se le escribió) y se cuentan 4 «ya les escribiste»: Ana, Carla, Sofía y Mario, que comparte el celular de Ana', pNo.cuerpo);
    const pOtro = await prev({ mensaje: M2, filtros: { aun_no_escritos: true, ...MARCADA } });
    ok(pOtro.cuerpo.total === 4, 'con OTRO mensaje vuelven a entrar todos', pOtro.cuerpo.total);

    /* ======================================================================================================================= 9 */
    console.log('\n[9] La lista se vuelve a leer al abrirla');
    const c2 = await crearL({ mensaje: M2, filtros: MARCADA });
    const id2 = c2.cuerpo.campana_id;
    await q('UPDATE votantes SET no_contactar = 1 WHERE id = ?', [v2]);
    await q('UPDATE votantes SET consentimiento_whatsapp = 0 WHERE id = ?', [v3]);
    const v99 = await votante({ nombre: `Comparte Numero De Sofia ${sello}`, telefono: T(14), territorio: bA, lider: lidB, wa: 1, baja: true });
    const ab2 = await api('GET', `${W}/campanas/${id2}`, null, lidA);
    const por = Object.fromEntries(ab2.cuerpo.envios.map((e) => [e.nombre.split(' ')[0], e]));
    ok(por.Bruno.estado === 'omitido' && por.Carla.estado === 'omitido' && por['Sofía'].estado === 'omitido' && por.Ana.estado === 'pendiente', 'quien pidió la baja, retiró WhatsApp o comparte el número de una baja pasa a «omitido»; los demás siguen', ab2.cuerpo.envios.map((e) => [e.nombre, e.estado]));
    ok(ab2.cuerpo.lista.pendientes === 1, 'la lista cuenta 1 pendiente', ab2.cuerpo.lista);
    const deshBaja = await marcar(por.Bruno, 'deshacer', lidA, id2);
    ok(deshBaja.status === 409, 'lo omitido por una baja NO se puede deshacer', deshBaja.status);
    const enviarBaja = await marcar(por.Bruno, 'enviado', lidA, id2);
    ok(enviarBaja.status === 409, 'ni marcar como enviado', enviarBaja.status);
    await q('UPDATE votantes SET no_contactar = 0 WHERE id = ?', [v2]);
    await q('UPDATE votantes SET consentimiento_whatsapp = 1 WHERE id = ?', [v3]);
    await q('DELETE FROM votantes WHERE id = ?', [v99]);       // la ficha de baja que compartía el número de Sofía: fuera, para que no afecte lo que sigue

    /* ======================================================================================================================= 10 */
    console.log('\n[10] Plantillas sembradas con {enlace}, {puesto} y {mesa}');
    const plSaludo = sembradas.find((p) => /Saludo/.test(p.nombre));
    const cSaludo = await crearL({ mensaje: plSaludo.cuerpo, filtros: { territorio_id: bA, puesto: 'Colegio Central' }, plantilla_id: plSaludo.id });
    ok(cSaludo.status === 201 && cSaludo.cuerpo.total === 2, 'el saludo con {enlace} se crea para quien tiene enlace', cSaludo.cuerpo);
    const abS = await api('GET', `${W}/campanas/${cSaludo.cuerpo.campana_id}`, null, lidA);
    ok(/^https:\/\/campana\.prueba\/i\/[A-Za-z0-9_-]+$/.test(abS.cuerpo.contexto.enlace || ''), 'la lista trae el enlace para llenar {enlace}', abS.cuerpo.contexto);
    ok(/WhatsApp · Saludo|Saludo e invitación/.test(abS.cuerpo.lista.nombre), 'el nombre de la lista dice qué plantilla es', abS.cuerpo.lista.nombre);
    const plEnc = sembradas.find((p) => /encuentro/.test(p.nombre));
    const cEnc = await crearL({ mensaje: plEnc.cuerpo, filtros: {} });
    ok(cEnc.status === 400 && /corchetes/.test(cEnc.cuerpo.error), 'la invitación sembrada no deja crear hasta completar [día], [hora] y [lugar]', cEnc.cuerpo);
    const cEnc2 = await crearL({ mensaje: plEnc.cuerpo.replace('[día]', 'el jueves').replace('[hora]', '6 p. m.').replace('[lugar]', 'la sede'), filtros: {} });
    ok(cEnc2.status === 201, 'completada, sí', cEnc2.cuerpo);
    const plVota = sembradas.find((p) => /dónde vota/.test(p.nombre));
    const cVota = await crearL({ mensaje: plVota.cuerpo, filtros: MARCADA });
    ok(cVota.status === 201 && cVota.cuerpo.total === 3 && cVota.cuerpo.excluidos.sin_lugar === 2, 'el recordatorio de dónde vota: 3 personas y 2 fuera por no tener puesto o mesa', cVota.cuerpo);

    /* ======================================================================================================================= 11 */
    console.log('\n[11] CRM de escritorio: «WhatsApp (celular)», solo lectura');
    const hist = await api('GET', '/api/comunicaciones/campanas', null, admin.id);
    const laMia = (hist.cuerpo || []).find((c) => c.id === idL);
    ok(hist.status === 200 && laMia && laMia.canal === 'whatsapp' && laMia.filtros.origen === 'whatsapp_celular' && /Lider Uno/.test(laMia.creado_por_nombre) && laMia.enviados === 3 && Number(laMia.omitidos) === 1, 'el administrador la ve, con su líder, 3 enviados y 1 omitido', laMia);
    const histC = await api('GET', '/api/comunicaciones/campanas', null, coord);
    ok((histC.cuerpo || []).some((c) => c.id === idL), 'el coordinador la ve (es de un líder de su rama)');
    const histB = await api('GET', '/api/comunicaciones/campanas', null, lidB);
    ok(!(histB.cuerpo || []).some((c) => c.id === idL), 'el otro líder no la ve');
    const det = await api('GET', `/api/comunicaciones/campanas/${idL}`, null, admin.id);
    ok(det.status === 200 && det.cuerpo.envios.length === 4 && Number(det.cuerpo.resumen.enviados) === 3, 'el detalle del CRM funciona sobre la lista', det.cuerpo && det.cuerpo.resumen);
    const rechazo = await api('POST', '/api/comunicaciones/campanas', { nombre: 'x', canal: 'whatsapp', mensaje: 'x', filtros: {} }, admin.id);
    ok(rechazo.status === 400 && /todavía no está disponible/.test(rechazo.cuerpo.error), 'el envío masivo por API sigue rechazado, sin culpar a Meta', rechazo.cuerpo);

    /* ======================================================================================================================= 12 */
    console.log('\n[12] Chromium real');
    fs.mkdirSync(SALIDA, { recursive: true });
    navegador = await lanzar();
    const p = await navegador.pagina('about:blank');
    const celular = () => p.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    const escritorio = () => p.cmd('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    const entrarComo = async (id) => { await p.cmd('Network.clearBrowserCookies'); await p.cmd('Network.setCookie', { name: 'ej_usuario', value: String(id), url: base }); };
    let visita = 0;
    const erroresAcum = [];      // los de cada documento que se deja atrás (cada navegación empieza con la lista vacía)
    const ir = async (ruta, ms = 2200) => {
      try { erroresAcum.push(...await p.ev('window.__errs ? window.__errs.slice() : []')); } catch (_) { /* sin documento */ }
      const [sin, hash] = ruta.split('#');
      await p.cmd('Page.navigate', { url: base + sin + (sin.includes('?') ? '&' : '?') + 'r=' + (++visita) + (hash ? '#' + hash : '') });
      await espera(ms);
    };
    const foto = async (nombre) => {
      const r = await p.cmd('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SALIDA, nombre + '.png'), Buffer.from(r.result.data, 'base64'));
    };
    // Frena SOLO la navegación a wa.me (no se abre ningún chat) y deja pasar el resto; anota cada enlace tocado. Y recoge errores de consola.
    await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__abiertos = []; window.__errs = [];
      document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href^="https://wa.me/"]'); if (a) { window.__abiertos.push(a.href); e.preventDefault(); } }, true);
      var ce = console.error; console.error = function () { window.__errs.push(Array.prototype.join.call(arguments, ' ')); ce.apply(console, arguments); };
      window.addEventListener('error', function (e) { window.__errs.push('error: ' + e.message); });
      window.addEventListener('unhandledrejection', function (e) { window.__errs.push('rechazo: ' + (e.reason && e.reason.message || e.reason)); });
      window.confirm = function () { return true; };
    ` });
    const sinDesborde = () => p.ev('document.documentElement.scrollWidth <= window.innerWidth + 1');
    const errores = async () => erroresAcum.concat(await p.ev('window.__errs ? window.__errs.slice() : []'));
    const clic = (sel) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
    const texto = (sel) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e ? e.textContent.replace(/\\s+/g, ' ').trim() : null; })()`);
    const visible = (sel) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.offsetParent !== null; })()`);
    const escribir = (sel, valor) => p.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(valor)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);

    /* ------------ el menú del celular */
    await celular();
    for (const [quien, id, espera_] of [['líder', lidA, true], ['coordinador', coord, true], ['sublíder', subl, true], ['administrador', admin.id, false]]) {
      await entrarComo(id);
      await ir('/app/inicio.html', 2600);
      const menu = await p.ev(`Array.from(document.querySelectorAll('#menu-app .menu-boton strong')).map((e) => e.textContent.trim())`);
      ok(menu.includes('Enviar por WhatsApp') === espera_, `menú del celular · ${quien}: ${espera_ ? 'tiene' : 'no tiene'} «Enviar por WhatsApp»`, menu);
    }
    await q(`UPDATE complementos_campana SET activo = 0 WHERE clave = 'whatsapp_celular'`); C.invalidar();
    await entrarComo(lidA); await ir('/app/inicio.html', 2600);
    const menuApagado = await p.ev(`Array.from(document.querySelectorAll('#menu-app .menu-boton strong')).map((e) => e.textContent.trim())`);
    ok(!menuApagado.includes('Enviar por WhatsApp'), 'con el complemento apagado, el líder no ve la entrada');
    await ir('/app/enviar-whatsapp.html', 1500);
    ok(/Este complemento no está activo/.test((await texto('body')) || ''), 'y su pantalla dice «Este complemento no está activo»');
    await q(`UPDATE complementos_campana SET activo = 1 WHERE clave = 'whatsapp_celular'`); C.invalidar();

    /* ------------ la pantalla, a 390×844 */
    await entrarComo(lidA);
    await ir('/app/enviar-whatsapp.html', 2800);
    ok(await visible('#paso-1') && (await texto('#wa-aviso')) === 'Enviado significa que abriste el chat; no confirma que la persona lo recibió.', 'paso 1 visible y el aviso fijo con el texto exacto');
    ok(await p.ev(`getComputedStyle(document.getElementById('wa-aviso')).position === 'sticky'`), 'el aviso queda fijo arriba al desplazar');
    const opciones = await p.ev(`Array.from(document.querySelectorAll('#plantilla option')).map((o) => o.textContent.trim())`);
    ok(opciones.includes('Saludo e invitación a inscribirse') && opciones.includes('Recordatorio de dónde vota') && !opciones.some((o) => /Ya voté/.test(o)), 'el desplegable trae las plantillas (sin la de «Ya voté»)', opciones);
    const fichas = await p.ev(`Array.from(document.querySelectorAll('#wa-fichas .wa-ficha')).map((b) => b.textContent.trim())`);
    ok(['{primer_nombre}', '{nombre}', '{puesto}', '{mesa}', '{candidato}', '{slogan}'].every((f) => fichas.includes(f)) && fichas.includes('{enlace}'), 'las fichas de marcadores (y {enlace}, porque tiene enlace)', fichas);
    ok(await sinDesborde(), 'paso 1 · 390 px: sin desborde horizontal');
    await foto('390-paso1-vacio');
    ok(await p.ev(`document.getElementById('btn-sig').disabled === true`), 'sin mensaje, «Siguiente» está apagado');

    await escribir('#mensaje', 'Hola {primer_nombre}, el cargo es la Alcaldía.');
    await espera(200);
    ok(/menciona el cargo/.test((await texto('#wa-problemas')) || '') && await p.ev(`document.getElementById('btn-sig').disabled === true`), 'precampaña: con «Alcaldía» aparece el aviso y no deja seguir');
    await foto('390-paso1-cargo');
    await escribir('#mensaje', '');
    await p.ev(`(() => { const t = document.getElementById('mensaje'); t.value = 'Hola , te escribo.'; t.focus(); t.setSelectionRange(5, 5); t.dispatchEvent(new Event('click')); t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await clic('[data-ficha="{primer_nombre}"]');
    await espera(150);
    ok((await p.ev(`document.getElementById('mensaje').value`)) === 'Hola {primer_nombre}, te escribo.', 'tocar una ficha inserta el marcador donde está el cursor', await p.ev(`document.getElementById('mensaje').value`));
    await escribir('#mensaje', M1);
    await espera(200);
    const previa = await p.ev(`document.getElementById('wa-previa').textContent`);
    const primerEj = String(ctxA.cuerpo.ejemplo.nombre).split(/\s+/)[0];
    ok(previa.startsWith('Hola ' + primerEj + ',') && /Candidata Ejemplo/.test(previa) && !/\{/.test(previa), 'la vista previa usa una persona real de su lista y llena los marcadores', previa);
    ok(await p.ev(`document.getElementById('btn-sig').disabled === false`), 'con un mensaje válido «Siguiente» se enciende');
    await foto('390-paso1');
    await p.ev(`(() => { const s = document.getElementById('plantilla'); const o = Array.from(s.options).find((x) => /Invitación a un encuentro/.test(x.textContent)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await espera(200);
    ok(/corchetes/.test((await texto('#wa-problemas')) || '') && await p.ev(`document.getElementById('btn-sig').disabled === true`), 'elegir la plantilla con [día] [hora] [lugar]: pide completarla antes de seguir');
    await escribir('#mensaje', M1);
    await clic('#btn-sig');
    await espera(900);

    ok(await visible('#paso-2'), 'paso 2 visible');
    ok((await p.ev(`document.getElementById('total-personas') && document.getElementById('total-personas').textContent`)) === '5', 'el total antes de seguir: 5 personas (la casilla viene desmarcada: Diego, «Sin respuesta», entra)', await texto('#wa-total'));
    ok(/Quedan fuera/.test((await texto('#wa-fuera')) || '') && /1 sin un celular válido/.test(await texto('#wa-fuera')) && /2 pidieron no recibir mensajes/.test(await texto('#wa-fuera')), 'explica quién queda fuera', await texto('#wa-fuera'));
    ok((await texto('#fuera-no-quieren')) === 'No quieren WhatsApp: 1', 'el resumen muestra APARTE «No quieren WhatsApp: 1» (Elena, que tocó «No quiero recibir más»)', await texto('#wa-fuera'));
    ok(!/no autorizaron/.test((await texto('#wa-fuera')) || '') && !/sin aceptar WhatsApp masivo/.test((await texto('#wa-fuera')) || ''), 'y sin la casilla marcada no cuenta a nadie como «sin aceptar»', await texto('#wa-fuera'));
    ok((await p.ev(`document.getElementById('f-autorizados').checked`)) === false, '«Solo quienes aceptaron WhatsApp masivo» viene DESMARCADA');
    ok((await p.ev(`document.getElementById('f-autorizados').parentElement.textContent.replace(/\\s+/g, ' ').trim()`)) === 'Solo quienes aceptaron WhatsApp masivo', 'y se llama «Solo quienes aceptaron WhatsApp masivo»', await p.ev(`document.getElementById('f-autorizados').parentElement.textContent`));
    ok(!(await p.ev(`/autorizaron WhatsApp|no autorizó WhatsApp/.test(document.body.textContent)`)), 'la pantalla ya no dice «autorizaron WhatsApp» ni «no autorizó WhatsApp» en ninguna parte');
    ok(await sinDesborde(), 'paso 2 · 390 px: sin desborde');
    await foto('390-paso2');
    await p.ev(`(() => { const c = document.getElementById('f-autorizados'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await espera(900);
    ok((await texto('#total-personas')) === '4' && /1 sin aceptar WhatsApp masivo \(no respondieron\)/.test((await texto('#wa-fuera')) || '') && (await texto('#fuera-no-quieren')) === 'No quieren WhatsApp: 1',
      'al MARCARLA quedan 4 (solo los = 1): Diego pasa a «sin aceptar WhatsApp masivo», y «No quieren WhatsApp: 1» sigue aparte', await texto('#wa-fuera'));
    await foto('390-paso2-solo-aceptaron');
    await p.ev(`(() => { const s = document.getElementById('f-territorio'); s.value = ${JSON.stringify(String(bA))}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await espera(900);
    ok((await texto('#total-personas')) === '2', 'filtrar por barrio: 2 personas', await texto('#wa-total'));
    await p.ev(`(() => { const s = document.getElementById('f-territorio'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); const t = document.getElementById('f-puesto'); t.value = 'Colegio Central'; t.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await espera(900);
    ok((await texto('#total-personas')) === '3', 'filtrar por puesto: 3 personas', await texto('#wa-total'));
    await p.ev(`(() => { const t = document.getElementById('f-puesto'); t.value = ''; t.dispatchEvent(new Event('change', { bubbles: true })); const a = document.getElementById('f-apoya'); a.value = 'concejo'; a.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await espera(900);
    ok((await texto('#total-personas')) === '2', 'filtrar por «Apoya a»: 2 personas', await texto('#wa-total'));
    await p.ev(`(() => { const a = document.getElementById('f-apoya'); a.value = ''; a.dispatchEvent(new Event('change', { bubbles: true })); const c = document.getElementById('f-no-escritos'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await espera(900);
    ok((await texto('#total-personas')) === '1', '«aún no les he escrito con este mensaje»: queda 1', await texto('#wa-total'));
    await p.ev(`(() => { const c = document.getElementById('f-no-escritos'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await espera(900);
    ok((await texto('#total-personas')) === '4', 'sin filtros vuelve a 4');
    await clic('#btn-sig'); await espera(500);
    ok(await visible('#paso-3') && /4/.test((await texto('#resumen-lista')) || ''), 'paso 3: el resumen dice 4 personas');
    await foto('390-paso3');
    const antesCamp = (await q(`SELECT COUNT(*) AS n FROM comunicaciones_campanas WHERE canal = 'whatsapp'`))[0].n;
    // M1 ya se usó hace menos de un minuto con los mismos filtros → devolvería la lista de antes. Para una lista NUEVA se cambia el mensaje.
    await clic('#btn-atras'); await clic('#btn-atras'); await espera(300);
    const M3 = 'Hola {primer_nombre}, te escribo del equipo de {candidato}. ¿Nos vemos mañana?\nSaludos & abrazos 🙂';
    await escribir('#mensaje', M3);
    await clic('#btn-sig'); await espera(1100); await clic('#btn-sig'); await espera(600);
    await clic('#btn-crear'); await espera(2800);
    const [{ n: despuesCamp }] = await q(`SELECT COUNT(*) AS n FROM comunicaciones_campanas WHERE canal = 'whatsapp'`);
    ok(despuesCamp === antesCamp + 1, 'el botón «Crear lista y empezar» creó UNA lista', { antesCamp, despuesCamp });
    ok(/#c=\d+/.test(await p.ev('location.hash')) && await visible('#vista-lista'), 'abre la lista creada (la dirección lleva #c=ID)');
    ok((await texto('#lista-contador')) === '0 de 4 enviados', 'contador «0 de 4 enviados»', await texto('#lista-contador'));
    const filas = await p.ev(`Array.from(document.querySelectorAll('.wa-fila')).map((f) => ({ nombre: f.querySelector('.nombre').textContent, barrio: f.querySelector('.dato').textContent, estado: f.dataset.estado, tiene: !!f.querySelector('a.wa-abrir') }))`);
    ok(filas.length === 4 && filas.every((f) => f.estado === 'pendiente' && f.tiene) && /^Ana/.test(filas[0].nombre) && filas[0].barrio === 'Barrio Prueba A ' + sello, 'cuatro filas con nombre, barrio y botón verde «Abrir WhatsApp»', filas);
    ok(await p.ev(`document.querySelector('.wa-fila').classList.contains('siguiente')`), 'la primera pendiente va resaltada como «siguiente»');
    ok(await sinDesborde(), 'lista · 390 px: sin desborde');
    await foto('390-lista');
    const href1 = await p.ev(`document.querySelector('.wa-fila a.wa-abrir').href`);
    const esperado1 = 'https://wa.me/57' + T(1) + '?text=' + encodeURIComponent('Hola Ana, te escribo del equipo de Candidata Ejemplo. ¿Nos vemos mañana?\nSaludos & abrazos 🙂');
    ok(href1 === esperado1 && href1.includes('%C2%BF') && href1.includes('%C3%B1') && href1.includes('%0A') && href1.includes('%26') && !/\s/.test(href1), '«Abrir WhatsApp» arma wa.me/57<celular>?text=<mensaje> con «ñ», «¿», «&», emoji y salto de línea codificados', href1);

    console.log('\n    Tocar «Abrir WhatsApp»');
    await clic('.wa-fila a.wa-abrir');
    await espera(1400);
    const abiertos = await p.ev('window.__abiertos');
    ok(abiertos.length === 1 && abiertos[0] === esperado1, 'el toque llevó al enlace correcto (frenado: no se abrió ningún chat)', abiertos);
    const [fe1] = await q(`SELECT estado, enviado_en FROM comunicaciones_envios WHERE campana_id = (SELECT MAX(id) FROM comunicaciones_campanas WHERE canal = 'whatsapp') ORDER BY id LIMIT 1`);
    ok(fe1.estado === 'enviado' && fe1.enviado_en, 'y el envío quedó «enviado» con su hora en la base', fe1);
    ok((await texto('#lista-contador')) === '1 de 4 enviados', 'contador «1 de 4 enviados»', await texto('#lista-contador'));
    const orden = await p.ev(`Array.from(document.querySelectorAll('.wa-fila')).map((f) => f.dataset.estado)`);
    ok(orden.join() === 'pendiente,pendiente,pendiente,enviado', 'la fila enviada baja al final', orden);
    ok(/^Enviado ✓ \d{2}:\d{2}$/.test((await texto('.wa-fila:last-child .wa-sello')) || ''), 'dice «Enviado ✓ hh:mm»', await texto('.wa-fila:last-child .wa-sello'));
    ok(await p.ev(`document.querySelector('.wa-fila').classList.contains('siguiente')`), 'la siguiente pendiente queda resaltada');
    await foto('390-lista-enviado');

    console.log('\n    Omitir, deshacer, «Siguiente» y retomar');
    await clic('.wa-fila[data-estado="pendiente"] [data-omitir]'); await espera(900);
    ok((await texto('#lista-detalle')) && /1 omitidos/.test(await texto('#lista-detalle')) && /Faltan 2/.test(await texto('#lista-detalle')), '«Omitir» la salta: faltan 2, 1 omitido', await texto('#lista-detalle'));
    ok(await p.ev(`!!document.querySelector('[data-deshacer]')`), 'la omitida ofrece «Deshacer»');
    await clic('[data-deshacer]'); await espera(900);
    ok(/Faltan 3/.test((await texto('#lista-detalle')) || ''), '«Deshacer» la devuelve a pendiente: faltan 3', await texto('#lista-detalle'));
    await p.ev(`window.scrollTo(0, document.body.scrollHeight)`);
    await clic('#btn-siguiente'); await espera(700);
    ok(await p.ev(`document.querySelectorAll('.wa-fila.siguiente').length === 1 && document.querySelector('.wa-fila.siguiente').dataset.estado === 'pendiente'`), '«Siguiente» salta a la próxima pendiente');
    await ir('/app/enviar-whatsapp.html#c=' + (await q(`SELECT MAX(id) AS id FROM comunicaciones_campanas WHERE canal = 'whatsapp'`))[0].id, 2800);
    ok((await texto('#lista-contador')) === '1 de 4 enviados' && (await p.ev(`Array.from(document.querySelectorAll('.wa-fila')).map((f) => f.dataset.estado).join()`)) === 'pendiente,pendiente,pendiente,enviado', 'al recargar sigue donde iba: 1 de 4 y la enviada al final');
    await clic('#btn-mis'); await espera(1500);
    ok(await visible('#vista-mis') && /1 de 4/.test((await texto('#mis-listas')) || '') && /Faltan 3/.test(await texto('#mis-listas')), '«Mis envíos por WhatsApp» lista sus campañas con el avance');
    ok(await sinDesborde(), 'mis envíos · 390 px: sin desborde');
    await foto('390-mis-envios');
    await clic('[data-lista]'); await espera(1800);
    ok(await visible('#vista-lista') && (await texto('#lista-contador')) !== '', 'al abrir una sigue donde iba');
    for (let i = 0; i < 3; i++) { await clic('.wa-fila[data-estado="pendiente"] a.wa-abrir'); await espera(700); }
    await espera(900);
    ok(/Terminaste esta lista/.test((await texto('#lista-detalle')) || '') && (await texto('#lista-contador')) === '4 de 4 enviados', 'al terminar: «4 de 4 enviados» y «Terminaste esta lista»', await texto('#lista-detalle'));
    ok(await p.ev(`document.getElementById('btn-siguiente').disabled === true`), 'y «Siguiente» queda apagado');
    const ultima = (await q(`SELECT id, estado, enviados FROM comunicaciones_campanas WHERE canal = 'whatsapp' ORDER BY id DESC LIMIT 1`))[0];
    ok(ultima.estado === 'enviado' && ultima.enviados === 4, 'en la base la campaña quedó cerrada con 4 enviados', ultima);

    console.log('\n    Sin señal al anotar: queda en cola y se anota al volver');
    const c5 = await crearL({ mensaje: 'Hola {primer_nombre}, un saludo desde el equipo.', filtros: { territorio_id: bA } });
    await ir('/app/enviar-whatsapp.html#c=' + c5.cuerpo.campana_id, 2600);
    await p.ev(`(() => { window.__fetchOriginal = window.fetch; window.fetch = function (u) { if (String(u).indexOf('/envios/') >= 0) return Promise.reject(new TypeError('Failed to fetch')); return window.__fetchOriginal.apply(this, arguments); }; })()`);
    await clic('.wa-fila a.wa-abrir'); await espera(1200);
    ok((await p.ev(`document.querySelector('.wa-fila:last-child').dataset.estado`)) === 'enviado', 'sin señal la fila igual queda «enviado» en pantalla');
    ok((await q('SELECT COUNT(*) AS n FROM comunicaciones_envios WHERE campana_id = ? AND estado = ?', [c5.cuerpo.campana_id, 'enviado']))[0].n === 0, 'y todavía no se anotó en el servidor');
    ok((await p.ev(`JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.indexOf('wa_cola_') === 0)) || '[]').length`)) === 1, 'queda una marca en cola en el celular');
    await p.ev(`window.fetch = window.__fetchOriginal; window.dispatchEvent(new Event('online'))`);
    await espera(1500);
    ok((await q('SELECT COUNT(*) AS n FROM comunicaciones_envios WHERE campana_id = ? AND estado = ?', [c5.cuerpo.campana_id, 'enviado']))[0].n === 1, 'al volver la señal se anota sola');
    const errs = await errores();
    ok(errs.length === 0 && p.avisos.length === 0, 'cero errores de consola en toda la prueba a 390 px', { errs, avisos: p.avisos });

    /* ------------ la misma pantalla en el computador */
    console.log('\n    1366×768');
    await escritorio();
    await ir('/app/enviar-whatsapp.html', 2800);
    ok(await visible('#paso-1') && await sinDesborde(), 'paso 1 a 1366×768: visible y sin desborde');
    await escribir('#mensaje', M2); await espera(200);
    await clic('#btn-sig'); await espera(900);
    ok(await visible('#paso-2') && await sinDesborde(), 'paso 2 a 1366×768: sin desborde');
    await foto('1366-paso2');
    await ir('/app/enviar-whatsapp.html#mis', 2400);
    ok(await visible('#vista-mis') && await sinDesborde(), 'mis envíos a 1366×768: sin desborde');
    await foto('1366-mis-envios');
    const errs2 = await errores();
    ok(errs2.length === 0 && p.avisos.length === 0, 'cero errores de consola a 1366×768', { errs2, avisos: p.avisos });

    /* ------------ el CRM de escritorio */
    console.log('\n    CRM (admin, 1366×768)');
    await entrarComo(admin.id);
    await ir('/crm.html', 3200);
    ok(await visible('#panel-wa-celular') && /Lider Uno/.test((await texto('#tbody-wa-celular')) || ''), 'el panel «avance por líder» aparece con el líder', await texto('#tbody-wa-celular'));
    const hCrm = await texto('#tbody-campanas');
    ok(/WhatsApp \(celular\)/.test(hCrm || '') && /Terminada|En curso/.test(hCrm || ''), 'el historial las rotula «WhatsApp (celular)», «En curso» o «Terminada»', (hCrm || '').slice(0, 300));
    ok(await p.ev(`Array.from(document.querySelectorAll('#tbody-campanas tr')).filter((r) => /WhatsApp \\(celular\\)/.test(r.textContent)).every((r) => !/Eliminar/.test(r.textContent) && /Ver detalle/.test(r.textContent))`),
      'las filas de «WhatsApp (celular)» solo ofrecen «Ver detalle»: solo lectura (ni el administrador las elimina fila por fila)');
    ok(await sinDesborde(), 'crm.html · 1366 px: sin desborde horizontal');
    await p.ev(`document.getElementById('panel-wa-celular').scrollIntoView()`); await espera(300);
    await foto('1366-crm');
    await p.ev(`(() => { const f = Array.from(document.querySelectorAll('#tbody-campanas tr')).find((r) => /WhatsApp \\(celular\\)/.test(r.textContent)); f.querySelector('button').click(); })()`);
    await espera(1200);
    ok(/Solo lectura/.test((await texto('#detalle-campana-resumen')) || '') && /Chat abierto/.test((await texto('#tbody-detalle-envios')) || ''), 'el detalle dice «Solo lectura» y «Chat abierto ✓» (no «Enviado»)', await texto('#detalle-campana-resumen'));
    ok(!(await p.ev(`!!document.querySelector('#detalle-campana-resumen button')`)), 'sin botón de reintentar: no hay nada que reenviar desde el CRM');
    await foto('1366-crm-detalle');
    ok((await errores()).length === 0 && p.avisos.length === 0, 'cero errores de consola en el CRM');

    /* ------------ el asistente de escritorio sigue funcionando con el módulo compartido */
    console.log('\n    Asistente de escritorio (Votantes) con el módulo compartido');
    await ir('/votantes.html', 3200);
    ok(await p.ev(`typeof window.EnvioWhatsApp === 'object' && typeof window.EnvioWhatsApp.abrir === 'function' && window.MarcadoresWhatsapp && window.EnvioWhatsApp.reemplazarMarcadores('Hola {primer_nombre}', { nombre: 'Ana María' }) === 'Hola Ana'`), 'votantes.html: EnvioWhatsApp sigue funcionando y usa el módulo compartido');
    ok((await errores()).length === 0, 'votantes.html sin errores de consola', await errores());

    /* ======================================================================================================================= 13 */
    console.log('\n[13] Orden 179 (parche 394): quién entra en una lista NUEVA con los filtros por omisión');
    const idsDe = async (idCamp) => (await q('SELECT destinatario_id FROM comunicaciones_envios WHERE campana_id = ? ORDER BY id', [idCamp])).map((e) => e.destinatario_id);
    const cDef = await crearL({ mensaje: 'Hola {primer_nombre}, ¿cómo vas con la semana?', filtros: {} });
    const idsDef = cDef.status === 201 ? await idsDe(cDef.cuerpo.campana_id) : [];
    ok(cDef.status === 201 && idsDef.join() === [v1, v2, v3, v4, vS].join(), 'sin tocar nada entran los =1 y el NULL: Ana, Bruno, Carla, Diego («Sin respuesta») y Sofía', idsDef);
    ok(!idsDef.includes(v5) && !idsDef.includes(v6), 'quien tocó «No quiero recibir más» (Elena, =0) y quien pidió la baja (Fabio, no_contactar) NO aparecen');
    const [filaDef] = await q('SELECT filtros FROM comunicaciones_campanas WHERE id = ?', [cDef.cuerpo.campana_id]);
    const margenDef = typeof filaDef.filtros === 'string' ? JSON.parse(filaDef.filtros) : filaDef.filtros;
    ok(margenDef.segmento.solo_autorizados === false, 'la lista guarda «solo_autorizados: false»', margenDef.segmento);
    const cMar = await crearL({ mensaje: 'Hola {primer_nombre}, un abrazo desde el equipo.', filtros: MARCADA });
    const idsMar = cMar.status === 201 ? await idsDe(cMar.cuerpo.campana_id) : [];
    ok(cMar.status === 201 && idsMar.join() === [v1, v2, v3, vS].join(), 'con «Solo quienes aceptaron WhatsApp masivo» marcada: solo los =1 (Ana, Bruno, Carla y Sofía)', idsMar);
    await q('UPDATE votantes SET consentimiento_whatsapp = 0 WHERE id = ?', [v4]);
    const abDef = await api('GET', `${W}/campanas/${cDef.cuerpo.campana_id}`, null, lidA);
    const porDef = Object.fromEntries((abDef.cuerpo.envios || []).map((e) => [e.nombre.split(' ')[0], e]));
    ok(porDef.Diego && porDef.Diego.estado === 'omitido' && /retiró su autorización de WhatsApp/.test(porDef.Diego.motivo || '') && porDef.Ana.estado === 'pendiente',
      'si Diego toca «No quiero recibir más» DESPUÉS de armada la lista, al abrirla pasa a «omitido» y se le respeta', porDef.Diego);
    await q('UPDATE votantes SET consentimiento_whatsapp = NULL WHERE id = ?', [v4]);
    const ctxFinal = await api('GET', `${W}/contexto`, null, lidA);
    ok(ctxFinal.cuerpo.ejemplo && ctxFinal.cuerpo.ejemplo.nombre, 'la persona de ejemplo del paso 1 sigue saliendo');
    await q('UPDATE votantes SET consentimiento_whatsapp = 0 WHERE lider_id = ? AND id <> ?', [lidA, v5]);
    const ctxNadie = await api('GET', `${W}/contexto`, null, lidA);
    ok(ctxNadie.cuerpo.ejemplo === null, 'y el ejemplo nunca es alguien que dijo que no (con todos en =0 no hay ejemplo)', ctxNadie.cuerpo.ejemplo);
    await q('UPDATE votantes SET consentimiento_whatsapp = 1 WHERE id IN (?)', [[v1, v2, v3, v6, v7, v8, v9, v10, v13, vS]]);
    await q('UPDATE votantes SET consentimiento_whatsapp = NULL WHERE id = ?', [v4]);

    console.log(`\n${fallos === 0 ? 'TODO BIEN' : fallos + ' FALLA(S)'} — capturas en ${SALIDA}`);
  } catch (err) {
    fallos++;
    console.log('  FALLA la prueba se cayó:', err && err.stack ? err.stack.split('\n').slice(0, 6).join('\n') : err);
  } finally {
    // Se borra lo que se creó y se deja la base como estaba.
    try {
      await q(`DELETE FROM comunicaciones_campanas WHERE canal = 'whatsapp' AND created_by IN (?)`, [nuevosUsuarios.length ? nuevosUsuarios : [0]]);
      if (nuevosVotantes.length) await q('DELETE FROM votantes WHERE id IN (?)', [nuevosVotantes]);
      if (nuevosUsuarios.length) {
        await q('DELETE FROM inscripcion_enlaces WHERE usuario_id IN (?)', [nuevosUsuarios]).catch(() => {});
        await q('DELETE FROM estructura WHERE usuario_id IN (?)', [nuevosUsuarios]);
        await q('DELETE FROM auditoria WHERE usuario_id IN (?)', [nuevosUsuarios]).catch(() => {});
        await q('DELETE FROM usuarios WHERE id IN (?)', [nuevosUsuarios]).catch(() => {});
      }
      if (nuevosTerritorios.length) await q('DELETE FROM territorios WHERE id IN (?)', [nuevosTerritorios]).catch(() => {});
      for (const f of respaldoPermisos) await q('UPDATE permisos_rol SET permitido = ?, editar = ?, agregar = ?, importar_exportar = ? WHERE rol = ? AND modulo = ?', [f.permitido, f.editar, f.agregar, f.importar_exportar, f.rol, f.modulo]);
      if (respaldoConfig) await q('UPDATE configuracion_campana SET nombre_candidato = ?, slogan_campana = ?, cargo_aspira = ? WHERE id = 1', [respaldoConfig.nombre_candidato, respaldoConfig.slogan_campana, respaldoConfig.cargo_aspira]);
      await q(`UPDATE complementos_campana SET activo = 0 WHERE clave = 'whatsapp_celular'`); C.invalidar();
    } catch (e) { console.log('  (no se pudo limpiar del todo:', e.message, ')'); }
    if (navegador) navegador.cerrar();
    if (servidor) servidor.close();
    await pool.end();
    process.exit(fallos ? 1 : 0);
  }
})();
