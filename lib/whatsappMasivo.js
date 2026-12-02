/**
 * lib/whatsappMasivo.js — «WHATSAPP MASIVO» POR ONURIX (parche 393, orden 178): las reglas. El transporte vive en lib/whatsapp-onurix.js y la costura con
 * credenciales, créditos y franja horaria, en config/whatsappMasivo.js.
 *
 * QUÉ ES. Onurix confirmó que SÍ se puede mandar WhatsApp masivo en campañas políticas SI cada plantilla trae un botón para ACEPTAR recibir mensajes y otro
 * para SALIRSE en cualquier momento. El administrador crea las plantillas en Onurix (Meta las aprueba) y aquí las registra con su `meta_template_id`.
 * Es el canal `whatsapp_api` — distinto de `whatsapp`, que es el wa.me del celular del líder (lib/whatsappCelular.js).
 *
 * LA REGLA ESTRICTA DE QUIÉN RECIBE (la única que importa aquí):
 *
 *   · `consentimiento_whatsapp = 1` Y `no_contactar ≠ 1`. NULL («no consta») NO alcanza: a diferencia del SMS y el correo, donde NULL deja pasar, aquí hace
 *     falta que la persona haya DICHO que sí (por el formulario o tocando el botón «Acepto»).
 *   · ÚNICA EXCEPCIÓN: la plantilla marcada «solicitud de consentimiento» puede ir a quien tenga `consentimiento_whatsapp` NULL Y `consentimiento_autorizado = 1`
 *     (firmó la autorización de datos) y `no_contactar ≠ 1`. Nunca a `consentimiento_whatsapp = 0`. Y una persona recibe esa solicitud como máximo UNA VEZ
 *     cada 30 días (`votantes.whatsapp_solicitud_en`).
 *   · Quien comparte celular con una ficha dada de baja tampoco recibe (la baja es de la persona, no de la ficha), ni quien se inscribió por el enlace de un
 *     líder y aún no confirma (la regla de la orden 23, que vale para todos los canales masivos).
 *
 * SOLO A VOTANTES en esta primera versión: la estructura y los usuarios no tienen columnas de consentimiento.
 */
'use strict';

const pool = require('../config/db');
const M = require('../public/js/marcadores-whatsapp');
const { normalizarCelular } = require('./sms');
const { contactosDeBaja } = require('./baja');
const { condicionAlcanceVotantes, parametrosAlcanceVotantes } = require('./alcanceVotantes');
const { apoyosPermitidos } = require('../config/apoyos');

const ORIGEN = 'whatsapp_onurix';
const DIAS_ENTRE_SOLICITUDES = 30;
const ESTADOS_META = ['borrador', 'en_revision', 'aprobada', 'rechazada'];
const ETIQUETAS_ESTADO_META = { borrador: 'Borrador', en_revision: 'En revisión', aprobada: 'Aprobada', rechazada: 'Rechazada' };
/** Lo que una variable ({{1}}, {{2}}…) de la plantilla puede llenar: un marcador de la app, o lo que escribe quien envía. */
const VARIABLES_APP = ['{primer_nombre}', '{nombre}', '{puesto}', '{mesa}', '{candidato}', '{slogan}'];
const VARIABLE_TEXTO = 'texto';
const BOTONES_DEFECTO = { acepta: 'Acepto recibir mensajes', baja: 'No quiero recibir más' };
/** Meta limita el texto de un botón de respuesta rápida a 25 caracteres. */
const LARGO_BOTON = 25;
const LARGO_TEXTO_LIBRE = 500;

/** Un error con su código HTTP y un mensaje que se le puede leer a quien lo recibe. */
function fallo(estado, mensaje) { const e = new Error(mensaje); e.estado = estado; return e; }

