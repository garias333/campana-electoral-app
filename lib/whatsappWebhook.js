/**
 * lib/whatsappWebhook.js — LO QUE PASA CUANDO ONURIX AVISA (parche 393, orden 178): el estado de entrega de cada WhatsApp masivo y los botones «Acepto» / «No quiero
 * recibir más». Lo llama routes/webhooks.routes.js; aquí no hay Express, solo reglas y consultas, para poder probarlo sin servidor.
 *
 * DOS COSAS DISTINTAS, Y NO SE MEZCLAN:
 *   · «No quiero recibir más» (el BOTÓN) es una baja SOLO DE WHATSAPP: `consentimiento_whatsapp = 0` en todas las fichas con ese celular. No toca `no_contactar`, ni el
 *     SMS ni el correo. Quien se sale de WhatsApp puede seguir recibiendo un SMS.
 *   · Escribir «BAJA» (texto libre) sigue siendo la baja GLOBAL de siempre (registrarEntrante en webhooks.routes.js): marca `no_contactar` y ya no se le escribe por
 *     ningún canal. El botón se atiende ANTES de esa revisión, para que un botón llamado «Salir» no se convierta en baja global sin querer.
 *
 * EL FORMATO DE LOS AVISOS NO ESTÁ PUBLICADO CON PRECISIÓN. Por eso todo aquí es TOLERANTE (se busca cada dato bajo varios nombres) y los primeros avisos de botón se
 * guardan CRUDOS en el log y en `comunicaciones_respuestas.payload`: es la única manera de ajustar esto a lo que Onurix manda de verdad, en vez de seguir adivinando.
 *
 * CÓMO SE RECONOCE UN BOTÓN, EN ESTE ORDEN: 1) por el payload, si Onurix lo manda (coincide con el texto del botón o con una clave conocida); 2) si no, por el TEXTO
 * normalizado (sin tildes ni signos), EXACTO contra los botones de las plantillas. Nunca por «contiene»: «no quiero recibir más» no puede pescar «sí quiero recibir más».
 *
 * A QUIÉN SE LE ATRIBUYE, EN ESTE ORDEN: 1) el mensaje al que respondió (messageId/context) → su fila de envío → su ficha; 2) el último WhatsApp masivo enviado a ese
 * celular en los últimos 30 días; 3) solo al final, por el celular. «Acepto» solo se aplica a UNA ficha: si el celular está en varias y no se pudo atribuir por 1 o 2, no
 * se aplica a ninguna (queda guardado para que lo vea una persona) en vez de marcarle el consentimiento a quien no tocó el botón.
 */
'use strict';

const pool = require('../config/db');
const W = require('./whatsappMasivo');

const DIAS_ATRIBUCION = 30;
let botonesCrudosGuardados = 0;
let estadosCrudosGuardados = 0;

/** Una clave con puntos («interactive.button_reply.id») leída dentro de un objeto. */
function valorEn(objeto, ruta) {
  let v = objeto;
  for (const parte of String(ruta).split('.')) {
    if (v === null || v === undefined || typeof v !== 'object') return undefined;
    v = Array.isArray(v) && /^\d+$/.test(parte) ? v[Number(parte)] : v[parte];
  }
  return v;
}

/** El primer valor presente (texto o número) entre varias rutas posibles. */
function primero(objeto, rutas) {
  for (const r of rutas) {
    const v = valorEn(objeto, r);
    if (v !== undefined && v !== null && typeof v !== 'object' && String(v).trim() !== '') return String(v).trim();
  }
  return null;
}

