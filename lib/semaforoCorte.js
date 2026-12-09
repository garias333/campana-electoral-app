/**
 * El corte vigente de hoy (Bogotá) para la campaña, leyendo `configuracion_campana.fecha_eleccion` (orden 181).
 * Las reglas viven en lib/semaforoMetas.js; esto solo trae la fecha de la base.
 */
'use strict';
const pool = require('../config/db');
const S = require('./semaforoMetas');

async function corteDeHoy(conexion, ahora) {
  let fecha = null;
  try {
    const [[f]] = await (conexion || pool).query('SELECT DATE_FORMAT(fecha_eleccion, "%Y-%m-%d") AS f FROM configuracion_campana WHERE id = 1');
    fecha = f && f.f ? f.f : null;
  } catch (_) { fecha = null; }
  return S.corteVigente(S.hoyBogota(ahora), fecha);
}

module.exports = { corteDeHoy };
