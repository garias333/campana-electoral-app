/**
 * REAPUNTAR LOS REGISTROS DE LOS TERRITORIOS FUSIONADOS (orden 163).
 *
 * Cuando Territorios aprueba «este barrio es un duplicado de aquel» (una campaña del
 * municipio lo pidió con «Eliminar duplicado»), el viejo se marca fusionado y deja de
 * salir en las listas, pero las filas de CADA campaña que aún lo apuntan (votantes,
 * tareas, solicitudes, la gente de la estructura…) siguen con su id. Esto las pasa al
 * que se queda.
 *
 * QUIÉN LO CORRE. TODAS las campañas en modo Catálogo con llave, hayan pedido la
 * eliminación o no: la pudo pedir otra campaña del mismo municipio.
 *   · al arrancar (a los 45 s, para no competir con el arranque) y cada 6 horas;
 *   · y al abrir la ficha «Barrios y veredas» (POST /territorios/catalogo/reapuntar,
 *     con un mínimo de 30 s entre corridas).
 *
 * CÓMO. Le pregunta a Territorios `GET /fusiones?desde=<cursor>&limite=1000` —todas las
 * del municipio de la llave, en orden cronológico; `desde` es INCLUSIVO— y por cada par
 * `id_viejo → id_nuevo` actualiza las 14 columnas de COLUMNAS_CON_TERRITORIO en UNA
 * transacción, y anota el par en `territorios_fusiones_aplicadas`. Esa tabla es a la vez
 * el registro y el cursor (el mayor `aprobada_en_ms`), y su clave única hace que volver
 * a correr no repita nada: el último par vuelve en cada respuesta y se salta.
 *
 * LAS CADENAS (A→B y luego B→C) vienen en ese orden y se aplican en ese orden: el
 * segundo par arrastra también lo que el primero acababa de mover.
 *
 * SI TERRITORIOS NO RESPONDE, NO PASA NADA. Se anota una línea y se reintenta en el
 * siguiente ciclo; el cursor solo avanza con lo que de verdad se aplicó.
 *
 * UNA SOLA CORRIDA A LA VEZ, aunque haya dos disparadores a la vez (el reloj y alguien
 * que abre la ficha) o dos procesos: `GET_LOCK` en la base.
 *
 * LAS ELIMINACIONES (orden 165). Territorios también aprueba «este territorio no corresponde / no existe / otro» (DELETE sin
 * duplicado_de). Ahí NO hay a dónde pasar los registros: el territorio queda ELIMINADO (en la vista, `fusionado_en` = su propio id)
 * y desaparece de las listas, pero sigue resolviéndose por su id. Si alguna fila de ESTA campaña todavía lo apunta, este módulo
 * NO la mueve ni la borra —no sabe a dónde—: la deja en el log (ids y conteos) y la cuenta para el aviso amarillo de la ficha
 * («N registros usan territorios eliminados»). El mismo ciclo (arranque, 6 horas, abrir la ficha) le pregunta a Territorios
 * `GET /eliminaciones`; además los eliminados se leen de la propia vista (`fusionado_en = id`), así que el aviso sale aunque
 * Territorios no conteste. Un `fusionado_en` que apunta a SÍ MISMO es una eliminación, NO una fusión: no se reapunta nada.
 *
 * EL LOG NO LLEVA DATOS PERSONALES: ids de territorio, su tipo y cuántas filas se movieron.
 * Ni nombres de personas ni el cuerpo de lo que contestó Territorios.
 */
'use strict';

const pool = require('../config/db');
const territoriosApi = require('../config/territoriosApi');
const { territoriosEsVista } = require('../config/territoriosModo');
const { COLUMNAS_CON_TERRITORIO } = require('../config/territoriosValidacion');
const { hayColumnaFusionado } = require('../config/territoriosFusionados');

const LIMITE = 1000;                         // el máximo que acepta GET /fusiones
const MAX_PAGINAS = 20;                      // tope de vueltas por corrida: 20.000 pares
const CADA_MS = 6 * 60 * 60 * 1000;
const ESPERA_ARRANQUE_MS = 45 * 1000;
const MINIMO_ENTRE_CORRIDAS_MS = 30 * 1000;  // al abrir la ficha
const NOMBRE_LOCK = 'electoral_reapuntar_fusiones';

let ultima = { fin: 0, resultado: null };
let enCurso = null;

const ahoraMs = () => Date.now();
const msDe = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };
const ausente = (err) => err && (err.code === 'ER_NO_SUCH_TABLE' || err.code === 'ER_BAD_FIELD_ERROR');
const entero = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

