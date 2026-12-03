/**
 * lib/whatsappCelular.js — «ENVIAR POR WHATSAPP» DESDE EL CELULAR DEL LÍDER (parche 392, orden 177).
 *
 * QUÉ ES. El líder arma una lista de SUS votantes, escribe (o elige) un mensaje con marcadores y va abriendo el chat de cada persona, uno por uno,
 * desde su propio WhatsApp con un enlace `wa.me`. No pasa por ningún proveedor, no cuesta créditos y la aplicación NO envía nada: lo único que sabe es
 * que el líder TOCÓ «Abrir WhatsApp» para esa persona. Por eso la fila dice «Enviado» y la pantalla advierte que eso no confirma que lo recibiera.
 *
 * SIN TABLA NUEVA. Cada lista es una campaña de `comunicaciones_campanas` (canal `whatsapp`, `created_by` = el líder) y cada persona una fila de
 * `comunicaciones_envios`. Dos cosas la distinguen de una campaña del CRM, y las dos son a propósito:
 *
 *   · nace en estado `borrador` SIN `programado_para`. El despachador solo toma las `borrador` CON fecha (despacharCampanasProgramadas) y la
 *     reanudación solo las `enviando` (reanudarCampanasPendientes, cerrarCampanasSinFilasAbiertas): ninguna de las dos puede tocarla ni enviar nada.
 *     Se cierra (`enviado`) cuando ya no queda ninguna fila pendiente.
 *   · `filtros.origen = 'whatsapp_celular'` la marca. El canal `whatsapp` también lo usaron campañas viejas de Twilio: esa marca es lo que las
 *     separa («WhatsApp (celular)» en el CRM, «Mis envíos» en el celular).
 *
 * QUIÉN QUEDA SIEMPRE FUERA (se cuenta aparte en pantalla, nunca desaparece sin decirlo):
 *   · `no_contactar = 1` (o un teléfono que comparte con una ficha dada de baja), · sin celular válido,
 *   · `consentimiento_whatsapp = 0`: quien tocó «No quiero recibir más» en el WhatsApp MASIVO (o fue marcado así a mano). Se cuenta como «No quieren
 *     WhatsApp», aparte de «pidieron no recibir mensajes»,
 *   · quien se inscribió por el enlace de un líder y aún no confirma su autorización (la regla de la orden 23, la misma de los envíos masivos),
 *   · si el mensaje usa {puesto} o {mesa}: quien no los tiene (mandar «votas en , mesa .» es peor que no mandar).
 * Quien está en NULL («Sin respuesta» al WhatsApp masivo) SÍ aparece: el WhatsApp uno a uno sale del celular del propio líder y no necesita el permiso del
 * masivo (orden 179, parche 394). Y solo si el líder marca «Solo quienes aceptaron WhatsApp masivo» (DESMARCADA por omisión): quien no tiene
 * `consentimiento_whatsapp = 1`.
 * «Ya le escribí con este mensaje» se juzga por la persona Y por el número: una ficha que comparte celular con alguien a quien ya se le escribió es
 * la misma conversación de WhatsApp.
 *
 * UN LÍDER SOLO TOCA LO SUYO. Crear, abrir y marcar se miden contra `created_by` de la sesión; la lista de personas sale del ALCANCE de votantes de
 * quien pregunta (lib/alcanceVotantes.js), nunca de lo que mande el navegador.
 */
'use strict';

const crypto = require('crypto');
const pool = require('../config/db');
const M = require('../public/js/marcadores-whatsapp');
const { condicionAlcanceVotantes, parametrosAlcanceVotantes } = require('./alcanceVotantes');
const { contactosDeBaja } = require('./baja');
const { normalizarCelular } = require('./sms');
const { apoyosPermitidos } = require('../config/apoyos');
const IE = require('../config/inscripcionEnlace');

const ORIGEN = 'whatsapp_celular';
/** El motivo que queda en la fila cuando la omite el propio líder: es lo que distingue «la salté yo» de «se respetó una baja» (solo lo primero se puede deshacer). */
const MOTIVO_OMITIDA_POR_LIDER = 'La omitiste desde el celular.';
/** Lo que cabe, con sentido, en una jornada de un líder con el celular en la mano (el asistente de escritorio también trabaja con 500). */
const TOPE_LISTA = 500;
const TOPE_MENSAJE = 1000;
const SEGUNDOS_IDEMPOTENCIA = 60;