/** Sin tildes, en minúscula, sin signos y con un solo espacio: «¡No quiero recibir más!» == «no quiero recibir mas». Sirve para comparar el texto de un botón. */
function normalizarTexto(t) {
  return String(t == null ? '' : t)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/* --------------------------------------------------------------------------------------------------------------------------
   PLANTILLAS
   -------------------------------------------------------------------------------------------------------------------------- */

/** Las posiciones {{1}}, {{2}}… que trae el cuerpo, sin repetir y en orden. */
function variablesDelCuerpo(cuerpo) {
  const hallados = String(cuerpo || '').match(/\{\{\s*\d+\s*\}\}/g) || [];
  return [...new Set(hallados.map((h) => Number(h.replace(/\D/g, ''))))].sort((a, b) => a - b);
}

function jsonDe(valor, respaldo) {
  if (valor === null || valor === undefined) return respaldo;
  if (typeof valor === 'object') return valor;
  try { return JSON.parse(valor); } catch (_) { return respaldo; }
}

/** Una fila de comunicaciones_plantillas tal como la entiende el resto del código (JSON ya convertido). */
function plantillaDeFila(f) {
  if (!f) return null;
  const botones = jsonDe(f.botones, null) || {};
  return {
    id: f.id, nombre: f.nombre, canal: f.canal, cuerpo: f.cuerpo,
    meta_template_id: f.meta_template_id || null,
    meta_variables: jsonDe(f.meta_variables, []) || [],
    meta_estado: f.meta_estado || 'borrador',
    es_solicitud_consentimiento: Number(f.es_solicitud_consentimiento) === 1,
    botones: { acepta: String(botones.acepta || '').trim(), baja: String(botones.baja || '').trim() },
  };
}

/** ¿Esta plantilla se puede usar en una campaña? Aprobada por Meta y con su id. */
function plantillaUsable(p) { return !!p && p.meta_estado === 'aprobada' && !!p.meta_template_id; }

/**
 * Valida y normaliza lo que llega del formulario de plantillas. Lanza fallo(400) con lo que hay que corregir.
 *
 * LA REGLA QUE IMPORTA: toda plantilla `whatsapp_api` debe tener AL MENOS el botón de baja; sin él no se guarda. Es lo que Onurix exige para campañas políticas.
 * La que se marca «solicitud de consentimiento» necesita además el botón de aceptar: pedirle a alguien que acepte sin darle dónde hacerlo no tiene sentido.
 */
function validarPlantilla(datos) {
  const d = datos || {};
  const nombre = String(d.nombre || '').trim();
  if (!nombre) throw fallo(400, 'La plantilla necesita un nombre.');
  if (nombre.length > 120) throw fallo(400, 'El nombre es muy largo (máximo 120 caracteres).');
  const cuerpo = String(d.cuerpo || '').replace(/\r/g, '').trim();
  if (!cuerpo) throw fallo(400, 'Escribe el texto del cuerpo tal como está en Meta (con {{1}}, {{2}}… donde van las variables).');
  if (cuerpo.length > 1024) throw fallo(400, 'El cuerpo es muy largo (Meta admite hasta 1024 caracteres).');

  const botonesEntrada = d.botones && typeof d.botones === 'object' ? d.botones : {};
  const acepta = String(botonesEntrada.acepta == null ? BOTONES_DEFECTO.acepta : botonesEntrada.acepta).trim();
  const baja = String(botonesEntrada.baja == null ? BOTONES_DEFECTO.baja : botonesEntrada.baja).trim();
  if (!baja) throw fallo(400, 'Toda plantilla de WhatsApp masivo debe tener el botón para salirse («No quiero recibir más»). Sin él no se guarda: Onurix no la acepta para campañas políticas.');
  if (baja.length > LARGO_BOTON || acepta.length > LARGO_BOTON) throw fallo(400, `El texto de un botón no puede pasar de ${LARGO_BOTON} caracteres (límite de Meta).`);
  if (acepta && normalizarTexto(acepta) === normalizarTexto(baja)) throw fallo(400, 'Los dos botones no pueden decir lo mismo.');

  const esSolicitud = d.es_solicitud_consentimiento === true || d.es_solicitud_consentimiento === 1 || d.es_solicitud_consentimiento === '1';
  if (esSolicitud && !acepta) throw fallo(400, 'La solicitud de consentimiento necesita el botón para aceptar recibir mensajes.');

  const estado = String(d.meta_estado || 'borrador').trim();
  if (!ESTADOS_META.includes(estado)) throw fallo(400, 'El estado de la plantilla en Meta no es válido.');
  const metaId = String(d.meta_template_id || '').trim().slice(0, 120);
  if (estado === 'aprobada' && !metaId) throw fallo(400, 'Para marcarla «aprobada» escribe el id de la plantilla (meta_template_id) que te dio Onurix.');

  const posiciones = variablesDelCuerpo(cuerpo);
  const entrada = Array.isArray(d.meta_variables) ? d.meta_variables.map((v) => String(v == null ? '' : v).trim()) : [];
  if (posiciones.length !== entrada.length || posiciones.some((n, i) => n !== i + 1)) {
    throw fallo(400, posiciones.length
      ? `El cuerpo tiene ${posiciones.length} variable(s) ({{1}}${posiciones.length > 1 ? ` a {{${posiciones.length}}}` : ''}) y deben ir seguidas desde {{1}}; indica qué llena cada una (${entrada.length} indicada(s)).`
      : 'El cuerpo no tiene variables {{1}}, así que no debe llevar ninguna asignada.');
  }
  const permitidas = new Set([...VARIABLES_APP, VARIABLE_TEXTO]);
  entrada.forEach((v, i) => {
    if (!permitidas.has(v)) throw fallo(400, `La variable {{${i + 1}}} debe llenarse con ${VARIABLES_APP.join(', ')} o «texto que escribe quien envía».`);
  });

  return {
    nombre, cuerpo, meta_template_id: metaId || null, meta_variables: entrada, meta_estado: estado,
    es_solicitud_consentimiento: esSolicitud ? 1 : 0, botones: { acepta, baja },
  };
}

/** Las plantillas de WhatsApp masivo, con su estado. `soloUsables` deja las aprobadas. */
async function listarPlantillas({ soloUsables = false } = {}) {
  const [filas] = await pool.query(
    `SELECT id, nombre, canal, cuerpo, meta_template_id, meta_variables, meta_estado, es_solicitud_consentimiento, botones
       FROM comunicaciones_plantillas WHERE canal = 'whatsapp_api' ORDER BY nombre`);
  const todas = filas.map(plantillaDeFila);
  return soloUsables ? todas.filter(plantillaUsable) : todas;
}

async function plantillaPorId(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) return null;
  const [[f]] = await pool.query(
    `SELECT id, nombre, canal, cuerpo, meta_template_id, meta_variables, meta_estado, es_solicitud_consentimiento, botones
       FROM comunicaciones_plantillas WHERE id = ? AND canal = 'whatsapp_api'`, [n]);
  return plantillaDeFila(f);
}

