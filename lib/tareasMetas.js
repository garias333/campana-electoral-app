/**
 * LAS TAREAS QUE SE MIDEN SOLAS (parche 306): la «meta de registros» y la «reunión» enlazada a un evento.
 *
 * META DE REGISTROS — cuántos registros logra el RESPONSABLE entre `desde` y `hasta` (= la fecha límite), en una zona si la hay.
 *   · LA CUENTA ES LA DEL PANEL DEL LÍDER. Se usa `condicionAlcanceVotantes` (lib/alcanceVotantes.js) con el alcance del RESPONSABLE —no el
 *     de quien mira—, la misma condición con la que `lib/panelLider.js` cuenta «mis inscritos». Si esta cifra y la de su panel pudieran
 *     diferir, un líder vería «32 de 40» en una pantalla y «30» en otra (ya mordió una vez; ver el encabezado de lib/avanceLideres.js).
 *   · NO CUENTAN LAS FICHAS POR ENLACE SIN CONFIRMAR (`origen = 'enlace_lider'` y sin `consentimiento_confirmado_en`): son personas que se
 *     anotaron solas y aún no autorizaron. El panel del líder las muestra aparte; para una meta no valen todavía. Decisión del 8 de nov. de 2026.
 *   · LA ZONA incluye sus descendientes (lib/zonas.js): una comuna cuenta los registros de sus barrios.
 *   · LA FECHA es la de creación de la ficha (`created_at`, hora de Colombia): de `desde` a `hasta`, ambos días completos.
 *   · «HECHA» LLEGA SOLA al alcanzar la meta (`cerrarMetasAlcanzadas`), sin evidencia y sin verificación obligatoria: un número no se verifica.
 *
 * REUNIÓN — el avance es `evento_asistentes.asistio = 1` contra `eventos.meta_asistentes`. La tarea la termina quien la tiene (con o sin
 * llegar a la meta) y se verifica como cualquiera: aquí el avance solo se MUESTRA. Quien mira el avance tiene que poder ver el evento
 * (lib/alcanceEventos.js, parche 305); si no, ve la tarea pero no sus cifras.
 */
'use strict';

const pool = require('../config/db');
const { condicionAlcanceVotantes, parametrosAlcanceVotantes } = require('./alcanceVotantes');
const { zonaYDescendientes } = require('./zonas');
const { alcanceEventos } = require('./alcanceEventos');

/** Excluye las fichas por enlace que aún no confirman su autorización. */
const SIN_ENLACE_SIN_CONFIRMAR = `NOT (v.origen = 'enlace_lider' AND v.consentimiento_confirmado_en IS NULL)`;

/**
 * Orden 194: LA ÚNICA CONDICIÓN DE «QUÉ REGISTRO CUENTA» para una meta. Si Gildardo pide que cuenten solo los verificados, se cambia aquí
 * (SOLO_VERIFICADOS = true) y no en otro sitio. Hoy cuentan todos los nuevos (menos las fichas por enlace sin confirmar); aparte se muestra
 * cuántos de ellos están verificados (`votantes.datos_verificados`). Un votante borrado deja de existir y por eso deja de contar.
 */
