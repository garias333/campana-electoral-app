/**
 * /api/tareas-direccion/mias — «Mis tareas de dirección» del COORDINADOR (orden 183). Solo el coordinador logueado (también el que entró por cédula: la sesión es la misma).
 *
 *   GET  /                     { hoy, pendientes[], hechas[], total_pendientes } — las suyas (por coordinador y por nodo del organigrama con su mismo correo o celular)
 *   POST /:id/realizada        marca como realizada UNA tarea suya (cancela el aviso, queda en el historial). Una ajena responde 404.
 *
 * No crea, no edita, no borra. Va montado ANTES de /api/tareas-direccion (que sigue siendo solo del candidato y el superadministrador). Lógica en lib/tareasDireccion.js.
 */
'use strict';

const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const T = require('../lib/tareasDireccion');

const router = express.Router();
router.use(requireAuth, requireRole('coordinador'));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/', async (req, res) => {
  try { res.json(await T.misTareas(req.session.usuario.id)); }
  catch (err) { console.error('tareas-direccion/mias:', err && (err.code || err.message)); res.status(500).json({ error: 'No se pudo completar la operación. Intente de nuevo.' }); }
});

router.post('/:id/realizada', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id < 1) return res.status(404).json({ error: 'Esa tarea ya no existe.' });
  try {
    const r = await T.marcarMiaRealizada(id, req.session.usuario.id);
    if (r.noExiste) return res.status(404).json({ error: 'Esa tarea ya no existe.' });
    if (r.conflicto) return res.status(409).json({ error: 'La tarea cambió mientras tanto.' });
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(r);
  } catch (err) { console.error('tareas-direccion/mias/realizada:', err && (err.code || err.message)); res.status(500).json({ error: 'No se pudo completar la operación. Intente de nuevo.' }); }
});

module.exports = router;
