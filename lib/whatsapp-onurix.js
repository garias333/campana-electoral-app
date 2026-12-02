/**
 * lib/whatsapp-onurix.js — Transporte de WhatsApp por Onurix (parche 393, orden 178).
 *
 * HERMANO DE lib/sms.js, Y COMO ÉL NO SABE NADA DE BASES DE DATOS NI DE CUOTAS: solo arma la petición, la manda y devuelve qué pasó. De dónde salen las
 * credenciales, a quién se le escribe y cuántos créditos cuesta lo decide config/whatsappMasivo.js.
 *
 * LA PETICIÓN (docs.onurix.com, confirmada por la orden 178):
 *
 *     POST https://www.onurix.com/api/v1/whatsapp/send?client=…&key=…&phone-sender-id=…&template-id=…
 *     {"phones":"57XXXXXXXXXX","body":{"1":{"type":"text","value":"…"},"2":{…}},"header":{},"button":{}}
 *
 * UN NÚMERO POR LLAMADA. Onurix acepta varios en `phones`, pero entonces devuelve un solo identificador para todos y no hay cómo saber cuál llegó, cuál se
 * leyó y cuál falló: el webhook de estado trae el id de CADA mensaje. Con uno por llamada, cada fila de comunicaciones_envios tiene el suyo.
 *
 * IPv4 Y TIMEOUT, como el SMS. Onurix solo acepta la lista blanca de IPv4 y este servidor tiene IPv6 global: sin `ipv4first` Node sale por IPv6 y Onurix
 * responde «IP no aprobada» hablando de una IP que SÍ está en la lista. lib/sms.js ya lo fija al cargarse; se repite aquí para que este archivo no dependa de
 * que alguien haya cargado aquél antes.
 *
 * LA FORMA DE LA RESPUESTA NO ESTÁ DOCUMENTADA CON PRECISIÓN. Se busca el identificador del mensaje (el `wamid` de WhatsApp) en varios lugares y, si no se
 * encuentra, se devuelve lo que haya (`id`) y la respuesta cruda (`raw`) para que quien llama la guarde y alguien la revise. Ver `extraerIdMensaje`.
 */
'use strict';

require('node:dns').setDefaultResultOrder('ipv4first');

const { normalizarCelular, describirErrorOnurix } = require('./sms');

const ONURIX_WA_SEND = process.env.ONURIX_WA_SEND_URL || 'https://www.onurix.com/api/v1/whatsapp/send';
const TIMEOUT_MS = parseInt(process.env.SMS_TIMEOUT_MS || '15000', 10);

/**
 * Lo que una variable de plantilla puede llevar. WhatsApp rechaza un parámetro con saltos de línea, tabulaciones o más de cuatro espacios seguidos (error
 * «(#132018) Parameter format does not match format in the created template»): se aplana ANTES de mandarlo, en vez de dejar que el envío falle por un
 * salto de línea que alguien escribió en la caja de texto.
 */
function limpiarParametro(valor) {
  return String(valor == null ? '' : valor)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {4,}/g, '   ')
    .trim();
}

/** El cuerpo JSON de Onurix: las variables por posición (1, 2, 3…), todas de tipo texto. */
function construirCuerpo(phone, parametros) {
  const body = {};
  (parametros || []).forEach((v, i) => { body[String(i + 1)] = { type: 'text', value: limpiarParametro(v) }; });
  return { phones: phone, body, header: {}, button: {} };
}

/** Busca, en cualquier parte de la respuesta, un texto que empiece por «wamid.» (el id de mensaje de WhatsApp). */
function buscarWamid(valor, profundidad = 0) {
  if (profundidad > 6 || valor === null || valor === undefined) return null;
  if (typeof valor === 'string') return /^wamid\./i.test(valor.trim()) ? valor.trim() : null;
  if (Array.isArray(valor)) {
    for (const v of valor) { const r = buscarWamid(v, profundidad + 1); if (r) return r; }
    return null;
  }
  if (typeof valor === 'object') {
    for (const k of Object.keys(valor)) { const r = buscarWamid(valor[k], profundidad + 1); if (r) return r; }
  }
  return null;
}