/** Pasa a `nuevo` lo que apuntaba a `viejo` en `estructura_territorios`, respetando su clave única y su fila principal. */
async function moverEstructuraTerritorios(cx, viejo, nuevo) {
  /* Una persona puede tener los dos territorios: el UPDATE directo chocaría con uq_estructura_territorio. Se hace en tres pasos. */
  await cx.query(
    `UPDATE estructura_territorios n
       JOIN estructura_territorios o ON o.estructura_id = n.estructura_id AND o.territorio_id = ? AND o.es_principal = 1
        SET n.es_principal = 1
      WHERE n.territorio_id = ?`, [viejo, nuevo]);                    // si el viejo era el principal, el que ya tenía pasa a serlo
  const [borrados] = await cx.query(
    `DELETE o FROM estructura_territorios o
       JOIN estructura_territorios n ON n.estructura_id = o.estructura_id AND n.territorio_id = ?
      WHERE o.territorio_id = ?`, [nuevo, viejo]);                    // los que ya tenían el nuevo: sobra el viejo
  const [movidos] = await cx.query('UPDATE estructura_territorios SET territorio_id = ? WHERE territorio_id = ?', [nuevo, viejo]);
  return borrados.affectedRows + movidos.affectedRows;
}

/**
 * Aplica UN par en una transacción. Devuelve `{ nuevo, filas, detalle }`; `nuevo` es false si ya estaba aplicado.
 * Una tabla o columna que no existe en esta campaña (encuestas apagadas, `*_residencia_id`) cuenta 0.
 */
