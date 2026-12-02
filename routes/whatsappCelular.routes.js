/**
 * «WHATSAPP DESDE EL CELULAR» (parche 392, orden 177): las rutas. La regla vive en lib/whatsappCelular.js; los marcadores y las revisiones del texto, en
 * public/js/marcadores-whatsapp.js (el mismo archivo que usa la pantalla). Montado en /api/whatsapp-celular.
 *
 *   GET  /contexto                       el candidato, el eslogan, MI enlace de inscripción, una persona de ejemplo y el tope de la lista
 *   GET  /plantillas                     las plantillas de canal whatsapp o cualquiera que el celular sabe llenar
 *   GET  /filtros                        lo que se puede elegir en el paso 2 (barrios/veredas, puestos, «Apoya a») entre MIS personas
 *   POST /destinatarios                  { mensaje, filtros } → cuántas personas, quién queda fuera y por qué, y un ejemplo. No escribe nada
 *   POST /campanas                       { mensaje, filtros, plantilla_id? } crea la lista (borrador SIN fecha, filas pendientes). Auditado
 *   GET  /campanas                       MIS listas con su avance («Mis envíos por WhatsApp»)
 *   GET  /campanas/:id                   una de MIS listas: cada persona con lo que hace falta para armar su mensaje
 *   POST /campanas/:id/envios/:envioId/enviado | /omitido | /deshacer      marcar a UNA persona (idempotente)
 *
 * TRES PUERTAS, Y LAS TRES EN EL SERVIDOR (no solo el menú): el complemento «WhatsApp desde el celular» (apagado de fábrica: apagado = 403 para TODOS,
 * el administrador incluido), el rol (administrador, coordinador, líder o sublíder) y el permiso `enviar_whatsapp_celular` de la matriz. Un aspirante con
 * sublicencia no llega: la ruta no está en PERMITIDOS de middleware/aspirante.js, y el candidato (solo lectura) tampoco: su única lectura permitida no
 * incluye /whatsapp-celular y todo lo demás es POST.
 *
 * NADA SE ENVÍA DESDE AQUÍ. «Enviado» quiere decir que el líder tocó «Abrir WhatsApp»; el mensaje sale de su cuenta, con su número.
 */
'use strict';

const express = require('express');
const { requireAuth, requireRole, calcularAlcance } = require('../middleware/auth');
const { requiereComplemento } = require('../middleware/complemento');
const { requiereVerModulo } = require('../middleware/permisoModulo');
const { registrarAuditoria } = require('../config/auditoria');
const W = require('../lib/whatsappCelular');

const router = express.Router();
router.use(requireAuth);
router.use(requiereComplemento('whatsapp_celular'));
router.use(requireRole('admin', 'coordinador', 'lider', 'sublider'));
router.use(requiereVerModulo('enviar_whatsapp_celular'));
router.use(calcularAlcance);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

/** Un fallo con código HTTP se le dice a quien lo recibe; cualquier otro se registra (sin la sentencia SQL) y sale como 500. */
function responderError(res, err, donde) {
  if (err && err.estado) return res.status(err.estado).json({ error: err.message });
  console.error(`[whatsapp celular] ${donde}:`, (err && (err.code || err.message)) || err);
  return res.status(500).json({ error: 'No se pudo completar la operación. Intenta de nuevo.' });
}

router.get('/contexto', async (req, res) => {
  try {
    const ctx = await W.contextoDeCampana();
    const base = `${req.protocol}://${req.get('host')}`;
    res.json({
      candidato: ctx.candidato, slogan: ctx.slogan, cargo_aspira: ctx.cargoAspira,
      enlace: await W.enlaceDeInscripcion(req.session.usuario.id, base),
      ejemplo: await W.ejemploDeLista(req),
      tope: W.TOPE_LISTA, tope_mensaje: W.TOPE_MENSAJE,
    });
  } catch (err) { responderError(res, err, 'contexto'); }
});

router.get('/plantillas', async (req, res) => {
  try { res.json(await W.plantillas()); } catch (err) { responderError(res, err, 'plantillas'); }
});

router.get('/filtros', async (req, res) => {
  try { res.json(await W.filtrosDisponibles(req)); } catch (err) { responderError(res, err, 'filtros'); }
});

router.post('/destinatarios', async (req, res) => {
  try { res.json(await W.previsualizar(req, req.body || {})); } catch (err) { responderError(res, err, 'destinatarios'); }
});

router.post('/campanas', async (req, res) => {
  try {
    const r = await W.crearLista(req, req.body || {});
    if (!r.repetida) {
      await registrarAuditoria(req.session.usuario.id, 'crear_lista_whatsapp_celular', 'comunicaciones_campanas', r.campana_id,
        `Armó una lista de WhatsApp desde el celular con ${r.total} ${r.total === 1 ? 'persona' : 'personas'}.`, req.ip);
    }
    res.status(r.repetida ? 200 : 201).json({ ok: true, ...r });
  } catch (err) { responderError(res, err, 'crear lista'); }
});

router.get('/campanas', async (req, res) => {
  try { res.json(await W.listasDe(req.session.usuario.id)); } catch (err) { responderError(res, err, 'mis listas'); }
});

router.get('/campanas/:id', async (req, res) => {
  try { res.json(await W.abrirLista(req, req.params.id)); } catch (err) { responderError(res, err, 'abrir lista'); }
});

for (const [ruta, estado] of [['enviado', 'enviado'], ['omitido', 'omitido'], ['deshacer', 'pendiente']]) {
  router.post(`/campanas/:id/envios/:envioId/${ruta}`, async (req, res) => {
    try {
      res.json({ ok: true, ...(await W.marcar(req, req.params.id, req.params.envioId, estado)) });
    } catch (err) { responderError(res, err, `marcar ${ruta}`); }
  });
}

module.exports = router;
