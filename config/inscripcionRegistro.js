/**
 * Lo que pasa cuando alguien se inscribe por el enlace de un líder.
 *
 * QUIÉN LLAMA: routes/inscripcion.routes.js (la página pública /i/:codigo). Este
 * módulo no sabe de HTTP: recibe datos ya validados y devuelve qué ocurrió.
 *
 * LA PÁGINA NUNCA DICE QUÉ OCURRIÓ. Que la cédula ya existiera, y de quién, es un
 * dato de otra persona: si la respuesta cambiara, el formulario serviría para
 * averiguar quién está en la base de la campaña. Lo que pasó queda en
 * `inscripcion_intentos` para el coordinador, nunca en la respuesta.
 *
 * LOS CUATRO CASOS
 *   a) cédula nueva  → se crea con el líder/sublíder del dueño del enlace
 *      (atribucionDe), su rama (ramaDeVotante) y origen 'enlace_lider'. Queda
 *      PENDIENTE DE CONFIRMAR: sin `consentimiento_confirmado_en`.
 *   b) la misma persona ya era de este líder → no se toca nada, salvo completar
 *      el consentimiento si faltaba.
 *   c) ya era de OTRO líder → NO cambia de dueño. Solo se completa el
 *      consentimiento si estaba vacío, y el intento queda anotado (`otro_lider`).
 *   d) el dueño del enlace cuelga de un aspirante y la ficha no está en su rama →
 *      se suma a `votante_ramas` (la persona sigue siendo una sola).
 *
 * LOS DATOS DE CONTACTO (orden 26): correo, dirección, departamento, ciudad, comuna/corregimiento y
 * barrio/vereda de RESIDENCIA —las mismas columnas que llena «Datos de contacto» en la ficha—. Una
 * cédula nueva los guarda todos. Una ficha existente solo recibe los que tenía VACÍOS, y nunca se
 * sobrescribe uno que ya tuviera dato: quien escribe aquí no es el dueño de la ficha, y una dirección
 * corregida por el líder no puede borrarla un formulario público. Con dirección se geocodifica
 * EN SEGUNDO PLANO (no se espera, y si el servicio no está configurado simplemente no se hace).
 *
 * EL GPS (orden 27): si la persona tocó «Usar mi ubicación», las coordenadas del teléfono se guardan en
 * latitud/longitud con `geocodificado_en`, y entonces NO se geocodifica por dirección (sería gastar una
 * consulta de Google para obtener un punto peor). En una ficha existente solo se ponen si no tenía.
 *
 * UNA SALVEDAD QUE LA ORDEN NO PEDÍA Y ES DE SEGURIDAD: en b, c y d solo se
 * MODIFICA una ficha existente (completar el consentimiento, sumarla a una rama)
 * si el celular que se escribió COINCIDE con el que la ficha ya tenía. La cédula
 * no es secreta; sin esta condición, cualquiera que supiera la de otra persona
 * podría "completarle" una autorización que nunca dio, o regalarle su ficha a la
 * rama de un aspirante rival. Si no coincide, el intento se anota y no pasa nada.
 *
 * EL SMS DE CONFIRMACIÓN: UNO por persona en la vida (`uq_insc_sms_votante`), con
 * el enlace de /c. Se crea el token AL ENVIAR, no al encolar: de /c solo se
 * guarda el hash, y la cola no debe guardar un token que sirve para confirmar.
 */
'use strict';

const crypto = require('crypto');
const pool = require('./db');
const { ramaDeVotante, aspiranteDe } = require('../lib/ramas');
const { versionConocida } = require('./politicaVersiones');
const { crearConfirmacion } = require('./confirmacionConsentimiento');
const { transliterarSms } = require('../lib/transliterarSms');
const { analizarTexto } = require('../lib/sms');
const geocoder = require('./geocoder');
const { atribucionDe } = require('./inscripcionEnlace');
const { normalizarCedula, finDeCedula, buscarFichaPorCedula } = require('../lib/normalizarCedula');

const sha256 = (t) => crypto.createHash('sha256').update(String(t), 'utf8').digest('hex');
const ultimos10 = (t) => String(t || '').replace(/\D/g, '').slice(-10);

const METODO = 'enlace_lider';

/* Caja aproximada de Colombia para una coordenada de GPS. Más ancha que la del geocodificador por
   dirección (config/geocoder.js, que sólo cubre la parte continental): aquí SÍ entran San Andrés y
   Providencia, porque quien vota allí también puede tocar «Usar mi ubicación». */
