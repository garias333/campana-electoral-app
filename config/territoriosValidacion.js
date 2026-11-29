/**
 * Reglas para escribir en la tabla LOCAL `territorios` (campañas que no están
 * conectadas al catálogo como vista). Ver config/territoriosModo.js.
 *
 * POR QUÉ HACE FALTA, Y POR QUÉ NO LA HACÍA LA BASE
 *
 *   Las cinco llaves foráneas que otras tablas tenían hacia `territorios` se
 *   quitaron (db/schema.sql) porque una FK impide convertir la tabla en vista.
 *   Con ellas se fue la protección del borrado: antes MySQL rechazaba borrar un
 *   territorio con gente asignada; ahora lo borraría, y `estructura`,
 *   `votantes`, `usuarios`, `eventos` y `finanzas_movimientos` quedarían con un
 *   `territorio_id` que no apunta a nada. Y no eran cinco ni seis: una base de
 *   campaña guarda un id de territorio en CATORCE columnas (COLUMNAS_CON_TERRITORIO). La auto-FK `padre_id` es
 *   ON DELETE SET NULL, o sea que tampoco protege a los hijos: los deja
 *   huérfanos. Todo eso se comprueba aquí, antes de escribir.
 *
 * Todas las funciones reciben el «ejecutor» (un pool o una conexión de una
 * transacción) y devuelven `{ error }` en vez de lanzar, para que cada ruta
 * decida el código HTTP.
 */
'use strict';

const TIPOS = ['departamento', 'municipio', 'comuna', 'corregimiento', 'barrio', 'vereda'];

/**
 * Qué tipos de padre admite cada tipo. Es la jerarquía que ya aplica el
 * importador de Excel (routes/territorial.routes.js):
 *   · comuna y corregimiento cuelgan del municipio;
 *   · barrio, de una comuna o directamente del municipio;
 *   · vereda, de un corregimiento o directamente del municipio.
 * En el catálogo nacional las veredas cuelgan casi siempre del municipio.
 */
const PADRES_PERMITIDOS = {
  departamento: [],
  municipio: ['departamento'],
  comuna: ['municipio'],
  corregimiento: ['municipio'],
  barrio: ['comuna', 'municipio'],
  vereda: ['corregimiento', 'municipio']
};

const MAX_NOMBRE = 120;   // territorios.nombre es VARCHAR(120)

/**
 * LAS CATORCE COLUMNAS que guardan un id de la tabla local `territorios`, medidas
 * con information_schema contra una base de campaña (y contra la Base) — no la
 * lista que la aplicación llevaba escrita, que tenía seis. Las ocho que faltaban
 * dejaban borrar un territorio con solicitudes, tareas, puerta a puerta o
 * encuestas colgando, o que alguien tenía como residencia, y lo único que se veía
 * después era un barrio en blanco.
 *
 * `clave` es el nombre con que cada una sale en `referencias` de la respuesta;
 * `etiqueta` es como se dice en el mensaje («12 votantes y 3 solicitudes»).
 *
 *   · Una tabla puede NO existir (módulo apagado, instalación vieja: las
 *     encuestas internas ya no se crean) y una columna puede NO existir
 *     (`usuarios.comuna_residencia_id` y `territorio_residencia_id` no las crea
 *     el repositorio: están en las campañas por una migración externa). Cualquiera
 *     de las dos cuenta 0 — ver contarFilas().
 *   · `estructura_territorios` cuenta solo las filas que NO son la principal
 *     (CONDICION_EXTRA).
 *   · Si mañana aparece una columna nueva con un id de territorio, entra aquí; y
 *     scripts/territorios-a-catalogo.js tiene su propia copia de la lista.
 *
 * NO entra `campana_ambito.ctc_territorio_id`: guarda un id del CATÁLOGO
 * (territoriosdb), no de `territorios`, y solo existe donde `territorios` es una
 * vista, donde no se borra. Tampoco `territorios.padre_id`, que ya cuentan los hijos.
 */
