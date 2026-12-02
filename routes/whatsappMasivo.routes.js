/**
 * routes/whatsappMasivo.routes.js — «WHATSAPP MASIVO» POR ONURIX (parche 393, orden 178). Montado en /api/whatsapp-masivo.
 *
 * LAS PUERTAS, EN ESTE ORDEN, TODAS EN EL SERVIDOR (esconder un botón no cierra una ruta):
 *   requireAuth → requiereComplemento('whatsapp_masivo') → requireRole(admin, coordinador, asistente_administrativo) → requiereVerModulo('enviar_whatsapp') → calcularAlcance.
 * Apagado el complemento, TODO responde 403 `{ motivo: 'complemento_inactivo' }`, también para el administrador. El coordinador entra por rol pero NO tiene el permiso de
 * fábrica (gasta créditos): el administrador se lo abre desde Asignación de permisos. Configurar y plantillas son solo del administrador.
 *
 * LA LÓGICA NO ESTÁ AQUÍ: las reglas viven en lib/whatsappMasivo.js y la costura (créditos, franja, envío por fila) en config/whatsappMasivo.js. Este archivo recibe,
 * comprueba quién pregunta y contesta; el envío real lo hace la misma cola de campañas de comunicaciones.routes.js.
 */
'use strict';

const express = require('express');
const crypto = require('crypto');
const pool = require('../config/db');
const { requireAuth, requireRole, calcularAlcance } = require('../middleware/auth');
const { requiereComplemento } = require('../middleware/complemento');
const { requiereVerModulo, requiereImportarExportar } = require('../middleware/permisoModulo');
const { registrarAuditoria } = require('../config/auditoria');
const { invalidarCache } = require('../config/comunicacionesConfig');
const { condicionCampanas, campanaEnAlcance } = require('../lib/alcanceCampanas');
const W = require('../lib/whatsappMasivo');
const WA = require('../config/whatsappMasivo');
const { describirErrorOnurix } = require('../lib/sms');

const router = express.Router();
router.use(requireAuth);
router.use(requiereComplemento(WA.COMPLEMENTO));
router.use(requireRole(...WA.ROLES));
router.use(requiereVerModulo(WA.MODULO));
router.use(calcularAlcance);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const soloAdmin = requireRole('admin');

function responderError(res, err, donde) {
  if (err && err.estado) return res.status(err.estado).json({ error: err.message });
  console.error(`[whatsapp masivo] ${donde}:`, (err && (err.code || err.message)) || err);
  return res.status(500).json({ error: 'No se pudo completar la operación. Intenta de nuevo.' });
}

/** La dirección pública: de LICENCIA_DOMINIO y no de la cabecera Host (la manda el cliente), como en comunicaciones.routes.js. */
function baseDelSitio(req) {
  return process.env.LICENCIA_DOMINIO ? `https://${process.env.LICENCIA_DOMINIO}` : `${req.protocol}://${req.get('host')}`;
}

const generarToken = () => crypto.randomBytes(32).toString('hex');
const enmascarar = (t) => (t ? `${String(t).slice(0, 4)}…${String(t).slice(-4)}` : '');

/** Guarda una columna de configuracion_comunicaciones sin tocar las demás (la fila puede no existir todavía). */
async function guardarColumna(columna, valor, usuarioId) {
  if (!['onurix_wa_sender_id', 'onurix_wa_webhook_token'].includes(columna)) throw new Error('Columna no permitida.');
  await pool.query(
    `INSERT INTO configuracion_comunicaciones (id, ${columna}, actualizado_por) VALUES (1, ?, ?)
     ON DUPLICATE KEY UPDATE ${columna} = VALUES(${columna}), actualizado_por = VALUES(actualizado_por)`, [valor, usuarioId || null]);
  invalidarCache();
}

/* ---------------------------------------------------------------------------------------------------- ESTADO Y CONFIGURACIÓN */