/** Un error con su código HTTP y un mensaje que se le puede leer a quien lo recibe. */
function fallo(estado, mensaje) { const e = new Error(mensaje); e.estado = estado; return e; }

/** SQL: ¿esta campaña es una lista de WhatsApp del celular? Se usa también desde el CRM. */
const SQL_ES_LISTA_CELULAR = `(c.canal = 'whatsapp' AND JSON_UNQUOTE(JSON_EXTRACT(c.filtros, '$.origen')) = '${ORIGEN}')`;

/* --------------------------------------------------------------------------------------------------------------------------
   CONTEXTO: lo de la campaña que entra en el mensaje
   -------------------------------------------------------------------------------------------------------------------------- */

/** El candidato, el eslogan y el cargo, tal como los guardó el administrador (un «Candidato: » escrito dentro del nombre no se muestra). */
async function contextoDeCampana() {
  let c = null;
  try {
    [[c]] = await pool.query('SELECT nombre_candidato, slogan_campana, cargo_aspira FROM configuracion_campana WHERE id = 1');
  } catch (err) {
    console.error('[whatsapp celular] No se pudo leer la configuración de la campaña:', err.code || err.message);
  }
  return {
    candidato: String((c && c.nombre_candidato) || '').replace(/^\s*candidato\s*:\s*/i, '').trim(),
    slogan: String((c && c.slogan_campana) || '').trim(),
    cargoAspira: String((c && c.cargo_aspira) || '').trim(),
  };
}

/** El origen de esta petición (`https://dominio`), para cuando el .env no trae LICENCIA_DOMINIO. */
function baseDeLaPeticion(req) {
  try { return `${req.protocol}://${req.get('host')}`; } catch (_) { return ''; }
}

/** La dirección del enlace de inscripción de quien escribe, o null si no puede tener uno o está desactivado. */
async function enlaceDeInscripcion(usuarioId, baseRespaldo) {
  try {
    if (!(await IE.puedeTenerEnlace(usuarioId))) return null;
    const fila = await IE.obtenerOCrearEnlace(usuarioId);
    if (!fila || Number(fila.activo) !== 1) return null;
    return IE.urlDelEnlace(fila.codigo, IE.baseDelSitio() || baseRespaldo || '');
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') console.error('[whatsapp celular] Enlace de inscripción:', err.code || err.message);
    return null;
  }
}

/* --------------------------------------------------------------------------------------------------------------------------
   PLANTILLAS Y FILTROS
   -------------------------------------------------------------------------------------------------------------------------- */

/**
 * Las plantillas que el celular SÍ sabe llenar: canal `whatsapp` o `cualquiera`, sin `{enlace_ya_vote}` (es del asistente de escritorio y exige
 * autorización estricta) y sin marcadores que nadie llena (`{baja}`, `{municipio}`…, de las de SMS). Una con `{enlace}` sale marcada: sin enlace
 * propio no se puede usar.
 */
async function plantillas() {
  const [filas] = await pool.query(
    `SELECT id, nombre, canal, cuerpo FROM comunicaciones_plantillas WHERE canal IN ('whatsapp', 'cualquiera') ORDER BY nombre`);
  const salida = [];
  for (const p of filas) {
    if (/\{enlace_ya_vote\}/i.test(p.cuerpo)) continue;
    if (M.marcadoresDesconocidos(p.cuerpo).length) continue;
    salida.push({ id: p.id, nombre: p.nombre, cuerpo: p.cuerpo, usa_enlace: M.usaEnlace(p.cuerpo) });
  }
  return salida;
}

/** La condición del alcance de quien pregunta, con sus parámetros, sobre `votantes v`. Sin alcance no se devuelve a nadie. */
function alcanceDe(req) {
  if (!req.alcance) throw fallo(403, 'No se pudo comprobar a qué personas llega tu cuenta.');
  return { sql: condicionAlcanceVotantes(req.alcance, 'v'), params: parametrosAlcanceVotantes(req.alcance) };
}