const COLUMNAS_CON_TERRITORIO = [
  { clave: 'usuarios',                 tabla: 'usuarios',                 columna: 'territorio_id',           etiqueta: 'usuarios' },
  { clave: 'estructura',               tabla: 'estructura',               columna: 'territorio_id',           etiqueta: 'personas de la estructura' },
  { clave: 'votantes',                 tabla: 'votantes',                 columna: 'territorio_id',           etiqueta: 'votantes' },
  { clave: 'eventos',                  tabla: 'eventos',                  columna: 'territorio_id',           etiqueta: 'eventos' },
  { clave: 'finanzas_movimientos',     tabla: 'finanzas_movimientos',     columna: 'territorio_id',           etiqueta: 'movimientos de finanzas' },
  { clave: 'estructura_territorios',   tabla: 'estructura_territorios',   columna: 'territorio_id',           etiqueta: 'territorios adicionales de personas de la estructura' },
  { clave: 'encuesta_cuotas',          tabla: 'encuesta_cuotas',          columna: 'territorio_id',           etiqueta: 'cuotas de encuestas' },
  { clave: 'encuesta_respuestas',      tabla: 'encuesta_respuestas',      columna: 'territorio_id',           etiqueta: 'respuestas de encuestas' },
  { clave: 'puerta_listas',            tabla: 'puerta_listas',            columna: 'territorio_id',           etiqueta: 'listas de Puerta a puerta' },
  { clave: 'puerta_visitas',           tabla: 'puerta_visitas',           columna: 'territorio_id',           etiqueta: 'visitas de Puerta a puerta' },
  { clave: 'solicitudes',              tabla: 'solicitudes',              columna: 'territorio_id',           etiqueta: 'solicitudes' },
  { clave: 'tareas',                   tabla: 'tareas',                   columna: 'territorio_id',           etiqueta: 'tareas' },
  { clave: 'usuarios.comuna_residencia_id',     tabla: 'usuarios',        columna: 'comuna_residencia_id',    etiqueta: 'usuarios (como comuna de residencia)' },
  { clave: 'usuarios.territorio_residencia_id', tabla: 'usuarios',        columna: 'territorio_residencia_id', etiqueta: 'usuarios (como territorio de residencia)' }
];

/** Las tablas distintas de la lista anterior (compatibilidad: así se llamaba antes). */
const TABLAS_CON_TERRITORIO = [...new Set(COLUMNAS_CON_TERRITORIO.map(c => c.tabla))];

/**
 * Qué filas de cada columna cuentan. En la lista de territorios solo los que NO
 * son el principal: el principal de cada persona ya se cuenta en `estructura`, y
 * contarlo otra vez diría «3 personas y 3 territorios de personas» de las mismas
 * tres personas. Con el invariante intacto no se pierde nada.
 */
const CONDICION_EXTRA = { estructura_territorios: 'es_principal = 0' };

/**
 * Cuenta las filas de una tabla que cumplen `condicion`. Una tabla o una columna
 * que no existe en esta campaña (módulo apagado, instalación vieja) no puede
 * tener referencias: vale 0 y el borrado sigue, en vez de romperse. Es seguro
 * porque lo que no existe no puede apuntar a ningún territorio. Cualquier OTRO
 * error sí se propaga: un fallo de verdad no se puede leer como «sin uso».
 */
async function contarFilas(ejecutor, tabla, condicion, params) {
  const extra = CONDICION_EXTRA[tabla] ? ` AND ${CONDICION_EXTRA[tabla]}` : '';
  try {
    const [[{ n }]] = await ejecutor.query(`SELECT COUNT(*) AS n FROM ${tabla} WHERE ${condicion}${extra}`, params);
    return Number(n);
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE' || err.code === 'ER_BAD_FIELD_ERROR') return 0;
    throw err;
  }
}

/** Espacios sobrantes fuera. No toca mayúsculas ni tildes: eso lo decide la colación al comparar. */
function limpiarNombre(valor) {
  return String(valor === undefined || valor === null ? '' : valor).replace(/\s+/g, ' ').trim();
}

/** Recorta un texto largo para ponerlo en un mensaje sin volcar 5 KB. */
function abreviar(texto, max = 40) {
  const t = String(texto);
  return t.length > max ? t.slice(0, max) + '…' : t;
}

function validarNombre(valor, etiqueta = 'El nombre') {
  const limpio = limpiarNombre(valor);
  if (!limpio) return { error: `${etiqueta} es obligatorio.` };
  if (limpio.length > MAX_NOMBRE) {
    return { error: `${etiqueta} "${abreviar(limpio)}" tiene ${limpio.length} caracteres; el máximo es ${MAX_NOMBRE}.` };
  }
  return { valor: limpio };
}