router.get('/estado', async (req, res) => {
  try { res.json(await WA.estadoCanal()); } catch (err) { responderError(res, err, 'estado'); }
});

router.get('/configuracion', soloAdmin, async (req, res) => {
  try {
    let cred = await WA.credenciales();
    const [[fila]] = await pool.query('SELECT onurix_wa_webhook_token AS t FROM configuracion_comunicaciones WHERE id = 1');
    let token = fila && fila.t ? fila.t : null;
    // El primer día que el administrador abre esta sección, el token nace solo: no hay que inventarlo ni pegarlo.
    if (!token) { token = generarToken(); await guardarColumna('onurix_wa_webhook_token', token, req.session.usuario.id); cred = await WA.credenciales(); }
    const base = baseDelSitio(req);
    const [[ultimoEstado]] = await pool.query('SELECT MAX(entrega_en) AS t FROM comunicaciones_envios WHERE proveedor_msg_id IS NOT NULL');
    const [[ultimoEntrante]] = await pool.query(
      `SELECT MAX(recibido_en) AS t FROM comunicaciones_respuestas WHERE canal = 'whatsapp' AND (envio_id IS NOT NULL OR accion IN ('acepta_whatsapp','baja_whatsapp'))`);
    res.json({
      client: cred.client || '', cliente_propio: cred.propio, key_mascara: cred.key ? '••••' + String(cred.key).slice(-4) : '',
      sender_id: cred.senderId || '',
      token, token_mascara: enmascarar(token),
      url_entrante: `${base}/webhooks/onurix/entrante?verify_token=${token}`,
      url_estado: `${base}/webhooks/onurix/estado?verify_token=${token}`,
      token_en_env: !!process.env.ONURIX_WEBHOOK_TOKEN,
      ultimo_estado: ultimoEstado && ultimoEstado.t, ultimo_entrante: ultimoEntrante && ultimoEntrante.t,
      modo_prueba: WA.modoPrueba(),
    });
  } catch (err) { responderError(res, err, 'configuracion'); }
});

router.put('/configuracion', soloAdmin, async (req, res) => {
  try {
    const sender = String((req.body || {}).sender_id == null ? '' : req.body.sender_id).trim();
    if (sender.length > 40) return res.status(400).json({ error: 'El identificador del remitente es muy largo.' });
    if (sender && !/^[A-Za-z0-9._-]+$/.test(sender)) return res.status(400).json({ error: 'El identificador del remitente solo puede llevar letras, números, punto, guion y guion bajo.' });
    await guardarColumna('onurix_wa_sender_id', sender || null, req.session.usuario.id);
    await registrarAuditoria(req.session.usuario.id, 'whatsapp_masivo_configurar', 'configuracion_comunicaciones', 1, `Cambió el remitente de WhatsApp masivo${sender ? '' : ' (lo vació)'}.`, req.ip);
    res.json({ ok: true });
  } catch (err) { responderError(res, err, 'guardar configuración'); }
});

router.post('/configuracion/token', soloAdmin, async (req, res) => {
  try {
    const token = generarToken();
    await guardarColumna('onurix_wa_webhook_token', token, req.session.usuario.id);
    await registrarAuditoria(req.session.usuario.id, 'whatsapp_masivo_token', 'configuracion_comunicaciones', 1,
      'Generó un token nuevo para el webhook de WhatsApp masivo: hay que cambiar las dos direcciones en el panel de Onurix.', req.ip);
    const base = baseDelSitio(req);
    res.json({ ok: true, token, token_mascara: enmascarar(token),
      url_entrante: `${base}/webhooks/onurix/entrante?verify_token=${token}`, url_estado: `${base}/webhooks/onurix/estado?verify_token=${token}` });
  } catch (err) { responderError(res, err, 'generar token'); }
});

