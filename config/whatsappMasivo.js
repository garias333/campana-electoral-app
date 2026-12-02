/**
 * config/whatsappMasivo.js — LA COSTURA DEL WHATSAPP MASIVO (parche 393, orden 178).
 *
 * Como config/sms.js para el SMS, es lo único que conoce las dos mitades: lib/whatsapp-onurix.js (transporte puro) y lib/whatsappMasivo.js (las reglas) no se
 * conocen entre sí. Aquí viven de dónde salen las credenciales, el ledger de créditos, la franja horaria y lo que hace falta para mandar UNA fila de una campaña.
 *
 * CRÉDITOS. 1 crédito por mensaje, del MISMO ledger que el SMS (lib/sms-cuota.js → licenciasdb, con su límite diario). El origen viaja en el `detalle` del
 * movimiento («whatsapp: …»): el ledger admite registrar el consumo SIN cambiar su esquema, así que no se tocó licenciasdb. El conteo local —cuántos envíos
 * quedaron `enviado` en comunicaciones_envios— es el que muestra el informe y sirve para cuadrarlo contra el ledger.
 *
 * LA PRIORIDAD DE LAS CREDENCIALES es la de siempre: lo guardado en Configuración (la base) sobre el .env. El remitente (`phone-sender-id`) solo vive en la base.
 *
 * `SMS_PROVIDER=none` en el .env es el interruptor de seguridad de toda la mensajería: nada sale de verdad, ni por SMS ni por WhatsApp (queda anotado como
 * «dryrun»). Apagar tiene que ser más fácil que encender.
 */
'use strict';

const pool = require('./db');
const smsSvc = require('./sms');
const { obtenerCredenciales } = require('./comunicacionesConfig');
const { complementoActivo } = require('../lib/complementos');
const { enviarPlantilla } = require('../lib/whatsapp-onurix');
const W = require('../lib/whatsappMasivo');
const { requiereComplemento } = require('../middleware/complemento');
const { requireRole } = require('../middleware/auth');
const { requiereVerModulo } = require('../middleware/permisoModulo');

const PAUSA_MS = process.env.WHATSAPP_PAUSA_MS !== undefined && Number.isFinite(Number(process.env.WHATSAPP_PAUSA_MS))
  ? Number(process.env.WHATSAPP_PAUSA_MS) : 1000;

/** La respuesta cruda del proveedor se guarda en la fila del primer envío (y en cualquiera que no traiga el wamid): es lo único que dice cómo es de verdad. */
const TOPE_RESPUESTA_CRUDA = 4000;

/** Los roles que pueden ENTRAR a esta función. Dentro, el permiso `enviar_whatsapp` (matriz de permisos) decide: el coordinador entra por rol pero sin el permiso de fábrica. */
const ROLES = ['admin', 'coordinador', 'asistente_administrativo'];
const COMPLEMENTO = 'whatsapp_masivo';
const MODULO = 'enviar_whatsapp';

/** Corre un middleware de Express fuera de una ruta y devuelve { ok } o { ok:false, estado, error, motivo }. */
function correr(mw, req) {
  return new Promise((resolve) => {
    const res = {
      codigo: 200,
      status(c) { this.codigo = c; return this; },
      set() { return this; },
      json(o) { resolve({ ok: false, estado: this.codigo, ...(o || {}) }); return this; },
      send() { resolve({ ok: false, estado: this.codigo, error: 'No tienes permiso para esto.' }); return this; },
    };
    Promise.resolve(mw(req, res, (err) => resolve(err ? { ok: false, estado: 500, error: 'No se pudo comprobar tu permiso.' } : { ok: true })))
      .catch(() => resolve({ ok: false, estado: 500, error: 'No se pudo comprobar tu permiso.' }));
  });
}

/**
 * ¿Esta petición puede usar el WhatsApp masivo? Las TRES puertas que exige el servidor, en el orden de siempre: complemento encendido → rol → permiso del módulo.
 * La usan las rutas que no son de este complemento pero lo tocan (reintentar fallidos) y los webhooks que necesiten saber si siguen enviando.
 */
async function puedeUsar(req) {
  for (const mw of [requiereComplemento(COMPLEMENTO), requireRole(...ROLES), requiereVerModulo(MODULO)]) {
    const r = await correr(mw, req);
    if (!r.ok) return r;
  }
  return { ok: true };
}