async function aplicarPar(par) {
  const viejo = entero(par.id_viejo);
  const nuevo = entero(par.id_nuevo);
  const aprobadaMs = msDe(par.aprobada_en);
  if (!viejo || !nuevo || viejo === nuevo || aprobadaMs === null) return { nuevo: false, invalido: true };

  const cx = await pool.getConnection();
  try {
    await cx.beginTransaction();
    const [[ya]] = await cx.query(
      'SELECT id FROM territorios_fusiones_aplicadas WHERE id_viejo = ? AND id_nuevo = ? AND aprobada_en_ms = ?', [viejo, nuevo, aprobadaMs]);
    if (ya) { await cx.rollback(); return { nuevo: false }; }

    let filas = 0;
    const detalle = {};
    for (const c of COLUMNAS_CON_TERRITORIO) {
      let n = 0;
      try {
        if (c.tabla === 'estructura_territorios') n = await moverEstructuraTerritorios(cx, viejo, nuevo);
        else n = (await cx.query(`UPDATE ${c.tabla} SET ${c.columna} = ? WHERE ${c.columna} = ?`, [nuevo, viejo]))[0].affectedRows;   // nombres de nuestra lista constante, no de fuera
      } catch (err) {
        if (!ausente(err)) throw err;
      }
      if (n > 0) { detalle[c.clave] = n; filas += n; }
    }
    try {
      await cx.query(
        `INSERT INTO territorios_fusiones_aplicadas (id_viejo, id_nuevo, aprobada_en_ms, aprobada_en, tipo, nombre_viejo, nombre_nuevo, filas_movidas, detalle)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [viejo, nuevo, aprobadaMs, String(par.aprobada_en).slice(0, 40), par.tipo ? String(par.tipo).slice(0, 20) : null,
          par.nombre_viejo ? String(par.nombre_viejo).slice(0, 200) : null, par.nombre_nuevo ? String(par.nombre_nuevo).slice(0, 200) : null,
          filas, JSON.stringify(detalle)]);
    } catch (errRegistro) {
      /* SOLO el INSERT del registro: otro proceso aplicó este mismo par entre la lectura y aquí. Un ER_DUP_ENTRY de cualquier OTRA
         sentencia (un UPDATE) es un fallo de verdad y NO puede pasar por «ya estaba»: el par se reintentaría callado en cada ciclo. */
      if (errRegistro && errRegistro.code === 'ER_DUP_ENTRY') { await cx.rollback(); return { nuevo: false }; }
      throw errRegistro;
    }
    await cx.commit();
    return { nuevo: true, viejo, nuevoId: nuevo, tipo: par.tipo || null, filas, detalle };
  } catch (err) {
    try { await cx.rollback(); } catch (_) { /* la conexión ya no sirve */ }
    throw err;
  } finally {
    cx.release();
  }
}

/** Una corrida completa, con el cerrojo ya puesto. */
async function correr() {
  const [[c]] = await pool.query('SELECT MAX(aprobada_en_ms) AS m FROM territorios_fusiones_aplicadas');
  let desdeMs = c && c.m !== null && c.m !== undefined ? Number(c.m) : 0;
  const total = { estado: 'ok', revisadas: 0, aplicadas: 0, filas: 0, pares: [] };

  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const r = await territoriosApi.llamar('/fusiones', undefined, {
      metodo: 'GET', consulta: { desde: new Date(desdeMs).toISOString(), limite: LIMITE }
    });
    if (r.status !== 200 || !r.cuerpo || !Array.isArray(r.cuerpo.fusiones)) {
      console.warn(`[fusiones] Territorios contestó ${r.status}${r.cuerpo && r.cuerpo.error ? ' (' + r.cuerpo.error + ')' : ''}; se reintenta en el próximo ciclo.`);
      total.estado = 'sin_respuesta';
      return total;
    }
    const lista = r.cuerpo.fusiones;
    total.revisadas += lista.length;
    let nuevosEnLaPagina = 0;
    for (const par of lista) {
      const a = await aplicarPar(par);
      if (a.invalido) { console.warn('[fusiones] un par con ids o fecha no válidos se saltó.'); continue; }
      if (!a.nuevo) continue;
      nuevosEnLaPagina++;
      total.aplicadas++;
      total.filas += a.filas;
      total.pares.push({ viejo: a.viejo, nuevo: a.nuevoId, tipo: a.tipo, filas: a.filas, detalle: a.detalle });
      const donde = Object.entries(a.detalle).map(([k, n]) => `${k} ${n}`).join(', ');
      console.log(`[fusiones] ${a.viejo} → ${a.nuevoId}${a.tipo ? ' (' + a.tipo + ')' : ''}: ${a.filas} fila(s) pasadas${donde ? ' [' + donde + ']' : ''}.`);
    }
    if (lista.length < LIMITE) break;                       // no hay más páginas
    const ultimoMs = msDe(lista[lista.length - 1].aprobada_en);
    if (ultimoMs === null || (ultimoMs <= desdeMs && nuevosEnLaPagina === 0)) break;   // sin avance: no se queda dando vueltas
    desdeMs = ultimoMs;
  }
  return total;
}

/* ------------------------------------------------------------------------------------------------------------------------------
   ELIMINACIONES (orden 165)
   ------------------------------------------------------------------------------------------------------------------------------ */

const eliminacionesConocidas = new Map();   // id → { aprobada_en_ms, tipo, nombre, motivo_eliminar }, lo que contestó Territorios
let cursorEliminacionesMs = 0;
let ultimoLogEliminados = { firma: '', ms: 0 };

/** `GET /eliminaciones` desde el último cursor (inclusivo), por páginas de 1000. Nunca lanza por un fallo de Territorios. */
async function leerEliminaciones() {
  let revisadas = 0;
  let desdeMs = cursorEliminacionesMs;
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    let r;
    try {
      r = await territoriosApi.llamar('/eliminaciones', undefined, { metodo: 'GET', consulta: { desde: new Date(desdeMs).toISOString(), limite: LIMITE } });
    } catch (err) {
      if (err && (err.sinRespuesta || err.sinConectar)) { console.warn('[eliminaciones] Territorios no respondió; se reintenta en el próximo ciclo.'); return { estado: 'sin_respuesta', revisadas }; }
      throw err;
    }
    if (r.status !== 200 || !r.cuerpo || !Array.isArray(r.cuerpo.eliminaciones)) {
      console.warn(`[eliminaciones] Territorios contestó ${r.status}${r.cuerpo && r.cuerpo.error ? ' (' + r.cuerpo.error + ')' : ''}; se reintenta en el próximo ciclo.`);
      return { estado: 'sin_respuesta', revisadas };
    }
    const lista = r.cuerpo.eliminaciones;
    revisadas += lista.length;
    let ultimoMs = null;
    for (const e of lista) {
      const id = entero(e && e.id);
      const ms = msDe(e && e.aprobada_en);
      if (!id || ms === null) continue;
      eliminacionesConocidas.set(id, { aprobada_en_ms: ms, tipo: e.tipo || null, nombre: e.nombre || null, motivo_eliminar: e.motivo_eliminar || null });
      if (ultimoMs === null || ms > ultimoMs) ultimoMs = ms;
    }
    if (ultimoMs !== null && ultimoMs > cursorEliminacionesMs) cursorEliminacionesMs = ultimoMs;
    if (lista.length < LIMITE) break;
    if (ultimoMs === null || ultimoMs <= desdeMs) break;
    desdeMs = ultimoMs;
  }
  return { estado: 'ok', revisadas };
}

/** Los ids que la VISTA marca como eliminados: `fusionado_en` igual a su propio id. (Los fusionados apuntan a OTRO id y no cuentan.) */
async function idsEliminadosEnLaVista() {
  try {
    if (!(await hayColumnaFusionado())) return [];
    const [filas] = await pool.query('SELECT id FROM territorios WHERE fusionado_en = id');
    return filas.map((f) => Number(f.id));
  } catch (err) {
    if (!ausente(err)) console.error('[eliminaciones] No se pudo leer la vista:', err.code || err.message);
    return [];
  }
}

/** Cuántas filas de esta campaña usan cada uno de estos ids, por columna: una consulta por columna, no una por territorio. */
async function contarUsoPorId(ids) {
  const porId = new Map();
  if (!ids.length) return porId;
  for (const c of COLUMNAS_CON_TERRITORIO) {
    const extra = c.tabla === 'estructura_territorios' ? ' AND es_principal = 0' : '';   // la principal ya se cuenta en `estructura`
    try {
      const [filas] = await pool.query(`SELECT ${c.columna} AS id, COUNT(*) AS n FROM ${c.tabla} WHERE ${c.columna} IN (?)${extra} GROUP BY ${c.columna}`, [ids]);
      for (const f of filas) {
        const id = Number(f.id);
        if (!porId.has(id)) porId.set(id, {});
        porId.get(id)[c.clave] = Number(f.n);
      }
    } catch (err) {
      if (!ausente(err)) throw err;
    }
  }
  return porId;
}

/**
 * Los territorios ELIMINADOS que todavía usan registros de esta campaña, con el detalle por módulo. Es lo que cuenta el aviso amarillo y
 * lo que muestra su enlace. Lee la vista (siempre) y suma lo que Territorios dijo en el último ciclo.
 * @returns {Promise<{total:number, territorios:Array<{id,nombre,tipo,registros,modulos:Array<{clave,etiqueta,cantidad}>}>}>}
 */
async function eliminadosEnUso() {
  /* LO QUE MANDA ES LA VISTA (orden 168). Si trae la columna `fusionado_en`, los eliminados son SOLO los que ella dice (`fusionado_en` = su id) y se
     recalculan en cada llamada: si en Territorios reactivan uno, la vista lo suelta y el aviso baja al abrir la ficha, sin reiniciar. Lo que dijo
     `/eliminaciones` y se guardó en memoria NO se suma aquí —seguiría contando un territorio ya reactivado hasta el próximo reinicio—; solo se usa
     cuando la vista NO tiene la columna (una vista vieja), que es la única forma de saberlo. */
  const enVista = await idsEliminadosEnLaVista();
  const ids = (await hayColumnaFusionado()) ? enVista : [...new Set([...enVista, ...eliminacionesConocidas.keys()])];
  const uso = await contarUsoPorId(ids);
  const territorios = [];
  let total = 0;
  for (const id of ids) {
    const u = uso.get(id);
    if (!u) continue;
    const modulos = COLUMNAS_CON_TERRITORIO.filter((c) => u[c.clave] > 0).map((c) => ({ clave: c.clave, etiqueta: c.etiqueta, cantidad: u[c.clave] }));
    const registros = modulos.reduce((a, m) => a + m.cantidad, 0);
    if (!registros) continue;
    let nombre = null, tipo = null;
    try {
      const [[t]] = await pool.query('SELECT nombre, tipo FROM territorios WHERE id = ?', [id]);   // un eliminado se sigue resolviendo con lo suyo
      if (t) { nombre = t.nombre; tipo = t.tipo; }
    } catch (_) { /* se usa lo que dijo Territorios */ }
    const sabido = eliminacionesConocidas.get(id) || {};
    territorios.push({ id, nombre: nombre || sabido.nombre || null, tipo: tipo || sabido.tipo || null, motivo_eliminar: sabido.motivo_eliminar || null, registros, modulos });
    total += registros;
  }
  territorios.sort((a, b) => b.registros - a.registros || a.id - b.id);
  return { total, territorios };
}

/** Parte del ciclo: pregunta por las eliminaciones y deja en el log los eliminados que aún tienen registros. No mueve ni borra nada. */
async function revisarEliminaciones() {
  const lectura = await leerEliminaciones();
  const det = await eliminadosEnUso();
  if (det.total > 0) {
    const firma = det.territorios.map((t) => t.id + ':' + t.registros).join(',');
    if (firma !== ultimoLogEliminados.firma || ahoraMs() - ultimoLogEliminados.ms >= CADA_MS) {
      ultimoLogEliminados = { firma, ms: ahoraMs() };
      for (const t of det.territorios) {
        const donde = t.modulos.map((m) => `${m.clave} ${m.cantidad}`).join(', ');
        console.log(`[eliminaciones] ${t.id}${t.tipo ? ' (' + t.tipo + ')' : ''}: ${t.registros} registro(s) aún lo usan [${donde}]. No se tocan.`);
      }
    }
  } else {
    ultimoLogEliminados = { firma: '', ms: ultimoLogEliminados.ms };
  }
  return { estado: lectura.estado, revisadas: lectura.revisadas, conRegistros: det.territorios.length, registros: det.total };
}

/**
 * Reapunta lo pendiente. Nunca lanza: devuelve `{ estado, ... }`.
 *   estado: 'ok' · 'omitido' (modo propio, sin llave, o ya hay una corrida) · 'sin_respuesta' · 'error'
 */
async function reapuntar() {
  if (enCurso) return enCurso;
  enCurso = (async () => {
    let cx = null;
    try {
      if (!territoriosApi.estaConectado()) return { estado: 'omitido', motivo: 'sin_llave' };
      if (!(await territoriosEsVista())) return { estado: 'omitido', motivo: 'modo_propio' };
      cx = await pool.getConnection();
      const [[l]] = await cx.query('SELECT GET_LOCK(?, 0) AS ok', [NOMBRE_LOCK]);
      if (!Number(l.ok)) return { estado: 'omitido', motivo: 'en_curso' };
      try {
        const resultado = await correr();
        try { resultado.eliminaciones = await revisarEliminaciones(); } catch (err) {
          console.error('[eliminaciones] No se pudo revisar:', err && (err.code || err.message));
          resultado.eliminaciones = { estado: 'error' };
        }
        return resultado;
      } finally {
        try { await cx.query('SELECT RELEASE_LOCK(?)', [NOMBRE_LOCK]); } catch (_) { /* se libera sola al cerrar la conexión */ }
      }
    } catch (err) {
      if (err && err.sinConectar) return { estado: 'omitido', motivo: 'sin_llave' };
      if (err && err.sinRespuesta) {
        console.warn('[fusiones] Territorios no respondió; se reintenta en el próximo ciclo.');
        return { estado: 'sin_respuesta', revisadas: 0, aplicadas: 0, filas: 0, pares: [] };
      }
      if (err && err.code === 'ER_NO_SUCH_TABLE') {
        console.warn('[fusiones] Falta la tabla territorios_fusiones_aplicadas: corra `npm run init-db` (el parche 387 trae la base).');
        return { estado: 'error', motivo: 'sin_tabla' };
      }
      console.error('[fusiones] No se pudo reapuntar:', err && (err.code || err.message));
      return { estado: 'error' };
    } finally {
      if (cx) cx.release();
      ultima = { fin: ahoraMs(), resultado: null };
    }
  })();
  const r = await enCurso;
  ultima.resultado = r;
  enCurso = null;
  return r;
}

/** Para «al abrir la ficha»: si acaba de correr (hace menos de 30 s) no vuelve a preguntarle a Territorios. */
async function reapuntarSiToca(minimoMs = MINIMO_ENTRE_CORRIDAS_MS) {
  if (!enCurso && ultima.resultado && ahoraMs() - ultima.fin < minimoMs) return { ...ultima.resultado, reciente: true };
  return reapuntar();
}

/** El arranque: a los 45 s y cada 6 horas. Los temporizadores no sostienen el proceso vivo (`unref`). */
function iniciar() {
  const correrYa = () => reapuntar().catch((err) => console.error('[fusiones]', err && (err.code || err.message)));
  setTimeout(correrYa, ESPERA_ARRANQUE_MS).unref();
  setInterval(correrYa, CADA_MS).unref();
}

/** Solo para las pruebas: olvida la última corrida. */
function olvidar() { ultima = { fin: 0, resultado: null }; }

/** Solo para las pruebas: olvida lo que Territorios dijo de las eliminaciones. */
function olvidarEliminaciones() { eliminacionesConocidas.clear(); cursorEliminacionesMs = 0; ultimoLogEliminados = { firma: '', ms: 0 }; }

module.exports = { reapuntar, reapuntarSiToca, iniciar, aplicarPar, olvidar, eliminadosEnUso, revisarEliminaciones, olvidarEliminaciones, CADA_MS, LIMITE, NOMBRE_LOCK };
