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
      /* Orden 187: lo que se ofrece es lo que el servidor acepta (`validarLugar`). Un líder de gremios no sale para un barrio; uno CON barrios solo sale si este es de los suyos;
         «Otros líderes» son los que no tienen ningún barrio asignado ni votantes con barrio: a esos se les puede elegir cualquier barrio de la campaña. */
      const perfil = await perfilDeLider(u.id, u.rol);
      if (perfil.gremial) continue;
      const zonas = await zonasDeTerritorio(perfil);
      if (!zonas.length) { otros.push({ id: u.id, nombre: u.nombre, rol: u.rol }); continue; }
      if (!zonas.some((z) => Number(z.id) === Number(territorioId))) continue;
      const personas = await personasEnZona(u, ids);
      delBarrio.push({ id: u.id, nombre: u.nombre, rol: u.rol, personas, por_ficha: enFicha.has(Number(u.id)) });
    }
  };
  await Promise.all([trabajador(), trabajador(), trabajador(), trabajador()]);
  const porNombre = (a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es');
  return { delBarrio: delBarrio.sort(porNombre), otros: otros.sort(porNombre) };
}

/** Compatibilidad: solo «Líderes de este barrio». */
async function responsablesDeZona(filas, territorioId) { return (await repartirPorZona(filas, territorioId)).delBarrio; }

/* ------------------------------------------------------------------------------------------------------------------------------
   ORDEN 187 — EL LUGAR DE LA TAREA SALE DEL LÍDER (la regla inversa de la anterior: dado el líder, qué barrios o gremios le tocan).

   UN LÍDER ES «DE TERRITORIO» O «DE GREMIOS»:
     · De GREMIOS/ORGANIZACIONES: su ficha de estructura (`estructura`) tiene `tipo_area_influencia = 'organizacion'`. No existe una tabla de gremios: el
       gremio es el TEXTO `estructura.organizacion` (un nombre por ficha; el cargo `coordinador_organizaciones` suma los de sus gremiales). Sus gremios son el de su
       ficha, los de las fichas de sus sublíderes (`supervisor_id`) y los de las personas suyas que registró con «Organización» (`votantes.organizacion`).
     · De TERRITORIO: todo lo demás. Sus BARRIOS son los territorios de su ficha (`estructura.territorio_id` y `estructura_territorios`) con todo lo que cuelga de
       ellos (una comuna trae sus barrios; un municipio, sus barrios y veredas) MÁS aquellos donde ya tiene votantes (y la comuna o el corregimiento que los contiene). Solo cuentan zonas de las que acepta la tarea
       (barrio, vereda, comuna, corregimiento). Sin ninguno («sin_asignados») no se le restringe nada: se elige entre los barrios de la campaña.
   La tarea de un líder de gremios lleva el GREMIO en `zona_texto` y ningún `territorio_id`: una meta de registros no aplica (se mide por zona del catálogo).
   ------------------------------------------------------------------------------------------------------------------------------ */
const TIPOS_ZONA_LIDER = ['barrio', 'vereda', 'comuna', 'corregimiento'];
const LIMITE_ZONAS_LIDER = 2500;
const normalizarNombre = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

async function _lista(sql, valores) { try { const [f] = await pool.query(sql, valores); return f; } catch (e) { if (e.code === 'ER_NO_SUCH_TABLE' || e.code === 'ER_BAD_FIELD_ERROR') return []; throw e; } }

