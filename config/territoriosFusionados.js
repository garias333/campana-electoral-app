/**
 * LOS TERRITORIOS FUSIONADOS (orden 163).
 *
 * Cuando Territorios aprueba «este barrio es un duplicado de aquel», el duplicado no
 * se borra: queda en la vista `territorios` con la columna `fusionado_en` llena (la
 * SEXTA columna; NULL en los normales) y SE SIGUE RESOLVIENDO por su id con el nombre,
 * el tipo y el padre del que se queda. Eso es a propósito: un votante, una tarea o una
 * solicitud que todavía apunte al id viejo tiene que seguir viendo un barrio de verdad
 * mientras el reapuntado (lib/reapuntarFusiones.js) lo pasa al nuevo.
 *
 * LO QUE ESO OBLIGA. Un `JOIN territorios t ON t.id = v.territorio_id` (resolver un id)
 * NO se filtra: tiene que seguir resolviendo. Pero toda LISTA o DESPLEGABLE de
 * territorios SÍ: si no, el duplicado saldría repetido, con el mismo nombre del que se
 * queda, y alguien lo elegiría. Cada lista pide aquí su condición.
 *
 * NO FALLA SI LA COLUMNA NO EXISTE. Hay dos casos legítimos sin ella: una VISTA VIEJA
 * (campaña a la que todavía no le aplicaron la vista nueva de Territorios) y el MODO
 * PROPIO (`territorios` es una tabla local, que no tiene fusiones). En los dos, la
 * condición es `1 = 1` y la consulta sigue como siempre. Y ante un error al preguntarlo,
 * lo mismo: es preferible una lista con un duplicado de más que una pantalla rota.
 *
 * CACHÉ DE 60 s (10 s si falló): la respuesta cambia solo cuando alguien reemplaza la
 * vista, y preguntarlo en cada lista sería gratuito.
 */
'use strict';

const TTL_MS = 60 * 1000;
const TTL_FALLO_MS = 10 * 1000;

let hay = false;
let vence = 0;
let enCurso = null;

async function consultar() {
  const pool = require('./db');
  const [[f]] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'territorios' AND COLUMN_NAME = 'fusionado_en'`);
  return Number(f.n) > 0;
}

/** ¿`territorios` (tabla o vista) tiene la columna `fusionado_en`? */
async function hayColumnaFusionado() {
  if (Date.now() < vence) return hay;
  if (enCurso) return enCurso;
  enCurso = (async () => {
    try {
      hay = await consultar();
      vence = Date.now() + TTL_MS;
    } catch (err) {
      hay = false;
      vence = Date.now() + TTL_FALLO_MS;
      console.error('[territorios] No se pudo mirar si la vista trae `fusionado_en`; no se filtra:', err.code || err.message);
    } finally {
      enCurso = null;
    }
    return hay;
  })();
  return enCurso;
}

/** « AND t.fusionado_en IS NULL», o '' si la columna no existe. Para añadir a un WHERE que ya tiene condiciones. */
async function sinFusionados(alias) {
  return (await hayColumnaFusionado()) ? ` AND ${alias}.fusionado_en IS NULL` : '';
}

/** «t.fusionado_en IS NULL», o «1 = 1». Para una consulta que no tiene WHERE: `WHERE ${await condSinFusionados('t')}`. */
async function condSinFusionados(alias) {
  return (await hayColumnaFusionado()) ? `${alias}.fusionado_en IS NULL` : '1 = 1';
}

/** Para las pruebas, que cambian la vista por debajo. */
function olvidarCache() { vence = 0; }

module.exports = { hayColumnaFusionado, sinFusionados, condSinFusionados, olvidarCache };