/** Lo que se puede elegir en el paso 2, SOLO de lo que hay entre las personas con celular de quien pregunta. */
async function filtrosDisponibles(req) {
  const al = alcanceDe(req);
  const base = `FROM votantes v LEFT JOIN territorios t ON t.id = v.territorio_id
                 WHERE ${al.sql} AND v.telefono IS NOT NULL AND TRIM(v.telefono) <> ''`;
  const [territorios] = await pool.query(
    `SELECT t.id, t.nombre, COUNT(*) AS personas ${base} AND t.id IS NOT NULL GROUP BY t.id, t.nombre ORDER BY t.nombre`, al.params);
  const [puestos] = await pool.query(
    `SELECT v.puesto_votacion AS nombre, COUNT(*) AS personas ${base} AND v.puesto_votacion IS NOT NULL AND TRIM(v.puesto_votacion) <> ''
      GROUP BY v.puesto_votacion ORDER BY v.puesto_votacion`, al.params);
  const ctx = await contextoDeCampana();
  return {
    territorios: territorios.map((t) => ({ id: t.id, nombre: t.nombre, personas: Number(t.personas) })),
    puestos: puestos.map((p) => ({ nombre: p.nombre, personas: Number(p.personas) })),
    apoya_a: apoyosPermitidos(ctx.cargoAspira),
  };
}

/** Una persona real de su lista para la vista previa del paso 1: con celular, y de preferencia con puesto y mesa. */
async function ejemploDeLista(req) {
  const al = alcanceDe(req);
  const [filas] = await pool.query(
    `SELECT v.nombre, v.telefono, v.puesto_votacion, v.mesa_votacion
       FROM votantes v
      WHERE ${al.sql} AND v.telefono IS NOT NULL AND TRIM(v.telefono) <> ''
        AND (v.no_contactar = 0 OR v.no_contactar IS NULL)
        AND (v.consentimiento_whatsapp IS NULL OR v.consentimiento_whatsapp <> 0)
      ORDER BY (v.puesto_votacion IS NOT NULL AND v.puesto_votacion <> '') DESC, v.id DESC LIMIT 20`, al.params);
  const f = filas.find((x) => normalizarCelular(x.telefono));
  return f ? { nombre: f.nombre, puesto: f.puesto_votacion || '', mesa: f.mesa_votacion || '' } : null;
}

/* --------------------------------------------------------------------------------------------------------------------------
   LA LISTA DE PERSONAS
   -------------------------------------------------------------------------------------------------------------------------- */

/** Solo los valores que el servidor reconoce: lo que llegue de fuera no entra tal cual en ninguna consulta. */
function limpiarFiltros(crudo, apoyosOk) {
  const f = crudo && typeof crudo === 'object' ? crudo : {};
  const territorio = Number(f.territorio_id);
  const apoya = String(f.apoya_a || '').trim();
  return {
    territorio_id: Number.isInteger(territorio) && territorio > 0 ? territorio : null,
    puesto: String(f.puesto || '').trim().slice(0, 150) || null,
    apoya_a: apoya && apoyosOk.includes(apoya) ? apoya : null,
    aun_no_escritos: f.aun_no_escritos === true || f.aun_no_escritos === 1 || f.aun_no_escritos === '1',
    // «Solo quienes aceptaron WhatsApp masivo». DESMARCADA POR OMISIÓN (orden 179): solo se marca si llega un `true` explícito. El nombre de la clave
    // sigue siendo `solo_autorizados` para no romper las listas ya guardadas ni una pantalla vieja que aún la mande.
    solo_autorizados: f.solo_autorizados === true || f.solo_autorizados === 1 || f.solo_autorizados === '1',
  };
}

/**
 * Arma la lista: lee las personas del alcance con los filtros elegidos, aparta a quien no puede recibir (contando por qué) y deja al resto.
 * `mensaje` entra porque decide dos cosas: quién tiene ya «este mensaje» y si hace falta el puesto o la mesa.
 */