/** { gremial, gremios: [texto], ficha: [ids], conVotantes: [ids] } de un líder o sublíder. */
async function perfilDeLider(usuarioId, rol = 'lider') {
  const id = Number(usuarioId);
  const a = alcanceDe({ id, rol });
  const gremialFilas = await _lista(`SELECT 1 AS x FROM estructura e WHERE e.activo = 1 AND e.usuario_id = ? AND e.tipo_area_influencia = 'organizacion' LIMIT 1`, [id]);
  const gremial = gremialFilas.length > 0;
  let gremios = [];
  if (gremial) {
    const nombres = new Map();
    const juntar = (filas, col) => filas.forEach((f) => { const t = String(f[col] || '').trim(); if (t && !nombres.has(normalizarNombre(t))) nombres.set(normalizarNombre(t), t); });
    juntar(await _lista(`SELECT TRIM(e.organizacion) AS g FROM estructura e WHERE e.activo = 1 AND e.usuario_id = ? AND e.tipo_area_influencia = 'organizacion' AND e.organizacion IS NOT NULL AND TRIM(e.organizacion) <> ''`, [id]), 'g');
    juntar(await _lista(`SELECT TRIM(e.organizacion) AS g FROM estructura e WHERE e.activo = 1 AND e.supervisor_id = ? AND e.tipo_area_influencia = 'organizacion' AND e.organizacion IS NOT NULL AND TRIM(e.organizacion) <> ''`, [id]), 'g');
    juntar(await _lista(`SELECT DISTINCT TRIM(v.organizacion) AS g FROM votantes v WHERE ${condicionAlcanceVotantes(a, 'v')} AND v.rama_aspirante_id IS NULL AND v.tipo_area_influencia = 'organizacion' AND v.organizacion IS NOT NULL AND TRIM(v.organizacion) <> '' LIMIT 500`, [...parametrosAlcanceVotantes(a)]), 'g');
    gremios = [...nombres.values()].sort((x, y) => x.localeCompare(y, 'es'));
    return { gremial, gremios, ficha: [], conVotantes: [] };
  }
  const ficha = new Set();
  (await _lista(`SELECT e.territorio_id AS t FROM estructura e WHERE e.activo = 1 AND e.usuario_id = ? AND e.territorio_id IS NOT NULL
                 UNION SELECT et.territorio_id FROM estructura_territorios et JOIN estructura e ON e.id = et.estructura_id WHERE e.activo = 1 AND e.usuario_id = ?`, [id, id]))
    .forEach((f) => ficha.add(Number(f.t)));
  const conVotantes = (await _lista(`SELECT DISTINCT v.territorio_id AS t FROM votantes v WHERE ${condicionAlcanceVotantes(a, 'v')} AND v.rama_aspirante_id IS NULL AND v.territorio_id IS NOT NULL LIMIT 5000`, [...parametrosAlcanceVotantes(a)]))
    .map((f) => Number(f.t));
  return { gremial, gremios, ficha: [...ficha], conVotantes };
}

/** Las zonas (barrio, vereda, comuna, corregimiento) que le corresponden a un líder de territorio. [] si no tiene ninguna. */
async function zonasDeTerritorio(perfil) {
  const ids = new Set(perfil.conVotantes);
  for (const f of perfil.ficha) (await Z.zonaYDescendientes(f)).forEach((x) => ids.add(Number(x)));
  // La comuna o el corregimiento que CONTIENE a un barrio donde ya tiene gente también le corresponde (una tarea «de la comuna» es suya): así se ofrece lo mismo que antes de la Orden 187.
  if (perfil.conVotantes.length) {
    try {
      const [arriba] = await pool.query(
        `WITH RECURSIVE arriba AS (
           SELECT t.id, t.padre_id, 0 AS nivel FROM territorios t WHERE t.id IN (?)
           UNION
           SELECT p.id, p.padre_id, a.nivel + 1 FROM territorios p JOIN arriba a ON p.id = a.padre_id WHERE a.nivel < 6
         ) SELECT id FROM arriba`, [perfil.conVotantes]);
      arriba.forEach((f) => ids.add(Number(f.id)));
    } catch (e) { console.error('[tareasZona] No se pudieron resolver los territorios que contienen a los de sus votantes:', e.code || e.message); }
  }
  if (!ids.size) return [];
  const { sinFusionados } = require('../config/territoriosFusionados');
  try {
    const [filas] = await pool.query(
      `SELECT t.id, t.nombre, t.tipo, p.nombre AS padre FROM territorios t LEFT JOIN territorios p ON p.id = t.padre_id
        WHERE t.id IN (?) AND t.tipo IN (?)${await sinFusionados('t')} ORDER BY t.nombre, t.id LIMIT ?`, [[...ids], TIPOS_ZONA_LIDER, LIMITE_ZONAS_LIDER]);
    return filas;
  } catch (e) { console.error('[tareasZona] No se pudieron listar las zonas del líder:', e.code || e.message); return []; }
}