/**
 * El identificador del mensaje en la respuesta de Onurix.
 *
 * 1) un `wamid.…` en cualquier lugar (es lo que el webhook de estado manda después como `messageId`);
 * 2) si no hay, el primer id plausible: `messageId`, `message_id`, `data.id`, `id` — para tener ALGO con qué buscar la fila cuando llegue el aviso.
 *
 * Devuelve { id, esWamid }. `esWamid: false` es la señal de «revisa la respuesta cruda»: lo guardado puede no ser lo que el webhook va a mandar.
 */
function extraerIdMensaje(json) {
  const wamid = buscarWamid(json);
  if (wamid) return { id: wamid, esWamid: true };
  const d = (json && typeof json === 'object' && json.data && typeof json.data === 'object') ? json.data : {};
  for (const candidato of [json && json.messageId, json && json.message_id, d.messageId, d.message_id, d.id, json && json.id]) {
    if (candidato !== undefined && candidato !== null && String(candidato).trim() !== '') {
      return { id: String(candidato).trim(), esWamid: false };
    }
  }
  return { id: null, esWamid: false };
}

/**
 * Envía UNA plantilla a UN número.
 *
 * @param {Object} o
 * @param {string} o.to           celular en cualquier formato (se normaliza a 57XXXXXXXXXX)
 * @param {string} o.templateId   el id de la plantilla en Meta/Onurix
 * @param {string[]} o.parametros el valor de cada variable, en orden ({{1}}, {{2}}…)
 * @param {{client:string,key:string,senderId:string}} o.cred
 * @returns {Promise<Object>} { ok, id, esWamid, errorCodigo, error, raw, phone }
 *          Nunca lanza: un fallo de red o un error de Onurix vuelve como `ok: false`.
 */
async function enviarPlantilla({ to, templateId, parametros, cred }) {
  const phone = normalizarCelular(to);
  if (!phone) return { ok: false, errorCodigo: 'NUMERO', error: `Número inválido o no es celular colombiano: ${to}` };
  if (!cred || !cred.client || !cred.key) {
    return { ok: false, errorCodigo: 'CONFIG', error: 'Faltan el cliente o la llave de Onurix (Configuración → Configurar CRM → WhatsApp por Onurix).' };
  }
  if (!cred.senderId) {
    return { ok: false, errorCodigo: 'CONFIG', error: 'Falta el identificador del remitente de WhatsApp (phone-sender-id) en Configurar CRM.' };
  }
  if (!templateId) return { ok: false, errorCodigo: 'PLANTILLA', error: 'La plantilla no tiene meta_template_id.' };

  const params = new URLSearchParams();
  params.append('client', cred.client);
  params.append('key', cred.key);
  params.append('phone-sender-id', cred.senderId);
  params.append('template-id', templateId);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${ONURIX_WA_SEND}?${params.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(construirCuerpo(phone, parametros)),
      signal: ctrl.signal,
    });
    const texto = await res.text();
    let json = null;
    try { json = JSON.parse(texto); } catch (_) { /* no es JSON */ }

    // Formato de error de Onurix: { error: 1005, msg: '…' }. Se traduce con la MISMA tabla del SMS (117 códigos).
    if (json && !Array.isArray(json) && json.error) {
      return { ok: false, phone, errorCodigo: String(json.error), error: describirErrorOnurix(json.error, json.msg), raw: json };
    }
    if (!res.ok) {
      return { ok: false, phone, errorCodigo: `HTTP${res.status}`, error: `HTTP ${res.status}`, raw: json || texto };
    }
    const { id, esWamid } = extraerIdMensaje(json);
    // Aceptado sin identificador: se cuenta como enviado (Onurix respondió 2xx sin error), pero `esWamid: false` y `raw` avisan que hay que revisar.
    return { ok: true, phone, id, esWamid, raw: json || texto };
  } catch (err) {
    const msg = err.name === 'AbortError' ? `Timeout tras ${TIMEOUT_MS} ms` : err.message;
    return { ok: false, phone, errorCodigo: 'RED', error: msg };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { enviarPlantilla, construirCuerpo, extraerIdMensaje, limpiarParametro, ONURIX_WA_SEND };