/* --------------------------------------------------------------------------------------------------------------------------
   QUIÉN RECIBE
   -------------------------------------------------------------------------------------------------------------------------- */

/**
 * Por qué NO recibe esta persona (la clave), o null si puede recibir. Función PURA: la usan al armar la lista, al releer antes de enviar y las pruebas.
 *
 * `fila`: no_contactar, consentimiento_whatsapp, consentimiento_autorizado, whatsapp_solicitud_en.
 * `plantilla`: la elegida (para saber si es la solicitud de consentimiento).
 */
function motivoDeExclusion(fila, plantilla, ahora = new Date()) {
  if (Number(fila.no_contactar) === 1) return 'baja';
  const wa = fila.consentimiento_whatsapp;
  const esSolicitud = !!(plantilla && plantilla.es_solicitud_consentimiento);
  if (wa !== null && wa !== undefined) {
    if (Number(wa) === 0) return 'retiro_whatsapp';                 // salió: nunca más, ni siquiera con la solicitud
    return esSolicitud ? 'ya_acepto' : null;                          // 1: acepta. Pedirle que acepte lo que ya aceptó no tiene sentido
  }
  // NULL = «no consta». Solo la solicitud de consentimiento puede ir, y solo a quien firmó la autorización de datos.
  if (!esSolicitud) return 'sin_autorizacion';
  if (Number(fila.consentimiento_autorizado) !== 1) return 'sin_firma';
  if (fila.whatsapp_solicitud_en) {
    const dias = (ahora.getTime() - new Date(fila.whatsapp_solicitud_en).getTime()) / 86400000;
    if (dias < DIAS_ENTRE_SOLICITUDES) return 'solicitud_reciente';
  }
  return null;
}