const SOLO_VERIFICADOS = false;
function condicionRegistroCuenta(alias = 'v') {
  const sin = SIN_ENLACE_SIN_CONFIRMAR.replace(/\bv\./g, alias + '.');
  return SOLO_VERIFICADOS ? `${sin} AND ${alias}.datos_verificados = 1` : sin;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** '2026-12-09' → '9 dic 2026'. */
function fechaLarga(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${Number(m[3])} ${MESES[Number(m[2]) - 1]} ${m[1]}` : String(iso || ''); }

/** «Faltan 2 registros para cumplir la tarea (lleva 3 de 5 desde el 2026-12-09)». */
function mensajeFaltan(av) {
  const f = Math.max(0, (Number(av.meta) || 0) - (Number(av.actual) || 0));
  return `${f === 1 ? 'Falta 1 registro' : `Faltan ${f} registros`} para cumplir la tarea (lleva ${Number(av.actual) || 0} de ${av.meta} desde el ${fechaLarga(av.desde)}).`;
}

/**
 * El alcance de una persona como lo armaría calcularAlcance si ella hubiera iniciado sesión (middleware/auth.js): el administrador es la
 * campaña madre; el resto, su rol y su id. null si la cuenta no existe o está inactiva (no tiene alcance: no cuenta nada).
 */
async function alcanceDePersona(usuarioId) {
  const [[u]] = await pool.query(`SELECT u.id, u.activo, r.nombre AS rol FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = ?`, [usuarioId]);
  if (!u || !Number(u.activo)) return null;
  let cargoMadre = null;
  try { cargoMadre = await require('../config/cargoMadre').cargoDeLaMadre(); } catch (_) { /* sin cargo: el filtro de la madre no se aplica */ }
  if (u.rol === 'admin') return { cargo: 'madre', cargoMadre };
  return { usuarioId: u.id, cargo: u.rol, cargoMadre };
}

const hoyBogota = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const porcentaje = (a, m) => (m > 0 ? Math.min(100, Math.round((a / m) * 100)) : 0);

/**
 * El avance de una meta de registros: { actual, meta, pct, desde, hasta, zona_ids }. `null` en `actual` si no se puede medir (cuenta inactiva).
 * `tarea` trae asignada_a, meta_n, desde (o creada_en), fecha_limite y territorio_id.
 */
async function avanceRegistros(tarea) {
  const meta = Number(tarea.meta_n) || 0;
  const desde = String(tarea.desde || tarea.creada_en || '').slice(0, 10);
  const hasta = String(tarea.fecha_limite || '').slice(0, 10);
  const base = { meta, desde, hasta, pct: 0, actual: null };
  const alcance = await alcanceDePersona(tarea.asignada_a);
  if (!alcance || !desde || !hasta) return base;
  const cond = [condicionAlcanceVotantes(alcance, 'v'), condicionRegistroCuenta('v'), 'v.created_at >= ?', 'v.created_at < DATE_ADD(?, INTERVAL 1 DAY)'];
  const valores = [...parametrosAlcanceVotantes(alcance), `${desde} 00:00:00`, hasta];
  if (tarea.territorio_id) {
    const zonas = await zonaYDescendientes(tarea.territorio_id);
    if (!zonas.length) return { ...base, actual: 0 };       // una zona que no se ve no cuenta nada (y nunca cuenta «todo»)
    cond.push('v.territorio_id IN (?)'); valores.push(zonas);
  }
  const [[r]] = await pool.query(`SELECT COUNT(*) AS n, COALESCE(SUM(v.datos_verificados = 1), 0) AS verificados FROM votantes v WHERE ${cond.join(' AND ')}`, valores);
  const actual = Number(r.n);
  const cerrada = ['hecha', 'verificada'].includes(tarea.estado);
  return { ...base, actual, verificados: Number(r.verificados), faltan: Math.max(0, meta - actual), pct: porcentaje(actual, meta),
    // Una vez cumplida no vuelve atrás aunque luego borren votantes: la cuenta puede bajar, la tarea sigue cumplida.
    cumplida: cerrada && tarea.tipo === 'meta_registros', vencida: !cerrada && !!hasta && hasta < hoyBogota() };
}

/**
 * El avance de una reunión: { actual, meta, pct, evento } o null. `lector` es el alcance de quien mira: si no puede ver el evento, null.
 * `evento` trae solo título y fecha.
 */
async function avanceReunion(tarea, lector) {
  if (!tarea.evento_id) return null;
  const a = alcanceEventos(lector, 'e');
  const [[e]] = await pool.query(
    `SELECT e.id, e.titulo, DATE_FORMAT(e.fecha_inicio, '%Y-%m-%d') AS fecha, e.meta_asistentes,
            (SELECT COUNT(*) FROM evento_asistentes ea WHERE ea.evento_id = e.id AND ea.asistio = 1) AS asistieron,
            (SELECT COUNT(*) FROM evento_asistentes ea WHERE ea.evento_id = e.id) AS invitados
       FROM eventos e WHERE e.id = ? AND ${a.sql}`, [tarea.evento_id, ...a.valores]);
  if (!e) return null;
  const meta = Number(e.meta_asistentes) || 0;
  return { actual: Number(e.asistieron), invitados: Number(e.invitados), meta, pct: porcentaje(Number(e.asistieron), meta), evento: { id: e.id, titulo: e.titulo, fecha: e.fecha } };
}

/**
 * Pone «hecha» a las metas de registros abiertas que ya llegaron a su meta. Lo corre el reloj de lib/tareasMantenimiento.js y, para no
 * esperarlo, quien abre su lista. IDEMPOTENTE: el UPDATE exige que siga abierta. Deja su apunte en el historial, sin usuario (lo hizo el sistema).
 * `filtro`: { tareaId } o { asignadaA } para acotar. Devuelve cuántas cerró.
 */
async function cerrarMetasAlcanzadas(filtro = {}) {
  const cond = [`t.tipo = 'meta_registros'`, `t.estado IN ('pendiente','en_curso')`, 't.meta_n IS NOT NULL', 't.fecha_limite IS NOT NULL'];
  const valores = [];
  if (filtro.tareaId) { cond.push('t.id = ?'); valores.push(Number(filtro.tareaId)); }
  if (filtro.asignadaA) { cond.push('t.asignada_a = ?'); valores.push(Number(filtro.asignadaA)); }
  const [filas] = await pool.query(`SELECT t.* FROM tareas t WHERE ${cond.join(' AND ')} ORDER BY t.id LIMIT 500`, valores);
  let n = 0;
  const fechaHoy = hoyBogota();
  for (const t of filas) {
    const av = await avanceRegistros(t);
    if (av.actual === null || av.actual < av.meta) continue;
    const nota = `Cumplida automáticamente el ${fechaHoy}: ${av.actual} de ${av.meta} registros`;
    const cx = await pool.getConnection();
    let cerro = false;
    try {
      await cx.beginTransaction();
      const [r] = await cx.query(
        `UPDATE tareas SET estado = 'hecha', hecha_en = NOW(), hecha_nota = ?, iniciada_en = COALESCE(iniciada_en, NOW()), no_pudo_en = NULL, no_pudo_nota = NULL
          WHERE id = ? AND estado IN ('pendiente','en_curso')`, [nota, t.id]);
      if (r.affectedRows) {
        await cx.query(`INSERT INTO tarea_historial (tarea_id, tipo, estado_antes, estado_despues, nota, usuario_id, usuario_nombre) VALUES (?, 'hecha', ?, 'hecha', ?, NULL, 'Automático')`,
          [t.id, t.estado, nota]);
        n++; cerro = true;
      }
      await cx.commit();
    } catch (e) {
      try { await cx.rollback(); } catch (_) { /* ya cerrada */ }
      console.error('[tareas] No se pudo cerrar una meta:', e.code || e.message);
    } finally { cx.release(); }
    if (cerro) await avisarCumplida(t);
  }
  return n;
}

/** Push a quien asignó la tarea y a quien la tiene (sin título ni nombres). Nunca lanza. */
async function avisarCumplida(t) {
  try {
    const Avisos = require('./tareasAvisos');
    const destinos = new Set([Number(t.asignada_a), Number(t.creada_por)].filter((x) => x > 0));
    for (const d of destinos) await Avisos.avisar('meta_cumplida', t, d, null);
  } catch (e) { console.error('[tareas] No se pudo avisar la meta cumplida:', e.code || e.message); }
}

/** Orden 194: se llama tras crear votantes. Revisa las metas abiertas, a lo sumo una vez cada 3 s por proceso; nunca lanza ni espera. */
let revisionPendiente = null;
function programarRevision() {
  if (revisionPendiente) return;
  revisionPendiente = setTimeout(async () => {
    revisionPendiente = null;
    try { if (await require('./complementos').complementoActivo('tareas')) await cerrarMetasAlcanzadas(); }
    catch (e) { console.error('[tareas] Revisión de metas:', e.code || e.message); }
  }, 3000);
  if (revisionPendiente.unref) revisionPendiente.unref();
}

module.exports = { SOLO_VERIFICADOS, condicionRegistroCuenta, mensajeFaltan, programarRevision, SIN_ENLACE_SIN_CONFIRMAR, alcanceDePersona, avanceRegistros, avanceReunion, cerrarMetasAlcanzadas, porcentaje };