function modoPrueba() { return String(process.env.SMS_PROVIDER || '').toLowerCase() === 'none'; }

/** Cliente, llave y remitente, y los tokens del webhook que valen (el de la base y, de respaldo, el del .env). */
async function credenciales() {
  const c = await obtenerCredenciales();
  return {
    client: c.onurixClient, key: c.onurixKey, senderId: c.onurixWaSenderId,
    tokens: [c.onurixWaWebhookToken, process.env.ONURIX_WEBHOOK_TOKEN].filter(Boolean),
    propio: !!c.onurixPropio,
  };
}

/** Lo que falta para poder enviar, el estado de la franja horaria y el saldo de créditos. */
async function estadoCanal() {
  const cred = await credenciales();
  const falta = [];
  if (!cred.client || !cred.key) falta.push('el cliente y la llave de Onurix');
  if (!cred.senderId) falta.push('el remitente de WhatsApp (phone-sender-id)');
  // Sin token del webhook, los botones «Acepto» y «No quiero recibir más» no se atenderían: se enviaría sin poder honrar la baja.
  if (!cred.tokens.length) falta.push('el token del webhook (para atender los botones)');
  const ledger = smsSvc.loQueFaltaDelLedger();
  if (ledger.length) falta.push(`el libro de créditos (${ledger.join(', ')})`);

  const cfg = await smsSvc.configCampana();
  let saldo = null;
  let errorSaldo = null;
  if (!ledger.length) {
    try {
      const canal = await smsSvc.canalDeCreditos();
      saldo = canal ? await canal.consultarSaldo() : null;
    } catch (err) { errorSaldo = err.code || err.message; }
  }
  return {
    configurado: falta.length === 0,
    falta,
    motivo: falta.length ? `Falta configurar: ${falta.join('; ')}.` : null,
    enFranja: smsSvc.dentroDeFranja(cfg),
    franja: { inicio: cfg.horarioInicio, fin: cfg.horarioFin },
    saldo, errorSaldo,
    modo_prueba: modoPrueba(),
  };
}

/** Lo que una campaña necesita a la mano para enviar todas sus filas. Se lee UNA vez por ciclo, no por destinatario. */
async function prepararCampana(campana) {
  const textos = typeof campana.parametros === 'string'
    ? (() => { try { return JSON.parse(campana.parametros); } catch (_) { return {}; } })()
    : (campana.parametros || {});
  return {
    ctx: await W.contextoDeCampana(),
    cred: await credenciales(),
    creditos: await smsSvc.canalDeCreditos(),
    textos,
  };
}

async function haySinRespuestaCruda() {
  const [[f]] = await pool.query('SELECT 1 AS hay FROM comunicaciones_envios WHERE proveedor_respuesta IS NOT NULL LIMIT 1');
  return !f;
}

async function cerrarFila(envioId, estado, motivo, extra = {}) {
  const sets = ['estado = ?', 'error_mensaje = ?'];
  const vals = [estado, motivo ? String(motivo).slice(0, 250) : null];
  for (const [k, v] of Object.entries(extra)) { sets.push(`${k} = ?`); vals.push(v); }
  vals.push(envioId);
  await pool.query(`UPDATE comunicaciones_envios SET ${sets.join(', ')} WHERE id = ?`, vals);
}

/**
 * Manda UNA fila de una campaña `whatsapp_api` y deja su resultado escrito. Devuelve { resultado } con uno de:
 *   'enviado' · 'fallido' · 'omitido' · 'sin_lugar' — la fila ya quedó escrita; sigue la siguiente.
 *   'fuera_de_franja' — NO es un fallo: es la hora. La fila sigue `enviando`; quien llama la devuelve a la cola y reprograma.
 *   'apagado' — el complemento se apagó con la campaña a medias: la fila queda `omitido` y quien llama detiene el ciclo.
 *   'sin_creditos' — se acabaron los créditos o el límite diario: la fila quedó `fallido` y ya no vale la pena intentar las demás.
 */
