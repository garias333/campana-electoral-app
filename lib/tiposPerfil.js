'use strict';
/* ORDEN 204 — la lista de «Tipo (opcional)» de ESTA campaña (tabla estructura_tipos). Las reglas están en public/js/tipos-perfil-reglas.js. */
const Reglas = require('../public/js/tipos-perfil-reglas.js');

/* Perfil -> columna de la tabla (el cargo «usuario» es el Sublíder). */
const COLUMNA = { coordinador: 'en_coordinador', coordinador_organizaciones: 'en_coordinador_organizaciones', lider: 'en_lider', usuario: 'en_sublider' };

const aTipo = (f) => ({
  id: f.id, clave: f.clave, nombre: f.nombre, activo: Number(f.activo) === 1, orden: f.orden,
  perfiles: Reglas.PERFILES.filter((p) => Number(f[COLUMNA[p]]) === 1)
});

/** Todos los tipos (también los ocultos). Sin la tabla todavía —campaña que no ha corrido init-db— sale la lista de fábrica. */
async function listar(db) {
  try {
    const [filas] = await db.query('SELECT * FROM estructura_tipos ORDER BY orden, id');
    return filas.map(aTipo);
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') throw err;
    return Reglas.DEFECTO;
  }
}

/**
 * El tipo que llega al crear o editar. Devuelve el mensaje de rechazo, o null si se acepta.
 * El valor que la persona YA TENÍA se acepta siempre (no se le borra lo viejo por editar otra cosa).
 */
async function rechazo(db, cargo, tipo, anterior) {
  if (!tipo || tipo === anterior) return null;
  const tipos = await listar(db);
  if (Reglas.vale(tipos, cargo, tipo)) return null;
  const perfil = Reglas.ETIQUETAS_PERFIL[cargo] || cargo;
  return `El Tipo «${Reglas.nombreDe(tipos, String(tipo)).slice(0, 80)}» no corresponde al perfil «${perfil}». Elija otro o déjelo sin especificar.`;
}

/** Clave nueva a partir del nombre, sin chocar con las que hay. */
function claveNueva(nombre, existentes) {
  const base = Reglas.normalizar(nombre).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'tipo';
  let clave = base;
  for (let n = 2; clave === Reglas.ASPIRANTE || existentes.includes(clave); n++) clave = `${base}_${n}`;
  return clave;
}

/** Crea la tabla, la siembra si está vacía y le pasa los valores que ya hubiera en las personas. Repetible. */
async function preparar(connection) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS estructura_tipos (
      id INT AUTO_INCREMENT PRIMARY KEY,
      clave VARCHAR(60) NOT NULL COMMENT 'Lo que se guarda en usuarios.tipo_cargo; no cambia al renombrar',
      nombre VARCHAR(80) NOT NULL,
      en_coordinador TINYINT(1) NOT NULL DEFAULT 0,
      en_coordinador_organizaciones TINYINT(1) NOT NULL DEFAULT 0,
      en_lider TINYINT(1) NOT NULL DEFAULT 0,
      en_sublider TINYINT(1) NOT NULL DEFAULT 0,
      activo TINYINT(1) NOT NULL DEFAULT 1 COMMENT '0 = oculto: no se ofrece, pero quien lo tiene lo conserva',
      orden INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_estructura_tipos_clave (clave),
      UNIQUE KEY uq_estructura_tipos_nombre (nombre)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);

  const insertar = (t) => connection.query(
    `INSERT IGNORE INTO estructura_tipos (clave, nombre, en_coordinador, en_coordinador_organizaciones, en_lider, en_sublider, orden)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [t.clave, t.nombre, ...Reglas.PERFILES.map((p) => (t.perfiles.includes(p) ? 1 : 0)), t.orden]);

  /* Solo con la tabla vacía: init-db corre con cada parche y no puede resucitar un tipo que la campaña eliminó. */
  const [[{ n }]] = await connection.query('SELECT COUNT(*) AS n FROM estructura_tipos');
  if (!n) for (const t of Reglas.DEFECTO) await insertar(t);

  const [sueltos] = await connection.query(
    `SELECT DISTINCT u.tipo_cargo AS clave FROM usuarios u
      LEFT JOIN estructura_tipos t ON t.clave = u.tipo_cargo
     WHERE u.tipo_cargo IS NOT NULL AND u.tipo_cargo NOT IN ('', ?) AND t.id IS NULL`, [Reglas.ASPIRANTE]);
  for (const [i, s] of sueltos.entries()) {
    const deFabrica = Reglas.buscar(Reglas.DEFECTO, s.clave);
    await insertar(deFabrica || { clave: s.clave, nombre: String(s.clave).replace(/_/g, ' '), perfiles: ['lider', 'usuario'], orden: 1000 + i });
  }
}

module.exports = { listar, rechazo, claveNueva, preparar, COLUMNA };