function validarTipo(tipo) {
  const t = String(tipo || '').trim().toLowerCase();
  if (!TIPOS.includes(t)) {
    return { error: `Tipo "${abreviar(tipo || '')}" no válido. Use: ${TIPOS.join(', ')}.` };
  }
  return { valor: t };
}

async function cargarTerritorio(ejecutor, id) {
  const [[fila]] = await ejecutor.query(`SELECT id, tipo, nombre, padre_id FROM territorios WHERE id = ?`, [id]);
  return fila || null;
}

/** El municipio del que cuelga un territorio (él mismo si lo es), o null. */
async function municipioDe(ejecutor, id) {
  let actual = id;
  for (let i = 0; i < 8 && actual; i++) {
    const fila = await cargarTerritorio(ejecutor, actual);
    if (!fila) return null;
    if (fila.tipo === 'municipio') return fila.id;
    actual = fila.padre_id;
  }
  return null;
}

/**
 * ¿Puede `padreId` ser el padre de un territorio de este `tipo`?
 *
 *   · existe, y su tipo está en PADRES_PERMITIDOS[tipo];
 *   · no es el propio territorio ni uno de sus descendientes (`territorioId`,
 *     al editar): sin ciclos;
 *   · si se pasa `municipioEsperado`, cuelga de ese municipio: un barrio no se
 *     muda a una comuna de otra ciudad.
 *
 * Devuelve `{ padreId }` (null solo para departamento) o `{ error }`.
 */
async function validarPadre(ejecutor, tipo, padreId, { territorioId = null, municipioEsperado = null } = {}) {
  const permitidos = PADRES_PERMITIDOS[tipo] || [];
  const hayPadre = padreId !== undefined && padreId !== null && padreId !== '';
  if (!permitidos.length) {
    return hayPadre ? { error: `Un territorio de tipo ${tipo} no tiene padre.` } : { padreId: null };
  }
  if (!hayPadre) {
    return { error: `Un ${tipo} necesita un padre (${permitidos.join(' o ')}).` };
  }
  const id = Number(padreId);
  if (!Number.isInteger(id) || id < 1) return { error: 'El padre indicado no es válido.' };

  const padre = await cargarTerritorio(ejecutor, id);
  if (!padre) return { error: `El padre indicado (id ${id}) no existe.` };
  if (!permitidos.includes(padre.tipo)) {
    return { error: `Un ${tipo} no puede colgar de un ${padre.tipo}; debe colgar de ${permitidos.join(' o ')}.` };
  }

  if (territorioId !== null) {
    if (Number(territorioId) === id) return { error: 'Un territorio no puede ser su propio padre.' };
    // Subir desde el padre: si se encuentra el territorio, sería un ciclo.
    let actual = padre.padre_id;
    for (let i = 0; i < 8 && actual; i++) {
      if (Number(actual) === Number(territorioId)) return { error: 'Ese cambio crearía un ciclo en la jerarquía.' };
      const fila = await cargarTerritorio(ejecutor, actual);
      actual = fila ? fila.padre_id : null;
    }
  }

  if (municipioEsperado !== null && municipioEsperado !== undefined) {
    const muni = await municipioDe(ejecutor, id);
    if (muni !== Number(municipioEsperado)) {
      return { error: 'El padre indicado pertenece a otro municipio.' };
    }
  }
  return { padreId: id };
}

/**
 * ¿Ya hay un territorio igual? Mismo tipo, mismo padre y mismo nombre sin
 * distinguir mayúsculas ni tildes (la misma comparación que usa el importador).
 * `excluirId` evita contarse a sí mismo al editar. Devuelve el id o null.
 */
async function buscarDuplicado(ejecutor, tipo, nombre, padreId, excluirId = null) {
  const params = [tipo, nombre, padreId === undefined ? null : padreId];
  let sql = `SELECT id FROM territorios
              WHERE tipo = ?
                AND LOWER(nombre) COLLATE utf8mb4_unicode_ci = LOWER(?) COLLATE utf8mb4_unicode_ci
                AND (padre_id <=> ?)`;
  if (excluirId !== null && excluirId !== undefined) { sql += ` AND id <> ?`; params.push(excluirId); }
  const [filas] = await ejecutor.query(sql + ' LIMIT 1', params);
  return filas.length ? filas[0].id : null;
}

/**
 * Qué cuelga de estos territorios: hijos directos y filas que los usan en
 * cualquiera de las COLUMNAS_CON_TERRITORIO. `ids` es un arreglo no vacío.
 * `porTabla` lleva una entrada por columna (la `clave` de la lista).
 */