const tel10 = (valor) => { const d = String(valor || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : d; };

/* --------------------------------------------------------------------------------------------------------------------------
   ESTADO DE ENTREGA
   -------------------------------------------------------------------------------------------------------------------------- */

const RUTAS_ID = ['messageId', 'message_id', 'wamid', 'whatsappMessageId', 'id', 'data.messageId', 'data.message_id', 'data.id', 'message.id'];
const RUTAS_ESTADO = ['status', 'state', 'messageStatus', 'message_status', 'estado', 'data.status', 'data.state'];
const ORDEN_ENTREGA = ['enviado', 'entregado', 'leido'];

/** El estado de Onurix/Meta → el nuestro. null = no mueve nada (queued, accepted…). */
function traducirEstado(crudo) {
  const e = String(crudo || '').toLowerCase().split('.').pop().trim();
  if (['delivered', 'entregado', 'delivery'].includes(e)) return 'entregado';
  if (['read', 'leido', 'leído', 'seen'].includes(e)) return 'leido';
  if (['failed', 'fail', 'undelivered', 'error', 'rejected', 'fallido', 'no_entregado'].includes(e)) return 'fallido';
  if (['sent', 'enviado'].includes(e)) return 'enviado';
  return null;
}

/** «1715000000» (segundos), «1715000000000» (milisegundos) o una fecha en texto → Date; si no es creíble, ahora. */
function fechaDelAviso(cuerpo) {
  const crudo = primero(cuerpo, ['timestamp', 'time', 'date', 'createdAt', 'created_at', 'data.timestamp']);
  if (!crudo) return new Date();
  const n = Number(crudo);
  const d = Number.isFinite(n) ? new Date(n < 1e11 ? n * 1000 : n) : new Date(crudo);
  const hoy = Date.now();
  return !isNaN(d) && d.getTime() > hoy - 400 * 86400000 && d.getTime() < hoy + 86400000 ? d : new Date();
}

/**
 * Aplica un aviso de estado SI su messageId es de un WhatsApp masivo (comunicaciones_envios.proveedor_msg_id). Devuelve true si lo atendió; false si no es de este
 * canal (el llamador sigue con el SMS, como siempre). Un estado nunca RETROCEDE: un «delivered» tardío no borra un «read».
 */
async function aplicarEstado(cuerpo) {
  const id = primero(cuerpo, RUTAS_ID);
  if (!id) return false;
  const [[envio]] = await pool.query('SELECT id, entrega_estado FROM comunicaciones_envios WHERE proveedor_msg_id = ? LIMIT 1', [id]);
  if (!envio) return false;

  const crudo = primero(cuerpo, RUTAS_ESTADO) || primero(cuerpo, ['event', 'evento']);
  const nuevo = traducirEstado(crudo);
  if (estadosCrudosGuardados < 20) {
    estadosCrudosGuardados++;
    console.log(`[whatsapp masivo] AVISO DE ESTADO #${estadosCrudosGuardados} (envío ${envio.id}, «${crudo}» → ${nuevo || 'sin cambio'}): ${JSON.stringify(cuerpo).slice(0, 700)}`);
  }
  if (!nuevo) return true;
  const actual = envio.entrega_estado;
  if (nuevo === 'fallido') {
    if (actual === 'entregado' || actual === 'leido') return true;       // ya llegó: un fallo tardío no manda
    const codigo = primero(cuerpo, ['errorDetails.errorCode', 'errorDetails.code', 'error.code', 'errors.0.code', 'errorCode']);
    const titulo = primero(cuerpo, ['errorDetails.errorTitle', 'errorDetails.title', 'error.title', 'errors.0.title', 'errorTitle', 'errorMessage']);
    await pool.query(
      `UPDATE comunicaciones_envios SET entrega_estado = 'fallido', entrega_en = ?, entrega_error = ? WHERE id = ?`,
      [fechaDelAviso(cuerpo), W.traducirErrorEntrega(codigo, titulo), envio.id]);
    return true;
  }
  const rango = (e) => (e ? ORDEN_ENTREGA.indexOf(e) : -1);
  if (rango(nuevo) > rango(actual) || actual === 'fallido') {
    await pool.query(`UPDATE comunicaciones_envios SET entrega_estado = ?, entrega_en = ?, entrega_error = NULL WHERE id = ?`, [nuevo, fechaDelAviso(cuerpo), envio.id]);
  }
  return true;
}

/* --------------------------------------------------------------------------------------------------------------------------
   BOTONES
   -------------------------------------------------------------------------------------------------------------------------- */

const RUTAS_CONTEXTO = ['context.id', 'context.message_id', 'context.messageId', 'contextMessageId', 'context_message_id', 'replyTo', 'replyToMessageId',
  'reply_to_message_id', 'quotedMessageId', 'quoted_message_id', 'originalMessageId', 'referredMessageId'];
const RUTAS_PAYLOAD = ['payload', 'buttonPayload', 'button_payload', 'button.payload', 'interactive.button_reply.id', 'buttonId', 'button_id'];
const RUTAS_TEXTO_BOTON = ['button.text', 'buttonText', 'button_text', 'interactive.button_reply.title', 'title', 'text', 'message', 'caption'];

/** Las claves que un payload puede traer cuando NO es el texto del botón. Solo valen para el PAYLOAD, nunca para texto libre. */
const CLAVES_ACEPTA = new Set(['acepto', 'acepta', 'aceptar', 'accept', 'optin', 'opt in', 'acepta whatsapp', 'acepto recibir mensajes']);
const CLAVES_BAJA = new Set(['baja whatsapp', 'optout', 'opt out', 'no recibir mas', 'no quiero recibir mas', 'unsubscribe whatsapp']);

/** Los textos de botón de TODAS las plantillas del canal, normalizados, más los de fábrica. */
async function botonesConocidos() {
  const acepta = new Set([W.normalizarTexto(W.BOTONES_DEFECTO.acepta)]);
  const baja = new Set([W.normalizarTexto(W.BOTONES_DEFECTO.baja)]);
  const [filas] = await pool.query(`SELECT botones FROM comunicaciones_plantillas WHERE canal = 'whatsapp_api'`);
  for (const f of filas) {
    let b = f.botones;
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch (_) { b = null; } }
    if (b && b.acepta) acepta.add(W.normalizarTexto(b.acepta));
    if (b && b.baja) baja.add(W.normalizarTexto(b.baja));
  }
  return { acepta, baja };
}

