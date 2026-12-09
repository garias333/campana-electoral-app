/**
 * QUIÉN «CORRESPONDE» A UN BARRIO O VEREDA, PARA ASIGNARLE UNA TAREA (Orden 58, parche 340).
 *
 * Una tarea con barrio se le ofrece primero a quien es de ese barrio (Orden 182: y debajo, a todos los demás). Esta es la ÚNICA definición, y la usan las dos puntas:
 * la lista que se le ofrece a quien crea (`GET /api/tareas/responsables?territorio_id=`) y el rechazo del servidor (crear y reasignar).
 *
 * UN LÍDER (O SUBLÍDER) CORRESPONDE A UNA ZONA SI CUMPLE AL MENOS UNA DE DOS COSAS:
 *   1. TERRITORIO DE SU FICHA. La zona, algo que cuelga de ella, O UN TERRITORIO QUE LA CONTIENE (la comuna o el municipio del barrio) es uno de los
 *      territorios que tiene asignados en la estructura (`estructura.territorio_id` y `estructura_territorios`). Sirve para quien acaba de
 *      entrar y aún no registró a nadie. (Orden 182: antes un territorio MÁS AMPLIO no contaba; ahora sí, y el líder sale en «Líderes de este barrio».)
 *   2. GENTE. Tiene al menos UNA persona suya en la zona (la misma regla de alcance de Votantes: lo que registró él o su equipo).
 *      Es el criterio de Puerta a puerta (Orden 54) sin sus reglas de visita: aquí no importa si autorizó, si tiene dirección o si
 *      pidió que no la visiten — solo si hay gente de ese líder ahí.
 *
 * ORDEN 182 — NUNCA SE ESCONDE UN LÍDER. Esta regla ya NO excluye: ordena. Con un barrio elegido el selector muestra primero «Líderes de este barrio»
 * (los que cumplen 1 o 2) y debajo «Otros líderes» (todos los demás líderes y sublíderes activos de su alcance). El servidor acepta a cualquiera de los dos
 * grupos (`exigirQueCorresponda` ya no rechaza): lo que se ofrece y lo que se acepta es lo mismo.
 *
 * El administrador, el coordinador y el asistente administrativo NO se filtran: su «gente» es la de todo su equipo, así que decir que «son de»
 * un barrio no distingue nada. Con un barrio elegido no se les ofrece una tarea, y el servidor no los rechaza (un administrador o un
 * coordinador todavía puede quedarse con una tarea que él mismo crea; lo que la regla impide es mandarla a un líder que no es de ahí).
 *
 * «Zona» es cualquiera de las que acepta la tarea (barrio, vereda, comuna, corregimiento y, en la meta de registros, el municipio):
 * «la zona y todo lo que cuelga de ella» sale de lib/zonas.js, la misma función que usan las metas.
 *
 * Solo conteos: ni nombres ni datos de las personas de la zona.
 */
'use strict';

const pool = require('../config/db');
const Z = require('./zonas');
const { condicionAlcanceVotantes, parametrosAlcanceVotantes } = require('./alcanceVotantes');

const ROLES_CON_TERRITORIO = ['lider', 'sublider'];
const err = (estado, mensaje) => { const e = new Error(mensaje); e.estado = estado; e.mensaje = mensaje; return e; };

const alcanceDe = (u) => ({ usuarioId: Number(u.id), cargo: u.rol, cargoMadre: null });

/** De estos usuarios, los que tienen en su ficha la zona o algo que cuelga de ella. Set de ids. */
async function conTerritorioEnFicha(usuarioIds, ids) {
  if (!usuarioIds.length || !ids.length) return new Set();
  const consulta = (conPuente) =>
    `SELECT DISTINCT e.usuario_id FROM estructura e
      WHERE e.activo = 1 AND e.usuario_id IN (?)
        AND (e.territorio_id IN (?)${conPuente ? ' OR EXISTS (SELECT 1 FROM estructura_territorios et WHERE et.estructura_id = e.id AND et.territorio_id IN (?))' : ''})`;
  let filas;
  try { [filas] = await pool.query(consulta(true), [usuarioIds, ids, ids]); }
  catch (e) {
    if (e.code !== 'ER_NO_SUCH_TABLE') throw e;            // el código llegó antes que init-db: solo el territorio principal
    [filas] = await pool.query(consulta(false), [usuarioIds, ids]);
  }
  return new Set(filas.map((f) => Number(f.usuario_id)));
}