async function armarLista(req, filtrosCrudos, mensaje) {
  const al = alcanceDe(req);
  const ctx = await contextoDeCampana();
  const f = limpiarFiltros(filtrosCrudos, apoyosPermitidos(ctx.cargoAspira));
  const usuarioId = Number(req.session.usuario.id);

  const cond = [al.sql, `v.telefono IS NOT NULL AND TRIM(v.telefono) <> ''`];
  const params = [usuarioId, String(mensaje || ''), ...al.params];
  if (f.territorio_id) { cond.push('v.territorio_id = ?'); params.push(f.territorio_id); }
  if (f.puesto) { cond.push('v.puesto_votacion = ?'); params.push(f.puesto); }
  if (f.apoya_a) { cond.push('JSON_CONTAINS(v.apoya_a, JSON_QUOTE(?))'); params.push(f.apoya_a); }

  const [filas] = await pool.query(
    `SELECT v.id, v.nombre, v.telefono, v.puesto_votacion, v.mesa_votacion, v.no_contactar, v.consentimiento_whatsapp,
            v.origen, v.consentimiento_confirmado_en, v.territorio_id, t.nombre AS territorio_nombre,
            EXISTS (SELECT 1 FROM comunicaciones_envios e
                      JOIN comunicaciones_campanas c ON c.id = e.campana_id
                     WHERE e.destinatario_tipo = 'votante' AND e.estado = 'enviado'
                       AND ${SQL_ES_LISTA_CELULAR} AND c.created_by = ?
                       AND c.mensaje COLLATE utf8mb4_bin = ?
                       AND (e.destinatario_id = v.id
                            OR RIGHT(e.destinatario_contacto, 10) = RIGHT(REGEXP_REPLACE(v.telefono, '[^0-9]', ''), 10))) AS ya_escrito
       FROM votantes v
       LEFT JOIN territorios t ON t.id = v.territorio_id
      WHERE ${cond.join(' AND ')}
      ORDER BY t.nombre, v.nombre, v.id`, params);

  // Una persona que comparte teléfono con una ficha dada de baja no recibe, aunque su propia ficha no lo diga.
  const celulares = filas.map((x) => normalizarCelular(x.telefono));
  const bajas = await contactosDeBaja({ telefonos: celulares.filter(Boolean) });

  const usaLugar = M.usaLugarDeVotacion(mensaje);
  const pidePuesto = /\{puesto\}/i.test(String(mensaje || ''));
  const pideMesa = /\{mesa\}/i.test(String(mensaje || ''));
  const excluidos = {
    sin_celular: 0, dado_de_baja: 0, no_autoriza: 0, sin_autorizacion_registrada: 0, pendiente_confirmar: 0,
    ya_escrito: 0, sin_lugar: 0, repetidos: 0,
  };
  const lista = [];
  const vistos = new Set();
  filas.forEach((x, i) => {
    const cel = celulares[i];
    if (!cel) { excluidos.sin_celular++; return; }
    if (Number(x.no_contactar) === 1 || bajas.telefonos.has(cel.slice(-10))) { excluidos.dado_de_baja++; return; }
    const wa = x.consentimiento_whatsapp;
    if (wa !== null && wa !== undefined && Number(wa) === 0) { excluidos.no_autoriza++; return; }
    if (f.solo_autorizados && Number(wa) !== 1) { excluidos.sin_autorizacion_registrada++; return; }
    if (x.origen === 'enlace_lider' && !x.consentimiento_confirmado_en) { excluidos.pendiente_confirmar++; return; }
    if (f.aun_no_escritos && Number(x.ya_escrito) === 1) { excluidos.ya_escrito++; return; }
    if (usaLugar && ((pidePuesto && !String(x.puesto_votacion || '').trim()) || (pideMesa && !String(x.mesa_votacion || '').trim()))) {
      excluidos.sin_lugar++; return;
    }
    if (vistos.has(cel)) { excluidos.repetidos++; return; }
    vistos.add(cel);
    lista.push({
      votante_id: x.id, nombre: String(x.nombre || '').trim(), celular: cel,
      puesto: x.puesto_votacion || '', mesa: x.mesa_votacion || '',
      territorio_id: x.territorio_id, territorio_nombre: x.territorio_nombre || '',
    });
  });
  return { lista, excluidos, filtros: f, en_alcance: filas.length };
}