/** La clave de exclusión → el estado con que queda su fila en comunicaciones_envios, y el motivo que se le lee a quien envía. */
const EXCLUSIONES = {
  sin_celular:         { estado: 'sin_contacto',       texto: 'No tiene un celular válido.' },
  baja:                { estado: 'dado_de_baja',       texto: 'Pidió no recibir más mensajes (o comparte celular con alguien que lo pidió).' },
  retiro_whatsapp:     { estado: 'sin_autorizacion',   texto: 'Se salió de WhatsApp o dijo que no: no se le escribe.' },
  sin_autorizacion:    { estado: 'sin_autorizacion',   texto: 'No ha aceptado recibir WhatsApp (no consta su autorización).' },
  sin_firma:           { estado: 'sin_autorizacion',   texto: 'No consta que haya firmado la autorización de datos: no se le puede pedir su consentimiento por WhatsApp.' },
  solicitud_reciente:  { estado: 'omitido',            texto: `Ya se le pidió su consentimiento hace menos de ${DIAS_ENTRE_SOLICITUDES} días.` },
  ya_acepto:           { estado: 'omitido',            texto: 'Ya aceptó recibir WhatsApp: no hace falta pedírselo otra vez.' },
  pendiente_confirmar: { estado: 'sin_autorizacion',   texto: 'Se inscribió por el enlace de un líder y aún no confirma su autorización.' },
  sin_lugar:           { estado: 'sin_lugar_votacion', texto: 'No tiene puesto o mesa registrados y el mensaje los pide.' },
  repetido:            { estado: 'omitido',            texto: 'Su celular ya estaba en la lista (otra ficha lo comparte).' },
};

/** Las claves, en el orden en que se le muestran a quien envía. */
const CLAVES_EXCLUSION = ['sin_celular', 'baja', 'retiro_whatsapp', 'sin_autorizacion', 'sin_firma', 'solicitud_reciente', 'ya_acepto', 'pendiente_confirmar', 'sin_lugar', 'repetido'];

function exclusionesVacias() { const o = {}; CLAVES_EXCLUSION.forEach((k) => { o[k] = 0; }); return o; }

/* --------------------------------------------------------------------------------------------------------------------------
   CONTEXTO DE LA CAMPAÑA Y VARIABLES
   -------------------------------------------------------------------------------------------------------------------------- */

async function contextoDeCampana() {
  let c = null;
  try {
    [[c]] = await pool.query('SELECT nombre_candidato, slogan_campana, cargo_aspira FROM configuracion_campana WHERE id = 1');
  } catch (err) {
    console.error('[whatsapp masivo] No se pudo leer la configuración de la campaña:', err.code || err.message);
  }
  return {
    candidato: String((c && c.nombre_candidato) || '').replace(/^\s*candidato\s*:\s*/i, '').trim(),
    slogan: String((c && c.slogan_campana) || '').trim(),
    cargoAspira: String((c && c.cargo_aspira) || '').trim(),
  };
}

/** Qué variables de la plantilla piden algo de la PERSONA (puesto, mesa) y cuáles el texto libre. */
function pideLugar(plantilla) { return (plantilla.meta_variables || []).some((v) => v === '{puesto}' || v === '{mesa}'); }

