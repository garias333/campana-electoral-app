/**
 * Ámbito de la campaña (Configuración → Datos de la campaña): el departamento y, si se eligió, la ciudad,
 * resueltos contra el catálogo territorial (por nombre o alias). Es la misma regla de routes/diaD.routes.js;
 * vive aquí para que /api/catalogo/puestos pueda atribuir a la campaña los puestos agregados a mano.
 */
const pool = require('../config/db');
const CATALOGO = process.env.CATALOGO_DB || 'territoriosdb';
const NIVEL_DEPARTAMENTO = 2;
const NIVEL_MUNICIPIO = 3;

async function ambitoDeLaCampana() {
  const vacio = { departamentoId: null, municipioId: null };
  const [[cfg]] = await pool.query(`SELECT departamento, ciudad FROM configuracion_campana WHERE id = 1`);
  if (!cfg || !cfg.departamento || !cfg.departamento.trim()) return vacio;
  const nombreDepto = cfg.departamento.trim();
  const [[depto]] = await pool.query(
    `SELECT t.id FROM ${CATALOGO}.ctc_territorios t
      WHERE t.nivel_id = ? AND t.estado = 'ACTIVO'
        AND (t.nombre = ? OR EXISTS (SELECT 1 FROM ${CATALOGO}.ctc_alias a WHERE a.territorio_id = t.id AND a.alias = ?))
      LIMIT 1`, [NIVEL_DEPARTAMENTO, nombreDepto, nombreDepto]);
  if (!depto) return vacio;
  const nombreCiudad = (cfg.ciudad || '').trim();
  if (!nombreCiudad) return { departamentoId: depto.id, municipioId: null };
  const [[muni]] = await pool.query(
    `SELECT t.id FROM ${CATALOGO}.ctc_territorios t
      WHERE t.padre_id = ? AND t.nivel_id = ? AND t.estado = 'ACTIVO'
        AND (t.nombre = ? OR EXISTS (SELECT 1 FROM ${CATALOGO}.ctc_alias a WHERE a.territorio_id = t.id AND a.alias = ?))
      LIMIT 1`, [depto.id, NIVEL_MUNICIPIO, nombreCiudad, nombreCiudad]);
  return { departamentoId: depto.id, municipioId: muni ? muni.id : null };
}

module.exports = { ambitoDeLaCampana };