/** Lo que se le enseña a quien arma la lista antes de crearla: el total, quién queda fuera y por qué, y una persona de ejemplo. */
async function previsualizar(req, body) {
  const mensaje = String((body && body.mensaje) || '').replace(/\r/g, '').trim();
  const r = await armarLista(req, body && body.filtros, mensaje);
  return {
    total: r.lista.length,
    en_alcance: r.en_alcance,
    excluidos: r.excluidos,
    filtros: r.filtros,
    ejemplo: r.lista[0] ? { nombre: r.lista[0].nombre, puesto: r.lista[0].puesto, mesa: r.lista[0].mesa } : null,
    tope: TOPE_LISTA,
  };
}

/* --------------------------------------------------------------------------------------------------------------------------
   CREAR LA LISTA
   -------------------------------------------------------------------------------------------------------------------------- */

/** Las cuatro revisiones del TEXTO, las mismas que hace la pantalla antes de dejar seguir. Devuelve el motivo o null. */
function motivoDelTexto(mensaje, ctx, enlace) {
  if (!mensaje) return 'Escribe el mensaje.';
  if (mensaje.length > TOPE_MENSAJE) return `El mensaje es muy largo (máximo ${TOPE_MENSAJE} caracteres).`;
  const raros = M.marcadoresDesconocidos(mensaje);
  if (raros.length) return `El mensaje tiene marcadores que no se pueden llenar: ${raros.join(', ')}. Quítalos o cámbialos por uno de la lista.`;
  const huecos = M.huecosSinCompletar(mensaje);
  if (huecos.length) return `Completa lo que va entre corchetes antes de seguir: ${huecos.join(', ')}.`;
  if (M.usaEnlace(mensaje) && !enlace) return 'El mensaje usa {enlace}, pero tu cuenta no tiene un enlace de inscripción activo. Quita ese marcador o pídele a tu coordinador que active tu enlace.';
  const cargo = M.palabraDeCargo(mensaje, ctx, ctx.cargoAspira);
  if (cargo) return `El mensaje menciona el cargo («${cargo}»). Todavía no se puede hablar del cargo con la gente: quita esa palabra para poder crear la lista.`;
  return null;
}

/** Crea la campaña (borrador, sin fecha) y una fila pendiente por persona. Si el mismo líder repite lo mismo en un minuto, devuelve la que ya creó. */
async function crearLista(req, body) {
  const usuarioId = Number(req.session.usuario.id);
  const mensaje = String((body && body.mensaje) || '').replace(/\r/g, '').trim();
  const ctx = await contextoDeCampana();
  const enlace = M.usaEnlace(mensaje) ? await enlaceDeInscripcion(usuarioId, baseDeLaPeticion(req)) : null;
  const motivo = motivoDelTexto(mensaje, ctx, enlace);
  if (motivo) throw fallo(400, motivo);

  const r = await armarLista(req, body && body.filtros, mensaje);
  if (!r.lista.length) throw fallo(400, 'No hay a quién escribirle con esos filtros. Cambia los filtros o el mensaje.');
  if (r.lista.length > TOPE_LISTA) {
    throw fallo(400, `La lista tiene ${r.lista.length} personas y cada lista admite hasta ${TOPE_LISTA}. Afina los filtros (barrio, puesto…) para hacerla más corta.`);
  }

  const clave = crypto.createHash('sha256').update(JSON.stringify([usuarioId, mensaje, r.filtros])).digest('hex').slice(0, 24);
  const [repetida] = await pool.query(
    `SELECT c.id FROM comunicaciones_campanas c
      WHERE ${SQL_ES_LISTA_CELULAR} AND c.created_by = ? AND c.created_at > NOW() - INTERVAL ? SECOND
        AND JSON_UNQUOTE(JSON_EXTRACT(c.filtros, '$.clave')) = ? LIMIT 1`, [usuarioId, SEGUNDOS_IDEMPOTENCIA, clave]);
  if (repetida.length) return { campana_id: repetida[0].id, total: r.lista.length, excluidos: r.excluidos, repetida: true };

  let plantilla = null;
  const plantillaId = Number(body && body.plantilla_id);
  if (Number.isInteger(plantillaId) && plantillaId > 0) {
    const [[p]] = await pool.query('SELECT id, nombre FROM comunicaciones_plantillas WHERE id = ?', [plantillaId]);
    plantilla = p || null;
  }
  const [[hora]] = await pool.query(`SELECT DATE_FORMAT(NOW(), '%d/%m %H:%i') AS ahora`);
  const nombre = `WhatsApp · ${plantilla ? plantilla.nombre.replace(/^WhatsApp\s*·\s*/i, '') : 'Mensaje propio'} · ${hora.ahora}`.slice(0, 150);
  const filtros = {
    origen: ORIGEN, clave, plantilla_id: plantilla ? plantilla.id : null,
    segmento: { territorio_id: r.filtros.territorio_id, puesto: r.filtros.puesto, apoya_a: r.filtros.apoya_a,
                aun_no_escritos: r.filtros.aun_no_escritos, solo_autorizados: r.filtros.solo_autorizados },
  };

  const cx = await pool.getConnection();
  try {
    await cx.beginTransaction();
    const [ins] = await cx.query(
      `INSERT INTO comunicaciones_campanas (nombre, canal, asunto, mensaje, filtros, estado, total_destinatarios, enviados, fallidos, created_by, programado_para)
       VALUES (?, 'whatsapp', NULL, ?, ?, 'borrador', ?, 0, 0, ?, NULL)`,
      [nombre, mensaje, JSON.stringify(filtros), r.lista.length, usuarioId]);
    const campanaId = ins.insertId;
    await cx.query(
      `INSERT INTO comunicaciones_envios (campana_id, destinatario_tipo, destinatario_id, destinatario_nombre, destinatario_contacto, estado) VALUES ?`,
      [r.lista.map((p) => [campanaId, 'votante', p.votante_id, p.nombre.slice(0, 150), p.celular, 'pendiente'])]);
    await cx.commit();
    return { campana_id: campanaId, total: r.lista.length, excluidos: r.excluidos, repetida: false, nombre };
  } catch (err) {
    try { await cx.rollback(); } catch (_) { /* la conexión ya cayó */ }
    throw err;
  } finally {
    cx.release();
  }
}