/** 'acepta' | 'baja' | null. Primero el payload (texto del botón o una clave conocida); si no, el texto EXACTO. */
function clasificarBoton(cuerpo, conocidos) {
  for (const r of RUTAS_PAYLOAD) {
    const v = valorEn(cuerpo, r);
    if (typeof v !== 'string' || !v.trim()) continue;
    const n = W.normalizarTexto(v);
    if (conocidos.acepta.has(n) || CLAVES_ACEPTA.has(n)) return 'acepta';
    if (conocidos.baja.has(n) || CLAVES_BAJA.has(n)) return 'baja';
  }
  for (const r of RUTAS_TEXTO_BOTON) {
    const v = valorEn(cuerpo, r);
    if (typeof v !== 'string' || !v.trim()) continue;
    const n = W.normalizarTexto(v);
    if (conocidos.acepta.has(n)) return 'acepta';
    if (conocidos.baja.has(n)) return 'baja';
  }
  return null;
}

/** El WhatsApp masivo al que responde este mensaje: por el mensaje citado; si no, el último enviado a ese celular en los últimos 30 días. */
async function atribuirEnvio(cuerpo, telefono) {
  const contexto = primero(cuerpo, RUTAS_CONTEXTO);
  if (contexto) {
    const [[e]] = await pool.query('SELECT id, campana_id, destinatario_id FROM comunicaciones_envios WHERE proveedor_msg_id = ? LIMIT 1', [contexto]);
    if (e) return { envio: e, por: 'mensaje' };
  }
  if (telefono && telefono.length === 10) {
    const [[e]] = await pool.query(
      `SELECT e.id, e.campana_id, e.destinatario_id
         FROM comunicaciones_envios e JOIN comunicaciones_campanas c ON c.id = e.campana_id
        WHERE c.canal = 'whatsapp_api' AND e.estado = 'enviado' AND e.destinatario_contacto IN (?, ?)
          AND e.enviado_en >= DATE_SUB(NOW(), INTERVAL ${DIAS_ATRIBUCION} DAY)
        ORDER BY e.enviado_en DESC, e.id DESC LIMIT 1`, [`57${telefono}`, telefono]);
    if (e) return { envio: e, por: 'celular_reciente' };
  }
  return { envio: null, por: null };
}

async function fichasDelCelular(telefono) {
  if (!telefono || telefono.length !== 10) return [];
  const [filas] = await pool.query(
    `SELECT id, nombre, no_contactar FROM votantes WHERE RIGHT(REGEXP_REPLACE(COALESCE(telefono,''), '[^0-9]', ''), 10) = ?`, [telefono]);
  return filas;
}