async function enviarFila(envio, campana, prep) {
  if (!(await complementoActivo('whatsapp_masivo'))) {
    await cerrarFila(envio.id, 'omitido', 'El complemento «WhatsApp masivo» se apagó: no se envió.');
    return { resultado: 'apagado' };
  }
  // La plantilla se vuelve a leer en cada fila: el administrador pudo marcarla «rechazada» o pausada con la campaña en marcha.
  const plantilla = await W.plantillaPorId(campana.plantilla_id);
  if (!plantilla || !W.plantillaUsable(plantilla)) {
    await cerrarFila(envio.id, 'fallido', 'La plantilla ya no está aprobada o no existe: no se envió.');
    return { resultado: 'fallido' };
  }
  if (envio.destinatario_tipo !== 'votante' || !envio.destinatario_id) {
    await cerrarFila(envio.id, 'omitido', 'El WhatsApp masivo solo se envía a votantes registrados.');
    return { resultado: 'omitido' };
  }
  const [[v]] = await pool.query('SELECT nombre, puesto_votacion, mesa_votacion FROM votantes WHERE id = ?', [envio.destinatario_id]);
  if (!v) { await cerrarFila(envio.id, 'omitido', 'La persona ya no está registrada.'); return { resultado: 'omitido' }; }

  const persona = { nombre: v.nombre, puesto: v.puesto_votacion || '', mesa: v.mesa_votacion || '' };
  const { valores, vacias } = W.parametrosDePersona(plantilla, persona, prep.ctx, prep.textos);
  if (vacias.length) {
    const lugar = vacias.some((n) => ['{puesto}', '{mesa}'].includes(plantilla.meta_variables[n - 1]));
    if (lugar) {
      await cerrarFila(envio.id, 'sin_lugar_votacion', 'No tiene puesto o mesa registrados — no se envió para no mandar el mensaje con el lugar en blanco.');
      return { resultado: 'sin_lugar' };
    }
    await cerrarFila(envio.id, 'fallido', `La variable {{${vacias[0]}}} quedó vacía: Meta no admite un parámetro en blanco.`);
    return { resultado: 'fallido' };
  }

  const cfg = await smsSvc.configCampana();
  if (!smsSvc.dentroDeFranja(cfg)) return { resultado: 'fuera_de_franja' };

  if (!prep.creditos) {
    await cerrarFila(envio.id, 'fallido', 'El libro de créditos no está configurado en este servidor: no se puede descontar el envío.');
    return { resultado: 'sin_creditos' };
  }
  const reserva = await prep.creditos.reservar(1, 'whatsapp: reserva previa a envio');
  if (!reserva.ok) {
    await cerrarFila(envio.id, 'fallido', reserva.motivo === 'SIN_SALDO' ? 'La campaña no tiene créditos disponibles.' : 'Se alcanzó el límite diario de envíos.');
    return { resultado: 'sin_creditos' };
  }

  let r;
  if (modoPrueba()) {
    console.log(`[WhatsApp:DRYRUN] -> ${envio.destinatario_contacto} plantilla ${plantilla.meta_template_id}: ${JSON.stringify(valores)}`);
    r = { ok: true, id: 'dryrun', esWamid: false, raw: { dryrun: true } };
  } else {
    r = await enviarPlantilla({ to: envio.destinatario_contacto, templateId: plantilla.meta_template_id, parametros: valores, cred: prep.cred });
  }
  if (!r.ok) {
    await prep.creditos.devolver(1, `whatsapp: envio fallido: ${r.errorCodigo}`).catch((e) => console.error('[whatsapp masivo] No se pudo devolver el crédito:', e.code || e.message));
    await cerrarFila(envio.id, 'fallido', r.error);
    return { resultado: 'fallido', errorCodigo: r.errorCodigo };
  }

  // La solicitud de consentimiento cuenta desde que SALE (no desde que se armó la campaña): máximo una cada 30 días por persona.
  if (plantilla.es_solicitud_consentimiento) {
    await pool.query('UPDATE votantes SET whatsapp_solicitud_en = NOW() WHERE id = ?', [envio.destinatario_id]);
  }
  const guardarCruda = !r.esWamid || await haySinRespuestaCruda();
  if (!r.esWamid) console.warn(`[whatsapp masivo] La respuesta de Onurix no trae el wamid (fila ${envio.id}); se guardó lo que trajo y la respuesta cruda para revisarla.`);
  if (guardarCruda) console.log(`[whatsapp masivo] Respuesta cruda de Onurix (fila ${envio.id}): ${JSON.stringify(r.raw).slice(0, 900)}`);
  await cerrarFila(envio.id, 'enviado', null, {
    proveedor_msg_id: r.id || null, entrega_estado: 'enviado', enviado_en: new Date(),
    proveedor_respuesta: guardarCruda ? JSON.stringify(r.raw).slice(0, TOPE_RESPUESTA_CRUDA) : null,
  });
  return { resultado: 'enviado' };
}

