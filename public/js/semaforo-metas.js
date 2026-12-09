/**
 * SEMÁFORO DE LÍDERES Y COORDINADORES POR CORTES DE TIEMPO, SOLO CON VOTANTES VERIFICADOS (orden 181).
 *
 * ÚNICO LUGAR DE LAS REGLAS. Ninguna pantalla ni ruta lleva umbrales propios: el servidor llama a `calcularSemaforo()` y la
 * pantalla pinta lo que llega. Este archivo se sirve también al navegador como /js/semaforo-metas.js (copia idéntica: la
 * prueba scripts/probar-semaforo-metas.js lo comprueba) para los textos y para la leyenda.
 *
 * Qué pidió Gildardo (2026-12-09):
 *   · VERDE ≥ 90 % de la meta al corte · AMARILLO 60–89 % · ROJO < 60 %, o lista que no pasa la verificación.
 *   · La fecha límite es la de elecciones − 30 días (= 100 %). Antes, la meta sube por cortes mensuales de 10 %:
 *       10 meses antes 10 %, 9→20, 8→30, 7→40, 6→50, 5→60, 4→70, 3→80, 2→90, 1 mes antes (fecha límite) 100 %.
 *   · «Meses antes» se cuenta redondeando HACIA ARRIBA los meses que faltan (último hito alcanzado). Con más de 10 se mide contra el
 *     primer corte (10 %); desde elección − 1 mes —o ya pasada la elección—, contra el 100 %.
 *   · Sin fecha de elecciones: contra el 100 % de la meta y un aviso.
 *
 * CORTE VIGENTE (orden 186): el último hito ya alcanzado; el hito «N meses antes» llega el día elección − N meses. Elección 2027-10-25:
 * el 2027-03-01 (faltan 7 m 24 d) ya pasó el hito de 8 meses (02-25) y no el de 7 (03-25) → 30 %; el 03-24 → 30 %, el 03-25 → 40 %.
 */