/**
 * El valor de CADA variable para UNA persona, en orden, listo para mandar a Onurix. `textos` es { posición: texto } con lo que escribió quien envía.
 * Devuelve { valores, vacias } — `vacias` lista las posiciones que quedaron sin valor (Meta rechaza un parámetro vacío).
 */
function parametrosDePersona(plantilla, persona, ctx, textos) {
  const t = textos || {};
  const valores = [];
  const vacias = [];
  (plantilla.meta_variables || []).forEach((v, i) => {
    const pos = i + 1;
    const valor = v === VARIABLE_TEXTO
      ? String(t[String(pos)] == null ? '' : t[String(pos)]).replace(/\s+/g, ' ').trim()
      : M.reemplazarMarcadores(v, persona, ctx);
    valores.push(valor);
    if (!valor) vacias.push(pos);
  });
  return { valores, vacias };
}

/** El cuerpo con las variables puestas: lo que lee la persona (para la vista previa). `valores` en orden. */
function textoConVariables(cuerpo, valores) {
  return String(cuerpo || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => (valores[Number(n) - 1] !== undefined ? valores[Number(n) - 1] : ''));
}

/**
 * Las revisiones del TEXTO antes de crear una campaña (las mismas de la orden 177). Devuelve el motivo o null.
 * Se mira el cuerpo con lo de la campaña puesto —el candidato y el eslogan salen en el mensaje— y SIN lo de la persona: un «Edilberto» no bloquea.
 */
function revisarTexto(plantilla, ctx, textos) {
  const t = textos || {};
  const pos = variablesDelCuerpo(plantilla.cuerpo);
  for (const n of pos) {
    if (plantilla.meta_variables[n - 1] !== VARIABLE_TEXTO) continue;
    const v = String(t[String(n)] == null ? '' : t[String(n)]).replace(/\s+/g, ' ').trim();
    if (!v) return `Escribe el texto de la variable {{${n}}}.`;
    if (v.length > LARGO_TEXTO_LIBRE) return `El texto de la variable {{${n}}} es muy largo (máximo ${LARGO_TEXTO_LIBRE} caracteres).`;
    const huecos = M.huecosSinCompletar(v);
    if (huecos.length) return `Completa lo que va entre corchetes antes de seguir: ${huecos.join(', ')}.`;
    if (/\{[^{}\s]*\}/.test(v)) return `El texto de la variable {{${n}}} no puede llevar marcadores entre llaves.`;
  }
  // Cuerpo con lo que escribió quien envía y los marcadores de persona/campaña todavía como marcadores.
  const conMarcadores = String(plantilla.cuerpo).replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => {
    const v = plantilla.meta_variables[Number(n) - 1];
    return v === VARIABLE_TEXTO ? String(t[String(n)] || '') : v;
  });
  if (/\{candidato\}/i.test(conMarcadores) && !ctx.candidato) return 'La plantilla usa el nombre del candidato y no está configurado (Configuración → Datos de la campaña).';
  if (/\{slogan\}/i.test(conMarcadores) && !ctx.slogan) return 'La plantilla usa el eslogan y no está configurado (Configuración → Datos de la campaña).';
  const cargo = M.palabraDeCargo(conMarcadores, ctx, ctx.cargoAspira);
  if (cargo) return `El mensaje menciona el cargo («${cargo}»). Todavía no se puede hablar del cargo con la gente: cambia la plantilla o el texto para poder crear la campaña.`;
  return null;
}

/* --------------------------------------------------------------------------------------------------------------------------
   LOS SEGMENTOS Y LA LISTA
   -------------------------------------------------------------------------------------------------------------------------- */

