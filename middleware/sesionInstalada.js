'use strict';
/**
 * LA SESIÓN DE 30 DÍAS DE LA APP INSTALADA (orden 207).
 *
 * Quien entra con cédula y clave desde el ícono queda 30 días; en el navegador siguen las 8 horas. Administración (admin, superadministrador, asistente) no
 * cambia. Una sesión tan larga necesita dos cosas que la de 8 horas no tenía:
 *
 *   1. RENOVARSE CON EL USO. `rolling` está apagado para todos, así que la cookie se vuelve a enviar (una vez al día) solo en estas sesiones.
 *   2. PODERSE CORTAR. Las rutas miran `req.session.usuario` sin volver a la base. Aquí, en cada petición de una de estas sesiones, se comprueba que la cuenta
 *      siga activa y que su clave (la del celular o la contraseña) y su rol sean los mismos del ingreso. Si no, la sesión queda sin usuario: 401, a ingresar.
 *      «Cerrar sesión» ya la destruía.
 */
const crypto = require('crypto');
const pool = require('../config/db');
const { ROLES_DE_BOTON } = require('../lib/claveCelular');
const { estaDeBaja } = require('../config/accesoSuspendido');   // orden 212

const OCHO_HORAS_MS = 8 * 60 * 60 * 1000;
const TREINTA_DIAS_MS = 30 * 24 * 60 * 60 * 1000;
const ROLES_CON_30_DIAS = new Set([...ROLES_DE_BOTON, 'candidato']);

/** Huella de lo que, si cambia, cierra la sesión. null si la cuenta no existe o está desactivada. */
async function huellaDeCuenta(usuarioId) {
  const [[u]] = await pool.query('SELECT activo, rol_id, password_hash, clave_celular_hash FROM usuarios WHERE id = ?', [usuarioId]);
  if (!u || !u.activo) return null;
  if (await estaDeBaja(usuarioId)) return null;   // orden 212: de baja en la estructura
  return crypto.createHash('sha256').update(`${u.rol_id}|${u.password_hash || ''}|${u.clave_celular_hash || ''}`).digest('hex');
}

/** Al completar el ingreso: fija la duración de la cookie campana_sid según si viene de la app instalada. */
async function fijarDuracion(req, rolReal, instalada) {
  delete req.session.appInstalada;
  delete req.session.huellaCuenta;
  delete req.session.renovadaEl;
  req.session.cookie.maxAge = OCHO_HORAS_MS;
  if (!instalada || !ROLES_CON_30_DIAS.has(rolReal)) return;
  const huella = await huellaDeCuenta(req.session.usuario.id);
  if (!huella) return;
  req.session.appInstalada = true;
  req.session.huellaCuenta = huella;
  req.session.renovadaEl = new Date().toISOString().slice(0, 10);
  req.session.cookie.maxAge = TREINTA_DIAS_MS;
}

/** La persona cambió SU clave desde esta sesión: esta sigue abierta; las demás de esa cuenta se cierran solas. */
async function conservarEstaSesion(req) {
  if (req.session && req.session.appInstalada) req.session.huellaCuenta = await huellaDeCuenta(req.session.usuario.id);
}

/** Orden 212: cualquier sesión (8 horas o 30 días) de alguien que quedó de baja en la estructura se queda sin usuario: 401 con el mensaje de suspendido. */
async function cortarSiDeBaja(s) {
  if (!(await estaDeBaja(s.usuario.id))) return false;
  delete s.usuario; delete s.appInstalada; delete s.huellaCuenta; delete s.puertaCelular;
  s.accesoSuspendido = true;
  s.cookie.maxAge = OCHO_HORAS_MS;
  return true;
}

async function sesionInstalada(req, res, next) {
  const s = req.session;
  if (s && s.usuario && !s.appInstalada && !/\.(?:js|css|png|jpe?g|svg|ico|webp|woff2?|json)$/i.test(req.path)) {
    try { await cortarSiDeBaja(s); } catch (err) { console.error('Baja de estructura (se deja seguir):', err.code || err.message); }
    return next();
  }
  if (!s || !s.appInstalada || !s.usuario || /\.(?:js|css|png|jpe?g|svg|ico|webp|woff2?|json)$/i.test(req.path)) return next();
  try {
    if (await cortarSiDeBaja(s)) return next();
    if ((await huellaDeCuenta(s.usuario.id)) !== s.huellaCuenta) {
      delete s.usuario;
      delete s.appInstalada;
      delete s.huellaCuenta;
      delete s.puertaCelular;
      s.cookie.maxAge = OCHO_HORAS_MS;
      return next();
    }
    const hoy = new Date().toISOString().slice(0, 10);
    if (s.renovadaEl !== hoy) {
      s.renovadaEl = hoy;                      // cambiar la sesión hace que se vuelva a enviar la cookie
      s.cookie.maxAge = TREINTA_DIAS_MS;
    }
  } catch (err) {
    console.error('Sesión de la app instalada (se deja seguir):', err.code || err.message);
  }
  next();
}

module.exports = { sesionInstalada, fijarDuracion, conservarEstaSesion, TREINTA_DIAS_MS, OCHO_HORAS_MS };