'use strict';
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.SemaforoMetas = fabrica();
}(typeof self !== 'undefined' ? self : this, function () {

  // ── Constantes con nombre ────────────────────────────────────────────────────────────────────────────────────
  const UMBRAL_VERDE = 90;                 // ≥ 90 % de la meta al corte
  const UMBRAL_AMARILLO = 60;              // 60–89 %; por debajo, rojo
  const MAX_PCT_SIN_VERIFICAR = 20;        // más de este % de la lista sin verificar → rojo
  const MIN_VOTANTES_PARA_VERIFICAR = 5;   // con menos votantes registrados no se aplica esa regla
  const MESES_PRIMER_CORTE = 10;           // el primer corte (10 %) es a 10 meses de la elección
  const DIAS_FECHA_LIMITE = 30;            // fecha límite = elecciones − 30 días
  const PASO_CORTE = 10;                   // cada mes que pasa sube 10 puntos
  const LEYENDA = 'Verde ≥ 90 % · Amarillo 60–89 % · Rojo < 60 % o lista sin verificar';
  const AVISO_SIN_FECHA = 'Falta la fecha de elecciones en Configuración → Datos de la campaña: el semáforo se mide contra la meta total';
  const MOTIVO_SIN_VERIFICAR = 'Más del 20 % de su lista está sin verificar';

  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  // ── Votante verificado: UNA sola definición ──────────────────────────────────────────────────────────────────
  /** Condición SQL única (alias de `votantes`). Cambiarla aquí cambia todo: puesto Y mesa registrados, O datos_verificados = 1. */
  function sqlVotanteVerificado(alias) {
    const a = alias ? alias + '.' : '';
    return `(${a}datos_verificados = 1 OR (COALESCE(TRIM(${a}puesto_votacion), '') <> '' AND ${a}mesa_votacion IS NOT NULL AND ${a}mesa_votacion > 0))`;
  }
  /** La misma regla sobre una fila ya leída. */
  function esVotanteVerificado(v) {
    if (!v) return false;
    if (Number(v.datos_verificados) === 1 || v.datos_verificados === true) return true;
    const puesto = v.puesto_votacion == null ? '' : String(v.puesto_votacion).trim();
    const mesa = Number(v.mesa_votacion);
    return puesto !== '' && v.mesa_votacion != null && mesa > 0;
  }

  // ── Fechas ───────────────────────────────────────────────────────────────────────────────────────────────────
  const iso = (d) => d.toISOString().slice(0, 10);
  function partes(s) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null; }
  function fechaTexto(v) {                      // Date de mysql2 o 'AAAA-MM-DD' → 'AAAA-MM-DD' (sin mover el día por zona horaria)
    if (!v) return null;
    if (v instanceof Date) return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0');
    return partes(v) ? String(v).slice(0, 10) : null;
  }
  /** Hoy en Bogotá como 'AAAA-MM-DD'. */
  function hoyBogota(ahora) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora || new Date());
  }
  function sumarDias(s, n) { const [y, m, d] = partes(s); return iso(new Date(Date.UTC(y, m - 1, d + n))); }
  /** Resta `n` meses calendario a una fecha, ajustando al último día del mes si hace falta (31 de octubre − 1 mes = 30 de septiembre). */
  function restarMeses(s, n) {
    const [y, m, d] = partes(s);
    const total = y * 12 + (m - 1) - n;
    const ny = Math.floor(total / 12); const nm = total % 12;
    const ultimo = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
    return iso(new Date(Date.UTC(ny, nm, Math.min(d, ultimo))));
  }
  /** Meses calendario completos entre `hoy` y `eleccion`; negativo si la elección ya pasó. */
  function mesesCompletos(hoy, eleccion) {
    const [hy, hm, hd] = partes(hoy); const [ey, em, ed] = partes(eleccion);
    if (eleccion < hoy) return -1;
    let n = (ey - hy) * 12 + (em - hm);
    if (ed < hd) n -= 1;
    return Math.max(0, n);
  }
  const etiquetaMes = (s) => { const [y, m] = partes(s); return MESES[m - 1] + ' ' + y; };

  // ── Corte vigente ────────────────────────────────────────────────────────────────────────────────────────────
  /**
   * @param {string} hoy       'AAAA-MM-DD' (Bogotá)
   * @param {string|Date|null} fechaEleccion
   * @returns {{sin_fecha:boolean, fecha_limite:string|null, fecha_corte:string|null, meses_antes:number|null, pct:number, etiqueta:string}}
   */
  function corteVigente(hoy, fechaEleccion) {
    const fe = fechaTexto(fechaEleccion);
    if (!fe) return { sin_fecha: true, fecha_limite: null, fecha_corte: null, meses_antes: null, pct: 100, etiqueta: 'meta total' };
    const fechaLimite = sumarDias(fe, -DIAS_FECHA_LIMITE);
    const m = mesesCompletos(hoy, fe);
    /* ORDEN 186: el corte vigente es el ÚLTIMO HITO YA ALCANZADO. El hito «N meses antes» llega el día elección − N meses; vigente es el
       menor N cuyo día ya llegó (hoy ≥ elección − N meses), o sea, los meses que faltan REDONDEADOS HACIA ARRIBA. Si aún no llega el de 10
       meses, se mide contra el primero (10 %); desde elección − 1 mes y después de la elección, 100 %. */
    let hito = MESES_PRIMER_CORTE;
    for (let n = 1; n <= MESES_PRIMER_CORTE; n++) { if (hoy >= restarMeses(fe, n)) { hito = n; break; } }
    const pct = (MESES_PRIMER_CORTE + 1 - hito) * PASO_CORTE;
    const fechaCorte = restarMeses(fe, hito);
    return { sin_fecha: false, fecha_limite: fechaLimite, fecha_corte: fechaCorte, meses_antes: m, pct, etiqueta: etiquetaMes(fechaCorte) };
  }

  // ── Semáforo ─────────────────────────────────────────────────────────────────────────────────────────────────
  const redondear1 = (n) => Math.round(n * 10) / 10;

  /**
   * @param {{meta:number, verificados:number, sin_verificar:number, corte:object}} d
   * @returns color: 'verde'|'amarillo'|'rojo'|'sin_meta' (gris), motivo, porcentaje (de la meta al corte; sin tope), meta_al_corte,
   *          verificados, sin_verificar, total (registrados), corte {fecha_limite, pct, etiqueta, …}
   */
  function calcularSemaforo(d) {
    const meta = Math.max(0, Number(d.meta) || 0);
    const verificados = Math.max(0, Number(d.verificados) || 0);
    const sinVerificar = Math.max(0, Number(d.sin_verificar) || 0);
    const total = verificados + sinVerificar;
    const corte = d.corte || corteVigente(hoyBogota(), null);
    const base = {
      corte: { fecha_limite: corte.fecha_limite, pct: corte.pct, etiqueta: corte.etiqueta, fecha_corte: corte.fecha_corte, meses_antes: corte.meses_antes, sin_fecha: !!corte.sin_fecha },
      verificados, sin_verificar: sinVerificar, total,
      aviso: corte.sin_fecha ? AVISO_SIN_FECHA : null,
    };
    if (meta <= 0) {
      return Object.assign(base, { color: 'sin_meta', motivo: 'Sin meta asignada', porcentaje: null, meta: 0, meta_al_corte: 0 });
    }
    const metaAlCorte = Math.max(1, Math.ceil(meta * corte.pct / 100 - 1e-9));
    const pctReal = (verificados / metaAlCorte) * 100;
    const porcentaje = redondear1(pctReal);
    const noPasa = total >= MIN_VOTANTES_PARA_VERIFICAR && (sinVerificar / total) * 100 > MAX_PCT_SIN_VERIFICAR;
    let color; let motivo;
    if (noPasa) { color = 'rojo'; motivo = MOTIVO_SIN_VERIFICAR; }
    else if (pctReal >= UMBRAL_VERDE) { color = 'verde'; motivo = 'Va al día con el corte'; }
    else if (pctReal >= UMBRAL_AMARILLO) { color = 'amarillo'; motivo = 'Va algo por debajo del corte'; }
    else { color = 'rojo'; motivo = 'Va por debajo del 60 % del corte'; }
    return Object.assign(base, { color, motivo, porcentaje, porcentaje_real: pctReal, meta, meta_al_corte: metaAlCorte });
  }

  // ── Textos de pantalla ───────────────────────────────────────────────────────────────────────────────────────
  const millares = (n) => Number(n || 0).toLocaleString('es-CO');
  /** «Corte de marzo 2027: 40 % · meta al corte 120 de 300». Sin fecha: «Meta total: 300». */
  function textoCorte(s) {
    if (s.color === 'sin_meta') return 'Sin meta asignada';
    if (s.corte.sin_fecha) return 'Meta total: ' + millares(s.meta_al_corte);
    return 'Corte de ' + s.corte.etiqueta + ': ' + s.corte.pct + ' % · meta al corte ' + millares(s.meta_al_corte) + ' de ' + millares(s.meta);
  }
  const textoVerificados = (s) => 'Verificados ' + millares(s.verificados) + ' de ' + millares(s.meta_al_corte) + ' al corte';
  const textoSinVerificar = (s) => 'Sin verificar: ' + millares(s.sin_verificar);

  return {
    UMBRAL_VERDE, UMBRAL_AMARILLO, MAX_PCT_SIN_VERIFICAR, MIN_VOTANTES_PARA_VERIFICAR, LEYENDA, AVISO_SIN_FECHA, MOTIVO_SIN_VERIFICAR,
    sqlVotanteVerificado, esVotanteVerificado, hoyBogota, corteVigente, mesesCompletos, calcularSemaforo,
    textoCorte, textoVerificados, textoSinVerificar,
  };
}));