/** «Enviar prueba»: UNA plantilla a UN celular que escribe el administrador. Gasta un crédito y sale de verdad. */
router.post('/configuracion/probar', soloAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const plantilla = await W.plantillaPorId(b.plantilla_id);
    if (!plantilla) return res.status(400).json({ error: 'Elige una plantilla.' });
    if (!plantilla.meta_template_id) return res.status(400).json({ error: 'La plantilla no tiene el id de Meta (meta_template_id).' });
    const { normalizarCelular } = require('../lib/sms');
    const cel = normalizarCelular(b.telefono);
    if (!cel) return res.status(400).json({ error: 'Escribe un celular colombiano válido (10 dígitos que empiecen por 3).' });
    const r = await WA.enviarPrueba({ telefono: cel, plantilla, textos: b.parametros });
    await registrarAuditoria(req.session.usuario.id, 'whatsapp_masivo_prueba', 'comunicaciones_plantillas', plantilla.id,
      `Mensaje de prueba de la plantilla «${plantilla.nombre}» a ${cel.slice(0, 5)}…${cel.slice(-2)}: ${r.ok ? 'aceptado' : 'rechazado'}.`, req.ip);
    // 200 también cuando Onurix rechaza: la prueba SE HIZO, y lo que importa es lo que respondió, traducido.
    res.json({ ...r, codigo_texto: r.codigo && !r.ok ? describirErrorOnurix(r.codigo, '') : undefined });
  } catch (err) { responderError(res, err, 'probar'); }
});

/* ---------------------------------------------------------------------------------------------------- PLANTILLAS */

router.get('/plantillas', async (req, res) => {
  try {
    const todas = await W.listarPlantillas({ soloUsables: req.query.usables === '1' });
    res.json({ plantillas: todas, estados: W.ESTADOS_META.map((e) => ({ id: e, nombre: W.ETIQUETAS_ESTADO_META[e] })),
      variables_app: W.VARIABLES_APP, variable_texto: W.VARIABLE_TEXTO, botones_defecto: W.BOTONES_DEFECTO });
  } catch (err) { responderError(res, err, 'plantillas'); }
});

async function guardarPlantilla(req, res, id) {
  try {
    const d = W.validarPlantilla(req.body);
    const [[existe]] = await pool.query(`SELECT id, canal FROM comunicaciones_plantillas WHERE nombre = ?`, [d.nombre]);
    if (existe && (!id || existe.id !== id)) {
      return res.status(409).json({ error: 'Ya hay una plantilla con ese nombre. Usa otro.' });
    }
    const valores = [d.nombre, d.cuerpo, d.meta_template_id, JSON.stringify(d.meta_variables), d.meta_estado, d.es_solicitud_consentimiento, JSON.stringify(d.botones)];
    if (id) {
      const [r] = await pool.query(
        `UPDATE comunicaciones_plantillas SET nombre = ?, cuerpo = ?, meta_template_id = ?, meta_variables = ?, meta_estado = ?, es_solicitud_consentimiento = ?, botones = ?
          WHERE id = ? AND canal = 'whatsapp_api'`, [...valores, id]);
      if (!r.affectedRows) return res.status(404).json({ error: 'Plantilla no encontrada.' });
      await registrarAuditoria(req.session.usuario.id, 'whatsapp_masivo_plantilla', 'comunicaciones_plantillas', id, `Editó la plantilla «${d.nombre}» (${d.meta_estado}).`, req.ip);
      return res.json({ ok: true, id });
    }
    const [ins] = await pool.query(
      `INSERT INTO comunicaciones_plantillas (nombre, canal, cuerpo, meta_template_id, meta_variables, meta_estado, es_solicitud_consentimiento, botones, creado_por)
       VALUES (?, 'whatsapp_api', ?, ?, ?, ?, ?, ?, ?)`, [d.nombre, ...valores.slice(1), req.session.usuario.id]);
    await registrarAuditoria(req.session.usuario.id, 'whatsapp_masivo_plantilla', 'comunicaciones_plantillas', ins.insertId, `Creó la plantilla «${d.nombre}» (${d.meta_estado}).`, req.ip);
    return res.json({ ok: true, id: ins.insertId });
  } catch (err) { return responderError(res, err, 'guardar plantilla'); }
}