async function guardarRespuesta({ telefono, texto, votante, accion, referencia, envioId, crudo }) {
  // Si Onurix reintenta el aviso, la fila no se duplica (lo aplicado es idempotente, pero el historial no tiene por qué repetirse).
  if (referencia) {
    const [[ya]] = await pool.query(`SELECT id FROM comunicaciones_respuestas WHERE canal = 'whatsapp' AND twilio_sid = ? AND accion = ? LIMIT 1`, [referencia, accion]);
    if (ya) return ya.id;
  }
  const [r] = await pool.query(
    `INSERT INTO comunicaciones_respuestas (canal, de_contacto, mensaje, votante_id, nombre_resuelto, accion, twilio_sid, envio_id, payload)
     VALUES ('whatsapp', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [telefono || '', texto, votante ? votante.id : null, votante ? votante.nombre : null, accion, referencia || null, envioId || null,
      crudo ? String(crudo).slice(0, 16000) : null]);
  return r.insertId;
}

/**
 * Atiende un mensaje entrante SI es un botón de WhatsApp masivo. Devuelve { atendido, envioId }: `atendido: false` quiere decir «no es un botón, sigue como un mensaje
 * normal» (y `envioId` sirve para guardar ese mensaje atado al envío al que respondió).
 */
async function aplicarBoton({ cuerpo, telefono, texto, crudo }) {
  const conocidos = await botonesConocidos();
  const boton = clasificarBoton(cuerpo, conocidos);
  const { envio, por } = await atribuirEnvio(cuerpo, telefono);
  if (!boton) return { atendido: false, envioId: envio ? envio.id : null };

  if (botonesCrudosGuardados < 20) {
    botonesCrudosGuardados++;
    console.log(`[whatsapp masivo] BOTÓN #${botonesCrudosGuardados} (${boton}, atribuido por ${por || 'nada'}): ${String(crudo || JSON.stringify(cuerpo)).slice(0, 900)}`);
  }
  const referencia = primero(cuerpo, ['messageId', 'message_id', 'id']);
  const fichas = await fichasDelCelular(telefono);

  if (boton === 'baja') {
    // Todas las fichas con ese celular: la baja es de la persona, no de la ficha. Solo WhatsApp; no_contactar, SMS y correo quedan como estaban.
    let tocadas = 0;
    if (telefono.length === 10) {
      const [r] = await pool.query(
        `UPDATE votantes
            SET consentimiento_whatsapp_fecha = IF(consentimiento_whatsapp = 0, consentimiento_whatsapp_fecha, NOW()),
                consentimiento_whatsapp_origen = IF(consentimiento_whatsapp = 0, consentimiento_whatsapp_origen, 'boton_whatsapp'),
                consentimiento_whatsapp = 0
          WHERE RIGHT(REGEXP_REPLACE(COALESCE(telefono,''), '[^0-9]', ''), 10) = ?`, [telefono]);
      tocadas = r.affectedRows;
    }
    const quien = (envio && fichas.find((f) => f.id === envio.destinatario_id)) || fichas[0] || null;
    await guardarRespuesta({ telefono, texto, votante: quien, accion: tocadas ? 'baja_whatsapp' : 'ninguna', referencia, envioId: envio && envio.id, crudo });
    return { atendido: true, boton, envioId: envio ? envio.id : null, fichas: tocadas };
  }

  // «Acepto»: UNA sola ficha, la que recibió el mensaje.
  let ficha = null;
  if (envio && envio.destinatario_id) ficha = fichas.find((f) => f.id === envio.destinatario_id) || null;
  if (!ficha && fichas.length === 1) ficha = fichas[0];
  if (!ficha) {
    // No se sabe a cuál de varias fichas es: no se le marca el consentimiento a nadie. Queda guardado, sin aplicar, para que lo vea una persona.
    await guardarRespuesta({ telefono, texto, votante: null, accion: 'ninguna', referencia, envioId: envio && envio.id, crudo });
    return { atendido: true, boton, envioId: envio ? envio.id : null, aplicado: false, motivo: fichas.length ? 'varias_fichas' : 'sin_ficha' };
  }
  if (Number(ficha.no_contactar) === 1) {
    // Pidió la baja global: un botón no la revierte. Reactivar a alguien es una decisión de una persona (Pidieron no recibir más → Reactivar).
    await guardarRespuesta({ telefono, texto, votante: ficha, accion: 'ninguna', referencia, envioId: envio && envio.id, crudo });
    return { atendido: true, boton, envioId: envio ? envio.id : null, aplicado: false, motivo: 'no_contactar' };
  }
  // El orden de las asignaciones importa: MySQL las evalúa de izquierda a derecha, y `consentimiento_whatsapp = 1` va ÚLTIMA para que fecha y origen
  // todavía vean el valor de antes. Un segundo «Acepto» no cambia la fecha.
  const [r] = await pool.query(
    `UPDATE votantes
        SET consentimiento_whatsapp_fecha = IF(consentimiento_whatsapp = 1, consentimiento_whatsapp_fecha, NOW()),
            consentimiento_whatsapp_origen = IF(consentimiento_whatsapp = 1, consentimiento_whatsapp_origen, 'boton_whatsapp'),
            consentimiento_confirmado_canal = IF(consentimiento_confirmado_en IS NULL, 'whatsapp', consentimiento_confirmado_canal),
            consentimiento_confirmado_en = IF(consentimiento_confirmado_en IS NULL, NOW(), consentimiento_confirmado_en),
            consentimiento_whatsapp = 1
      WHERE id = ? AND COALESCE(no_contactar, 0) <> 1`, [ficha.id]);
  await guardarRespuesta({ telefono, texto, votante: ficha, accion: 'acepta_whatsapp', referencia, envioId: envio && envio.id, crudo });
  return { atendido: true, boton, envioId: envio ? envio.id : null, aplicado: r.affectedRows > 0, ficha: ficha.id };
}

module.exports = { aplicarEstado, aplicarBoton, traducirEstado, clasificarBoton, botonesConocidos, atribuirEnvio, valorEn, primero, tel10 };