/* --------------------------------------------------------------------------------------------------------------------------
   MIS LISTAS, ABRIR UNA Y MARCAR
   -------------------------------------------------------------------------------------------------------------------------- */

/** Las listas del líder con su avance, la más reciente primero. */
async function listasDe(usuarioId) {
  const [filas] = await pool.query(
    `SELECT c.id, c.nombre, c.estado, c.total_destinatarios AS total, c.created_at, c.enviado_en,
            COALESCE(SUM(e.estado = 'enviado'), 0) AS enviados,
            COALESCE(SUM(e.estado = 'omitido'), 0) AS omitidos,
            COALESCE(SUM(e.estado = 'pendiente'), 0) AS pendientes
       FROM comunicaciones_campanas c
       LEFT JOIN comunicaciones_envios e ON e.campana_id = c.id
      WHERE ${SQL_ES_LISTA_CELULAR} AND c.created_by = ?
      GROUP BY c.id
      ORDER BY c.created_at DESC, c.id DESC LIMIT 50`, [Number(usuarioId)]);
  return filas.map((f) => ({
    id: f.id, nombre: f.nombre, estado: f.estado, total: Number(f.total), enviados: Number(f.enviados), omitidos: Number(f.omitidos),
    pendientes: Number(f.pendientes), creada: f.created_at, terminada: f.enviado_en,
  }));
}

/** La campaña SI ES una lista del celular Y es de este usuario. Otra cosa → 404 si no existe, 403 si es de otro. */
async function listaDelUsuario(usuarioId, campanaId, conexion = pool) {
  const id = Number(campanaId);
  if (!Number.isInteger(id) || id < 1) throw fallo(404, 'Esa lista no existe.');
  const [[c]] = await conexion.query(
    `SELECT c.id, c.nombre, c.mensaje, c.estado, c.total_destinatarios, c.created_by, c.created_at, c.enviado_en
       FROM comunicaciones_campanas c WHERE c.id = ? AND ${SQL_ES_LISTA_CELULAR}`, [id]);
  if (!c) throw fallo(404, 'Esa lista no existe.');
  if (Number(c.created_by) !== Number(usuarioId)) throw fallo(403, 'Esa lista es de otra persona.');
  return c;
}