router.post('/plantillas', soloAdmin, (req, res) => guardarPlantilla(req, res, null));
router.put('/plantillas/:id', soloAdmin, (req, res) => guardarPlantilla(req, res, Number(req.params.id)));

router.delete('/plantillas/:id', soloAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[uso]] = await pool.query(
      `SELECT COUNT(*) AS n FROM comunicaciones_campanas WHERE plantilla_id = ? AND estado IN ('borrador','enviando')`, [id]);
    if (Number(uso.n)) return res.status(409).json({ error: 'Hay campañas programadas o en curso que usan esta plantilla. Espera a que terminen o cámbiala a «Rechazada».' });
    const [[p]] = await pool.query(`SELECT nombre FROM comunicaciones_plantillas WHERE id = ? AND canal = 'whatsapp_api'`, [id]);
    if (!p) return res.status(404).json({ error: 'Plantilla no encontrada.' });
    await pool.query(`DELETE FROM comunicaciones_plantillas WHERE id = ? AND canal = 'whatsapp_api'`, [id]);
    await registrarAuditoria(req.session.usuario.id, 'whatsapp_masivo_plantilla', 'comunicaciones_plantillas', id, `Borró la plantilla «${p.nombre}».`, req.ip);
    res.json({ ok: true });
  } catch (err) { responderError(res, err, 'borrar plantilla'); }
});

/* ---------------------------------------------------------------------------------------------------- SEGMENTOS, VISTA PREVIA Y ENVÍO */

router.get('/filtros', async (req, res) => {
  try { res.json(await W.filtrosDisponibles(req)); } catch (err) { responderError(res, err, 'filtros'); }
});

router.post('/destinatarios', async (req, res) => {
  try { res.json(await W.previsualizar(req, req.body)); } catch (err) { responderError(res, err, 'vista previa'); }
});

router.post('/campanas', async (req, res) => {
  try {
    const r = await WA.crearCampana(req, req.body);
    await registrarAuditoria(req.session.usuario.id, 'whatsapp_masivo_campana', 'comunicaciones_campanas', r.campanaId,
      `Creó el envío «${r.nombre}» (plantilla «${r.plantilla}»): ${r.con_envio} mensaje(s)${r.programada ? `, programado para ${r.programada}` : ''}.`, req.ip);
    res.json({ ok: true, ...r });
    if (r.programada) return;   // queda esperando su hora: la despacha despacharCampanasProgramadas
    // Después de responder, para que el navegador no espere minutos. Se carga aquí y no arriba: comunicaciones.routes.js ya trae este archivo en su ciclo de carga.
    require('./comunicaciones.routes').procesarEnvioCampana(r.campanaId)
      .catch((err) => console.error(`[whatsapp masivo] Error enviando la campaña ${r.campanaId}:`, (err && err.message) || err));
  } catch (err) { responderError(res, err, 'crear campaña'); }
});

router.get('/campanas', async (req, res) => {
  try {
    const al = condicionCampanas(req);
    const [filas] = await pool.query(
      `SELECT c.id, c.nombre, c.estado, c.total_destinatarios, c.enviados, c.fallidos, c.programado_para, c.created_at, c.enviado_en, c.plantilla_id,
              u.nombre AS creado_por,
              (SELECT COUNT(*) FROM comunicaciones_envios e WHERE e.campana_id = c.id AND e.estado = 'enviado') AS enviados_real,
              (SELECT COUNT(*) FROM comunicaciones_envios e WHERE e.campana_id = c.id AND e.estado = 'enviado' AND e.entrega_estado IN ('entregado','leido')) AS entregados,
              (SELECT COUNT(*) FROM comunicaciones_envios e WHERE e.campana_id = c.id AND e.estado = 'enviado' AND e.entrega_estado = 'leido') AS leidos
         FROM comunicaciones_campanas c LEFT JOIN usuarios u ON u.id = c.created_by
        WHERE c.canal = 'whatsapp_api' AND ${al.sql} ORDER BY c.created_at DESC LIMIT 100`, al.params);
    res.json(filas);
  } catch (err) { responderError(res, err, 'campañas'); }
});

