'use strict';
/**
 * ACCESO SUSPENDIDO POR BAJA EN LA ESTRUCTURA (orden 212).
 *
 * «Dar de baja» en Coordinadores y Líderes es `estructura.activo = 0` (el PUT de /estructura/:id). Eso NO tocaba `usuarios.activo`, y con la sesión de 30 días de la app
 * instalada la persona seguía entrando. Ahora quien tiene ficha de estructura y NINGUNA ficha activa está «de baja»: no entra (cédula ni usuario/clave), y su sesión muere en la
 * siguiente petición. No se borra nada: al reactivar la ficha vuelve a entrar sin tocar Usuarios.
 *
 * NO aplica a administrador ni superadministrador aunque estén en la estructura.
 */
const pool = require('./db');

const MENSAJE_SUSPENDIDO = 'Su acceso está suspendido. Comuníquese con la campaña.';
const CODIGO_SUSPENDIDO = 'ACCESO_SUSPENDIDO';

const CACHE_MS = 15 * 1000;
const cache = new Map();   // usuarioId -> { de, vence }

/** ¿Esta persona está de baja en la estructura? Falla abierto (false) si la consulta falla: la baja no debe tumbar a nadie por un error de la base. */
async function estaDeBaja(usuarioId, { sinCache = false } = {}) {
  const id = Number(usuarioId);
  if (!id) return false;
  const ahora = Date.now();
  const c = cache.get(id);
  if (!sinCache && c && c.vence > ahora) return c.de;
  let de = false;
  try {
    const [[f]] = await pool.query(
      `SELECT 1 AS baja
         FROM usuarios u JOIN roles r ON r.id = u.rol_id
        WHERE u.id = ? AND r.nombre <> 'admin' AND COALESCE(u.es_superadmin, 0) = 0
          AND EXISTS (SELECT 1 FROM estructura e WHERE e.usuario_id = u.id AND e.activo = 0)
          AND NOT EXISTS (SELECT 1 FROM estructura e2 WHERE e2.usuario_id = u.id AND e2.activo = 1)
        LIMIT 1`, [id]);
    de = !!f;
  } catch (err) {
    console.error('[accesoSuspendido] no se pudo consultar:', err.code || err.message);
    return false;
  }
  cache.set(id, { de, vence: ahora + CACHE_MS });
  if (cache.size > 5000) cache.clear();
  return de;
}

function olvidar(usuarioId) { cache.delete(Number(usuarioId)); }

/**
 * Tras guardar la ficha: olvida el caché y, si quedó de baja, deja sin usuario TODAS sus sesiones guardadas (las de 8 horas, las de 30 días, «Recordarme»).
 * Las que no se alcancen a borrar caen igual en la siguiente petición (sesionInstalada.js).
 */
async function aplicarCambio(usuarioId) {
  olvidar(usuarioId);
  if (!(await estaDeBaja(usuarioId, { sinCache: true }))) return false;
  try {
    // Se les quita el usuario y se anota el motivo (no se borran las filas): así la siguiente petición responde 401 «suspendido» y no un 401 mudo.
    await pool.query(
      `UPDATE sessions SET data = JSON_SET(JSON_REMOVE(data, '$.usuario', '$.appInstalada', '$.huellaCuenta', '$.puertaCelular'), '$.accesoSuspendido', true) WHERE data LIKE ?`,
      [`%"usuario":{"id":${Number(usuarioId)},%`]);
  } catch (err) {
    console.error('[accesoSuspendido] no se pudieron borrar las sesiones:', err.code || err.message);
  }
  return true;
}

module.exports = { MENSAJE_SUSPENDIDO, CODIGO_SUSPENDIDO, estaDeBaja, olvidar, aplicarCambio };