/** Lo que el formulario necesita saber del líder: { modo: 'territorio'|'gremios', zonas, gremios, sin_asignados }. */
async function lugarDeLider(usuarioId, rol = 'lider') {
  const perfil = await perfilDeLider(usuarioId, rol);
  if (perfil.gremial) return { modo: 'gremios', zonas: [], gremios: perfil.gremios, sin_asignados: perfil.gremios.length === 0 };
  const zonas = await zonasDeTerritorio(perfil);
  return { modo: 'territorio', zonas, gremios: [], sin_asignados: zonas.length === 0 };
}

const AVISO_SIN_BARRIOS = 'Este líder no tiene barrios asignados en su ficha';

/**
 * EL SERVIDOR VALIDA LO MISMO QUE SE OFRECE. Barrio o gremio que no corresponde al líder → 422 con mensaje claro. El administrador no se bloquea: la tarea se crea y la respuesta
 * lleva una `advertencia`. A los demás (el coordinador) sí se les rechaza. Solo se mira a líderes y sublíderes (a sí mismo, un administrador o un líder asigna sin esta regla).
 * `zona` = { territorio_id, zona_texto }. Devuelve { advertencia, zona_texto } (`zona_texto` con la escritura canónica del gremio) o lanza un error 422.
 */
async function validarLugar({ asignadoId, zona, tipo, creadorRol }) {
  const [[u]] = await pool.query('SELECT r.nombre AS rol FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = ?', [asignadoId]);
  if (!u || !ROLES_CON_TERRITORIO.includes(u.rol)) return { advertencia: null, zona_texto: zona.zona_texto };
  const blando = creadorRol === 'admin';
  const falla = (mensaje) => { if (blando) return { advertencia: mensaje, zona_texto: zona.zona_texto }; throw err(422, mensaje); };
  const perfil = await perfilDeLider(asignadoId, u.rol);
  if (perfil.gremial) {
    if (tipo === 'meta_registros') return falla('Este líder es de gremios: una meta de registros se mide por barrio o vereda y no le aplica. Elige otro tipo de tarea.');
    if (zona.territorio_id) return falla('Este líder es de gremios: la tarea va con uno de sus gremios, no con un barrio o vereda.');
    if (!zona.zona_texto) return { advertencia: null, zona_texto: null };
    const buscado = normalizarNombre(zona.zona_texto);
    const hallado = perfil.gremios.find((g) => normalizarNombre(g) === buscado);
    if (!hallado) return falla('Ese gremio no es de este líder. Elige uno de sus gremios.');
    return { advertencia: null, zona_texto: hallado };
  }
  if (!zona.territorio_id) return { advertencia: null, zona_texto: zona.zona_texto };
  const zonas = await zonasDeTerritorio(perfil);
  if (!zonas.length) return { advertencia: null, zona_texto: zona.zona_texto };      // sin barrios en su ficha ni votantes: se elige entre los de la campaña
  if (!zonas.some((z) => Number(z.id) === Number(zona.territorio_id))) return falla('Ese barrio o vereda no corresponde a este líder: solo se le asignan tareas en los barrios de su ficha o donde ya registró personas.');
  return { advertencia: null, zona_texto: zona.zona_texto };
}

/** Orden 182: YA NO RECHAZA por «gente en el barrio» (ver arriba). Se conserva sin efecto para no romper a quien la importe; el rechazo de la Orden 187 es `validarLugar`. */
async function exigirQueCorresponda() { /* sin rechazo: ver arriba */ }

module.exports = { responsablesDeZona, repartirPorZona, ancestrosDeZona, exigirQueCorresponda, ROLES_CON_TERRITORIO, perfilDeLider, zonasDeTerritorio, lugarDeLider, validarLugar, AVISO_SIN_BARRIOS };