/** Solo los valores que el servidor reconoce: lo que llegue de fuera no entra tal cual en ninguna consulta. */
function limpiarFiltros(crudo, apoyosOk) {
  const f = crudo && typeof crudo === 'object' ? crudo : {};
  const entero = (x) => { const n = Number(x); return Number.isInteger(n) && n > 0 ? n : null; };
  const apoya = String(f.apoya_a || '').trim();
  const categoria = String(f.categoria || '').trim();
  return {
    territorio_id: entero(f.territorio_id),
    lider_id: entero(f.lider_id),
    puesto_votacion: String(f.puesto_votacion || '').trim().slice(0, 150) || null,
    categoria: ['votante', 'sublider'].includes(categoria) ? categoria : null,
    apoya_a: apoya && apoyosOk.includes(apoya) ? apoya : null,
  };
}

function alcanceDe(req) {
  if (!req.alcance) throw fallo(403, 'No se pudo comprobar a qué personas llega tu cuenta.');
  return { sql: condicionAlcanceVotantes(req.alcance, 'v'), params: parametrosAlcanceVotantes(req.alcance) };
}

/** Lo que se puede elegir como segmento, SOLO de lo que hay entre las personas con celular del alcance de quien pregunta. */
async function filtrosDisponibles(req) {
  const al = alcanceDe(req);
  const base = `FROM votantes v LEFT JOIN territorios t ON t.id = v.territorio_id
                 WHERE ${al.sql} AND v.telefono IS NOT NULL AND TRIM(v.telefono) <> ''`;
  const [territorios] = await pool.query(
    `SELECT t.id, t.nombre, COUNT(*) AS personas ${base} AND t.id IS NOT NULL GROUP BY t.id, t.nombre ORDER BY t.nombre`, al.params);
  const [puestos] = await pool.query(
    `SELECT v.puesto_votacion AS nombre, COUNT(*) AS personas ${base} AND v.puesto_votacion IS NOT NULL AND TRIM(v.puesto_votacion) <> ''
      GROUP BY v.puesto_votacion ORDER BY v.puesto_votacion`, al.params);
  const [lideres] = await pool.query(
    `SELECT u.id, u.nombre, COUNT(*) AS personas
       FROM votantes v JOIN usuarios u ON u.id = v.lider_id
      WHERE ${al.sql} AND v.telefono IS NOT NULL AND TRIM(v.telefono) <> ''
      GROUP BY u.id, u.nombre ORDER BY u.nombre`, al.params);
  const ctx = await contextoDeCampana();
  return {
    territorios: territorios.map((t) => ({ id: t.id, nombre: t.nombre, personas: Number(t.personas) })),
    puestos: puestos.map((p) => ({ nombre: p.nombre, personas: Number(p.personas) })),
    lideres: lideres.map((l) => ({ id: l.id, nombre: l.nombre, personas: Number(l.personas) })),
    apoya_a: apoyosPermitidos(ctx.cargoAspira),
    categorias: [{ id: 'votante', nombre: 'Votantes' }, { id: 'sublider', nombre: 'Sublíderes' }],
  };
}

/**
 * Lee a las personas del alcance con los segmentos elegidos y aparta a quien no puede recibir, CONTANDO por qué. Nada desaparece sin decirlo.
 * Devuelve { lista (quienes sí), todas (cada persona con su estado, para dejarlas como filas), excluidos, filtros, en_alcance }.
 */