/** Los territorios que CONTIENEN a la zona (su comuna, su municipio…), sin la zona misma. [] si no se ve. */
async function ancestrosDeZona(territorioId) {
  const id = Number(territorioId);
  if (!Number.isInteger(id) || id < 1) return [];
  try {
    const [filas] = await pool.query(
      `WITH RECURSIVE arriba AS (
         SELECT t.id, t.padre_id, 0 AS nivel FROM territorios t WHERE t.id = ?
         UNION
         SELECT p.id, p.padre_id, a.nivel + 1 FROM territorios p JOIN arriba a ON p.id = a.padre_id WHERE a.nivel < 6
       ) SELECT id FROM arriba WHERE id <> ?`, [id, id]);
    return filas.map((f) => f.id);
  } catch (e) { console.error('[tareasZona] No se pudieron resolver los territorios que contienen a la zona:', e.code || e.message); return []; }
}

/** Cuántas personas tiene ese usuario en la zona (campaña madre, dentro de su alcance). */
async function personasEnZona(u, ids) {
  const a = alcanceDe(u);
  const [[f]] = await pool.query(
    `SELECT COUNT(*) AS n FROM votantes v WHERE ${condicionAlcanceVotantes(a, 'v')} AND v.rama_aspirante_id IS NULL AND v.territorio_id IN (?)`,
    [...parametrosAlcanceVotantes(a), ids]);
  return Number(f.n);
}

/**
 * De una lista de personas asignables ({ id, nombre, rol }), las que corresponden a la zona, con cuántas personas tienen ahí.
 * Devuelve [{ id, nombre, rol, personas, por_ficha }] ordenada por nombre. Zona sin catálogo (o que no se ve): lista vacía.
 */
async function repartirPorZona(filas, territorioId) {
  const ids = await Z.zonaYDescendientes(territorioId);
  const posibles = filas.filter((u) => ROLES_CON_TERRITORIO.includes(u.rol));
  if (!ids.length) return { delBarrio: [], otros: posibles.map((u) => ({ id: u.id, nombre: u.nombre, rol: u.rol })) };
  const arriba = await ancestrosDeZona(territorioId);
  const enFicha = await conTerritorioEnFicha(posibles.map((u) => u.id), [...ids, ...arriba]);
  const delBarrio = [], otros = [];
  let siguiente = 0;
  const trabajador = async () => {
    while (siguiente < posibles.length) {
      const u = posibles[siguiente++];
      const personas = await personasEnZona(u, ids);
      const porFicha = enFicha.has(Number(u.id));
      if (personas > 0 || porFicha) delBarrio.push({ id: u.id, nombre: u.nombre, rol: u.rol, personas, por_ficha: porFicha });
      else otros.push({ id: u.id, nombre: u.nombre, rol: u.rol });
    }
  };
  await Promise.all([trabajador(), trabajador(), trabajador(), trabajador()]);
  const porNombre = (a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es');
  return { delBarrio: delBarrio.sort(porNombre), otros: otros.sort(porNombre) };
}

/** Compatibilidad: solo «Líderes de este barrio». */
async function responsablesDeZona(filas, territorioId) { return (await repartirPorZona(filas, territorioId)).delBarrio; }

/**
 * Orden 182: YA NO RECHAZA. Antes (Orden 58) devolvía 422 si el líder no tenía gente ni territorio en el barrio; ahora el selector ofrece a todos
 * (el grupo «Otros líderes») y el servidor acepta a cualquiera que esté dentro del alcance de quien asigna (eso lo comprueba `asignadoValido`).
 * La función se conserva, sin efecto, para no romper a quien la importe.
 */
async function exigirQueCorresponda() { /* sin rechazo: ver arriba */ }

module.exports = { responsablesDeZona, repartirPorZona, ancestrosDeZona, exigirQueCorresponda, ROLES_CON_TERRITORIO };