/**
 * «Enviar prueba»: UNA plantilla a UN celular que escribe el administrador. Gasta un crédito y sale de verdad. Sin revisar baja ni consentimiento
 * (es el celular del propio administrador, como el SMS de prueba) y sin la franja horaria; si Onurix la rechaza por la hora, lo dice traducido.
 * Devuelve { ok, mensaje, id, respuesta } con el error de Onurix en español.
 */
async function enviarPrueba({ telefono, plantilla, textos }) {
  const cred = await credenciales();
  if (!cred.client || !cred.key) return { ok: false, mensaje: 'Faltan el cliente y la llave de Onurix.' };
  if (!cred.senderId) return { ok: false, mensaje: 'Falta el remitente de WhatsApp (phone-sender-id).' };
  if (!plantilla || !plantilla.meta_template_id) return { ok: false, mensaje: 'La plantilla no tiene meta_template_id.' };
  const ctx = await W.contextoDeCampana();
  const muestra = {};
  plantilla.meta_variables.forEach((v, i) => { if (v === W.VARIABLE_TEXTO) muestra[String(i + 1)] = (textos && textos[String(i + 1)]) || 'texto de prueba'; });
  const { valores } = W.parametrosDePersona(plantilla, { nombre: 'Prueba Equipo', puesto: 'Puesto de prueba', mesa: '1' }, {
    candidato: ctx.candidato || 'el candidato', slogan: ctx.slogan || 'el eslogan',
  }, muestra);

  const creditos = await smsSvc.canalDeCreditos();
  if (!creditos) return { ok: false, mensaje: `No se puede descontar el crédito: falta configurar el libro de créditos (${smsSvc.loQueFaltaDelLedger().join(', ')}).` };
  const reserva = await creditos.reservar(1, 'whatsapp: prueba de configuracion');
  if (!reserva.ok) return { ok: false, mensaje: reserva.motivo === 'SIN_SALDO' ? 'La campaña no tiene créditos disponibles.' : 'Se alcanzó el límite diario de envíos.' };

  if (modoPrueba()) {
    return { ok: true, mensaje: 'SMS_PROVIDER=none: no se envió nada de verdad (modo de prueba del servidor).', id: 'dryrun', respuesta: { dryrun: true } };
  }
  const r = await enviarPlantilla({ to: telefono, templateId: plantilla.meta_template_id, parametros: valores, cred });
  if (!r.ok) {
    await creditos.devolver(1, `whatsapp: prueba fallida: ${r.errorCodigo}`).catch(() => {});
    return { ok: false, mensaje: r.error, codigo: r.errorCodigo, respuesta: r.raw || null };
  }
  return { ok: true, mensaje: 'Onurix aceptó el mensaje de prueba.', id: r.id, esWamid: r.esWamid, respuesta: r.raw };
}

/**
 * CREA la campaña `whatsapp_api` y deja una fila por persona del segmento, las que sí reciben (`pendiente`) y las que no (con su motivo), para que el informe
 * cuente quién quedó fuera y por qué. NO arranca el envío: devuelve { campanaId, programada, ... } y quien llama (la ruta) lo lanza.
 *
 * Lanza fallo(400) con lo que hay que corregir. Todas las revisiones corren ANTES de insertar nada: una campaña a medio crear no existe.
 */