async function armarDestinatarios(req, { filtros, plantilla, ahora = new Date() }) {
  const al = alcanceDe(req);
  const ctx = await contextoDeCampana();
  const f = limpiarFiltros(filtros, apoyosPermitidos(ctx.cargoAspira));

  const cond = [al.sql];
  const params = [...al.params];
  if (f.territorio_id) { cond.push('(v.territorio_id = ? OR t.padre_id = ?)'); params.push(f.territorio_id, f.territorio_id); }
  if (f.lider_id) { cond.push('v.lider_id = ?'); params.push(f.lider_id); }
  if (f.puesto_votacion) { cond.push('v.puesto_votacion = ?'); params.push(f.puesto_votacion); }
  if (f.categoria) { cond.push('v.categoria = ?'); params.push(f.categoria); }
  if (f.apoya_a) { cond.push('JSON_CONTAINS(v.apoya_a, JSON_QUOTE(?))'); params.push(f.apoya_a); }

  const [filas] = await pool.query(
    `SELECT v.id, v.nombre, v.telefono, v.puesto_votacion, v.mesa_votacion, v.no_contactar, v.consentimiento_whatsapp,
            v.consentimiento_autorizado, v.whatsapp_solicitud_en, v.origen, v.consentimiento_confirmado_en
       FROM votantes v LEFT JOIN territorios t ON t.id = v.territorio_id
      WHERE ${cond.join(' AND ')}
      ORDER BY v.id`, params);

  const celulares = filas.map((x) => normalizarCelular(x.telefono));
  const bajas = await contactosDeBaja({ telefonos: celulares.filter(Boolean) });
  const pide = pideLugar(plantilla);
  const pidePuesto = (plantilla.meta_variables || []).includes('{puesto}');
  const pideMesa = (plantilla.meta_variables || []).includes('{mesa}');

  const excluidos = exclusionesVacias();
  const lista = [];
  const todas = [];
  const vistos = new Set();
  filas.forEach((x, i) => {
    const cel = celulares[i];
    const base = { votante_id: x.id, nombre: String(x.nombre || '').trim(), celular: cel, puesto: x.puesto_votacion || '', mesa: x.mesa_votacion || '' };
    let clave = null;
    if (!cel) clave = 'sin_celular';
    else if (Number(x.no_contactar) === 1 || bajas.telefonos.has(cel.slice(-10))) clave = 'baja';
    else clave = motivoDeExclusion(x, plantilla, ahora);
    if (!clave && x.origen === 'enlace_lider' && !x.consentimiento_confirmado_en) clave = 'pendiente_confirmar';
    if (!clave && pide && ((pidePuesto && !String(x.puesto_votacion || '').trim()) || (pideMesa && !String(x.mesa_votacion || '').trim()))) clave = 'sin_lugar';
    if (!clave && vistos.has(cel)) clave = 'repetido';
    if (clave) { excluidos[clave]++; todas.push({ ...base, exclusion: clave }); return; }
    vistos.add(cel);
    lista.push(base);
    todas.push({ ...base, exclusion: null });
  });
  return { lista, todas, excluidos, filtros: f, en_alcance: filas.length, ctx };
}

/** Lo que se le enseña a quien arma el envío antes de crearlo: el total, quién queda fuera y por qué, y un ejemplo con una persona real. */
async function previsualizar(req, body) {
  const plantilla = await plantillaPorId(body && body.plantilla_id);
  if (!plantilla) throw fallo(400, 'Elige una plantilla.');
  if (!plantillaUsable(plantilla)) throw fallo(400, 'Esa plantilla todavía no está aprobada por Meta: solo se pueden usar las aprobadas.');
  const r = await armarDestinatarios(req, { filtros: body && body.filtros, plantilla });
  const textos = (body && body.parametros) || {};
  const ejemploPersona = r.lista[0] || null;
  let ejemplo = null;
  if (ejemploPersona) {
    const { valores } = parametrosDePersona(plantilla, ejemploPersona, r.ctx, textos);
    ejemplo = { nombre: ejemploPersona.nombre, texto: textoConVariables(plantilla.cuerpo, valores), botones: plantilla.botones };
  }
  return {
    total: r.lista.length, en_alcance: r.en_alcance, excluidos: r.excluidos, filtros: r.filtros,
    etiquetas_exclusion: Object.fromEntries(CLAVES_EXCLUSION.map((k) => [k, EXCLUSIONES[k].texto])),
    ejemplo, creditos: r.lista.length, motivo_texto: revisarTexto(plantilla, r.ctx, textos),
    es_solicitud: plantilla.es_solicitud_consentimiento,
  };
}

/* --------------------------------------------------------------------------------------------------------------------------
   LOS MOTIVOS DE ENTREGA FALLIDA (WhatsApp / Meta), traducidos
   -------------------------------------------------------------------------------------------------------------------------- */