const GPS_LAT = [-4.3, 13.5];
const GPS_LON = [-82.0, -66.8];

/**
 * Valida unas coordenadas que llegan de un formulario público. Acepta número o texto («5.0689»), exige
 * que sean finitas y estén dentro de Colombia, y las redondea a 7 decimales (la precisión de la columna
 * DECIMAL(10,7), unos 11 mm). Devuelve { latitud, longitud } o null. Nunca lanza.
 */
function coordenadasValidas(lat, lon) {
  const num = (x) => (typeof x === 'number' ? x
    : (typeof x === 'string' && /^-?\d{1,3}(\.\d{1,12})?$/.test(x.trim()) ? Number(x.trim()) : NaN));
  const la = num(lat), lo = num(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  if (la < GPS_LAT[0] || la > GPS_LAT[1] || lo < GPS_LON[0] || lo > GPS_LON[1]) return null;
  // (0, 0) y compañía caen fuera de la caja; no hace falta tratarlos aparte.
  return { latitud: Number(la.toFixed(7)), longitud: Number(lo.toFixed(7)) };
}

/** Inscripciones que ya cuentan hoy (24 h móviles) para un enlace / un teléfono. Las rechazadas no gastan cupo. */
async function contarRecientes({ enlaceId, telefonoHash }, conexion = pool) {
  const porEnlace = enlaceId
    ? (await conexion.query(
        `SELECT COUNT(*) AS n FROM inscripcion_intentos
          WHERE enlace_id = ? AND resultado <> 'rechazado' AND creado_en > NOW() - INTERVAL 24 HOUR`, [enlaceId]))[0][0].n
    : 0;
  const porTelefono = telefonoHash
    ? (await conexion.query(
        `SELECT COUNT(*) AS n FROM inscripcion_intentos
          WHERE telefono_hash = ? AND resultado <> 'rechazado' AND creado_en > NOW() - INTERVAL 24 HOUR`, [telefonoHash]))[0][0].n
    : 0;
  return { porEnlace, porTelefono };
}

/** Anota un rechazo antiabuso (honeypot, muy rápido, tope por teléfono). Nunca lanza. */
async function anotarRechazo({ enlaceId, motivo, telefonoHash = null, ip, navegador }) {
  try {
    await pool.query(
      `INSERT INTO inscripcion_intentos (enlace_id, resultado, motivo, telefono_hash, ip, navegador)
       VALUES (?, 'rechazado', ?, ?, ?, ?)`,
      [enlaceId, motivo, telefonoHash, (ip || '').slice(0, 45), (navegador || '').slice(0, 255)]);
  } catch (err) {
    console.error('No se pudo anotar el rechazo de inscripción:', err.code || err.message);
  }
}

async function leerFichaParaActualizar(cx, id) {
  const [[f]] = await cx.query(
    `SELECT id, cedula, lider_id, sublider_id, telefono, consentimiento_autorizado, rama_aspirante_id,
            email, direccion, departamento_residencia, ciudad_residencia,
            comuna_corregimiento_residencia, barrio_residencia, latitud, longitud,
            origen, no_contactar, consentimiento_confirmado_en, consentimiento_fecha, consentimiento_metodo,
            consentimiento_version, consentimiento_version_ok,
            consentimiento_sms, consentimiento_whatsapp, consentimiento_email
       FROM votantes WHERE id = ? FOR UPDATE`, [id]);
  return f || null;
}

/**
 * @param {object} p
 * @param {object} p.enlace   fila de buscarEnlaceActivo
 * @param {object} p.datos    { nombre, cedula, telefono (10 dígitos), email|null, puesto|null, mesa|null,
 *                              contacto: { direccion, departamento, ciudad, comuna, barrio } (todo opcional),
 *                              gps: { latitud, longitud } | null  (ya validado con coordenadasValidas),
 *                              canales: { sms, whatsapp, email } }
 * @param {string|null} p.huellaPolitica  la versión de la política que se MOSTRÓ
 * @returns {Promise<{resultado, votanteId, otroLider, quiereSms, smsEncolado}>}
 */
async function inscribir({ enlace, datos: datos0, ip, navegador, huellaPolitica }) {
  const cx = await pool.getConnection();
  // La cédula se normaliza AQUÍ también (solo dígitos, sin ceros a la izquierda): este módulo no confía en quien lo llama.
  const datos = { ...datos0, cedula: normalizarCedula(datos0.cedula) };
  const cedulaHash = sha256(datos.cedula);
  const telefonoHash = sha256(ultimos10(datos.telefono));
  const ipRec = (ip || '').slice(0, 45);
  const navRec = (navegador || '').slice(0, 255);
  const canales = datos.canales || {};
  const versionOk = (await versionConocida(huellaPolitica)) ? 1 : 0;
  let salida;
  try {
    await cx.beginTransaction();
    const atrib = await atribucionDe(enlace, cx);
    const miRama = await aspiranteDe(cx, enlace.usuario_id);

    // El contacto, ya saneado por la ruta (recortado y con vacío = null). Aquí solo se normaliza la forma.
    const c0 = datos.contacto || {};
    const contacto = {
      direccion: c0.direccion || null, departamento: c0.departamento || null, ciudad: c0.ciudad || null,
      comuna: c0.comuna || null, barrio: c0.barrio || null,
    };
    // Las del GPS del teléfono, si llegaron y son válidas. Se vuelven a validar aquí: este módulo no confía en quien lo llama.
    const gps = datos.gps ? coordenadasValidas(datos.gps.latitud, datos.gps.longitud) : null;
    let aGeocodificar = false;

    const campos = {
      autorizado: 1,
      metodo: METODO,
      email: canales.email ? 1 : 0,
      sms: canales.sms ? 1 : 0,
      whatsapp: canales.whatsapp ? 1 : 0,
    };

    let votanteId = null;
    let resultado = 'nuevo';
    let otroLider = 0;
    let existente = null;

    /* ¿YA EXISTE? Primero se mira, con la cédula NORMALIZADA y contra las variantes tecleadas («1.053.123.456»,
       «01053123456»): el índice UNIQUE solo ve el texto idéntico, y el alta normal guarda la cédula como se
       tecleó. Después, si no hay ficha, el INSERT sigue decidiendo (la cédula es UNIQUE): dos envíos a la
       vez no crean dos fichas. */
    const fichaId = await buscarFichaPorCedula(cx, datos.cedula);
    if (fichaId) existente = await leerFichaParaActualizar(cx, fichaId);
    if (!existente) try {
      const rama = await ramaDeVotante(cx, { cedula: datos.cedula, lider_id: atrib.lider_id, sublider_id: atrib.sublider_id });
      const [ins] = await cx.query(
        `INSERT INTO votantes
           (categoria, nombre, cedula, telefono, email, lider_id, sublider_id, apoya_a,
            departamento_votacion, municipio_votacion, puesto_votacion, ctc_puesto_id, mesa_votacion,
            consentimiento_autorizado, consentimiento_fecha, consentimiento_metodo,
            consentimiento_email, consentimiento_sms, consentimiento_whatsapp,
            consentimiento_version, consentimiento_version_ok,
            origen, created_by, rama_aspirante_id,
            direccion, departamento_residencia, ciudad_residencia,
            comuna_corregimiento_residencia, barrio_residencia,
            latitud, longitud, geocodificado_en)
         VALUES ('votante', ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, 1, NOW(), ?, ?, ?, ?, ?, ?, 'enlace_lider', NULL, ?, ?, ?, ?, ?, ?,
                 ?, ?, IF(? IS NULL, NULL, NOW()))`,
        [datos.nombre, datos.cedula, datos.telefono, datos.email || null, atrib.lider_id, atrib.sublider_id,
         datos.puesto ? datos.puesto.departamento || null : null,
         datos.puesto ? datos.puesto.municipio || null : null,
         datos.puesto ? datos.puesto.nombre : null,
         datos.puesto ? datos.puesto.ctc_puesto_id || null : null,
         datos.puesto && datos.mesa ? datos.mesa : null,
         METODO, campos.email, campos.sms, campos.whatsapp,
         huellaPolitica || null, versionOk, rama,
         contacto.direccion, contacto.departamento, contacto.ciudad, contacto.comuna, contacto.barrio,
         gps ? gps.latitud : null, gps ? gps.longitud : null, gps ? gps.latitud : null]);
      votanteId = ins.insertId;
      // Parche 393: si dijo que sí al WhatsApp en el formulario del enlace, queda la fecha y el origen.
      if (campos.whatsapp) await cx.query(`UPDATE votantes SET consentimiento_whatsapp_fecha = NOW(), consentimiento_whatsapp_origen = 'formulario' WHERE id = ? AND consentimiento_whatsapp = 1`, [votanteId]);
      // Con coordenadas del GPS no se geocodifica por dirección: el teléfono ya dijo dónde está.
      aGeocodificar = !!contacto.direccion && !gps;
      await cx.query(
        `INSERT INTO votante_consentimiento_evidencia (votante_id, metodo, ip, navegador, enlace_id, politica_version)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [votanteId, METODO, ipRec, navRec, enlace.enlace_id, huellaPolitica || null]);
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
      const id = await buscarFichaPorCedula(cx, datos.cedula);
      existente = id ? await leerFichaParaActualizar(cx, id) : null;
      if (!existente) throw err;   // choque por otra causa: que suba
    }

    let consentimientoCompletado = false;
    let camposCompletados = [];
    let celularCoincide = false;
    let reenviarSms = false;     // ver «LA REINSCRIPCIÓN» abajo
    let intentoId = null;
    if (existente) {
      votanteId = existente.id;
      const mismoLider = existente.lider_id === atrib.lider_id
        || existente.lider_id === enlace.usuario_id || existente.sublider_id === enlace.usuario_id;
      otroLider = mismoLider ? 0 : 1;
      resultado = mismoLider ? 'mismo_lider' : 'otro_lider';

      // Solo quien aporta el celular que la ficha ya tenía puede modificarla (ver encabezado).
      const acreditado = ultimos10(existente.telefono) !== '' && ultimos10(existente.telefono) === ultimos10(datos.telefono);
      celularCoincide = acreditado;
      if (acreditado) {
        if (!existente.consentimiento_autorizado) {
          await cx.query(
            `UPDATE votantes
                SET consentimiento_autorizado = 1, consentimiento_fecha = NOW(), consentimiento_metodo = ?,
                    consentimiento_email = ?, consentimiento_sms = ?, consentimiento_whatsapp = ?,
                    consentimiento_whatsapp_fecha = IF(consentimiento_whatsapp = 1, consentimiento_fecha, NULL),
                    consentimiento_whatsapp_origen = IF(consentimiento_whatsapp = 1, 'formulario', NULL),
                    consentimiento_version = ?, consentimiento_version_ok = ?
              WHERE id = ? AND (consentimiento_autorizado = 0 OR consentimiento_autorizado IS NULL)`,
            [METODO, campos.email, campos.sms, campos.whatsapp, huellaPolitica || null, versionOk, existente.id]);
          await cx.query(
            `INSERT IGNORE INTO votante_consentimiento_evidencia (votante_id, metodo, ip, navegador, enlace_id, politica_version)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [existente.id, METODO, ipRec, navRec, enlace.enlace_id, huellaPolitica || null]);
          consentimientoCompletado = true;
          if (!otroLider) resultado = 'consentimiento_completado';
        }
        /* LA REINSCRIPCIÓN (orden 31). Alguien que ya estaba, con SU celular, vuelve a llenar el formulario y marca
           el SMS: si su autorización todavía no está confirmada se le manda OTRA VEZ el SMS de confirmación (el mismo de
           /c que recibe un inscrito nuevo). Las cuatro condiciones, todas:
             1. la ficha no está confirmada (consentimiento_confirmado_en vacío);
             2. marcó la casilla de SMS en ESTE envío;
             3. la ficha no pidió la baja (no_contactar);
             4. no se le mandó uno en las últimas 24 horas (lo decide la cola, en encolarSmsDeConfirmacion).
           Antes de encolar se guarda la evidencia de ESTE envío, solo en los campos vacíos (la ficha ya autorizada no
           se pisa). «Vacío» es NULL («no consta»); un 0 puesto a mano por un líder NO se convierte en 1 —salvo en una
           ficha que nació de este mismo formulario (origen enlace_lider), donde el 0 es solo «no marcó el SMS» y lo
           último que declaró la propia persona manda—. El envío mismo lo autoriza el 1 de consentimiento_sms: sin él
           la cola omite el mensaje, así que sin él ni se encola. */
        if (canales.sms && !existente.consentimiento_confirmado_en && !Number(existente.no_contactar)) {
          if (Number(existente.consentimiento_autorizado) === 1) {
            const sets = []; const vals = [];
            const vacio = (v) => v == null;
            const delFormulario = existente.origen === 'enlace_lider';
            if (vacio(existente.consentimiento_fecha)) { sets.push('consentimiento_fecha = NOW()'); }
            if (vacio(existente.consentimiento_metodo)) { sets.push('consentimiento_metodo = ?'); vals.push(METODO); }
            if (vacio(existente.consentimiento_version)) {
              sets.push('consentimiento_version = ?', 'consentimiento_version_ok = ?'); vals.push(huellaPolitica || null, versionOk);
            }
            const canal = (col, marcado) => {
              if (!marcado) return;
              if (vacio(existente[col]) || (delFormulario && Number(existente[col]) === 0)) { sets.push(`${col} = 1`); existente[col] = 1; }
            };
            canal('consentimiento_sms', true); canal('consentimiento_whatsapp', canales.whatsapp); canal('consentimiento_email', canales.email);
            if (sets.length) await cx.query(`UPDATE votantes SET ${sets.join(', ')} WHERE id = ?`, [...vals, existente.id]);
            await cx.query(
              `INSERT IGNORE INTO votante_consentimiento_evidencia (votante_id, metodo, ip, navegador, enlace_id, politica_version)
               VALUES (?, ?, ?, ?, ?, ?)`,
              [existente.id, METODO, ipRec, navRec, enlace.enlace_id, huellaPolitica || null]);
          } else {
            // Recién autorizada arriba (la rama «!consentimiento_autorizado»): esos campos ya quedaron con este envío.
            existente.consentimiento_sms = 1;
          }
          reenviarSms = Number(existente.consentimiento_sms) === 1;
        }
        /* LOS DATOS DE CONTACTO: SOLO LOS QUE LA FICHA TENÍA VACÍOS. Nunca se pisa uno con dato. */
        const candidatos = [
          ['email', datos.email], ['direccion', contacto.direccion],
          ['departamento_residencia', contacto.departamento], ['ciudad_residencia', contacto.ciudad],
          ['comuna_corregimiento_residencia', contacto.comuna], ['barrio_residencia', contacto.barrio],
        ];
        const vacios = candidatos.filter(([col, valor]) => valor && !String(existente[col] == null ? '' : existente[col]).trim());
        if (vacios.length) {
          await cx.query(
            `UPDATE votantes SET ${vacios.map(([col]) => `${col} = ?`).join(', ')} WHERE id = ?`,
            [...vacios.map(([, valor]) => valor), existente.id]);
          camposCompletados = vacios.map(([col]) => col);
        }
        // Coordenadas: solo si la ficha NO tenía. `AND latitud IS NULL` por si el líder las puso entre la lectura y aquí.
        const sinCoordenadas = existente.latitud == null || existente.longitud == null;
        if (gps && sinCoordenadas) {
          const [g] = await cx.query(
            `UPDATE votantes SET latitud = ?, longitud = ?, geocodificado_en = NOW()
              WHERE id = ? AND (latitud IS NULL OR longitud IS NULL)`, [gps.latitud, gps.longitud, existente.id]);
          if (g.affectedRows > 0) camposCompletados.push('latitud', 'longitud');
        }
        // Se geocodifica por dirección solo si la dirección se acaba de completar, la ficha no tenía coordenadas
        // y el GPS no las aportó.
        if (camposCompletados.includes('direccion') && sinCoordenadas && !gps) aGeocodificar = true;
        if (miRama && existente.rama_aspirante_id !== miRama) {
          const [r] = await cx.query(
            `INSERT IGNORE INTO votante_ramas (votante_id, aspirante_id, registrado_por) VALUES (?, ?, ?)`,
            [existente.id, miRama, enlace.usuario_id]);
          if (r.affectedRows > 0) resultado = 'rama_sumada';
        }
      }
    }

    /* LA BITÁCORA. Con cédula ya existente (cualquiera de los dos casos: el celular coincide o no) el intento
       queda con motivo 'cedula_existente', los tres últimos dígitos y si el celular coincidía: es lo que
       el líder dueño del enlace ve en «Mi enlace» para revisarlo. */
    const existia = !!existente;
    const [insIntento] = await cx.query(
      `INSERT INTO inscripcion_intentos
         (enlace_id, resultado, motivo, votante_id, cedula_hash, cedula_fin, celular_coincide, telefono_hash, otro_lider, ip, navegador)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [enlace.enlace_id, resultado, existia ? 'cedula_existente' : null, votanteId, cedulaHash,
       existia ? finDeCedula(datos.cedula) : null, existia ? (celularCoincide ? 1 : 0) : null,
       telefonoHash, otroLider, ipRec, navRec]);
    intentoId = insIntento.insertId;
    await cx.commit();

    const nuevo = resultado === 'nuevo';
    // La dirección que se geocodifica es la de la ficha DESPUÉS de este guardado (la nueva, o la completada).
    const dirGeo = aGeocodificar ? {
      direccion: contacto.direccion,
      barrio: contacto.barrio || (existente && existente.barrio_residencia) || null,
      ciudad: contacto.ciudad || (existente && existente.ciudad_residencia) || null,
      departamento: contacto.departamento || (existente && existente.departamento_residencia) || null,
    } : null;
    salida = { resultado, votanteId, otroLider: !!otroLider, nuevo, consentimientoCompletado, camposCompletados, dirGeo, reenviarSms, intentoId };
  } catch (err) {
    try { await cx.rollback(); } catch (_) { /* conexión ya cerrada */ }
    throw err;
  } finally {
    cx.release();
  }

  /* LA GEOCODIFICACIÓN NO SE ESPERA. La respuesta a quien se inscribe no puede depender de Google, y
     si el servicio no está configurado (sin GOOGLE_MAPS_API_KEY) simplemente no se hace: la ficha queda
     sin coordenadas y «Re-geocodificar pendientes» (Votantes) la recoge después. `geocodificando` es la
     promesa, para quien quiera esperarla (la prueba); la ruta la ignora. */
  salida.geocodificando = salida.dirGeo ? geocodificarVotante(salida.votanteId, salida.dirGeo) : null;
  delete salida.dirGeo;

  // El SMS va DESPUÉS de confirmar la transacción, y su fallo no deshace la inscripción.
  salida.smsEncolado = false;
  if (canales.sms && salida.nuevo) {
    try { salida.smsEncolado = await encolarSmsDeConfirmacion(salida.votanteId); }
    catch (err) { console.error('Inscripción: no se pudo encolar el SMS de confirmación:', err.code || err.message); }
  } else if (salida.reenviarSms) {
    // La reinscripción de una ficha sin confirmar: sí se puede repetir, pero no más de uno cada 24 horas.
    try {
      salida.smsEncolado = await encolarSmsDeConfirmacion(salida.votanteId, { repetible: true });
      // Queda anotado en el intento si se encoló. Sin la columna (init-db sin correr) se sigue sin anotar: no es motivo para fallar.
      if (salida.smsEncolado && salida.intentoId) {
        await pool.query('UPDATE inscripcion_intentos SET sms_reenviado = 1 WHERE id = ?', [salida.intentoId])
          .catch(err => { if (err.code !== 'ER_BAD_FIELD_ERROR') console.error('Inscripción: no se pudo anotar sms_reenviado:', err.code || err.message); });
      }
    } catch (err) { console.error('Inscripción: no se pudo encolar el SMS de confirmación (reinscripción):', err.code || err.message); }
  }
  delete salida.reenviarSms; delete salida.intentoId;
  return salida;
}

// ---------------------------------------------------------------------------
// Geocodificación en segundo plano
// ---------------------------------------------------------------------------

/**
 * Pone latitud/longitud a la ficha desde su dirección. NUNCA lanza y nunca pisa unas coordenadas que ya
 * existan (`AND latitud IS NULL`). Mismo criterio de ciudad que el alta normal: la de la persona y, si no
 * tiene ni ciudad ni departamento, la de la campaña (Configuración); el barrio se suma a la calle.
 */
async function geocodificarVotante(votanteId, { direccion, barrio, ciudad, departamento }) {
  try {
    let c = ciudad || null, d = departamento || null;
    if (!c && !d) {
      const [[cfg]] = await pool.query(
        'SELECT territorio_departamento, territorio_ciudad, departamento, ciudad FROM configuracion_campana WHERE id = 1');
      if (cfg) { d = cfg.territorio_departamento || cfg.departamento || null; c = cfg.territorio_ciudad || cfg.ciudad || null; }
    }
    // Por el objeto `geocoder` y no desestructurado: así se puede sustituir en una prueba.
    const r = await geocoder.geocodificarDireccion({
      calle: [direccion, barrio].filter(Boolean).join(', '), ciudad: c, departamento: d });
    if (!r) return false;
    await pool.query(
      'UPDATE votantes SET latitud = ?, longitud = ?, geocodificado_en = NOW() WHERE id = ? AND latitud IS NULL',
      [r.latitud, r.longitud, votanteId]);
    return true;
  } catch (err) {
    // Sin clave de Google es lo esperable en una campaña que no la tiene: no se anota cada vez.
    if (!/GOOGLE_MAPS_API_KEY/.test(String(err && err.message))) {
      console.warn(`Inscripción: no se geocodificó la dirección de la ficha ${votanteId}:`, String(err && err.message).slice(0, 120));
    }
    return false;
  }
}

// ---------------------------------------------------------------------------
// El SMS de confirmación (un solo envío, respetando la franja de mensajería)
// ---------------------------------------------------------------------------

/**
 * Encola el SMS de confirmación. Devuelve true si quedó encolado ahora.
 *   · De una persona NUEVA es uno en la vida (`uq_insc_sms_votante`): false si ya estaba.
 *   · `repetible` (la reinscripción de una ficha sin confirmar, orden 31) reutiliza la MISMA fila de la cola, porque
 *     la llave es única por ficha: si el último SMS se mandó (o se encoló) hace menos de 24 horas devuelve false; si no,
 *     la deja otra vez pendiente. «Hace cuánto» es `COALESCE(enviado_en, creado_en)`, y al reencolar se renueva `creado_en`.
 */
async function encolarSmsDeConfirmacion(votanteId, { repetible = false } = {}) {
  const smsSvc = require('./sms');
  const { minutosHastaLaFranja } = require('./bienvenidaAutomatica');
  let minutos = 0;
  try { minutos = minutosHastaLaFranja(await smsSvc.configCampana()); } catch (_) { /* sin config: se intenta ya */ }
  let encolado = false;
  if (!repetible) {
    const [r] = await pool.query(
      // DATE_ADD(NOW(), …) y no una hora escrita a mano: correcto en los tres husos a la vez
      // (la razón está en config/bienvenidaAutomatica.js).
      `INSERT IGNORE INTO inscripcion_sms_cola (votante_id, enviar_desde)
       VALUES (?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`, [votanteId, minutos]);
    encolado = r.affectedRows > 0;
  } else {
    const cx = await pool.getConnection();
    try {
      await cx.beginTransaction();
      const [[fila]] = await cx.query(
        `SELECT id, COALESCE(enviado_en, creado_en) > NOW() - INTERVAL 24 HOUR AS reciente
           FROM inscripcion_sms_cola WHERE votante_id = ? FOR UPDATE`, [votanteId]);
      if (!fila) {
        await cx.query(`INSERT INTO inscripcion_sms_cola (votante_id, enviar_desde) VALUES (?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`, [votanteId, minutos]);
        encolado = true;
      } else if (!Number(fila.reciente)) {
        await cx.query(
          `UPDATE inscripcion_sms_cola
              SET estado = 'pendiente', detalle = NULL, enviado_en = NULL, creado_en = NOW(),
                  enviar_desde = DATE_ADD(NOW(), INTERVAL ? MINUTE)
            WHERE id = ?`, [minutos, fila.id]);
        encolado = true;
      }
      await cx.commit();
    } catch (err) {
      try { await cx.rollback(); } catch (_) { /* conexión ya cerrada */ }
      throw err;
    } finally {
      cx.release();
    }
  }
  if (encolado && minutos === 0) {
    // Dentro de la franja: sale ya, sin esperar al reloj de 60 s. Sin await: la persona no espera.
    setImmediate(() => procesarCola().catch(e => console.error('Cola SMS de inscripción:', e.message)));
  }
  return encolado;
}

/** Las letras que caben del primer nombre. Con más, el saludo se omite: mejor sin nombre que en 2 SMS. */
const MAX_LETRAS_NOMBRE = 10;

/** «bañuelitos PÉREZ» → «Banuelitos». Solo letras, transliterado (una tilde pasaría el SMS de 160 a 70). */
function primerNombreParaSms(nombre) {
  const t = transliterarSms(String(nombre || '').trim().split(/\s+/)[0] || '').replace(/[^A-Za-z]/g, '');
  return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : '';
}

/**
 * EL TEXTO DEL SMS DE CONFIRMACIÓN. Tiene que caber en UN segmento con el dominio más largo
 * (`campanadepruebadepartamental.appestrategia.net`), la firma del operador (30 caracteres) y un
 * primer nombre de 10 letras:
 *
 *     «{primer_nombre}, confirma tu inscripcion aqui: {enlace}»
 *
 * NO LLEVA EL «Baja: …» AUTOMÁTICO. Ese pie lo pega `agregarBajaSms` (routes/comunicaciones.routes.js)
 * a los envíos de la campaña; este mensaje sale directo por `enviarSMS` y no pasa por ahí, y no
 * debe: son 77 caracteres que lo llevarían a 2 SMS. La baja vive en la página de /c
 * («No quiero recibir más mensajes», `/c/<token>?baja=1`), igual que la de «Ya voté» vive en /v.
 *
 * Se mide con el mismo `analizarTexto` que usa el ledger de créditos, firma incluida. Si aun así
 * no cabe (una firma más larga que 30, un dominio todavía más largo) se omite el saludo; el
 * mensaje sin nombre es 12 caracteres más corto.
 */
function textoDeConfirmacion(nombre, enlace, firma = '') {
  const n = primerNombreParaSms(nombre);
  const conNombre = n && n.length <= MAX_LETRAS_NOMBRE ? `${n}, confirma tu inscripcion aqui: ${enlace}` : null;
  const sinNombre = `Confirma tu inscripcion aqui: ${enlace}`;
  if (conNombre && analizarTexto(conNombre, firma).segmentos === 1) return conNombre;
  return sinNombre;
}

let procesando = false;

/** Despacha los SMS cuya hora llegó. Se llama cada 60 s (app.js) y al encolar. */
async function procesarCola() {
  if (procesando) return { enviados: 0 };
  procesando = true;
  let enviados = 0;
  try {
    const smsSvc = require('./sms');
    const { minutosHastaLaFranja } = require('./bienvenidaAutomatica');
    const [filas] = await pool.query(
      `SELECT c.id, c.votante_id, v.nombre, v.telefono, v.consentimiento_sms, v.consentimiento_confirmado_en
         FROM inscripcion_sms_cola c JOIN votantes v ON v.id = c.votante_id
        WHERE c.estado = 'pendiente' AND c.enviar_desde <= NOW()
        ORDER BY c.id LIMIT 25`);
    for (const f of filas) {
      // Se reclama la fila ANTES de enviar: si el proceso muere a media faena queda como
      // 'fallido/procesando' y no se manda dos veces. Un SMS de menos se ve; uno repetido, el cliente.
      const [claim] = await pool.query(
        `UPDATE inscripcion_sms_cola SET estado = 'fallido', detalle = 'procesando'
          WHERE id = ? AND estado = 'pendiente'`, [f.id]);
      if (!claim.affectedRows) continue;
      const cerrar = (estado, detalle) => pool.query(
        `UPDATE inscripcion_sms_cola SET estado = ?, detalle = ?, enviado_en = IF(? = 'enviado', NOW(), NULL) WHERE id = ?`,
        [estado, String(detalle || '').slice(0, 200), estado, f.id]);
      try {
        if (Number(f.consentimiento_sms) !== 1) { await cerrar('omitido', 'no autorizó el SMS'); continue; }
        if (f.consentimiento_confirmado_en) { await cerrar('omitido', 'ya estaba confirmado'); continue; }
        if (ultimos10(f.telefono).length !== 10) { await cerrar('omitido', 'sin celular válido'); continue; }
        if (!process.env.LICENCIA_DOMINIO) { await cerrar('fallido', 'falta LICENCIA_DOMINIO: no se puede armar el enlace'); continue; }
        // `corto`: token de 22 caracteres, para que el enlace quepa (ver generarTokenCorto).
        const { enlace } = await crearConfirmacion({
          req: { protocol: 'https', get: () => '' }, votanteId: f.votante_id, canal: 'sms', destino: f.telefono, corto: true });
        let firma = '';
        try { firma = (await smsSvc.configCampana()).firma || ''; } catch (_) { /* sin firma conocida: se mide sin ella */ }
        await smsSvc.enviarSMS(f.telefono, textoDeConfirmacion(f.nombre, enlace, firma));
        await cerrar('enviado', 'ok');
        enviados++;
      } catch (err) {
        if (err.codigo === 'FUERA_DE_FRANJA') {
          // Se cerró la franja entre que se programó y ahora: vuelve a la cola para la apertura.
          let min = 60;
          try { min = minutosHastaLaFranja(await smsSvc.configCampana()) || 60; } catch (_) { /* 60 min */ }
          await pool.query(
            `UPDATE inscripcion_sms_cola SET estado = 'pendiente', detalle = 'fuera de franja',
                    enviar_desde = DATE_ADD(NOW(), INTERVAL ? MINUTE) WHERE id = ?`, [min, f.id]);
        } else if (err.codigo === 'DADO_DE_BAJA') {
          await cerrar('omitido', 'pidió no recibir mensajes');
        } else {
          await cerrar('fallido', err.message || 'error al enviar');
        }
      }
    }
  } finally {
    procesando = false;
  }
  return { enviados };
}

function iniciarCola() {
  return setInterval(() => procesarCola().catch(e => console.error('Cola SMS de inscripción:', e.message)), 60 * 1000).unref();
}

module.exports = {
  inscribir, contarRecientes, anotarRechazo, procesarCola, iniciarCola, encolarSmsDeConfirmacion,
  geocodificarVotante, textoDeConfirmacion, primerNombreParaSms, MAX_LETRAS_NOMBRE,
  coordenadasValidas, buscarFichaPorCedula, sha256, ultimos10, METODO,
};