async function referenciasDe(ejecutor, ids) {
  const marcas = ids.map(() => '?').join(',');
  const porTabla = {};
  let total = 0;
  for (const c of COLUMNAS_CON_TERRITORIO) {
    const n = await contarFilas(ejecutor, c.tabla, `${c.columna} IN (${marcas})`, ids);
    porTabla[c.clave] = n;
    total += n;
  }
  const [[{ h }]] = await ejecutor.query(
    `SELECT COUNT(*) AS h FROM territorios WHERE padre_id IN (${marcas})`, ids);
  return { porTabla, total, hijos: Number(h) };
}

/**
 * Lo mismo que `referenciasDe`, pero POR TERRITORIO y para muchos a la vez (orden 170, la lista de «Sobran» de importar reorganizando).
 * Una consulta por columna (`GROUP BY`), no una por territorio y columna: con 300 sobrantes son 14 consultas y no 4.200.
 *
 * Devuelve un Map `id → { total, modulos: [{ clave, etiqueta, cantidad }], hijos }`. Un territorio sin nada que lo use sale con ceros: está
 * en el Map. Lo que NO se puede contar (la base falló) lanza: quien llama decide si deja la casilla apagada, que es lo seguro.
 */
async function usoPorTerritorio(ejecutor, ids) {
  const limpios = [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const uso = new Map(limpios.map((id) => [id, { total: 0, modulos: [], hijos: 0 }]));
  if (!limpios.length) return uso;
  for (const c of COLUMNAS_CON_TERRITORIO) {
    const extra = CONDICION_EXTRA[c.tabla] ? ` AND ${CONDICION_EXTRA[c.tabla]}` : '';
    let filas;
    try {
      [filas] = await ejecutor.query(
        `SELECT ${c.columna} AS tid, COUNT(*) AS n FROM ${c.tabla} WHERE ${c.columna} IN (?)${extra} GROUP BY ${c.columna}`, [limpios]);
    } catch (err) {
      if (err.code === 'ER_NO_SUCH_TABLE' || err.code === 'ER_BAD_FIELD_ERROR') continue;   // sin la tabla o la columna no hay quién lo use
      throw err;
    }
    for (const f of filas) {
      const u = uso.get(Number(f.tid));
      if (!u) continue;
      const n = Number(f.n);
      u.total += n;
      u.modulos.push({ clave: c.clave, etiqueta: c.etiqueta, cantidad: n });
    }
  }
  const [hijos] = await ejecutor.query('SELECT padre_id AS tid, COUNT(*) AS n FROM territorios WHERE padre_id IN (?) GROUP BY padre_id', [limpios]);
  for (const f of hijos) { const u = uso.get(Number(f.tid)); if (u) u.hijos = Number(f.n); }
  return uso;
}

/** Lo mismo para TODOS los territorios: cuántas filas de cada columna usan alguno. */
async function referenciasGlobales(ejecutor) {
  const porTabla = {};
  let total = 0;
  for (const c of COLUMNAS_CON_TERRITORIO) {
    const n = await contarFilas(ejecutor, c.tabla, `${c.columna} IS NOT NULL`, []);
    porTabla[c.clave] = n;
    total += n;
  }
  return { porTabla, total, hijos: 0 };
}

const ETIQUETAS_TABLA = Object.fromEntries(COLUMNAS_CON_TERRITORIO.map(c => [c.clave, c.etiqueta]));

/** «12 votantes y 3 eventos», solo con lo que no es cero. */
function describirReferencias(refs) {
  const partes = Object.entries(refs.porTabla)
    .filter(([, n]) => n > 0)
    .map(([tabla, n]) => `${n} ${ETIQUETAS_TABLA[tabla] || tabla}`);
  if (partes.length <= 1) return partes.join('');
  return partes.slice(0, -1).join(', ') + ' y ' + partes[partes.length - 1];
}

module.exports = {
  TIPOS, PADRES_PERMITIDOS, MAX_NOMBRE, COLUMNAS_CON_TERRITORIO, TABLAS_CON_TERRITORIO,
  limpiarNombre, abreviar, validarNombre, validarTipo,
  cargarTerritorio, municipioDe, validarPadre, buscarDuplicado,
  referenciasDe, usoPorTerritorio, referenciasGlobales, describirReferencias
};