/** Los códigos de error de WhatsApp Cloud API que más se ven en el aviso de estado, en español. Lo que no esté aquí se muestra con el título que mande Onurix. */
const ERRORES_META = {
  130429: 'Se superó el límite de mensajes por segundo de la cuenta.',
  130472: 'El número de la persona está en un experimento de Meta: el mensaje no se entrega.',
  131000: 'Error de Meta al entregar el mensaje.',
  131005: 'La cuenta no tiene permiso para enviar este mensaje.',
  131008: 'Falta un dato requerido en el mensaje.',
  131009: 'Un dato del mensaje no es válido.',
  131021: 'El remitente y el destinatario son el mismo número.',
  131026: 'No se pudo entregar: la persona no usa WhatsApp, tiene el número desactualizado o no aceptó los términos de WhatsApp.',
  131030: 'El número no está en la lista de destinatarios permitidos de la cuenta (cuenta en modo de prueba).',
  131031: 'La cuenta de WhatsApp Business está bloqueada o restringida por Meta.',
  131042: 'Hay un problema de pago en la cuenta de WhatsApp Business.',
  131045: 'El número remitente no está registrado o verificado.',
  131047: 'Pasaron más de 24 horas desde la última respuesta de la persona: solo se puede mandar una plantilla.',
  131048: 'Meta limitó los envíos por muchos reportes de spam.',
  131049: 'Meta no entregó el mensaje para mantener una buena experiencia con la persona (límite de mensajes promocionales).',
  131050: 'La persona pidió no recibir mensajes de marketing de este número.',
  131051: 'Tipo de mensaje no admitido.',
  131053: 'No se pudo cargar el contenido multimedia del mensaje.',
  131056: 'Se mandaron demasiados mensajes seguidos a la misma persona.',
  131057: 'La cuenta de WhatsApp Business está en mantenimiento.',
  132000: 'La cantidad de variables no coincide con la plantilla.',
  132001: 'La plantilla no existe o no está aprobada en el idioma indicado.',
  132005: 'El texto de la plantilla es demasiado largo después de llenar las variables.',
  132007: 'Meta rechazó el contenido de la plantilla por incumplir su política.',
  132012: 'El formato de una variable no coincide con el de la plantilla.',
  132015: 'La plantilla está pausada por baja calidad.',
  132016: 'La plantilla está desactivada.',
  133010: 'El número remitente no está registrado en WhatsApp.',
  2: 'El servicio de WhatsApp no está disponible en este momento.',
};

/** «131026 — No se pudo entregar: … (Message undeliverable)». Con un código que no se conoce, queda el título que mandó Onurix. */
function traducirErrorEntrega(codigo, titulo) {
  const c = codigo === null || codigo === undefined ? '' : String(codigo).trim();
  const t = String(titulo || '').trim();
  const conocido = c && ERRORES_META[Number(c)];
  if (conocido) return `${c} — ${conocido}${t ? ` (${t})` : ''}`.slice(0, 255);
  if (c || t) return `${c ? c + ' — ' : ''}${t || 'Error sin descripción'}`.slice(0, 255);
  return 'No se entregó (sin detalle del proveedor).';
}

module.exports = {
  ORIGEN, DIAS_ENTRE_SOLICITUDES, ESTADOS_META, ETIQUETAS_ESTADO_META, VARIABLES_APP, VARIABLE_TEXTO, BOTONES_DEFECTO,
  EXCLUSIONES, CLAVES_EXCLUSION, ERRORES_META,
  fallo, normalizarTexto, variablesDelCuerpo, plantillaDeFila, plantillaUsable, validarPlantilla, listarPlantillas, plantillaPorId,
  motivoDeExclusion, contextoDeCampana, pideLugar, parametrosDePersona, textoConVariables, revisarTexto,
  limpiarFiltros, filtrosDisponibles, armarDestinatarios, previsualizar, traducirErrorEntrega,
};