async function crearCampana(req, body) {
  const b = body || {};
  const plantilla = await W.plantillaPorId(b.plantilla_id);
  if (!plantilla) throw W.fallo(400, 'Elige una plantilla.');
  if (!W.plantillaUsable(plantilla)) throw W.fallo(400, 'Esa plantilla todavía no está aprobada por Meta: solo se pueden usar las aprobadas.');

  const textos = b.parametros && typeof b.parametros === 'object' ? b.parametros : {};
  const ctx = await W.contextoDeCampana();
  const motivoTexto = W.revisarTexto(plantilla, ctx, textos);
  if (motivoTexto) throw W.fallo(400, motivoTexto);

  const estado = await estadoCanal();
  if (!estado.configurado) throw W.fallo(400, estado.motivo);

  const programado = b.programado_para ? new Date(b.programado_para) : null;
  const programada = !!programado && !isNaN(programado) && programado.getTime() > Date.now();
  const cfg = await smsSvc.configCampana();
  if (!programada && !estado.enFranja) {
    throw W.fallo(400, `Fuera del horario permitido para mensajes masivos (${estado.franja.inicio}:00 a ${estado.franja.fin}:00, hora de Colombia). Puedes programar el envío para dentro de ese rango.`);
  }
  if (programada && !smsSvc.dentroDeFranja(cfg, programado)) {
    const col = new Date(programado.getTime() - 5 * 60 * 60 * 1000);
    const hora = `${String(col.getUTCHours()).padStart(2, '0')}:${String(col.getUTCMinutes()).padStart(2, '0')}`;
    throw W.fallo(400, `Programaste el envío para las ${hora} (hora de Colombia), fuera del horario permitido (${cfg.horarioInicio}:00 a ${cfg.horarioFin}:00). Elige una hora dentro de ese rango.`);
  }

  const r = await W.armarDestinatarios(req, { filtros: b.filtros, plantilla });
  if (!r.lista.length) {
    const partes = W.CLAVES_EXCLUSION.filter((k) => r.excluidos[k]).map((k) => `${r.excluidos[k]} · ${W.EXCLUSIONES[k].texto}`);
    throw W.fallo(400, `Nadie puede recibir este envío. ${r.en_alcance ? `De ${r.en_alcance} persona(s) del segmento quedan fuera: ${partes.join(' — ')}` : 'No hay personas con celular en el segmento elegido.'}`);
  }

  // LOS CRÉDITOS SE MIRAN ANTES DE CREAR: descubrir en el envío 40 de 300 que no alcanzan deja la campaña a medias.
  const n = r.lista.length;
  const saldo = estado.saldo;
  if (!saldo) throw W.fallo(400, 'La campaña no tiene créditos asignados. Pídelos a quien administra la licencia.');
  if (!saldo.activo) throw W.fallo(400, 'El envío de mensajes está desactivado para esta campaña (créditos).');
  if (saldo.disponibles < n) throw W.fallo(400, `Este envío necesita ${n} crédito(s) y la campaña tiene ${Math.max(0, saldo.disponibles)}.`);
  if (!programada && saldo.disponibleHoy !== null && saldo.disponibleHoy < n) {
    throw W.fallo(400, `Hoy solo se pueden enviar ${saldo.disponibleHoy} mensaje(s) más (límite diario) y este envío son ${n}. Prográmalo para mañana o reduce el segmento.`);
  }

  const nombre = String(b.nombre || '').trim().slice(0, 150)
    || `${plantilla.nombre} · ${new Date().toLocaleDateString('es-CO', { timeZone: 'America/Bogota' })}`;
  const filtros = { origen: W.ORIGEN, ...r.filtros };
  const [ins] = await pool.query(
    `INSERT INTO comunicaciones_campanas (nombre, canal, asunto, mensaje, filtros, estado, total_destinatarios, created_by, programado_para, plantilla_id, parametros)
     VALUES (?, 'whatsapp_api', NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [nombre, plantilla.cuerpo, JSON.stringify(filtros), programada ? 'borrador' : 'enviando', r.todas.length, req.session.usuario.id,
      programada ? programado : null, plantilla.id, JSON.stringify(textos)]);
  const campanaId = ins.insertId;
  const filas = r.todas.map((p) => {
    const ex = p.exclusion ? W.EXCLUSIONES[p.exclusion] : null;
    return [campanaId, 'votante', p.votante_id, p.nombre || null, p.celular || null, ex ? ex.estado : 'pendiente', ex ? ex.texto.slice(0, 250) : null];
  });
  // En tandas: un segmento de decenas de miles de personas no cabe en una sola sentencia.
  for (let i = 0; i < filas.length; i += 1000) {
    await pool.query(
      `INSERT INTO comunicaciones_envios (campana_id, destinatario_tipo, destinatario_id, destinatario_nombre, destinatario_contacto, estado, error_mensaje) VALUES ?`,
      [filas.slice(i, i + 1000)]);
  }
  return {
    campanaId, nombre, programada: programada ? programado.toISOString() : null, con_envio: n, total: r.todas.length,
    excluidos: r.excluidos, en_alcance: r.en_alcance, plantilla: plantilla.nombre,
  };
}

/** El motivo de cada fila que no salió, en palabras; y lo que cuesta, lo que entregó y lo que respondió la gente. */
async function informe(campanaId) {
  const [[c]] = await pool.query(
    `SELECT c.id, c.nombre, c.canal, c.estado, c.mensaje, c.filtros, c.plantilla_id, c.programado_para, c.enviado_en, c.created_at, c.total_destinatarios, u.nombre AS creado_por
       FROM comunicaciones_campanas c LEFT JOIN usuarios u ON u.id = c.created_by WHERE c.id = ? AND c.canal = 'whatsapp_api'`, [campanaId]);
  if (!c) return null;
  const [[t]] = await pool.query(
    `SELECT COUNT(*) AS total,
            SUM(estado = 'enviado') AS enviados,
            SUM(estado = 'enviado' AND entrega_estado IN ('entregado','leido')) AS entregados,
            SUM(estado = 'enviado' AND entrega_estado = 'leido') AS leidos,
            SUM(estado = 'fallido' OR (estado = 'enviado' AND entrega_estado = 'fallido')) AS fallidos,
            SUM(estado IN ('pendiente','enviando')) AS por_enviar
       FROM comunicaciones_envios WHERE campana_id = ?`, [campanaId]);
  const [motivos] = await pool.query(
    `SELECT CASE WHEN estado = 'enviado' THEN entrega_error ELSE error_mensaje END AS motivo, COUNT(*) AS n
       FROM comunicaciones_envios
      WHERE campana_id = ? AND (estado = 'fallido' OR (estado = 'enviado' AND entrega_estado = 'fallido'))
      GROUP BY motivo ORDER BY n DESC LIMIT 15`, [campanaId]);
  const [fuera] = await pool.query(
    `SELECT estado, error_mensaje AS motivo, COUNT(*) AS n FROM comunicaciones_envios
      WHERE campana_id = ? AND estado NOT IN ('pendiente','enviando','enviado','fallido')
      GROUP BY estado, error_mensaje ORDER BY n DESC`, [campanaId]);
  const [resp] = await pool.query(
    `SELECT accion, COUNT(DISTINCT votante_id) AS personas, COUNT(*) AS eventos FROM comunicaciones_respuestas
      WHERE envio_id IN (SELECT id FROM comunicaciones_envios WHERE campana_id = ?) AND accion IN ('acepta_whatsapp','baja_whatsapp')
      GROUP BY accion`, [campanaId]);
  const porAccion = Object.fromEntries(resp.map((x) => [x.accion, Number(x.personas)]));
  const n = (x) => Number(x) || 0;
  return {
    campana: { ...c, filtros: typeof c.filtros === 'string' ? JSON.parse(c.filtros) : c.filtros },
    enviados: n(t.enviados), entregados: n(t.entregados), leidos: n(t.leidos), fallidos: n(t.fallidos), por_enviar: n(t.por_enviar), total: n(t.total),
    // 1 crédito por mensaje que SALIÓ: coincide con lo descontado del libro (el crédito de un envío rechazado se devuelve).
    creditos: n(t.enviados),
    aceptaron: porAccion.acepta_whatsapp || 0, se_salieron: porAccion.baja_whatsapp || 0,
    motivos_fallo: motivos.map((m) => ({ motivo: m.motivo || 'Sin detalle', n: n(m.n) })),
    no_enviados: fuera.map((m) => ({ estado: m.estado, motivo: m.motivo || '', n: n(m.n) })),
  };
}

/** Una fila por persona del envío, para el Excel del informe. */
async function filasDelInforme(campanaId) {
  const [filas] = await pool.query(
    `SELECT e.destinatario_nombre AS nombre, e.destinatario_contacto AS celular, e.estado, e.entrega_estado, e.entrega_en, e.enviado_en,
            e.error_mensaje, e.entrega_error,
            (SELECT GROUP_CONCAT(DISTINCT r.accion) FROM comunicaciones_respuestas r WHERE r.envio_id = e.id AND r.accion IN ('acepta_whatsapp','baja_whatsapp')) AS respuesta
       FROM comunicaciones_envios e WHERE e.campana_id = ? ORDER BY e.id`, [campanaId]);
  return filas;
}

module.exports = {
  PAUSA_MS, ROLES, COMPLEMENTO, MODULO, puedeUsar, modoPrueba, credenciales, estadoCanal, prepararCampana, enviarFila, enviarPrueba, crearCampana, informe, filasDelInforme,
};