router.get('/campanas/:id/informe', async (req, res) => {
  try {
    if (!(await campanaEnAlcance(req, req.params.id))) return res.status(404).json({ error: 'Campaña no encontrada.' });
    const r = await WA.informe(Number(req.params.id));
    if (!r) return res.status(404).json({ error: 'Campaña no encontrada.' });
    res.json(r);
  } catch (err) { responderError(res, err, 'informe'); }
});

const ETIQUETA_ESTADO = {
  enviado: 'Enviado', fallido: 'Fallido', omitido: 'No se envió', sin_autorizacion: 'Sin autorización de WhatsApp', dado_de_baja: 'Pidió no recibir más',
  sin_contacto: 'Sin celular válido', sin_lugar_votacion: 'Sin puesto o mesa', pendiente: 'Por enviar', enviando: 'Enviando',
};
const ETIQUETA_ENTREGA = { enviado: 'Enviado a WhatsApp', entregado: 'Entregado', leido: 'Leído', fallido: 'No se entregó' };
const ETIQUETA_RESPUESTA = { acepta_whatsapp: 'Aceptó recibir mensajes', baja_whatsapp: 'Se salió de WhatsApp' };

router.get('/campanas/:id/informe.xlsx', requiereImportarExportar('crm'), async (req, res) => {
  try {
    if (!(await campanaEnAlcance(req, req.params.id))) return res.status(404).json({ error: 'Campaña no encontrada.' });
    const id = Number(req.params.id);
    const inf = await WA.informe(id);
    if (!inf) return res.status(404).json({ error: 'Campaña no encontrada.' });
    const XLSX = require('xlsx');
    const columnas = ['Nombre', 'Celular', 'Estado', 'Entrega', 'Cuándo', 'Motivo', 'Respuesta'];
    const filas = (await WA.filasDelInforme(id)).map((f) => ({
      Nombre: f.nombre || '', Celular: f.celular || '', Estado: ETIQUETA_ESTADO[f.estado] || f.estado,
      Entrega: f.estado === 'enviado' ? (ETIQUETA_ENTREGA[f.entrega_estado] || '') : '',
      Cuándo: f.entrega_en || f.enviado_en || '',
      Motivo: (f.estado === 'enviado' ? f.entrega_error : f.error_mensaje) || '',
      Respuesta: String(f.respuesta || '').split(',').filter(Boolean).map((a) => ETIQUETA_RESPUESTA[a] || a).join(' · '),
    }));
    const resumen = [
      ['Envío', inf.campana.nombre], ['Creado', inf.campana.created_at], ['Estado', inf.campana.estado],
      ['Enviados', inf.enviados], ['Entregados', inf.entregados], ['Leídos', inf.leidos], ['Fallidos', inf.fallidos],
      ['Aceptaron recibir mensajes', inf.aceptaron], ['Se salieron', inf.se_salieron], ['Créditos gastados', inf.creditos],
    ];
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(resumen), 'Resumen');
    XLSX.utils.book_append_sheet(libro, filas.length ? XLSX.utils.json_to_sheet(filas, { header: columnas }) : XLSX.utils.aoa_to_sheet([columnas]), 'Detalle');
    const buffer = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
    await registrarAuditoria(req.session.usuario.id, 'whatsapp_masivo_exportar', 'comunicaciones_campanas', id, `Exportó el informe del envío «${inf.campana.nombre}».`, req.ip);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="whatsapp-masivo-${id}.xlsx"`);
    res.send(buffer);
  } catch (err) { responderError(res, err, 'exportar'); }
});

module.exports = router;