/** Cuenta lo que hay y deja la campaña al día: `enviados` y, si ya no queda ninguna pendiente, el cierre (`enviado`). */
async function recalcular(campanaId, conexion = pool) {
  const [[t]] = await conexion.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(estado = 'enviado'), 0) AS enviados, COALESCE(SUM(estado = 'omitido'), 0) AS omitidos,
            COALESCE(SUM(estado = 'pendiente'), 0) AS pendientes
       FROM comunicaciones_envios WHERE campana_id = ?`, [campanaId]);
  const pendientes = Number(t.pendientes);
  await conexion.query(
    `UPDATE comunicaciones_campanas
        SET enviados = ?, fallidos = 0,
            estado = ?, enviado_en = IF(? = 1, COALESCE(enviado_en, NOW()), NULL)
      WHERE id = ?`,
    [Number(t.enviados), pendientes === 0 && Number(t.total) > 0 ? 'enviado' : 'borrador', pendientes === 0 && Number(t.total) > 0 ? 1 : 0, campanaId]);
  return { total: Number(t.total), enviados: Number(t.enviados), omitidos: Number(t.omitidos), pendientes };
}

/**
 * Antes de enseñar la lista se vuelve a mirar a cada pendiente: si desde que se armó pidió la baja (o compartió su teléfono con alguien que
 * la pidió) o retiró su autorización de WhatsApp, pasa a «omitido» con su motivo. La lista se congela al crearla y puede quedar abierta días.
 */
async function releerPendientes(campanaId) {
  const [a] = await pool.query(
    `UPDATE comunicaciones_envios e JOIN votantes v ON v.id = e.destinatario_id
        SET e.estado = 'omitido', e.error_mensaje = ?
      WHERE e.campana_id = ? AND e.estado = 'pendiente' AND e.destinatario_tipo = 'votante'
        AND (v.no_contactar = 1 OR v.consentimiento_whatsapp = 0)`,
    ['Pidió no recibir mensajes o retiró su autorización de WhatsApp: se respetó antes de escribirle.', campanaId]);
  const [pend] = await pool.query(
    `SELECT id, destinatario_contacto FROM comunicaciones_envios WHERE campana_id = ? AND estado = 'pendiente'`, [campanaId]);
  let b = 0;
  if (pend.length) {
    const bajas = await contactosDeBaja({ telefonos: pend.map((p) => p.destinatario_contacto) });
    const ids = pend.filter((p) => bajas.telefonos.has(String(p.destinatario_contacto || '').replace(/\D/g, '').slice(-10))).map((p) => p.id);
    if (ids.length) {
      const [r] = await pool.query(
        `UPDATE comunicaciones_envios SET estado = 'omitido', error_mensaje = ? WHERE id IN (?) AND estado = 'pendiente'`,
        ['Ese número pidió no recibir más mensajes: se respetó antes de escribirle.', ids]);
      b = r.affectedRows;
    }
  }
  return a.affectedRows + b;
}

/** Una lista abierta: sus datos, cada persona con lo que hace falta para armar su mensaje, y lo de la campaña que entra en el texto. */
async function abrirLista(req, campanaId) {
  const usuarioId = Number(req.session.usuario.id);
  const c = await listaDelUsuario(usuarioId, campanaId);
  await releerPendientes(c.id);
  const resumen = await recalcular(c.id);
  const [envios] = await pool.query(
    `SELECT e.id, e.estado, e.enviado_en, e.error_mensaje, e.destinatario_id,
            COALESCE(v.nombre, e.destinatario_nombre) AS nombre, e.destinatario_contacto AS celular,
            v.puesto_votacion AS puesto, v.mesa_votacion AS mesa, t.nombre AS territorio_nombre
       FROM comunicaciones_envios e
       LEFT JOIN votantes v ON v.id = e.destinatario_id AND e.destinatario_tipo = 'votante'
       LEFT JOIN territorios t ON t.id = v.territorio_id
      WHERE e.campana_id = ? ORDER BY e.id`, [c.id]);
  const ctx = await contextoDeCampana();
  const enlace = M.usaEnlace(c.mensaje) ? await enlaceDeInscripcion(usuarioId, baseDeLaPeticion(req)) : null;
  return {
    lista: { id: c.id, nombre: c.nombre, mensaje: c.mensaje, estado: resumen.pendientes === 0 ? 'enviado' : 'borrador', creada: c.created_at, ...resumen },
    envios: envios.map((e) => ({
      id: e.id, estado: e.estado, enviado_en: e.enviado_en, motivo: e.error_mensaje || null, nombre: String(e.nombre || '').trim(),
      celular: e.celular, barrio: e.territorio_nombre || '', puesto: e.puesto || '', mesa: e.mesa || '',
    })),
    contexto: { candidato: ctx.candidato, slogan: ctx.slogan, enlace },
  };
}

/**
 * Marca UNA persona de MI lista: «enviado» (abrió su chat), «omitido» (la salta) o «pendiente» (deshace una omisión PROPIA). Idempotente: marcar dos
 * veces lo mismo no cambia nada, ni la hora de la primera (el celular reintenta si no tuvo señal).
 *   · pendiente → enviado · pendiente → omitido · omitido (por el líder) → pendiente.
 *   · Lo ya enviado no se omite, y lo omitido por una BAJA no se puede volver a abrir: ni el líder ni nadie por esta ruta.
 */
async function marcar(req, campanaId, envioId, estadoNuevo) {
  if (!['enviado', 'omitido', 'pendiente'].includes(estadoNuevo)) throw fallo(400, 'Estado no válido.');
  const usuarioId = Number(req.session.usuario.id);
  const c = await listaDelUsuario(usuarioId, campanaId);
  const idEnvio = Number(envioId);
  if (!Number.isInteger(idEnvio) || idEnvio < 1) throw fallo(404, 'Esa persona no está en la lista.');
  const [[e]] = await pool.query('SELECT id, estado, error_mensaje FROM comunicaciones_envios WHERE id = ? AND campana_id = ?', [idEnvio, c.id]);
  if (!e) throw fallo(404, 'Esa persona no está en la lista.');

  if (e.estado === estadoNuevo) {
    // Ya estaba así: no se toca (conserva su primera hora).
  } else if (estadoNuevo === 'enviado') {
    if (e.estado !== 'pendiente') throw fallo(409, 'Esa persona fue omitida: deshaz la omisión antes de marcarla como enviada.');
    await pool.query(`UPDATE comunicaciones_envios SET estado = 'enviado', enviado_en = NOW(), error_mensaje = NULL WHERE id = ? AND estado = 'pendiente'`, [e.id]);
  } else if (estadoNuevo === 'omitido') {
    if (e.estado === 'enviado') throw fallo(409, 'Esa persona ya figura como enviada: no se puede omitir.');
    if (e.estado !== 'pendiente') throw fallo(409, 'Esa persona no está pendiente.');
    await pool.query(`UPDATE comunicaciones_envios SET estado = 'omitido', error_mensaje = ? WHERE id = ? AND estado = 'pendiente'`, [MOTIVO_OMITIDA_POR_LIDER, e.id]);
  } else {
    if (e.estado !== 'omitido' || e.error_mensaje !== MOTIVO_OMITIDA_POR_LIDER) {
      throw fallo(409, 'Solo se puede deshacer una omisión que hiciste tú.');
    }
    await pool.query(`UPDATE comunicaciones_envios SET estado = 'pendiente', error_mensaje = NULL WHERE id = ? AND estado = 'omitido'`, [e.id]);
  }
  const resumen = await recalcular(c.id);
  const [[fila]] = await pool.query('SELECT id, estado, enviado_en FROM comunicaciones_envios WHERE id = ?', [e.id]);
  return { envio: { id: fila.id, estado: fila.estado, enviado_en: fila.enviado_en }, resumen };
}

module.exports = {
  ORIGEN, TOPE_LISTA, TOPE_MENSAJE, SQL_ES_LISTA_CELULAR, MOTIVO_OMITIDA_POR_LIDER,
  contextoDeCampana, enlaceDeInscripcion, plantillas, filtrosDisponibles, ejemploDeLista,
  limpiarFiltros, armarLista, previsualizar, motivoDelTexto, crearLista,
  listasDe, listaDelUsuario, recalcular, releerPendientes, abrirLista, marcar,
};
