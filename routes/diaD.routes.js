const express = require('express');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const XLSX = require('xlsx');
const pool = require('../config/db');
const { registrarAuditoriaEn } = require('../config/auditoria');
const { requireAuth, requireRole, calcularAlcance } = require('../middleware/auth');
const { requiereImportarExportar } = require('../middleware/permisoModulo');
const { uploadDiaD, uploadExcel, UPLOAD_DIR, UPLOAD_DIA_D_DIR } = require('../middleware/upload');
const { verificarPasswordAdmin } = require('../config/verificaciones');
const { subarbolSql, filtroTestigosMadre, duenoDeLaCampana: duenoDeLaCampanaRama } = require('../lib/ramas');
const { calcularEstimadoPorPuesto } = require('../config/estimadoPuestos');
const {
  cargarTestigos: cargarTestigosCobertura, repartirPorPuesto, armarDetallePuesto,
  leerLimiteDeMesas, cargarUbicaciones,
} = require('../lib/coberturaTestigos');
const { filtroAlcanceEstimado } = require('../lib/alcanceVotantes');

/**
 * DE QUE CAMPANA SON LOS PUESTOS Y LOS CANDIDATOS DE QUIEN PREGUNTA.
 *
 * La sublicencia del Aspirante al Concejo es una campana aparte: sus puestos
 * del Dia D, con su propia cantidad de mesas, y sus propios candidatos. Antes
 * habia una sola lista y el aspirante veia la de la campana madre.
 *
 * Dos maneras de resolverlo, y hacen falta las dos:
 *   · Con sublicencia -el aspirante en su panel- es el mismo.
 *   · Sin ella, se sube por la cadena de mando hasta el aspirante mas cercano.
 *     Eso es lo que hace que un TESTIGO suyo reporte contra los candidatos de
 *     su campana y no contra los de la madre. (Funciona porque los testigos ya
 *     cuelgan de alguien; antes nacian sin supervisor y esta subida se cortaba.)
 * Si no cuelga de ningun aspirante, 0: la campana principal.
 */
/**
 * LA JORNADA DE CADA CAMPANA, ACOTADA POR QUIEN REPORTA.
 *
 * `dia_d_reportes` no tiene columna de dueno y no le hace falta: la trae quien
 * firma el reporte. Un reporte es del aspirante si su testigo cuelga de el, y
 * de la campana madre si no cuelga de ningun aspirante — la misma regla que
 * separa los testigos, y por el mismo motivo: el reporte de una mesa pertenece
 * a quien puso a la persona que la vigila.
 *
 * OJO, VA EN LAS DOS MITADES DE CADA CONSULTA. Todas agrupan primero «el
 * ultimo reporte por mesa» en una subconsulta y filtran despues. Acotando solo
 * la de fuera, el ultimo reporte de una mesa podria ser el de la OTRA campana:
 * la subconsulta lo elegiria, el filtro de fuera lo descartaria, y esa mesa
 * desapareceria del tablero como si nadie la hubiera reportado. Por eso el
 * ayudante recibe el nombre de la columna: dentro la tabla va sin alias.
 */
async function acotaJornada(req, columna) {
  const dueno = await duenoDeLaCampana(req);
  return dueno ? subarbolSql(dueno, columna) : await filtroTestigosMadre(pool, columna);
}

async function duenoDeLaCampana(req) {
  return duenoDeLaCampanaRama(pool, req);
}

/**
 * EL CANDIDATO DE ESTA CAMPANA — el que se pinta en amarillo en el grafico y
 * cuyos votos van a `dia_d_reportes.votos_candidato`.
 *
 * Se leia SIEMPRE de `configuracion_campana.nombre_candidato`, que es el de la
 * campana MADRE. En una sublicencia eso no cruza con ningun nombre de su hoja,
 * asi que el aspirante veia su grafico entero en azul: su propia barra, la mas
 * alta, sin distinguir de las demas. No fallaba nada — sencillamente ninguna
 * fila cumplia la condicion, y una condicion que nunca se cumple no da error.
 *
 * El dueno sale de `duenoDeLaCampana`, la MISMA regla con la que se lee la
 * lista de candidatos. Tiene que ser la misma: si la lista se acota por una y
 * el «cual es el mio» por otra, el dia que discrepen el grafico resaltaria a un
 * candidato que no esta en la lista, o a ninguno.
 *
 * Y ES POR RAMA, NO POR `req.sublicencia`. Quien manda un reporte es un TESTIGO
 * del aspirante, no el aspirante: su sesion no lleva sublicencia y esa via
 * habria caido en la madre otra vez, justo en el sitio donde el dato se guarda
 * y ya no se puede recalcular. `duenoDeLaCampana` sube por la cadena de mando
 * hasta el aspirante mas cercano, que es lo que su propio comentario en
 * lib/ramas.js promete.
 *
 * Para la madre (dueno 0) se sigue leyendo la configuracion de la campana, que
 * es donde vive su candidato.
 */
async function nombreDelCandidatoPropio(req, conexion = pool) {
  const dueno = await duenoDeLaCampanaRama(conexion, req);
  if (dueno) {
    const [[persona]] = await conexion.query('SELECT nombre FROM usuarios WHERE id = ?', [dueno]);
    return ((persona && persona.nombre) || '').trim();
  }
  const [[campana]] = await conexion.query('SELECT nombre_candidato FROM configuracion_campana WHERE id = 1');
  return ((campana && campana.nombre_candidato) || '').trim();
}

/* UNA SOLA DEFINICION DEL ORDEN DE LOS CANDIDATOS, porque son cinco consultas
   —la hoja, el formulario del testigo, el tablero, el Excel que sale y el que
   entra— y si una sola discrepa, la lista del papel y la de la pantalla dejan
   de coincidir sin que nada falle.

   `id` DESEMPATA A PROPOSITO: mientras `orden` valga 0 en toda la tabla (una
   base que aun no corrio la migracion), esto ordena igual que antes y nadie
   ve un cambio. */
const ORDEN_CANDIDATOS = 'ORDER BY orden ASC, id ASC';

/* LOS TRES BLOQUES DEL E-14, y el unico sitio donde se escriben sus nombres.
   `candidato` es el de siempre —los del tarjeton, los unicos que compiten en el
   grafico y en el ranking por puesto—; los otros dos se cuentan, se guardan y
   se ven en el detalle del reporte, pero no salen en las barras.

   Se valida contra esta lista y no contra el ENUM de la base a proposito: un
   grupo invalido tiene que dar 400 aqui, no un error de MySQL a mitad de un
   INSERT con el mensaje en ingles. */
const GRUPOS = ['candidato', 'nivelacion', 'otros'];
const grupoValido = (g) => GRUPOS.includes(String(g || '').trim()) ? String(g).trim() : null;

/**
 * CÓMO SE PINTA CADA BLOQUE en esta campaña: en qué orden va, si lleva
 * numeración y desde qué número empieza.
 *
 * Sin filas en `dia_d_bloques` devuelve el orden natural, que es el de GRUPOS.
 * Por eso la migración no siembra nada: una campaña que nunca mueva un bloque
 * no escribe una sola línea, y estrena el orden que ya tenía.
 *
 * Los bloques que la tabla no mencione van DETRÁS, en el orden de GRUPOS. Suena
 * a caso imposible con tres filas fijas, pero es lo que hace que agregar un
 * cuarto bloque algún día no deje a las campañas viejas sin él: aparecería al
 * final en vez de desaparecer de la hoja.
 */
async function configuracionDeBloques(req, conexion = pool) {
  const dueno = await duenoDeLaCampanaRama(conexion, req);
  /* LA NIVELACIÓN DE LA MESA Y LOS OTROS VOTOS SON DE LAS CORPORACIONES, y las
     campañas de aspirante son las que se presentan a una. El E-14 de una
     alcaldía no trae esos renglones, así que su campaña no ve los bloques: ni
     en la hoja, ni en el formulario del testigo, ni en el Excel.

     Se decide AQUÍ, en el único sitio que dice qué bloques existen, y no en
     cada pantalla. Repetida en tres sitios, esta condición se separa el día que
     alguien toque uno: la hoja mostraría un bloque que el formulario no, y
     nadie lo notaría hasta que un testigo tuviera delante un papel con un
     renglón que su celular no le pide. */
  const permitidos = dueno ? GRUPOS : ['candidato'];
  const [filas] = await conexion.query(
    'SELECT grupo, orden, numerado, numero_inicial FROM dia_d_bloques WHERE aspirante_id = ? ORDER BY orden ASC',
    [dueno]);
  const porGrupo = new Map(filas.filter(f => permitidos.includes(f.grupo)).map(f => [f.grupo, f]));
  const orden = [...porGrupo.keys(), ...permitidos.filter(g => !porGrupo.has(g))];
  return orden.map((grupo) => {
    const f = porGrupo.get(grupo);
    return {
      grupo,
      // Numerado desde 1 cuando no hay fila: es lo que la pantalla mostraba
      // antes de que esto se pudiera configurar.
      numerado: f ? !!f.numerado : true,
      inicio: f ? Number(f.numero_inicial) : 1
    };
  });
}

/** Solo los nombres, en orden — lo que necesitan quienes no miran la numeración. */
async function ordenDeLosBloques(req, conexion = pool) {
  return (await configuracionDeBloques(req, conexion)).map(b => b.grupo);
}

const router = express.Router();
router.use(requireAuth);
/* Complemento «Día D» (orden 201): apagado, todo responde 403 `complemento_inactivo`. Salvo las tres LISTAS de puestos y mesas que usan los formularios de
   registro de votantes, estructura y mensajería, que no son del día de la elección. */
const LISTAS_DE_REGISTRO = ['/puestos-con-mesas', '/puestos-para-reporte', '/mesas-ocupadas'];
const cerrarSiDiaDApagado = require('../middleware/complemento').requiereComplemento('dia_d');
router.use((req, res, next) => {
  const ruta = String(req.path).toLowerCase().replace(/\/+$/, '');
  return req.method === 'GET' && LISTAS_DE_REGISTRO.includes(ruta) ? next() : cerrarSiDiaDApagado(req, res, next);
});

// Base del Catálogo Territorial de Colombia. Se deja configurable por si
// algún día vive en otro servidor (mismo criterio que catalogo.routes.js).
const CATALOGO = process.env.CATALOGO_DB || 'territoriosdb';
const NIVEL_DEPARTAMENTO = 2;
const NIVEL_MUNICIPIO = 3;

/**
 * Traduce el Departamento/Ciudad que el admin escribió en Configuración →
 * Datos de la campaña a los ids del catálogo territorial.
 *
 * Se busca por nombre y, si no cruza, por alias: `configuracion_campana`
 * guarda texto libre tomado de /data/colombia.json, que no siempre escribe
 * igual que el catálogo — «Bogotá D.C.» contra «Bogotá, D.C.», por
 * ejemplo; una coma basta para que no cruce.
 *
 * El municipio se busca SIEMPRE dentro del departamento ya resuelto: a
 * nivel nacional los nombres se repiten («El Carmen» está en Chocó y en
 * Santander) y sin acotar se filtraría por el municipio equivocado.
 *
 * Devuelve `{ departamentoId, municipioId }`, cualquiera de los dos en
 * null si no está configurado o no cruzó.
 */
async function ambitoDeLaCampana() {
  const vacio = { departamentoId: null, municipioId: null };
  const [[cfg]] = await pool.query(
    `SELECT departamento, ciudad FROM configuracion_campana WHERE id = 1`);
  if (!cfg || !cfg.departamento || !cfg.departamento.trim()) return vacio;

  const nombreDepto = cfg.departamento.trim();
  const [[depto]] = await pool.query(
    `SELECT t.id FROM ${CATALOGO}.ctc_territorios t
      WHERE t.nivel_id = ? AND t.estado = 'ACTIVO'
        AND (t.nombre = ? OR EXISTS (SELECT 1 FROM ${CATALOGO}.ctc_alias a
                                      WHERE a.territorio_id = t.id AND a.alias = ?))
      LIMIT 1`,
    [NIVEL_DEPARTAMENTO, nombreDepto, nombreDepto]
  );
  if (!depto) return vacio;

  const nombreCiudad = (cfg.ciudad || '').trim();
  if (!nombreCiudad) return { departamentoId: depto.id, municipioId: null };

  const [[muni]] = await pool.query(
    `SELECT t.id FROM ${CATALOGO}.ctc_territorios t
      WHERE t.padre_id = ? AND t.nivel_id = ? AND t.estado = 'ACTIVO'
        AND (t.nombre = ? OR EXISTS (SELECT 1 FROM ${CATALOGO}.ctc_alias a
                                      WHERE a.territorio_id = t.id AND a.alias = ?))
      LIMIT 1`,
    [depto.id, NIVEL_MUNICIPIO, nombreCiudad, nombreCiudad]
  );
  return { departamentoId: depto.id, municipioId: muni ? muni.id : null };
}

/**
 * Lista de candidatos a mostrar en el formulario de reporte y en el
 * tablero: EXACTAMENTE los de Configuración → Día D → Candidatos, en el
 * orden que tengan ahí.
 *
 * EL CANDIDATO PROPIO YA NO SE AGREGA SOLO. Antes esta función leía
 * `configuracion_campana.nombre_candidato` y lo anteponía siempre, aunque
 * el admin no lo hubiera agregado a la hoja. Se quitó porque el testigo no
 * está llenando una encuesta: está transcribiendo un E-14, y en el E-14 el
 * orden lo fija el tarjetón de la Registraduría, no la campaña. Al propio
 * candidato le puede tocar la casilla 5.
 *
 * Ponerlo a la fuerza de primero hacía que el formulario y el papel no
 * coincidieran, y copiar cifras entre dos listas desalineadas es un error
 * que no da ningún aviso: los votos entran, suman, y quedan en el candidato
 * equivocado.
 *
 * Y traía un efecto secundario peor: como se filtraba el nombre propio de
 * la lista configurada para no duplicarlo, el candidato dueño de la campaña
 * NO APARECÍA en la hoja de candidatos aunque se agregara a mano. Se veía
 * como si no se hubiera guardado.
 *
 * Ahora la hoja manda: quien quiera a su candidato en la lista lo agrega,
 * en la posición que le corresponda en el tarjetón.
 */
/* RECIBE `req`, Y NO LO RECIBIA. Al separar las listas por campana se le metio
   aqui dentro un `duenoDeLaCampana(req)` sin darse cuenta de que esto es una
   FUNCION AUXILIAR y no un manejador de ruta: `req` no existia en su ambito.
   Resultado, un ReferenceError que tumbaba /resumen-candidatos con un 500, y
   con el el tablero entero del Dia D — todas las tarjetas en blanco, como si
   se hubiera perdido la jornada. No se perdio nada: la pantalla no podia
   pintarse. Los dos llamadores son rutas y tienen `req` a mano. */
async function listasParaReporte(req) {
  const [filas] = await pool.query(
      `SELECT nombre, grupo FROM dia_d_candidatos WHERE aspirante_id = ? ${ORDEN_CANDIDATOS}`,
      [await duenoDeLaCampana(req)]);
  const listas = { candidato: [], nivelacion: [], otros: [] };
  for (const f of filas) (listas[f.grupo] || listas.candidato).push(f.nombre);
  /* EL ORDEN DE LOS BLOQUES VIAJA CON LAS LISTAS. El formulario del celular lo
     pinta en ese orden: la hoja de configuración y el papel del testigo tienen
     que verse igual, y si el móvil llevara su propia lista fija, mover un
     bloque en la pantalla no cambiaría nada en el teléfono — sin error, y sin
     que nadie lo note hasta el día de la elección. */
  listas.bloques = await configuracionDeBloques(req);
  listas.orden = listas.bloques.map(b => b.grupo);   // forma corta, para quien solo mira el orden
  return listas;
}

/**
 * Solo los del tarjeton. Es lo que alimenta el grafico y el ranking por puesto:
 * la nivelacion y los otros votos se cuentan y se guardan, pero no compiten en
 * las barras — no son candidatos, y ponerlos ahi haria que «en blanco» le
 * ganara a media lista.
 */
async function obtenerCandidatosParaReporte(req) {
  return (await listasParaReporte(req)).candidato;
}

/**
 * Datos de votación que ya quedaron guardados en la ficha del testigo al
 * crearlo (ver "+ Testigo electoral" en Estructura territorial) — el
 * formulario de reporte los usa para autocompletar Puesto y Mesa, así el
 * testigo no tiene que volver a escribirlos cada vez que reporta. Si es
 * Coordinador de puesto (tipo_testigo='puesto'), también trae la lista de
 * mesas que tiene asignadas (mesas_asignadas), para que el formulario le
 * muestre casillas de verificación en vez de autocompletar una sola mesa.
 */
router.get('/mi-lugar-votacion', async (req, res) => {
  try {
    // El puesto/mesa donde VIGILA está en "estructura" si la persona tiene
    // otro cargo además del de testigo (así no se le pisa su lugar de
    // votación real), o en "usuarios" si es un testigo puro. Se prefiere
    // el de estructura: es el que corresponde a esta capacidad.
    const [[usuario]] = await pool.query(
      `SELECT COALESCE(e.departamento_votacion, u.departamento_votacion) AS departamento_votacion,
              COALESCE(e.municipio_votacion, u.municipio_votacion)       AS municipio_votacion,
              COALESCE(e.puesto_votacion, u.puesto_votacion)             AS puesto_votacion,
              COALESCE(e.mesa_votacion, u.mesa_votacion)                 AS mesa_votacion,
              -- Campo nuevo. Agregarlo a un objeto que ya se devolvía es
              -- compatible: quien no lo espere sigue leyendo lo mismo.
              COALESCE(e.puesto_id, u.puesto_id)                         AS puesto_id,
              e.tipo_testigo, e.mesas_asignadas
       FROM usuarios u
       LEFT JOIN estructura e ON e.usuario_id = u.id AND e.cargo = 'testigo'
       WHERE u.id = ?`,
      [req.session.usuario.id]
    );
    res.json(usuario || {});
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error consultando tu lugar de votación.' });
  }
});

/**
 * LO QUE EL TESTIGO CUENTA EN LA MESA, en los tres bloques del E-14.
 *
 * Esta es la ruta que usa el formulario del celular desde que hay bloques.
 */
router.get('/listas-para-reporte', async (req, res) => {
  try {
    /* `esCampanaDeAspirante` VA POR RAMA, no por `req.sublicencia`, y esa
       distinción ya costó un fallo antes: quien abre este formulario es un
       TESTIGO del aspirante, no el aspirante. Su sesión no lleva sublicencia,
       así que preguntando por ella la respuesta sería siempre `false` y el
       formulario se comportaría como el de la campaña madre — pidiéndole un
       dato que su E-14 no trae. `duenoDeLaCampana` sube por la cadena de mando
       hasta el aspirante más cercano, que es lo que hace falta aquí. */
    res.json({
      ...(await listasParaReporte(req)),
      esCampanaDeAspirante: (await duenoDeLaCampana(req)) !== 0
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error consultando las listas del reporte.' });
  }
});

/**
 * LA MISMA LISTA, EN LA FORMA VIEJA — un arreglo plano de nombres.
 *
 * NO SE BORRA, Y NO ES POR PEREZA. `public/app/dia-d.html` guarda esta
 * respuesta en el almacenamiento del celular para poder reportar sin señal
 * (`obtenerConCacheReferencia('diad_candidatos', ...)`). Un teléfono que
 * todavía tenga la versión anterior de la página cacheada la seguirá pidiendo,
 * y si aquí no hubiera nada se quedaría sin lista el día de la elección — que
 * es el único día en que esa pantalla se usa.
 *
 * Devuelve los TRES bloques seguidos, no solo los candidatos: en la versión
 * vieja no había bloques y todo iba en una lista, así que eso es exactamente lo
 * que ese teléfono espera ver.
 *
 * Sale de `listasParaReporte`, la misma fuente que la ruta nueva. Dos consultas
 * separadas para dos formas del mismo dato se separan el día que alguien toque
 * una: aquí no pueden.
 */
router.get('/candidatos-para-reporte', async (req, res) => {
  try {
    const l = await listasParaReporte(req);
    res.json(l.orden.flatMap(g => l[g] || []));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error consultando los candidatos.' });
  }
});

/**
 * Nombres de los puestos configurados en Configuración → Día D, para la
 * lista desplegable con autollenado del formulario de reporte.
 *
 * Con `?municipio=<nombre>` devuelve solo los de ese municipio. Hace falta
 * en campañas departamentales, donde la campaña cubre cientos de puestos de
 * doce municipios distintos y ofrecerlos todos al asignar un testigo no
 * orienta a nadie.
 *
 * **La respuesta sigue siendo un arreglo de nombres, con o sin el
 * parámetro.** No se cambió la forma a propósito: este mismo endpoint lo
 * cachea la app del celular para trabajar sin conexión, y devolver objetos
 * habría roto esa caché en los teléfonos que ya la tienen guardada.
 *
 * Los puestos creados a mano (sin `ctc_puesto_id`) no se pueden atribuir a
 * ningún municipio, así que aparecen siempre: esconderlos borraría de la
 * lista puestos reales que quizá ya tienen testigos asignados.
 */
router.get('/puestos-para-reporte', async (req, res) => {
  const municipio = (req.query.municipio || '').trim();
  // `?con_id=1` devuelve [{id, nombre}] en vez del arreglo de nombres.
  //
  // **La forma por omisión NO cambia, y es a propósito.** Los tres
  // desplegables que consumen este endpoint hacen `.map(p => ...)` tratando
  // cada elemento como texto; devolver objetos les pondría "[object
  // Object]" en pantalla. Y el móvil guarda esta respuesta en su caché para
  // trabajar sin señal: un teléfono que no se haya recargado sigue teniendo
  // la forma vieja guardada. Cambiarla aquí rompería a los dos a la vez.
  const conId = req.query.con_id === '1';
  const columnas = conId ? 'id, nombre' : 'nombre';
  const formatear = (filas) => (conId ? filas : filas.map(f => f.nombre));
  try {
    if (!municipio) {
      const [filas] = await pool.query(
        `SELECT ${columnas} FROM dia_d_puestos_votacion WHERE aspirante_id = ? ORDER BY nombre`,
        [await duenoDeLaCampana(req)]);
      return res.json(formatear(filas));
    }
    // La comparación va con la colación de la base, que ignora mayúsculas y
    // tildes: el nombre llega del mismo catálogo, pero tecleado a mano
    // puede venir sin tilde.
    const [filas] = await pool.query(
      `SELECT ${conId ? 'p.id, p.nombre' : 'p.nombre'}
         FROM dia_d_puestos_votacion p
         LEFT JOIN territoriosdb.ctc_puestos_votacion cp ON cp.id = p.ctc_puesto_id
         LEFT JOIN territoriosdb.ctc_territorios m ON m.id = cp.municipio_id
        WHERE p.aspirante_id = ? AND (p.ctc_puesto_id IS NULL OR m.nombre = ?)
        ORDER BY p.nombre`, [await duenoDeLaCampana(req), municipio]);
    res.json(formatear(filas));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error consultando los puestos de votación.' });
  }
});

/**
 * Igual que /puestos-para-reporte, pero con la cantidad de mesas de cada
 * puesto incluida — usado en el registro de Votante/Sublíder de la app de
 * celular para armar el desplegable de Mesa (1..cantidad) sin depender de
 * una consulta aparte por cada puesto elegido: como el número de mesa de
 * un Votante es solo el lugar donde vota (no hay que evitar choques con
 * otros testigos, a diferencia de /mesas-ocupadas), basta con la cantidad
 * configurada — se puede cachear entero y usar sin conexión.
 */
router.get('/puestos-con-mesas', async (req, res) => {
  try {
    // Se agrega `id` al objeto que ya se devolvía. Agregar un campo sí es
    // compatible: los consumidores leen `.nombre` y `.cantidad_mesas` y no
    // se enteran del resto — incluidos los que tengan la respuesta vieja
    // guardada en la caché del teléfono.
    const [filas] = await pool.query(
      `SELECT id, nombre, cantidad_mesas, ctc_puesto_id FROM dia_d_puestos_votacion WHERE aspirante_id = ? ORDER BY nombre`,
      [await duenoDeLaCampana(req)]);
    /* Orden 192: `manual` marca los puestos agregados a mano (sin enlace al catálogo) para rotularlos «(agregado por la
       campaña)». Solo cuenta si la campaña TAMBIÉN tiene puestos del catálogo: en una campaña vieja donde ninguno
       está enlazado, marcarlos todos sería ruido. Campo nuevo y aditivo: la caché vieja del teléfono lo ignora. */
    const hayCatalogados = filas.some(f => f.ctc_puesto_id);
    filas.forEach((f) => { f.manual = hayCatalogados && !f.ctc_puesto_id; delete f.ctc_puesto_id; });
    res.json(filas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error consultando los puestos de votación.' });
  }
});

/**
 * Para el selector de Mesa al crear/editar un Testigo electoral o
 * Coordinador de puesto (ver testigos.html, territorial.html y
 * votantes.html): con base en la cantidad de mesas configurada para el
 * puesto (Configuración → Día D → Puestos de votación) y las mesas que ya
 * tiene tomadas OTRO testigo de ese mismo puesto (una sola, si es tipo
 * "mesa"; varias, si es tipo "puesto"), calcula cuáles quedan libres. Sin
 * restricción de rol: lo usan tanto admin/coordinador como líderes desde
 * Votantes y sublíderes.
 */
router.get('/mesas-ocupadas', async (req, res) => {
  const puesto = String(req.query.puesto || '').trim();
  // `?puesto_id=` es la forma nueva y directa. `?puesto=<nombre>` se
  // conserva porque es lo que manda el cliente de hoy, y porque un teléfono
  // sin señal puede tener guardada una lista de puestos sin ids.
  const puestoIdPedido = Number(req.query.puesto_id) || 0;
  const excluirEstructuraId = Number(req.query.excluir_estructura_id) || 0;
  if (!puesto && !puestoIdPedido) return res.json({ cantidadMesas: 0, mesasOcupadas: [], mesasDisponibles: [] });
  try {
    // Se resuelve el nombre a id UNA vez y se cruza por id. Comparar dos
    // textos aqui obliga a que usuarios.puesto_votacion y
    // dia_d_puestos_votacion.nombre coincidan caracter por caracter para
    // siempre; el id no depende de eso. usuarios.puesto_id lo mantiene al
    // dia un disparador (ver puesto_id_sincronizado.sql en el CTC).
    const [[config]] = puestoIdPedido
      ? await pool.query(`SELECT id, cantidad_mesas FROM dia_d_puestos_votacion WHERE id = ? AND aspirante_id = ?`, [puestoIdPedido, await duenoDeLaCampana(req)])
      : await pool.query(`SELECT id, cantidad_mesas FROM dia_d_puestos_votacion WHERE nombre = ? AND aspirante_id = ?`, [puesto, await duenoDeLaCampana(req)]);
    const cantidadMesas = config ? config.cantidad_mesas : 0;
    const puestoId = config ? config.id : null;

    // Sin puesto resuelto se corta antes: `puesto_id = NULL` no devuelve
    // filas, y el endpoint diria que TODAS las mesas estan libres -- dos
    // testigos podrian quedar en la misma.
    //
    // COALESCE: el puesto/mesa del testigo vive en "estructura" cuando la
    // persona tiene otro cargo ademas (asi no se le pisa su lugar de
    // votacion real) y en "usuarios" cuando es testigo puro.
    let filas = [];
    if (puestoId !== null) {
      [filas] = await pool.query(
        `SELECT e.tipo_testigo,
                COALESCE(e.mesa_votacion, u.mesa_votacion) AS mesa_votacion,
                e.mesas_asignadas
         FROM estructura e JOIN usuarios u ON u.id = e.usuario_id
         WHERE e.cargo = 'testigo' AND COALESCE(e.puesto_id, u.puesto_id) = ? AND e.id != ?`,
        [puestoId, excluirEstructuraId]
      );
    }
    const ocupadas = new Set();
    for (const f of filas) {
      if (f.tipo_testigo === 'puesto') {
        (f.mesas_asignadas || []).forEach(m => ocupadas.add(Number(m)));
      } else if (f.mesa_votacion) {
        ocupadas.add(Number(f.mesa_votacion));
      }
    }
    const todas = Array.from({ length: cantidadMesas }, (_, i) => i + 1);
    res.json({
      cantidadMesas,
      mesasOcupadas: [...ocupadas].sort((a, b) => a - b),
      mesasDisponibles: todas.filter(m => !ocupadas.has(m))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error consultando las mesas disponibles.' });
  }
});

/**
 * Un testigo reporta el conteo de su mesa — puede reportar varias veces
 * para la misma mesa a lo largo de la jornada (ej. un parcial a mediodía y
 * el conteo final al cierre); no se sobrescribe nada, cada envío queda
 * como una fila nueva y el tablero del equipo de campaña siempre muestra
 * el más reciente por mesa. Admin/coordinador también pueden reportar,
 * por si necesitan corregir o registrar algo a nombre de un testigo.
 * La foto del E-14 y el total de votantes de la mesa son obligatorios: son
 * el respaldo real del conteo, no un dato de relleno.
 */
// `fields` y no `single`: además del E-14 —que es UNO y obligatorio— el
// testigo puede fotografiar otros documentos (acta de escrutinio, una
// reclamación, la constancia de una novedad). El tope de 8 existe para que un
// dedo pegado al botón no llene el disco del servidor.
const MAX_DOCUMENTOS_REPORTE = 8;

/* ———————————————— ARCHIVOS DEL DÍA D ————————————————
   Las fotos nuevas caen en uploads/dia-d/ (URL `/uploads/dia-d/<archivo>`).
   Las de antes de esa carpeta están en la RAÍZ de uploads/ (URL
   `/uploads/<archivo>`). Todo lo que lee o borra archivos pasa por estas
   funciones y por eso acepta las dos ubicaciones. */

/** Rutas del disco donde puede estar el archivo de esa URL, en orden de preferencia. */
function rutasDelArchivoDiaD(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return [];
  const nombre = path.basename(url);
  if (!nombre || nombre === '.' || nombre === '..') return [];
  if (url.startsWith('/uploads/dia-d/')) return [path.join(UPLOAD_DIA_D_DIR, nombre)];
  // La raíz primero; la subcarpeta de respaldo por si alguien movió el archivo.
  return [path.join(UPLOAD_DIR, nombre), path.join(UPLOAD_DIA_D_DIR, nombre)];
}

/** Borra los archivos de esas URLs. Mejor esfuerzo: un archivo ya ausente no es un error. */
async function borrarArchivosDiaD(urls) {
  let borrados = 0;
  for (const url of [...new Set((urls || []).filter(Boolean))]) {
    for (const ruta of rutasDelArchivoDiaD(url)) {
      try {
        await fs.promises.unlink(ruta);
        borrados++;
        break;
      } catch (err) {
        if (err.code !== 'ENOENT') console.error('No se pudo borrar el archivo del Día D', ruta, err.code || err.message);
      }
    }
  }
  return borrados;
}

/** Borra lo que multer acaba de guardar cuando el reporte no se guardó. */
async function borrarArchivosSubidos(archivos) {
  for (const f of archivos || []) {
    if (!f || !f.path) continue;
    try { await fs.promises.unlink(f.path); }
    catch (err) { if (err.code !== 'ENOENT') console.error('No se pudo descartar la subida', f.path, err.code || err.message); }
  }
}

/** Texto comparable: sin tildes, sin mayúsculas, espacios colapsados. */
function normalizarTexto(t) {
  return String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

function mesasComoLista(valor) {
  let v = valor;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch (_) { v = []; } }
  return Array.isArray(v) ? v.map(Number).filter(n => Number.isInteger(n) && n > 0) : [];
}

/**
 * Un testigo (o un líder que entró «como testigo») reporta SOLO la mesa que
 * tiene asignada. Antes el servidor aceptaba cualquier puesto y cualquier mesa
 * y el último reporte de una mesa anula al anterior: bastaba equivocarse de
 * número —o querer hacerlo— para pisar el resultado de otro testigo.
 *
 * De dónde sale lo asignado: igual que en /mi-lugar-votacion, de `estructura`
 * (si la persona tiene otro cargo además) o de `usuarios` (testigo puro).
 * El puesto se compara por id y, si el id de su ficha viene de otra lista de
 * puestos (la madre y cada aspirante tienen la suya), por el nombre.
 */
async function mesaAsignadaAlTestigo(usuarioId, puestoFila, textoPuesto, mesa) {
  const [[a]] = await pool.query(
    `SELECT e.tipo_testigo, e.mesas_asignadas,
            COALESCE(e.puesto_id, u.puesto_id)             AS puesto_id,
            COALESCE(e.puesto_votacion, u.puesto_votacion) AS puesto_votacion,
            COALESCE(e.mesa_votacion, u.mesa_votacion)     AS mesa_votacion
       FROM usuarios u
       LEFT JOIN estructura e ON e.usuario_id = u.id AND e.cargo = 'testigo'
      WHERE u.id = ?`, [usuarioId]);
  if (!a) return false;
  const mesas = a.tipo_testigo === 'puesto'
    ? mesasComoLista(a.mesas_asignadas)
    : (Number(a.mesa_votacion) > 0 ? [Number(a.mesa_votacion)] : []);
  if (!mesas.includes(mesa)) return false;
  if (puestoFila) {
    return (a.puesto_id != null && Number(a.puesto_id) === puestoFila.id)
        || normalizarTexto(a.puesto_votacion) === normalizarTexto(puestoFila.nombre);
  }
  return normalizarTexto(a.puesto_votacion) === normalizarTexto(textoPuesto);
}

router.post('/reportes', requireRole('testigo', 'admin', 'coordinador'),
  uploadDiaD.fields([{ name: 'foto_e14', maxCount: 1 }, { name: 'documentos', maxCount: MAX_DOCUMENTOS_REPORTE }]),
  async (req, res) => {
  const b = req.body;
  // Con `fields`, multer entrega req.files como un objeto por campo: el E-14
  // ya no está en req.file. Dejarlo así habría hecho que TODO reporte se
  // rechazara por "falta la foto" aunque viniera.
  const archivoE14 = req.files && req.files.foto_e14 && req.files.foto_e14[0];
  const archivosDocumentos = (req.files && req.files.documentos) || [];
  const subidas = [...(archivoE14 ? [archivoE14] : []), ...archivosDocumentos];

  /* TODA SALIDA SIN GUARDAR BORRA LO QUE MULTER YA ESCRIBIÓ. Multer guarda las
     fotos antes de que corra una sola línea de este manejador; si el reporte se
     rechaza —o es un reintento ya guardado—, esos archivos quedarían en disco
     sin reporte que los reclame. */
  const rechazar = async (estado, error) => {
    await borrarArchivosSubidos(subidas);
    return res.status(estado).json({ error });
  };

  let conexion;
  let claveBloqueoMesa = null;   // nombre del GET_LOCK de esta mesa, si se tomó
  try {
    // Reintento idempotente: el celular guarda el reporte cuando no hay señal
    // y lo reintenta solo más tarde — si el mismo envío llega dos veces, esto
    // evita duplicar el reporte (un testigo SÍ puede reportar la misma mesa
    // más de una vez a propósito — parcial y luego final — pero eso siempre
    // trae un cliente_uuid distinto; acá solo se ataja el reintento exacto
    // del mismo envío). Sin cliente_uuid sigue de largo como siempre.
    if (b.cliente_uuid) {
      try {
        const [[yaExiste]] = await pool.query(`SELECT id FROM dia_d_reportes WHERE cliente_uuid = ?`, [b.cliente_uuid]);
        if (yaExiste) {
          await borrarArchivosSubidos(subidas);
          return res.json({ ok: true, id: yaExiste.id, yaExistia: true });
        }
      } catch (err) {
        console.error('Error verificando cliente_uuid (se sigue con el registro normal):', err);
      }
    }

    if (!b.puesto_votacion || !String(b.puesto_votacion).trim()) {
      return rechazar(400, 'El puesto de votación es obligatorio.');
    }
    const textoPuesto = String(b.puesto_votacion).trim();
    const dueno = await duenoDeLaCampana(req);
    const esTestigo = req.session.usuario.rol === 'testigo';

    /* EL PUESTO SE RESUELVE EN EL SERVIDOR, contra la lista de ESTA campaña.
       Antes se guardaba el `puesto_id` que mandaba el cliente sin comprobarlo:
       el de otra campaña, o uno inventado, quedaba grabado como si fuera
       válido. Ahora el id solo vale si pertenece a la lista de la campaña; si
       no, se busca por el nombre; y si tampoco cruza, el puesto es «fuera de
       lista».

       Lo que se guarda en `puesto_votacion` es el nombre de la lista, no el
       texto que escribió el cliente: el tablero identifica la mesa por ese
       texto, y dos escrituras del mismo puesto serían dos mesas distintas.

       El id sigue siendo OPCIONAL a propósito, y no se puede volver
       obligatorio: un reporte encolado sin señal ANTES de esta versión llega
       DESPUÉS y solo trae el texto; y el testigo puede estar en un puesto que
       la siembra no incluyó, y para eso existe la salida «fuera de lista». */
    let puestoFila = null;
    const idDelCliente = Number(b.puesto_id) || 0;
    if (idDelCliente) {
      [[puestoFila]] = await pool.query(
        `SELECT id, nombre, cantidad_mesas FROM dia_d_puestos_votacion WHERE id = ? AND aspirante_id = ?`,
        [idDelCliente, dueno]);
    }
    if (!puestoFila) {
      [[puestoFila]] = await pool.query(
        `SELECT id, nombre, cantidad_mesas FROM dia_d_puestos_votacion WHERE nombre = ? AND aspirante_id = ?`,
        [textoPuesto, dueno]);
    }
    puestoFila = puestoFila || null;

    // Quien reporta por la coordinación solo puede hacerlo sobre un puesto que
    // exista en la lista: la salida «fuera de lista» es para el testigo que
    // está en el sitio y no encuentra el suyo.
    if (!esTestigo && !puestoFila) {
      return rechazar(400, 'El puesto no existe en la lista de puestos de esta campaña.');
    }

    // Se marca para revisión lo que no cruza con ningún puesto de la lista:
    // o el testigo usó la salida de emergencia, o el nombre viene de una
    // fuente vieja. En los dos casos alguien tiene que mirarlo.
    // Se compara contra los valores verdaderos EXPLÍCITAMENTE. El reporte
    // llega como multipart, así que todo es texto — y la cadena '0' es
    // *verdadera* en JavaScript. Un `b.puesto_fuera_de_lista ? 1 : 0` marcaba
    // para revisión hasta los reportes correctos, y la lista de revisión
    // habría quedado con todo adentro, que es igual a no tenerla.
    const marcadoPorElCliente = ['1', 1, true, 'true'].includes(b.puesto_fuera_de_lista);
    const fueraDeLista = !puestoFila || marcadoPorElCliente;

    const mesaTexto = String(b.mesa_votacion == null ? '' : b.mesa_votacion).trim();
    if (!mesaTexto) return rechazar(400, 'El número de mesa es obligatorio.');
    if (!/^\d{1,6}$/.test(mesaTexto) || Number(mesaTexto) < 1) {
      return rechazar(400, 'El número de mesa debe ser un número entero mayor que 0.');
    }
    const mesa = Number(mesaTexto);

    /* LA MESA TIENE QUE EXISTIR EN EL PUESTO: de 1 a su cantidad de mesas. Vale
       para todos, también para el testigo. Un puesto con cantidad 0 es uno al
       que nadie le configuró las mesas: ahí el rango no significa nada y
       rechazar bloquearía al testigo el día de la elección, que es peor que
       aceptar. Se deja pasar y el reporte queda con una alerta. */
    if (puestoFila && puestoFila.cantidad_mesas > 0 && mesa > puestoFila.cantidad_mesas) {
      return rechazar(400, `La mesa ${mesa} no existe en este puesto: tiene ${puestoFila.cantidad_mesas} mesas (de la 1 a la ${puestoFila.cantidad_mesas}).`);
    }

    if (esTestigo && !(await mesaAsignadaAlTestigo(req.session.usuario.id, puestoFila, textoPuesto, mesa))) {
      return rechazar(403, 'Esta mesa no está asignada a ti.');
    }

    /* REEMPLAZAR UNA MESA YA REPORTADA.
       El tablero se queda con el último reporte de cada mesa, y quien llega
       hasta aquí ya pasó la comprobación de arriba: o es la coordinación, o es
       el testigo ASIGNADO HOY a esa mesa. Los dos pueden reemplazar el reporte
       anterior —lo haya enviado quien lo haya enviado—, y el anterior no se
       borra: sigue en el historial.

       Esto cambió respecto de la primera versión, que devolvía 409 si el último
       reporte era de otra persona. Mal pensado para el día de la elección: si
       la coordinación reportó una mesa en nombre del testigo, o la mesa cambió
       de testigo a media jornada, el testigo asignado se quedaba sin poder
       corregir su propia mesa. Quien NO está asignado ni es de la coordinación
       no llega a este punto: ya recibió su 403.

       Por eso un «fuera de lista» tampoco pisa el reporte de un testigo ajeno:
       para llegar aquí tuvo que ser el puesto y la mesa asignados a ESA persona,
       y la misma comprobación vale para el nombre escrito a mano. */
    const nombreDelPuesto = puestoFila ? puestoFila.nombre : textoPuesto;

    /* EL TOTAL DE VOTANTES SOLO SE EXIGE EN LA CAMPAÑA MADRE. En la de un
       aspirante ese campo no existe en su formulario, porque su E-14 no lo trae
       así: cuenta votos por agrupación política, no votantes de la mesa. Si la
       guarda siguiera siendo general, el reporte se rechazaría con un 400 pidiendo
       un dato que la pantalla nunca mostró — el peor error posible el día de la
       elección, porque el testigo no tendría forma de arreglarlo.

       La columna admite NULL y `/resumen` suma con COALESCE, así que un reporte
       sin ese dato no rompe ningún conteo: solo no aporta a «Total votantes
       reportados», que es exactamente lo que corresponde. */
    const sinTotal = b.total_votantes_mesa === undefined || b.total_votantes_mesa === null
      || String(b.total_votantes_mesa).trim() === '';
    if (dueno === 0 && sinTotal) {
      return rechazar(400, 'El total de votantes en la mesa es obligatorio.');
    }
    const totalVotantes = sinTotal ? null : Number(b.total_votantes_mesa);
    if (totalVotantes !== null && (!Number.isInteger(totalVotantes) || totalVotantes < 0)) {
      return rechazar(400, 'El total de votantes en la mesa debe ser un número entero mayor o igual a 0.');
    }
    if (!archivoE14) {
      return rechazar(400, 'La foto del E-14 es obligatoria.');
    }

    // Los votos viajan como un solo campo de texto con JSON adentro (el
    // formulario es multipart por la foto, así que no se puede mandar un
    // array anidado como campos sueltos): [{ nombre, votos }, ...], uno por
    // candidato mostrado en el formulario.
    let votosPorCandidato = [];
    if (b.votos_json) {
      try {
        votosPorCandidato = JSON.parse(b.votos_json);
      } catch (err) {
        return rechazar(400, 'Los votos por candidato llegaron en un formato inválido.');
      }
    }
    if (!Array.isArray(votosPorCandidato) || !votosPorCandidato.length) {
      return rechazar(400, 'Debe reportar los votos de al menos un candidato.');
    }
    for (const item of votosPorCandidato) {
      if (!item || !String(item.nombre || '').trim()) {
        return rechazar(400, 'Cada candidato reportado debe tener nombre.');
      }
      if (item.votos === '' || item.votos === undefined || item.votos === null || !Number.isInteger(Number(item.votos)) || Number(item.votos) < 0) {
        return rechazar(400, `Los votos de "${item.nombre}" deben ser un número entero mayor o igual a 0.`);
      }
    }

    /* LAS ALERTAS LAS PONE EL SERVIDOR, y NO rechazan nada. Un E-14 mal sumado
       es exactamente lo que la campaña necesita ver para reclamar: devolverle
       un error al testigo lo dejaría sin forma de reportarlo. El aviso del
       celular puede seguir existiendo, pero es solo una cortesía —se puede
       esquivar y no corre en las campañas de aspirante—; la marca que cuenta
       es esta.
         suma_distinta     la suma de los votos reportados no es el total de
                           votantes de la mesa (solo si el reporte trae total)
         fuera_de_lista    el puesto no cruzó con la lista de la campaña
         enviado_por_staff lo mandó la coordinación, no el testigo
         puesto_sin_mesas  el puesto no tiene cantidad de mesas configurada,
                           así que no se pudo comprobar el rango */
    const sumaVotos = votosPorCandidato.reduce((s, i) => s + Number(i.votos), 0);
    const alertas = [];
    if (totalVotantes !== null && sumaVotos !== totalVotantes) alertas.push('suma_distinta');
    if (fueraDeLista) alertas.push('fuera_de_lista');
    if (!esTestigo) alertas.push('enviado_por_staff');
    if (puestoFila && !(puestoFila.cantidad_mesas > 0)) alertas.push('puesto_sin_mesas');

    const fotoE14Url = `/uploads/dia-d/${archivoE14.filename}`;
    // EL REPORTE Y SUS VOTOS SE GUARDAN JUNTOS O NO SE GUARDAN.
    //
    // Antes eran un INSERT del reporte y luego un INSERT suelto por candidato,
    // todos fuera de transacción. Si el proceso moría a mitad del bucle —o
    // fallaba un solo INSERT—, quedaba un reporte con VOTOS INCOMPLETOS: le
    // faltan candidatos, pero se ve igual de válido que cualquier otro. En el
    // conteo del Día D eso no es un error visible, es un resultado equivocado.
    //
    // Los votos van además en un solo INSERT de varias filas: menos viajes a
    // la base en el momento de más carga de la jornada.
    /* LA CONEXIÓN SE PIDE DENTRO DEL `try`. Fuera, si el pool está agotado o
       MySQL no responde, la promesa se rechaza donde no la ve ningún `catch`:
       Express 4 no envuelve los manejadores `async`, así que muere en el
       `unhandledRejection` de app.js, que solo la imprime. No se envía NINGUNA
       respuesta y el botón se queda girando hasta que corte Nginx. */
    conexion = await pool.getConnection();

    /* UN SOLO ENVÍO A LA VEZ POR MESA. «El último reporte» es el de mayor `id`,
       y el `id` lo asigna MySQL al insertar, no al confirmar: dos envíos
       simultáneos de la misma mesa podían numerarse en un orden y confirmarse en
       el contrario, y el tablero mostraría como vigente el que llegó primero.
       Un bloqueo con nombre (GET_LOCK) por campaña, puesto y mesa los pone en
       fila y los hace confirmar en el orden en que se numeran.

       GET_LOCK y no `SELECT … FOR UPDATE`: sobre una mesa que todavía no tiene
       ningún reporte, FOR UPDATE toma un bloqueo de hueco, y dos envíos que lo
       toman a la vez se bloquean entre sí al insertar —un deadlock, y MySQL
       mata a uno—. El bloqueo con nombre no tiene ese problema.

       Es por conexión y sobrevive al COMMIT: se suelta a mano en el `finally`,
       ANTES de devolver la conexión al pool; si no, la siguiente petición que
       reciba esa conexión heredaría el bloqueo. 10 s de espera: pasado ese
       tiempo se responde 503 y el celular lo reintenta. */
    claveBloqueoMesa = 'diad_' + crypto.createHash('sha1')
      .update(`${dueno}|${normalizarTexto(nombreDelPuesto)}|${mesa}`).digest('hex');
    const [[bloqueo]] = await conexion.query('SELECT GET_LOCK(?, 10) AS tomado', [claveBloqueoMesa]);
    if (Number(bloqueo.tomado) !== 1) {
      claveBloqueoMesa = null;
      return rechazar(503, 'Otro envío de esta misma mesa está en curso. Intenta de nuevo en unos segundos.');
    }

    await conexion.beginTransaction();

    // votos_candidato se mantiene por compatibilidad con el resumen del
    // tablero: son los votos del candidato propio de la campaña dentro de
    // la lista que mandó el testigo (si no aparece ahí, queda en null).
    const nombrePropio = (await nombreDelCandidatoPropio(req, conexion)).toLowerCase();
    const votoPropio = votosPorCandidato.find(v => String(v.nombre).trim().toLowerCase() === nombrePropio);
    const votosCandidato = votoPropio ? Number(votoPropio.votos) : null;

    const [result] = await conexion.query(
      `INSERT INTO dia_d_reportes
       (testigo_id, departamento, municipio, puesto_votacion, puesto_id, puesto_fuera_de_lista, mesa_votacion, votos_candidato, total_votantes_mesa, novedad, foto_e14_url, cliente_uuid, alertas)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [req.session.usuario.id,
       b.departamento || null, b.municipio || null,
       nombreDelPuesto, puestoFila ? puestoFila.id : null, fueraDeLista ? 1 : 0, mesa,
       votosCandidato,
       totalVotantes,
       b.novedad || null, fotoE14Url, b.cliente_uuid || null,
       alertas.length ? alertas.join(',') : null]
    );

    /* EL BLOQUE DE CADA RENGLÓN SE GUARDA AL REPORTAR. Lo manda el formulario del
       celular (`grupo`, el bloque de la fila que el testigo llenó); si no viene —un teléfono
       con la página vieja, o un reporte que estaba en la cola sin señal— se deduce de la hoja
       de candidatos de ESTA campaña por nombre; y si tampoco cruza, queda NULL (los
       consolidados lo siguen deduciendo por nombre, como con los reportes anteriores). */
    const [hoja] = await conexion.query(
      `SELECT nombre, grupo FROM dia_d_candidatos WHERE aspirante_id = ?`, [dueno]);
    const grupoDeLaHoja = new Map(hoja.map(h => [normalizarTexto(h.nombre), h.grupo]));
    await conexion.query(
      `INSERT INTO dia_d_reporte_votos (reporte_id, candidato_nombre, votos, grupo) VALUES ?`,
      [votosPorCandidato.map(item => [
        result.insertId, String(item.nombre).trim(), Number(item.votos),
        grupoValido(item.grupo) || grupoDeLaHoja.get(normalizarTexto(item.nombre)) || null,
      ])]
    );

    // Los otros documentos van en la MISMA transacción que el reporte, por lo
    // mismo que los votos: un reporte guardado a medias —con acta pero sin sus
    // anexos, o al revés— es peor que uno que no se guardó, porque nadie sabe
    // que falta algo.
    if (archivosDocumentos.length) {
      // La descripción de cada uno viaja en un campo paralelo, en el mismo
      // orden en que se subieron los archivos.
      const descripciones = (() => {
        try { return JSON.parse(b.documentos_descripciones || '[]'); } catch (_) { return []; }
      })();
      await conexion.query(
        `INSERT INTO dia_d_reporte_documentos (reporte_id, url, descripcion, orden) VALUES ?`,
        [archivosDocumentos.map((f, i) => [
          result.insertId,
          `/uploads/dia-d/${f.filename}`,
          (descripciones[i] || '').toString().trim().slice(0, 150) || null,
          i + 1,
        ])]
      );
    }

    await conexion.commit();
    res.json({ ok: true, id: result.insertId, alertas });
  } catch (err) {
    /* El rollback va protegido: si lo que falló fue la conexión misma —MySQL
       reiniciado, `wait_timeout`, un KILL— también lanza, y sin esto el
       `res.status(500)` de abajo no llegaría a ejecutarse nunca. */
    if (conexion) { try { await conexion.rollback(); } catch (_) { /* la conexión ya no sirve */ } }
    if (err.code === 'ER_DUP_ENTRY' && b.cliente_uuid) {
      const [[existente]] = await pool.query(`SELECT id FROM dia_d_reportes WHERE cliente_uuid = ?`, [b.cliente_uuid]).catch(() => [[null]]);
      if (existente) {
        await borrarArchivosSubidos(subidas);
        return res.json({ ok: true, id: existente.id, yaExistia: true });
      }
    }
    console.error(err);
    await borrarArchivosSubidos(subidas);
    if (!res.headersSent) res.status(500).json({ error: 'Error guardando el reporte.' });
  } finally {
    if (conexion) {
      // El bloqueo se suelta ANTES de devolver la conexión al pool (ver arriba).
      if (claveBloqueoMesa) {
        try { await conexion.query('SELECT RELEASE_LOCK(?)', [claveBloqueoMesa]); }
        catch (_) { /* si la conexión murió, MySQL ya liberó el bloqueo */ }
      }
      conexion.release();
    }
  }
});

/** Historial de reportes ya enviados por el propio testigo — para que vea qué mesas ya reportó y pueda actualizar. */
router.get('/mis-reportes', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT * FROM dia_d_reportes WHERE testigo_id = ? ORDER BY created_at DESC`,
      [req.session.usuario.id]
    );
    if (rows.length) {
      const [votos] = await pool.query(
        `SELECT reporte_id, candidato_nombre, votos FROM dia_d_reporte_votos WHERE reporte_id IN (?)`,
        [rows.map(r => r.id)]
      );
      const votosPorReporte = new Map();
      votos.forEach(v => {
        if (!votosPorReporte.has(v.reporte_id)) votosPorReporte.set(v.reporte_id, []);
        votosPorReporte.get(v.reporte_id).push({ nombre: v.candidato_nombre, votos: v.votos });
      });
      rows.forEach(r => { r.votos_por_candidato = votosPorReporte.get(r.id) || []; });

      // Los otros documentos, en una sola consulta para todos los reportes:
      // uno por reporte convertiria un listado de 50 en 51 viajes a la base.
      const [docs] = await pool.query(
        `SELECT id, reporte_id, url, descripcion FROM dia_d_reporte_documentos
          WHERE reporte_id IN (?) ORDER BY reporte_id, orden`,
        [rows.map(r => r.id)]
      );
      const docsPorReporte = new Map();
      docs.forEach(d => {
        if (!docsPorReporte.has(d.reporte_id)) docsPorReporte.set(d.reporte_id, []);
        docsPorReporte.get(d.reporte_id).push({ id: d.id, url: d.url, descripcion: d.descripcion });
      });
      rows.forEach(r => { r.documentos = docsPorReporte.get(r.id) || []; });
    }
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error consultando tus reportes.' });
  }
});

/**
 * Tablero del equipo de campaña: el reporte MÁS RECIENTE de cada mesa
 * (no la suma de todos los envíos de esa mesa, para no contar dos veces un
 * parcial y su corrección posterior), más el listado completo para ver el
 * historial de cada una si hace falta revisar algo.
 */
router.get('/reportes', requireRole('admin', 'coordinador', 'aspirante'), async (req, res) => {
  try {
    const aDentro = await acotaJornada(req, 'testigo_id');
    const aFuera  = await acotaJornada(req, 'r.testigo_id');
    const [ultimosPorMesa] = await pool.query(`
      SELECT r.*, u.nombre AS testigo_nombre,
        (SELECT COALESCE(SUM(v.votos), 0) FROM dia_d_reporte_votos v WHERE v.reporte_id = r.id) AS total_votos_mesa
      FROM dia_d_reportes r
      JOIN usuarios u ON u.id = r.testigo_id
      INNER JOIN (
        -- LA MESA SE IDENTIFICA POR EL NOMBRE DEL PUESTO, y esto es lo que
        -- hace que un reporte corregido anule al anterior. Cuando un testigo
        -- vuelve a enviar la misma mesa, el MAX(id) se queda con el último y
        -- el primero deja de contar. Esa es la regla, y este es el sitio donde
        -- se implementa: las otras cuatro consultas la repiten.
        --
        -- ANTES LA CLAVE ERA COALESCE(CAST(puesto_id AS CHAR),
        -- puesto_votacion): el id cuando lo había, el texto si no. Suena más
        -- robusto y es justo lo contrario, porque MEZCLA DOS NUMERACIONES en la
        -- misma columna. Un reporte guardado sin puesto_id y su propia
        -- corrección guardada con él caen en grupos distintos, los dos
        -- sobreviven, y la anulación NO OCURRE.
        --
        -- No es hipotético. En campanadepruebamunicipal los reportes 25 y 28
        -- son la mesa 2 del mismo puesto —el 28 corrige al 25 catorce horas
        -- después— y el tablero contaba los dos: 50 votantes de más repartidos
        -- entre siete candidatos, con el propio pasando de 125 a 155. Sin
        -- error, sin aviso, y con una cifra perfectamente creíble.
        --
        -- EL NOMBRE ES SEGURO COMO CLAVE, medido antes de cambiarlo: dentro de
        -- una campaña uq_puesto_nombre impide que dos puestos se llamen
        -- igual, los reportes siempre traen el texto, y los 56 nombres que sí
        -- se repiten ENTRE campañas no pueden mezclarse porque esta subconsulta
        -- ya va acotada a los testigos de una sola.
        --
        -- Lo que se pierde: si un puesto se renombrara a mitad de la jornada,
        -- los reportes de antes y de después quedarían en grupos distintos. Es
        -- el riesgo que la clave vieja intentaba cubrir — y para cubrir un
        -- renombre que nadie hace el día de la elección, rompía la anulación en
        -- todas las mesas reportadas antes de que existiera puesto_id.
        SELECT puesto_votacion AS clave_puesto,
               mesa_votacion, MAX(id) AS ultimo_id
        FROM dia_d_reportes
        ${aDentro ? 'WHERE ' + aDentro.sql : ''}
        GROUP BY clave_puesto, mesa_votacion
      ) mas_reciente ON mas_reciente.ultimo_id = r.id
      ${aFuera ? 'WHERE ' + aFuera.sql : ''}
      ORDER BY r.created_at DESC
    `, [...(aDentro ? aDentro.valores : []), ...(aFuera ? aFuera.valores : [])]);
    const [historialCompleto] = await pool.query(`
      SELECT r.*, u.nombre AS testigo_nombre
      FROM dia_d_reportes r
      JOIN usuarios u ON u.id = r.testigo_id
      ${aFuera ? 'WHERE ' + aFuera.sql : ''}
      ORDER BY r.created_at DESC
      LIMIT 300
    `, aFuera ? aFuera.valores : []);
    // Los otros documentos de TODOS los reportes de las dos tablas, en una
    // sola consulta. Pedirlos por reporte convertiria este tablero —que se
    // recarga solo durante la jornada— en decenas de viajes a la base.
    const idsReportes = [...new Set([...ultimosPorMesa, ...historialCompleto].map(r => r.id))];
    if (idsReportes.length) {
      const [docs] = await pool.query(
        `SELECT id, reporte_id, url, descripcion FROM dia_d_reporte_documentos
          WHERE reporte_id IN (?) ORDER BY reporte_id, orden`, [idsReportes]);
      const porReporte = new Map();
      docs.forEach(d => {
        if (!porReporte.has(d.reporte_id)) porReporte.set(d.reporte_id, []);
        porReporte.get(d.reporte_id).push({ id: d.id, url: d.url, descripcion: d.descripcion });
      });
      [...ultimosPorMesa, ...historialCompleto].forEach(r => { r.documentos = porReporte.get(r.id) || []; });
    }

    res.json({ mesas: ultimosPorMesa, historial: historialCompleto });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error consultando los reportes del Día D.' });
  }
});

/** Consolidado para las tarjetas del tablero — usa el mismo criterio de "reporte más reciente por mesa" que /reportes. */
router.get('/resumen', requireRole('admin', 'coordinador', 'aspirante'), async (req, res) => {
  try {
    const aDentro = await acotaJornada(req, 'testigo_id');
    const aFuera  = await acotaJornada(req, 'r.testigo_id');
    const [[resumen]] = await pool.query(`
      SELECT
        COUNT(*) AS mesas_reportando,
        COALESCE(SUM(votos_candidato), 0) AS total_votos_candidato,
        COALESCE(SUM(total_votantes_mesa), 0) AS total_votantes,
        SUM(CASE WHEN novedad IS NOT NULL AND novedad != '' THEN 1 ELSE 0 END) AS mesas_con_novedad
      FROM dia_d_reportes r
      INNER JOIN (
        -- Misma regla que en /reportes: la mesa se identifica por el NOMBRE
        -- del puesto, y el último reporte anula al anterior. El porqué de que
        -- la clave no sea puesto_id está explicado allí.
        SELECT puesto_votacion AS clave_puesto,
               mesa_votacion, MAX(id) AS ultimo_id
        FROM dia_d_reportes
        ${aDentro ? 'WHERE ' + aDentro.sql : ''}
        GROUP BY clave_puesto, mesa_votacion
      ) mas_reciente ON mas_reciente.ultimo_id = r.id
      ${aFuera ? 'WHERE ' + aFuera.sql : ''}
    `, [...(aDentro ? aDentro.valores : []), ...(aFuera ? aFuera.valores : [])]);
    // Total de mesas de la jornada: la suma de "Cantidad de mesas" de todos
    // los puestos configurados en Configuración → Día D → Puestos de
    // votación — es la referencia contra la que se mide qué tanto se ha
    // reportado, no una cuenta de reportes.
    const [[{ total_mesas: totalMesas }]] = await pool.query(
      `SELECT COALESCE(SUM(cantidad_mesas), 0) AS total_mesas FROM dia_d_puestos_votacion WHERE aspirante_id = ?`,
      [await duenoDeLaCampana(req)]);
    res.json({
      mesasReportando: resumen.mesas_reportando,
      totalMesas: Number(totalMesas),
      totalVotosCandidato: Number(resumen.total_votos_candidato),
      totalVotantes: Number(resumen.total_votantes),
      mesasConNovedad: Number(resumen.mesas_con_novedad)
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error generando el resumen del Día D.' });
  }
});

/**
 * Votos totales por candidato, para el gráfico de barras y su tabla en el
 * tablero del Día D. Usa el mismo criterio de "reporte más reciente por
 * mesa" que /reportes y /resumen, para no contar dos veces un parcial y su
 * corrección posterior. Incluye a TODOS los candidatos configurados aunque
 * todavía no tengan ningún voto reportado (aparecen con 0).
 *
 * AQUI EL PROPIO SI VA DE PRIMERO, y no se contradice con lo de arriba. El
 * formulario del testigo copia un E-14 y tiene que ir en el orden del tarjetón;
 * este tablero es de la campaña y lo primero que quiere ver es cómo va lo suyo.
 * Son dos pantallas con dos trabajos distintos.
 *
 * La diferencia es que ahora esto depende de que el candidato ESTE en la hoja:
 * se reconoce cruzando su nombre con el que devuelve `nombreDelCandidatoPropio`
 * —la configuración de la campaña para la madre, el nombre del aspirante para
 * su rama—. Si no está agregado, o está escrito distinto, no se resalta y el
 * gráfico queda ordenado solo por votos: sin error y sin hueco.
 */
router.get('/resumen-candidatos', requireRole('admin', 'coordinador', 'aspirante'), async (req, res) => {
  try {
    const aDentro = await acotaJornada(req, 'testigo_id');
    const aFuera  = await acotaJornada(req, 'r.testigo_id');
    const nombresCandidatos = await obtenerCandidatosParaReporte(req);
    const nombrePropio = await nombreDelCandidatoPropio(req);

    const [filas] = await pool.query(`
      SELECT v.candidato_nombre, COALESCE(SUM(v.votos), 0) AS votos
      FROM dia_d_reporte_votos v
      INNER JOIN (
        SELECT r.id
        FROM dia_d_reportes r
        INNER JOIN (
          -- Misma regla que arriba: la mesa se identifica por el NOMBRE del
          -- puesto (ver el comentario de /reportes).
          SELECT puesto_votacion AS clave_puesto,
                 mesa_votacion, MAX(id) AS ultimo_id
          FROM dia_d_reportes
          ${aDentro ? 'WHERE ' + aDentro.sql : ''}
          GROUP BY clave_puesto, mesa_votacion
        ) mas_reciente ON mas_reciente.ultimo_id = r.id
        ${aFuera ? 'WHERE ' + aFuera.sql : ''}
      ) reportes_vigentes ON reportes_vigentes.id = v.reporte_id
      GROUP BY v.candidato_nombre
    `, [...(aDentro ? aDentro.valores : []), ...(aFuera ? aFuera.valores : [])]);

    const votosPorNombre = new Map();
    filas.forEach(f => votosPorNombre.set(f.candidato_nombre.trim().toLowerCase(), Number(f.votos)));

    const resultado = nombresCandidatos.map(nombre => ({
      nombre,
      votos: votosPorNombre.get(nombre.trim().toLowerCase()) || 0,
      esPropio: !!nombrePropio && nombre.trim().toLowerCase() === nombrePropio.toLowerCase()
    }));

    const propio = resultado.filter(r => r.esPropio);
    const resto = resultado.filter(r => !r.esPropio).sort((a, b) => b.votos - a.votos);

    res.json([...propio, ...resto]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error generando el resumen por candidato.' });
  }
});

/**
 * DONDE LE FUE MEJOR Y PEOR A UN CANDIDATO — por puesto y por mesa.
 *
 * Responde la pregunta con la que se decide dónde volver a pisar: en qué
 * puestos sacó más y en cuáles menos, y dentro de ellos qué mesas.
 *
 * UNA SOLA CONSULTA, A NIVEL DE MESA, y el total por puesto se suma aquí en
 * JavaScript. Podrían ser dos `GROUP BY` distintos, pero entonces las dos
 * tablas de la pantalla saldrían de dos consultas que pueden discrepar el día
 * que alguien toque una y no la otra — y discrepar en silencio, porque las dos
 * seguirían dando números creíbles. Sumadas de la misma lista no pueden.
 *
 * MISMA REGLA DE «ÚLTIMO REPORTE POR MESA» que /reportes, /resumen y
 * /resumen-candidatos: un parcial y su corrección posterior son la misma mesa,
 * y contar los dos inflaría justo el sitio donde más se corrigió.
 *
 * SOLO SALEN LAS MESAS DONDE EL CANDIDATO APARECE EN EL DESGLOSE. Un cero
 * reportado es un dato —"lo miraron y no sacó nada"— y cuenta para el peor
 * puesto. Una mesa donde el testigo no lo listó NO es un cero: es que no se
 * sabe, y meterla como cero pondría el peor resultado en el sitio donde
 * simplemente se reportó incompleto. Por eso la pantalla muestra también en
 * cuántas mesas hay dato, para que el promedio se lea con eso delante.
 */
router.get('/rendimiento-candidato', requireRole('admin', 'coordinador', 'aspirante'), async (req, res) => {
  const candidato = String(req.query.candidato || '').trim();
  if (!candidato) return res.status(400).json({ error: 'Indica el candidato.' });
  try {
    const aDentro = await acotaJornada(req, 'testigo_id');
    const aFuera  = await acotaJornada(req, 'r.testigo_id');

    const [filas] = await pool.query(`
      SELECT r.puesto_votacion AS puesto,
             r.puesto_votacion AS clave_puesto,
             r.mesa_votacion AS mesa,
             v.votos AS votos,
             r.total_votantes_mesa AS votantes
      FROM dia_d_reporte_votos v
      INNER JOIN dia_d_reportes r ON r.id = v.reporte_id
      INNER JOIN (
        SELECT puesto_votacion AS clave_puesto,
               mesa_votacion, MAX(id) AS ultimo_id
        FROM dia_d_reportes
        ${aDentro ? 'WHERE ' + aDentro.sql : ''}
        GROUP BY clave_puesto, mesa_votacion
      ) mas_reciente ON mas_reciente.ultimo_id = r.id
      WHERE v.candidato_nombre = ?
      ${aFuera ? 'AND ' + aFuera.sql : ''}
    `, [...(aDentro ? aDentro.valores : []), candidato, ...(aFuera ? aFuera.valores : [])]);

    const porcentaje = (votos, votantes) =>
      votantes > 0 ? Math.round((votos * 1000) / votantes) / 10 : null;

    const porMesa = filas.map(f => ({
      puesto: f.puesto,
      mesa: Number(f.mesa),
      votos: Number(f.votos),
      votantes: f.votantes === null ? null : Number(f.votantes),
      porcentaje: porcentaje(Number(f.votos), Number(f.votantes))
    })).sort((a, b) => b.votos - a.votos || a.puesto.localeCompare(b.puesto) || a.mesa - b.mesa);

    const puestos = new Map();
    for (const f of filas) {
      if (!puestos.has(f.clave_puesto)) {
        puestos.set(f.clave_puesto, { puesto: f.puesto, mesas: 0, votos: 0, votantes: 0 });
      }
      const p = puestos.get(f.clave_puesto);
      p.mesas += 1;
      p.votos += Number(f.votos);
      p.votantes += Number(f.votantes || 0);
    }
    const porPuesto = [...puestos.values()]
      .map(p => ({ ...p, porcentaje: porcentaje(p.votos, p.votantes) }))
      .sort((a, b) => b.votos - a.votos || a.puesto.localeCompare(b.puesto));

    res.json({
      candidato,
      totalVotos: porMesa.reduce((a, m) => a + m.votos, 0),
      mesasConDato: porMesa.length,
      porPuesto,
      porMesa
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error generando el reporte por puesto de votación.' });
  }
});

/* ———————————————— FOTOS Y DOCUMENTOS DE UN REPORTE ————————————————
   Única puerta de entrada a los archivos del Día D (el acceso directo por
   /uploads está cerrado en app.js). Abre el archivo:
     · el testigo DUEÑO del reporte, o
     · admin, coordinador o aspirante, con el mismo alcance del tablero
       (`acotaJornada`): un coordinador de la campaña madre no abre las fotos
       de la rama de un aspirante, ni al revés.
   Un líder, un sublíder o cualquier otro rol recibe 403.
   Va por /api, así que acepta la cookie de sesión (escritorio) y el
   X-Device-Token (la PWA, que lo pide con pedirArchivoApp). */
async function reporteVisiblePara(req, reporteId) {
  const [[rep]] = await pool.query(
    `SELECT id, testigo_id, foto_e14_url FROM dia_d_reportes WHERE id = ?`, [reporteId]);
  if (!rep) return { estado: 404, error: 'Ese reporte ya no existe.' };
  const u = req.session.usuario;
  if (rep.testigo_id === u.id) return { rep };
  const esEquipo = ['admin', 'coordinador'].includes(u.rol) || !!req.sublicencia;
  if (!esEquipo) return { estado: 403, error: 'No tienes permisos para ver este archivo.' };
  const aFuera = await acotaJornada(req, 'r.testigo_id');
  const [[dentro]] = await pool.query(
    `SELECT r.id FROM dia_d_reportes r WHERE r.id = ? ${aFuera ? 'AND ' + aFuera.sql : ''}`,
    [reporteId, ...(aFuera ? aFuera.valores : [])]);
  if (!dentro) return { estado: 403, error: 'Ese reporte es de otra campaña.' };
  return { rep };
}

function enviarArchivoDiaD(res, url) {
  for (const ruta of rutasDelArchivoDiaD(url)) {
    if (fs.existsSync(ruta)) {
      return res.sendFile(ruta, {
        headers: { 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' }
      });
    }
  }
  return res.status(404).json({ error: 'El archivo ya no está en el servidor.' });
}

router.get('/reportes/:id/foto', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Reporte inválido.' });
  try {
    const r = await reporteVisiblePara(req, id);
    if (r.error) return res.status(r.estado).json({ error: r.error });
    if (!r.rep.foto_e14_url) return res.status(404).json({ error: 'Este reporte no tiene foto del E-14.' });
    enviarArchivoDiaD(res, r.rep.foto_e14_url);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo abrir la foto.' });
  }
});

router.get('/reportes/:id/documentos/:docId', async (req, res) => {
  const id = Number(req.params.id);
  const docId = Number(req.params.docId);
  if (!Number.isInteger(id) || id < 1 || !Number.isInteger(docId) || docId < 1) {
    return res.status(400).json({ error: 'Documento inválido.' });
  }
  try {
    const r = await reporteVisiblePara(req, id);
    if (r.error) return res.status(r.estado).json({ error: r.error });
    const [[doc]] = await pool.query(
      `SELECT url FROM dia_d_reporte_documentos WHERE id = ? AND reporte_id = ?`, [docId, id]);
    if (!doc) return res.status(404).json({ error: 'Ese documento no existe.' });
    enviarArchivoDiaD(res, doc.url);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo abrir el documento.' });
  }
});

/** Elimina un solo reporte — pide contraseña de administrador, como cualquier borrado en esta app. */
router.delete('/reportes/:id', requireRole('admin'), async (req, res) => {
  const autorizado = await verificarPasswordAdmin(req.body && req.body.password);
  if (!autorizado) {
    return res.status(403).json({ error: 'Contraseña de administrador incorrecta.' });
  }
  /* QUEDA CONSTANCIA, Y AQUÍ EL DATO NO SE PUEDE VOLVER A PEDIR.
     Un reporte del Día D es el conteo de una mesa en el momento en que se
     cerró: el testigo lo mandó desde el puesto y esa mesa no se vuelve a
     abrir. A diferencia de un votante o un evento, no hay forma de recoger el
     dato otra vez. Por eso el apunte guarda los números —votos y total de la
     mesa— y no solo el identificador: es lo más cerca de una copia que se
     puede dejar.

     Si había foto del E-14, se dice. El archivo sigue en `uploads/` después
     del borrado, así que saber que existía es saber que aún se puede
     recuperar la cifra. */
  /* LA CONEXIÓN SE PIDE DENTRO DEL `try`. Fuera, si el pool está agotado o
     MySQL no responde, la promesa se rechaza donde no la ve ningún `catch`:
     Express 4 no envuelve los manejadores `async`, así que muere en el
     `unhandledRejection` de app.js, que solo la imprime. No se envía NINGUNA
     respuesta y el botón se queda girando hasta que corte Nginx. Antes de
     este cambio la consulta iba dentro del try y una base caída salía como un
     500 legible; había que conservarlo. */
  let conexion;
  let archivosABorrar = [];
  try {
    conexion = await pool.getConnection();
    await conexion.beginTransaction();
    const [[rep]] = await conexion.query(
      `SELECT r.id, r.puesto_votacion, r.mesa_votacion, r.municipio,
              r.total_votantes_mesa, r.novedad, r.foto_e14_url,
              u.nombre AS testigo
         FROM dia_d_reportes r
         LEFT JOIN usuarios u ON u.id = r.testigo_id
        WHERE r.id = ?`, [req.params.id]);
    /* LOS VOTOS ESTÁN EN OTRA TABLA, y esta es la que el borrado se lleva por
       cascada. `dia_d_reportes.votos_candidato` guarda SOLO los votos del
       candidato propio, y queda NULL cuando el nombre del reporte no cruza con
       el del candidato de ESA campaña —una comparación de texto libre en
       minúsculas—. Quién es ese candidato lo decide `nombreDelCandidatoPropio`:
       la configuración de la campaña para la madre, el nombre del aspirante
       para su rama.

       Este comentario decía antes que el cruce era siempre contra
       `configuracion_campana.nombre_candidato` y que por eso «HOY todos los
       reportes tienen votos_candidato NULL». Las dos cosas dejaron de ser
       ciertas: la fuente cambió, y medido en campanadepruebamunicipal hay 4
       reportes con cifra y 2 con NULL —los 2 son de un testigo del aspirante,
       guardados antes de este arreglo—.

       Apuntar esa columna habría escrito «0 votos» en el momento exacto en que
       desaparecen los votos de todos los candidatos de esa mesa. El desglose
       real vive en `dia_d_reporte_votos`, se va con el reporte, y es lo que
       hay que copiar al apunte. */
    const [votosPorCandidato] = await conexion.query(
      `SELECT candidato_nombre, votos FROM dia_d_reporte_votos
        WHERE reporte_id = ? ORDER BY votos DESC, candidato_nombre`, [req.params.id]);
    if (!rep) {
      await conexion.rollback();
      return res.status(404).json({ error: 'No encontrado.' });
    }

    /* LOS DOCUMENTOS VAN CON EL REPORTE. La tabla no tiene llave foránea hacia
       `dia_d_reportes` (a propósito, ver schema.sql), así que el DELETE de
       abajo NO se los llevaba: quedaban filas huérfanas apuntando a archivos.
       Se recogen las URLs antes de borrar, y los archivos se borran DESPUÉS del
       commit — con un rollback, los archivos tienen que seguir ahí. */
    const [docsDelReporte] = await conexion.query(
      `SELECT url FROM dia_d_reporte_documentos WHERE reporte_id = ?`, [req.params.id]);
    archivosABorrar = [rep.foto_e14_url, ...docsDelReporte.map(d => d.url)].filter(Boolean);

    const detalle = `Eliminó el reporte del Día D de la mesa ${rep.mesa_votacion} del puesto ${rep.puesto_votacion}`
      + (rep.municipio ? ` (${rep.municipio})` : '')
      + '. '
      + (votosPorCandidato.length
          ? `Reportaba ${votosPorCandidato.map(v => `${v.candidato_nombre}: ${v.votos}`).join(', ')}`
          : 'No traía votos por candidato')
      + (rep.total_votantes_mesa !== null ? `, sobre ${rep.total_votantes_mesa} votantes de la mesa` : '')
      + '.'
      + (rep.testigo ? ` Lo había enviado ${rep.testigo}.` : '')
      + (rep.novedad ? ` Tenía anotada una novedad.` : '')
      + (rep.foto_e14_url ? ' Tenía foto del E-14' : ' No tenía foto del E-14')
      + (docsDelReporte.length ? ` y ${docsDelReporte.length} ${docsDelReporte.length === 1 ? 'documento anexo' : 'documentos anexos'}` : '')
      + (archivosABorrar.length ? '; los archivos se borraron del servidor con el reporte.' : '.')
      + ` El identificador era ${rep.id}.`;

    await registrarAuditoriaEn(
      conexion, req.session.usuario.id, 'eliminar_reporte', 'dia_d_reportes', rep.id,
      detalle, req.ip
    );

    const [resultado] = await conexion.query(`DELETE FROM dia_d_reportes WHERE id = ?`, [req.params.id]);
    if (resultado.affectedRows === 0) {
      await conexion.rollback();
      return res.status(404).json({ error: 'No encontrado.' });
    }
    await conexion.query(`DELETE FROM dia_d_reporte_documentos WHERE reporte_id = ?`, [req.params.id]);
    await conexion.commit();
    await borrarArchivosDiaD(archivosABorrar);
    res.json({ ok: true });
  } catch (err) {
    /* El rollback va protegido: si lo que falló fue la conexión misma —MySQL
       reiniciado, `wait_timeout`, un KILL— también lanza, y sin esto el
       `res.status(500)` de abajo no llegaría a ejecutarse nunca. */
    if (conexion) { try { await conexion.rollback(); } catch (_) { /* la conexión ya no sirve */ } }
    console.error(err);
    res.status(500).json({ error: 'Error eliminando el reporte.' });
  } finally {
    if (conexion) conexion.release();
  }
});

/** Elimina TODOS los reportes del Día D — pide contraseña de administrador. */
router.post('/reportes/eliminar-todo', requireRole('admin', 'aspirante'), async (req, res) => {
  const autorizado = await verificarPasswordAdmin(req.body && req.body.password);
  if (!autorizado) {
    return res.status(403).json({ error: 'Contraseña de administrador incorrecta.' });
  }
  /* SE GUARDAN LOS TOTALES, no solo cuántas filas eran. Con los reportes
     borrados nadie puede volver a sumar, así que el apunte conserva el conteo
     agregado: es lo único que quedaría de una jornada electoral entera si
     alguien pulsa esto por error. Cabe de sobra en `detalle`. */
  /* LA CONEXIÓN SE PIDE DENTRO DEL `try`. Fuera, si el pool está agotado o
     MySQL no responde, la promesa se rechaza donde no la ve ningún `catch`:
     Express 4 no envuelve los manejadores `async`, así que muere en el
     `unhandledRejection` de app.js, que solo la imprime. No se envía NINGUNA
     respuesta y el botón se queda girando hasta que corte Nginx. Antes de
     este cambio la consulta iba dentro del try y una base caída salía como un
     500 legible; había que conservarlo. */
  let conexion;
  let archivosABorrar = [];
  try {
    conexion = await pool.getConnection();
    await conexion.beginTransaction();
    /* CADA CAMPANA BORRA LA SUYA. Este boton arrasaba con `DELETE FROM
       dia_d_reportes` a secas: con la jornada ya separada, el aspirante
       limpiando su prueba se habria llevado por delante los reportes de la
       campana madre, y ella los de el. Se recogen los `id` y se borra POR
       ESOS, no repitiendo la condicion, para que lo que se audita y lo que se
       borra no puedan discrepar — el apunte dice cuantos eran y como se
       repartian los votos, y es lo unico que queda despues. */
    const acota = await acotaJornada(req, 'testigo_id');
    const [aBorrar] = await conexion.query(
      `SELECT id FROM dia_d_reportes ${acota ? 'WHERE ' + acota.sql : ''}`,
      acota ? acota.valores : []);
    const ids = aBorrar.map(f => f.id);
    /* Las URLs se recogen ANTES de borrar: después ya no hay de dónde sacarlas. */
    if (ids.length) {
      const [fotos] = await conexion.query(`SELECT foto_e14_url AS url FROM dia_d_reportes WHERE id IN (?)`, [ids]);
      const [anexos] = await conexion.query(`SELECT url FROM dia_d_reporte_documentos WHERE reporte_id IN (?)`, [ids]);
      archivosABorrar = [...fotos, ...anexos].map(f => f.url).filter(Boolean);
    }
    const [[t]] = ids.length ? await conexion.query(
      `SELECT COUNT(*) AS reportes, COUNT(DISTINCT testigo_id) AS testigos,
              COUNT(DISTINCT puesto_votacion) AS puestos,
              COALESCE(SUM(total_votantes_mesa), 0) AS votantes,
              (SELECT COALESCE(SUM(votos), 0) FROM dia_d_reporte_votos WHERE reporte_id IN (?)) AS votos
         FROM dia_d_reportes WHERE id IN (?)`, [ids, ids])
      : [[{ reportes: 0, testigos: 0, puestos: 0, votantes: 0, votos: 0 }]];
    /* EL DESGLOSE POR CANDIDATO, no solo el total. Borrar todos los reportes
       vacía también `dia_d_reporte_votos` en cascada; si el apunte guarda una
       sola cifra, no queda forma de saber cómo se repartía. Son unos pocos
       candidatos, así que cabe de sobra. */
    const [porCandidato] = ids.length ? await conexion.query(
      `SELECT candidato_nombre, SUM(votos) AS votos FROM dia_d_reporte_votos
        WHERE reporte_id IN (?)
        GROUP BY candidato_nombre ORDER BY votos DESC`, [ids]) : [[]];

    const detalle = t.reportes === 0
      ? 'Pulsó eliminar todos los reportes del Día D, pero no había ninguno.'
      : (t.reportes === 1
          ? 'Eliminó el único reporte del Día D que había'
          : `Eliminó de un golpe los ${t.reportes} reportes del Día D`)
        + `, ${t.reportes === 1 ? 'enviado' : 'enviados'} por ${t.testigos} ${t.testigos === 1 ? 'testigo' : 'testigos'} desde ${t.puestos} ${t.puestos === 1 ? 'puesto' : 'puestos'}.`
        + ` ${t.reportes === 1 ? 'Sumaba' : 'Sumaban'} ${t.votos} votos sobre ${t.votantes} votantes de mesa.`
        + (porCandidato.length
            ? ` El reparto era: ${porCandidato.map(c => `${c.candidato_nombre} ${c.votos}`).join(', ')}.`
            : '')
        + (archivosABorrar.length ? ` Se borraron del servidor ${archivosABorrar.length} archivos (fotos de E-14 y documentos).` : '');

    await registrarAuditoriaEn(
      conexion, req.session.usuario.id, 'eliminar_masivo', 'dia_d_reportes', null,
      detalle, req.ip
    );

    if (ids.length) {
      await conexion.query(`DELETE FROM dia_d_reportes WHERE id IN (?)`, [ids]);
      await conexion.query(`DELETE FROM dia_d_reporte_documentos WHERE reporte_id IN (?)`, [ids]);
    }
    await conexion.commit();
    // Los archivos, DESPUÉS del commit: con un rollback tienen que seguir ahí.
    const borrados = await borrarArchivosDiaD(archivosABorrar);
    if (archivosABorrar.length && borrados < archivosABorrar.length) {
      console.warn(`Día D: se borraron ${borrados} de ${archivosABorrar.length} archivos (los demás ya no estaban).`);
    }
    res.json({ ok: true });
  } catch (err) {
    /* El rollback va protegido: si lo que falló fue la conexión misma —MySQL
       reiniciado, `wait_timeout`, un KILL— también lanza, y sin esto el
       `res.status(500)` de abajo no llegaría a ejecutarse nunca. */
    if (conexion) { try { await conexion.rollback(); } catch (_) { /* la conexión ya no sirve */ } }
    console.error(err);
    res.status(500).json({ error: 'Error eliminando los reportes.' });
  } finally {
    if (conexion) conexion.release();
  }
});

// ===================================================================
// Configuración del Día D (Puestos de votación y Candidatos) — datos de
// referencia que el equipo de campaña arma ANTES de la jornada electoral,
// para que el formulario de reporte del testigo tenga opciones consistentes
// (evita que cada testigo escriba el mismo puesto con nombres distintos).
// Reservado a admin, igual que el resto de la pestaña Configuración.
// ===================================================================

// El testigo no queda ligado por FK al puesto (usuarios.puesto_votacion es
// texto libre), así que el cálculo se hace comparando ese texto contra el
// nombre del puesto — por eso importa mantener los nombres consistentes
// (de ahí que el testigo elija el puesto de una lista desplegable en vez
// de escribirlo a mano).
/* EL ASPIRANTE LEE LOS PUESTOS, PERO NO LOS TOCA.
   Los necesita para decir dónde va cada testigo suyo, y no son un dato de la
   campaña madre: son los puestos del municipio, sembrados desde el catálogo.
   Las rutas que CREAN, EDITAN o BORRAN puestos siguen siendo sólo de admin —
   ahí sí estaría modificando la configuración de la campaña que lo aloja. */
/* `calcularAlcance` VA AQUI Y NO EN EL ROUTER ENTERO.
   Es lo que llena `req.alcance`, y sin el `filtroAlcanceEstimado(req)` devuelve
   null: el cruce de mesas y el total por puesto cuentan entonces TODA la base,
   la de las dos campañas juntas. Se vio en las cifras -la sublicencia decia 95
   votantes teniendo 22, y la principal 111 teniendo 98-, y pasaba en las dos.
   Solo esta ruta lo necesita. Ponerlo en el `router.use` de arriba lo haria
   correr en las quince rutas del Dia D, incluidas las que los testigos golpean
   sin parar el dia de la eleccion, para que ninguna lo lea. */
/** Le pone a cada mesa de `detalle` su estado en vivo (si se pidió). Sin `enVivo` devuelve el detalle tal cual. */
function conEstadoEnVivo(puesto, detalle, enVivo) {
  if (!enVivo) return detalle;
  const { estadoDeMesa } = require('../lib/mesasEnVivo');
  return {
    ...detalle,
    en_vivo: { modo_prueba: enVivo.modoPrueba, ahora: enVivo.ahora.texto },
    mesas_detalle: detalle.mesas_detalle.map(m => {
      const r = enVivo.vigentes.get(`p${puesto.id}|${m.mesa}`);
      return { ...m, estado: estadoDeMesa({
        testigo: m.testigo_id ? { id: m.testigo_id } : null,
        llego: enVivo.llegaron.has(m.testigo_usuario_id), e14: !!(r && r.tiene_foto),
        cfg: enVivo.cfg, ahora: enVivo.ahora,
      }) };
    }),
  };
}

router.get('/config/puestos-votacion', requireRole('admin', 'coordinador', 'aspirante'), calcularAlcance, async (req, res) => {
  try {
    // La lista se recorta al ámbito declarado en Configuración → Datos de
    // la campaña: solo Departamento, o Departamento + Ciudad si también se
    // eligió ciudad.
    //
    // SIN ÁMBITO NO SE LISTA NADA. Mostrar los puestos de todo el país
    // (12.885) a alguien que todavía no dijo dónde trabaja no le sirve de
    // nada y sí lo confunde: la lista se llena de sitios ajenos y la
    // asignación de testigos deja de tener sentido. La pantalla explica
    // que primero hay que elegir Departamento.
    //
    // Los puestos SIN `ctc_puesto_id` (escritos a mano antes de existir el
    // catálogo) se muestran siempre que haya ámbito: son datos reales, con
    // testigos ya asignados, y esconderlos sería peor que mostrar de más.
    // El frontend los marca como "sin catalogar" para poder re-vincularlos.
    // Se devuelve un arreglo vacío, no un objeto: testigos.html también
    // consume esta ruta y espera siempre una lista.
    const { departamentoId, municipioId: municipioAmbito } = await ambitoDeLaCampana();
    if (!departamentoId) return res.json([]);

    // Filtro opcional por municipio, para campañas que cubren varios.
    // El municipio pedido SIEMPRE se valida contra el departamento del
    // ámbito: si no, bastaría cambiar el número en la dirección para
    // listar puestos de otra parte del país.
    const municipioPedido = Number(req.query.municipio_id) || 0;
    const municipioId = municipioAmbito || municipioPedido;

    // Los puestos sin ctc_puesto_id (escritos a mano) se muestran solo
    // cuando no se está filtrando por un municipio puntual: ahí el filtro
    // es una búsqueda concreta y colarlos sería ruido.
    /* CADA CAMPANA VE SU LISTA. Sin esto el aspirante veia los puestos de la
       campana madre, que es justo lo que middleware/auth.js advierte que pasa
       cuando una ruta admite 'aspirante' y no filtra por su rama. */
    const dueno = await duenoDeLaCampana(req);
    let filtroSql;
    const params = [dueno];
    if (municipioId) {
      const incluirSinCatalogar = municipioPedido ? '' : 'p.ctc_puesto_id IS NULL OR ';
      filtroSql = `WHERE p.aspirante_id = ? AND (${incluirSinCatalogar}EXISTS (
        SELECT 1 FROM ${CATALOGO}.ctc_puestos_votacion cp
          JOIN ${CATALOGO}.ctc_territorios m ON m.id = cp.municipio_id
         WHERE cp.id = p.ctc_puesto_id AND cp.municipio_id = ? AND m.padre_id = ?))`;
      params.push(municipioId, departamentoId);
    } else {
      filtroSql = `WHERE p.aspirante_id = ? AND (p.ctc_puesto_id IS NULL OR EXISTS (
        SELECT 1 FROM ${CATALOGO}.ctc_puestos_votacion cp
          JOIN ${CATALOGO}.ctc_territorios m ON m.id = cp.municipio_id
         WHERE cp.id = p.ctc_puesto_id AND m.padre_id = ?))`;
      params.push(departamentoId);
    }
    const [puestos] = await pool.query(
      `SELECT p.* FROM dia_d_puestos_votacion p ${filtroSql} ORDER BY p.nombre`, params);

    // "Mesas con testigo asignado" cuenta MESAS, no personas: un Testigo
    // electoral aporta su propia mesa; un Coordinador de puesto aporta
    // todas las que tenga en mesas_asignadas — de ahí que no baste con
    // contar filas de Estructura como antes (un solo Coordinador de puesto
    // con 5 mesas debe sumar 5, no 1).
    /* Y SOLO CUENTAN LOS TESTIGOS DE ESTA CAMPANA. Esta consulta no filtraba
       por rama, asi que la columna "mesas con testigos asignados" de la
       principal sumaba tambien los testigos del aspirante — y al reves. Con
       las dos listas ya separadas, seguir contando en comun daria a las dos
       campanas una mesa por cubierta que ninguna cubre.
       El calculo vive en lib/coberturaTestigos.js (lo comparte con la ventana de asignacion) y cruza
       el puesto POR ID, con el texto como respaldo: antes era solo por texto. */
    const testigosCampana = await cargarTestigosCobertura(pool, dueno);
    const testigosPorPuesto = repartirPorPuesto(testigosCampana, puestos);

    /* QUE MESAS YA TIENEN GENTE QUE DICE VOTAR AHI.
       Una mesa sin testigo no es tan urgente como una mesa sin testigo DONDE LA
       CAMPAÑA YA TIENE VOTANTES: esa segunda es donde hay votos propios que
       nadie va a cuidar. El dato sale de `calcularEstimadoPorPuesto`, el mismo
       que alimenta la pestaña «Votantes estimados por puesto de votación», y se
       reusa a proposito: si cada pantalla contara por su cuenta, dirian cifras
       distintas del mismo hecho y no habria forma de saber cual creer.
       Si falla, se sigue sin el dato: perder el color es aceptable, perder la
       pantalla de cobertura no. */
    let votantesPorMesa = new Map();
    /* EL TOTAL DEL PUESTO, no solo el de las mesas sin cubrir. La columna nueva
       responde «cuanta gente mia vota aqui», y para eso cuentan todas: las que
       ya tienen testigo tambien son votos propios. `total` del estimado incluye
       ademas a quien escribio una mesa fuera de rango o la dejo en blanco, que
       vota en el puesto igual. */
    let totalPorPuesto = new Map();
    const sinMesaPorPuesto = new Map();
    try {
      const est = await calcularEstimadoPorPuesto(pool, filtroAlcanceEstimado(req), dueno);
      est.puestos.forEach((e) => {
        const m = new Map();
        (e.mesas || []).forEach((x) => { if (x.cantidad > 0) m.set(Number(x.mesa), x.cantidad); });
        if (m.size) votantesPorMesa.set(e.puesto, m);
        if (e.total > 0) totalPorPuesto.set(e.puesto, e.total);
        if (e.sinMesaValida > 0) sinMesaPorPuesto.set(e.puesto, e.sinMesaValida);
      });
    } catch (err) {
      console.warn('No se pudo cruzar el estimado de votantes por mesa:', err.code || err.message);
    }

    /* `?cobertura=1` es la pantalla de cobertura de Configuracion: trae ademas, por puesto, la mesa y su
       testigo, los votantes sin cubrir y la ubicacion. La lista de a secas (la usan testigos.html y los
       desplegables) no los carga: son un millar de objetos que esas pantallas no leen. */
    const detallada = req.query.cobertura === '1';
    const limiteMesas = detallada ? await leerLimiteDeMesas(pool) : 3;
    const ubicaciones = detallada ? await cargarUbicaciones(pool, puestos) : new Map();
    /* «Según el catálogo: N mesas» para el modal de edición: total_mesas oficial de cada puesto enlazado. */
    const mesasCatalogo = new Map();
    if (detallada) {
      const ids = puestos.map(p => Number(p.ctc_puesto_id)).filter(Boolean);
      if (ids.length) {
        try {
          const [cat] = await pool.query(`SELECT id, total_mesas FROM ${CATALOGO}.ctc_puestos_votacion WHERE id IN (?)`, [ids]);
          cat.forEach(c => mesasCatalogo.set(Number(c.id), Number(c.total_mesas)));
        } catch (err) { console.warn('Sin total de mesas del catálogo:', err.code || err.message); }
      }
    }
    /* `&vivo=1`: el ESTADO EN VIVO de cada mesa (sin testigo, asignada, llegó, E-14, tarde). Lo pide la pantalla el día de la
       elección o cuando alguien enciende «En vivo» para ensayar. La regla es la de lib/mesasEnVivo.js, la misma del cuadro de alertas. */
    let enVivo = null;
    if (detallada && req.query.vivo === '1') {
      const jornadaLib = require('../lib/jornadaDiaD');
      const cfgJornada = await jornadaLib.leerJornada(pool);
      const ahoraCo = jornadaLib.ahoraColombia();
      const [llegadas] = await pool.query(
        `SELECT usuario_id FROM dia_d_checkin WHERE aspirante_id = ? AND fecha = ?`, [dueno, ahoraCo.fecha]);
      const jornadaReportes = await require('./resultadosDiaD.routes').cargarJornada(req, { conVotos: false });
      enVivo = {
        cfg: cfgJornada, ahora: ahoraCo, llegaron: new Set(llegadas.map(l => l.usuario_id)), vigentes: jornadaReportes.vigentes,
        modoPrueba: jornadaLib.estadoDeLaJornada(cfgJornada, ahoraCo).modo_prueba,
      };
    }
    const filas = puestos.map(p => {
      const testigosDelPuesto = testigosPorPuesto.get(Number(p.id)) || [];
      const cubiertas = new Set();
      testigosDelPuesto.forEach(t => t.mesas.forEach(m => cubiertas.add(m)));
      const conVotantes = votantesPorMesa.get(p.nombre) || new Map();
      /* QUE MESAS FALTAN, NO SOLO CUANTAS. La cifra decia «faltan 13» y ahi se
         acababa: para saber cuales habia que abrir el puesto y comparar a mano
         contra la lista de testigos. Se devuelven los numeros que SI estan
         cubiertos y la pantalla calcula el resto sobre 1..cantidad_mesas, que
         es la numeracion real de un puesto -medido sobre los 12.885 del
         catalogo: siempre 1..N, sin huecos-. */
      const faltantes = [];
      for (let m = 1; m <= p.cantidad_mesas; m++) if (!cubiertas.has(m)) faltantes.push(m);
      /* Solo las que FALTAN: una mesa ya cubierta con votantes no es un aviso,
         es lo normal. Se manda como pares mesa->cuantos para que la pantalla
         pueda decir la cifra en el titulo sin volver a preguntar. */
      const faltantesConVotantes = {};
      faltantes.forEach((m) => { if (conVotantes.has(m)) faltantesConVotantes[m] = conVotantes.get(m); });
      return {
        ...p,
        mesas_con_testigo: cubiertas.size,
        mesas_por_asignar: Math.max(p.cantidad_mesas - cubiertas.size, 0),
        mesas_faltantes: faltantes,
        mesas_faltantes_con_votantes: faltantesConVotantes,
        votantes_estimados: totalPorPuesto.get(p.nombre) || 0,
        ...(detallada ? {
          ...conEstadoEnVivo(p, armarDetallePuesto(p, testigosDelPuesto, votantesPorMesa.get(p.nombre), sinMesaPorPuesto.get(p.nombre), limiteMesas), enVivo),
          mesas_catalogo: mesasCatalogo.has(Number(p.ctc_puesto_id)) ? mesasCatalogo.get(Number(p.ctc_puesto_id)) : null,
          municipio_id: (ubicaciones.get(Number(p.id)) || {}).municipio_id || null,
          municipio: (ubicaciones.get(Number(p.id)) || {}).municipio || null,
          comuna: (ubicaciones.get(Number(p.id)) || {}).comuna || null,
        } : {})
      };
    });
    res.json(filas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error consultando los puestos de votación.' });
  }
});

router.post('/config/puestos-votacion', requireRole('admin', 'aspirante'), async (req, res) => {
  const nombre = String(req.body.nombre || '').trim();
  const cantidadMesas = Number(req.body.cantidad_mesas);
  if (!nombre) return res.status(400).json({ error: 'El nombre del puesto es obligatorio.' });
  if (!Number.isInteger(cantidadMesas) || cantidadMesas < 1) {
    return res.status(400).json({ error: 'La cantidad de mesas debe ser un número entero mayor a 0.' });
  }
  // Enlace al puesto oficial del catálogo. Va nulo si el admin escribió el
  // nombre a mano en vez de elegirlo de la lista.
  const ctcPuestoId = Number(req.body.ctc_puesto_id) || null;
  try {
    const [result] = await pool.query(
      `INSERT INTO dia_d_puestos_votacion (nombre, cantidad_mesas, ctc_puesto_id, created_by, aspirante_id) VALUES (?,?,?,?,?)`,
      [nombre, cantidadMesas, ctcPuestoId, req.session.usuario.id, await duenoDeLaCampana(req)]
    );
    res.json({ ok: true, id: result.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Ese puesto del catálogo ya está en la lista de la campaña.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error creando el puesto de votación.' });
  }
});

/**
 * QUÉ CUELGA DE LAS MESAS QUE SE QUITARÍAN (M+1 … N) al bajar un puesto de N a M mesas.
 * Las mesas son un NÚMERO (`cantidad_mesas`), no filas: «quitar» una mesa es bajar ese número.
 * Por eso lo que hay que cuidar es lo que apunta a un número que quedaría fuera de rango:
 *   · votantes (`votantes.mesa_votacion`, cruce por el nombre del puesto, como el resto de la app),
 *   · testigos (`estructura`: `mesa_votacion` si es de mesa, `mesas_asignadas` si es de puesto),
 *   · reportes del Día D (`dia_d_reportes`): solo se cuentan, JAMÁS se tocan.
 * Devuelve { porMesa: [{mesa, votantes, testigos, reportes}], testigosAfectados: [...] }.
 */
async function huellaDeMesasQueSeQuitan(ejecutor, puesto, nuevaCantidad) {
  const porMesa = new Map();
  const nodo = (m) => { if (!porMesa.has(m)) porMesa.set(m, { mesa: m, votantes: 0, testigos: 0, reportes: 0 }); return porMesa.get(m); };
  const [vot] = await ejecutor.query(
    `SELECT mesa_votacion AS mesa, COUNT(*) AS n FROM votantes
      WHERE puesto_votacion = ? AND mesa_votacion > ? GROUP BY mesa_votacion`, [puesto.nombre, nuevaCantidad]);
  vot.forEach(r => { nodo(Number(r.mesa)).votantes += Number(r.n); });
  const [rep] = await ejecutor.query(
    `SELECT mesa_votacion AS mesa, COUNT(*) AS n FROM dia_d_reportes
      WHERE puesto_votacion = ? AND mesa_votacion > ? GROUP BY mesa_votacion`, [puesto.nombre, nuevaCantidad]);
  rep.forEach(r => { nodo(Number(r.mesa)).reportes += Number(r.n); });
  const [tes] = await ejecutor.query(
    `SELECT e.id, e.usuario_id, e.tipo_testigo, e.mesas_asignadas, e.mesa_votacion AS mesa_e, u.mesa_votacion AS mesa_u
       FROM estructura e JOIN usuarios u ON u.id = e.usuario_id
      WHERE e.cargo = 'testigo' AND COALESCE(e.puesto_id, u.puesto_id) = ?`, [puesto.id]);
  const testigosAfectados = [];
  for (const t of tes) {
    let fuera = [];
    if (t.tipo_testigo === 'puesto') {
      let lista = t.mesas_asignadas;
      if (typeof lista === 'string') { try { lista = JSON.parse(lista); } catch (_) { lista = []; } }
      fuera = (Array.isArray(lista) ? lista : []).map(Number).filter(m => m > nuevaCantidad);
    } else {
      const m = Number(t.mesa_e != null ? t.mesa_e : t.mesa_u);
      if (m > nuevaCantidad) fuera = [m];
    }
    if (fuera.length) {
      testigosAfectados.push(t);
      fuera.forEach(m => { nodo(m).testigos += 1; });
    }
  }
  return { porMesa: [...porMesa.values()].sort((a, b) => a.mesa - b.mesa), testigosAfectados };
}

function textoDeAvisoMesas(porMesa) {
  return porMesa.map((x) => {
    const partes = [];
    if (x.votantes) partes.push(`${x.votantes} ${x.votantes === 1 ? 'votante' : 'votantes'}`);
    if (x.testigos) partes.push(`${x.testigos} ${x.testigos === 1 ? 'testigo' : 'testigos'}`);
    if (x.reportes) partes.push(`${x.reportes} ${x.reportes === 1 ? 'reporte' : 'reportes'} de Día D`);
    return `La mesa ${x.mesa} tiene ${partes.join(' y ')}`;
  });
}

router.put('/config/puestos-votacion/:id', requireRole('admin', 'aspirante'), async (req, res) => {
  const nombre = String(req.body.nombre || '').trim();
  const cantidadMesas = Number(req.body.cantidad_mesas);
  if (!nombre) return res.status(400).json({ error: 'El nombre del puesto es obligatorio.' });
  if (!Number.isInteger(cantidadMesas) || cantidadMesas < 1 || cantidadMesas > 200) {
    return res.status(400).json({ error: 'La cantidad de mesas debe ser un número entero entre 1 y 200.' });
  }
  const confirmar = req.body.confirmar === true || req.body.confirmar === 'true';
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const dueno = await duenoDeLaCampana(req);
    const [[actual]] = await conexion.query(
      `SELECT id, nombre, cantidad_mesas, ctc_puesto_id FROM dia_d_puestos_votacion WHERE id = ? AND aspirante_id = ? FOR UPDATE`,
      [req.params.id, dueno]);
    if (!actual) { await conexion.rollback(); return res.status(404).json({ error: 'No encontrado.' }); }
    // Un puesto ya enlazado al catálogo conserva su enlace: departamento, municipio y puesto quedan fijos al editar.
    const ctcPuestoId = actual.ctc_puesto_id || Number(req.body.ctc_puesto_id) || null;
    const baja = cantidadMesas < actual.cantidad_mesas;
    let huella = { porMesa: [], testigosAfectados: [] };
    if (baja) {
      huella = await huellaDeMesasQueSeQuitan(conexion, actual, cantidadMesas);
      if (huella.porMesa.length && !confirmar) {
        await conexion.rollback();
        return res.status(409).json({
          error: 'Hay mesas con datos asignados.', requiere_confirmacion: true,
          mesas_afectadas: huella.porMesa, avisos: textoDeAvisoMesas(huella.porMesa)
        });
      }
    }
    await conexion.query(
      `UPDATE dia_d_puestos_votacion SET nombre = ?, cantidad_mesas = ?, ctc_puesto_id = ? WHERE id = ? AND aspirante_id = ?`,
      [nombre, cantidadMesas, ctcPuestoId, actual.id, dueno]);
    // Testigos que vigilaban una mesa que ya no existe: quedan SIN esa mesa (siguen en el puesto).
    // Votantes y reportes del Día D no se tocan: conservan su número y quedan «fuera de rango».
    for (const t of huella.testigosAfectados) {
      if (t.tipo_testigo === 'puesto') {
        let lista = t.mesas_asignadas;
        if (typeof lista === 'string') { try { lista = JSON.parse(lista); } catch (_) { lista = []; } }
        const resto = (Array.isArray(lista) ? lista : []).map(Number).filter(m => m <= cantidadMesas);
        await conexion.query(`UPDATE estructura SET mesas_asignadas = ? WHERE id = ?`, [JSON.stringify(resto), t.id]);
      } else {
        await conexion.query(`UPDATE estructura SET mesa_votacion = NULL WHERE id = ?`, [t.id]);
        await conexion.query(`UPDATE usuarios SET mesa_votacion = NULL WHERE id = ? AND mesa_votacion > ?`, [t.usuario_id, cantidadMesas]);
      }
    }
    if (cantidadMesas !== actual.cantidad_mesas) {
      const quien = (req.session.usuario && (req.session.usuario.nombre || req.session.usuario.id)) || '';
      await registrarAuditoriaEn(
        conexion, req.session.usuario.id, 'editar_mesas_puesto', 'dia_d_puestos_votacion', actual.id,
        `Mesas del puesto ${nombre}: de ${actual.cantidad_mesas} a ${cantidadMesas}, por ${quien}.`
        + (huella.porMesa.length ? ` Se confirmó quitar mesas con datos: ${textoDeAvisoMesas(huella.porMesa).join('; ')}.` : ''),
        req.ip);
    }
    await conexion.commit();
    res.json({ ok: true, mesas_con_datos: huella.porMesa.length });
  } catch (err) {
    try { await conexion.rollback(); } catch (_) {}
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Ese puesto del catálogo ya está en la lista de la campaña.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error editando el puesto de votación.' });
  } finally {
    conexion.release();
  }
});

/**
 * Trae de una vez los puestos oficiales del catálogo: los de un municipio
 * (`municipio_id`) o los de un departamento entero (`departamento_id`).
 * Es la alternativa a agregarlos de a uno — Antioquia tiene 1.202.
 *
 * EL NOMBRE SE CALIFICA CON EL MUNICIPIO CUANDO LA CAMPAÑA ABARCA VARIOS.
 * Los nombres de puesto son únicos DENTRO de un municipio, no dentro de un
 * departamento: en Antioquia hay 1.202 puestos pero solo 1.053 nombres
 * distintos, y «PUESTO CABECERA MUNICIPAL» existe en 78 municipios. Como
 * `dia_d_puestos_votacion.nombre` es único y todo el Día D identifica el
 * puesto por su texto, sin calificar se perderían 149 en silencio y un
 * testigo que dijera «PUESTO CABECERA MUNICIPAL» sería ambiguo entre 78
 * sitios. Calificado —«PUESTO CABECERA MUNICIPAL (ABEJORRAL)»— los 1.202
 * quedan únicos, con 68 caracteres en el peor caso del país.
 *
 * En una campaña de un solo municipio (Ciudad definida en Datos de la
 * campaña) el sufijo no aparece: ahí no hay ambigüedad y estorba.
 *
 * Repetible: el índice único sobre `ctc_puesto_id` hace que los que ya
 * estaban no se dupliquen, así que se puede volver a correr sin pensarlo
 * — por ejemplo cuando el catálogo agrega puestos nuevos.
 */
router.post('/config/puestos-votacion/importar-catalogo', requireRole('admin', 'aspirante'), requiereImportarExportar('configuracion'), async (req, res) => {
  const municipioId = Number(req.body.municipio_id) || 0;
  const departamentoId = Number(req.body.departamento_id) || 0;
  if (!municipioId && !departamentoId) {
    return res.status(400).json({ error: 'Falta indicar el municipio o el departamento.' });
  }
  try {
    // Si la campaña declaró una Ciudad, cubre un solo municipio y el
    // nombre va limpio. Si no, abarca varios y hay que calificarlo.
    const [[cfg]] = await pool.query(
      `SELECT ciudad FROM configuracion_campana WHERE id = 1`);
    const unSoloMunicipio = !!(cfg && (cfg.ciudad || '').trim());
    const expresionNombre = unSoloMunicipio
      ? 'p.nombre'
      : `CONCAT(p.nombre, ' (', m.nombre, ')')`;

    const condicionZona = municipioId ? 'p.municipio_id = ?' : 'm.padre_id = ?';
    const idZona = municipioId || departamentoId;

    // Cuántos hay en el catálogo para esa zona. Se mira aparte de la
    // inserción porque "el catálogo no tiene nada de esa zona" y "ya
    // estaban todos cargados" son cosas distintas: la primera es un error
    // que hay que reportar, la segunda es normal y esperada (este botón
    // está pensado para volver a usarse).
    const [[enCatalogo]] = await pool.query(
      `SELECT COUNT(*) n
         FROM ${CATALOGO}.ctc_puestos_votacion p
         JOIN ${CATALOGO}.ctc_territorios m ON m.id = p.municipio_id
        WHERE p.estado = 'ACTIVO' AND ${condicionZona}`,
      [idZona]
    );
    if (enCatalogo.n === 0) {
      return res.status(400).json({ error: 'El catálogo oficial no tiene puestos de votación registrados para esa zona.' });
    }

    const dueno = await duenoDeLaCampana(req);
    const [[antes]] = await pool.query(`SELECT COUNT(*) n FROM dia_d_puestos_votacion WHERE aspirante_id = ?`, [dueno]);

    // Una sola sentencia en vez de 1.202 idas y vueltas a la base.
    await pool.query(
      /* EL DUEÑO VA EN EL INSERT, Y SE ME QUEDO FUERA AL SEPARAR LAS LISTAS.
         Esta es la sentencia que trae los puestos del catalogo con sus mesas, y
         era la unica escritura de la tabla que no estampaba `aspirante_id`. Con
         el valor por omision, todo lo que el aspirante importara habria caido
         en la lista de la campana PRINCIPAL: su pantalla seguiria vacia y la de
         ella se llenaria de filas que nadie pidio. La misma fuente para las dos
         campañas —el catalogo oficial— y una copia para cada una. */
      `INSERT IGNORE INTO dia_d_puestos_votacion (nombre, cantidad_mesas, ctc_puesto_id, created_by, aspirante_id)
       SELECT ${expresionNombre}, COALESCE(p.total_mesas, 0), p.id, ?, ?
         FROM ${CATALOGO}.ctc_puestos_votacion p
         JOIN ${CATALOGO}.ctc_territorios m ON m.id = p.municipio_id
        WHERE p.estado = 'ACTIVO' AND ${condicionZona}`,
      [req.session.usuario.id, dueno, idZona]
    );

    const [[despues]] = await pool.query(`SELECT COUNT(*) n FROM dia_d_puestos_votacion WHERE aspirante_id = ?`, [dueno]);
    res.json({
      ok: true,
      agregados: despues.n - antes.n,
      yaEstaban: enCatalogo.n - (despues.n - antes.n),
      enCatalogo: enCatalogo.n,
      total: despues.n
    });
  } catch (err) {
    if (err.code === 'ER_TABLEACCESS_DENIED_ERROR' || err.code === 'ER_DBACCESS_DENIED_ERROR') {
      return res.status(503).json({
        error: 'Esta campaña todavía no tiene permiso de lectura sobre el catálogo territorial.'
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error trayendo los puestos del catálogo.' });
  }
});

router.delete('/config/puestos-votacion/:id', requireRole('admin', 'aspirante'), async (req, res) => {
  try {
    const [result] = await pool.query(`DELETE FROM dia_d_puestos_votacion WHERE id = ? AND aspirante_id = ?`,
      [req.params.id, await duenoDeLaCampana(req)]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'No encontrado.' });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error eliminando el puesto de votación.' });
  }
});

router.get('/config/puestos-votacion/exportar-excel', requireRole('admin', 'aspirante'), requiereImportarExportar('configuracion'), async (req, res) => {
  try {
    const [filas] = await pool.query(
      `SELECT id, nombre, cantidad_mesas FROM dia_d_puestos_votacion WHERE aspirante_id = ? ORDER BY nombre`,
      [await duenoDeLaCampana(req)]);
    const columnas = ['ID', 'Nombre del puesto', 'Cantidad de mesas'];
    const datos = filas.map(f => ({ 'ID': f.id, 'Nombre del puesto': f.nombre, 'Cantidad de mesas': f.cantidad_mesas }));
    const hoja = datos.length
      ? XLSX.utils.json_to_sheet(datos, { header: columnas })
      : XLSX.utils.aoa_to_sheet([columnas]);
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, 'Puestos de votación');
    const buffer = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="puestos_votacion.xlsx"');
    res.send(buffer);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error exportando los puestos de votación.' });
  }
});

// Importa/actualiza puestos desde un Excel con columnas: ID (opcional, solo
// para editar uno existente), Nombre del puesto, Cantidad de mesas. Sirve
// tanto para una carga manual como para el Excel descargado del sitio de la
// Registraduría al usar el botón "Buscar listado oficial en internet".
router.post('/config/puestos-votacion/importar-excel', requireRole('admin', 'aspirante'), requiereImportarExportar('configuracion'), uploadExcel.single('archivo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Debe adjuntar un archivo Excel (.xlsx).' });
  try {
    const libro = XLSX.read(req.file.buffer, { type: 'buffer' });
    const hoja = libro.Sheets[libro.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json(hoja, { defval: '' });
    const dueno = await duenoDeLaCampana(req);   // una vez, no una consulta por fila

    let insertados = 0;
    let actualizados = 0;
    const errores = [];

    for (const [i, fila] of filas.entries()) {
      const idFila = String(fila['ID'] || fila.id || '').trim() || null;
      const nombre = String(fila['Nombre del puesto'] || fila.Nombre || fila.nombre || '').trim();
      const cantidadMesas = Number(fila['Cantidad de mesas'] || fila.cantidad_mesas || 0);
      if (!nombre) {
        errores.push({ fila: i + 2, error: 'El nombre del puesto es obligatorio.' });
        continue;
      }
      if (!Number.isInteger(cantidadMesas) || cantidadMesas < 1) {
        errores.push({ fila: i + 2, error: 'La cantidad de mesas debe ser un número entero mayor a 0.' });
        continue;
      }
      try {
        if (idFila) {
          const [result] = await pool.query(
            `UPDATE dia_d_puestos_votacion SET nombre = ?, cantidad_mesas = ? WHERE id = ? AND aspirante_id = ?`,
            [nombre, cantidadMesas, idFila, dueno]
          );
          if (result.affectedRows === 0) {
            errores.push({ fila: i + 2, error: `No existe un puesto con ID ${idFila}.` });
            continue;
          }
          actualizados++;
        } else {
          await pool.query(
            `INSERT INTO dia_d_puestos_votacion (nombre, cantidad_mesas, created_by, aspirante_id) VALUES (?,?,?,?)`,
            [nombre, cantidadMesas, req.session.usuario.id, dueno]
          );
          insertados++;
        }
      } catch (err) {
        errores.push({ fila: i + 2, error: 'Error guardando esta fila.' });
      }
    }
    res.json({ insertados, actualizados, errores });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error procesando el archivo Excel.' });
  }
});

router.get('/config/candidatos', requireRole('admin', 'coordinador', 'aspirante'), async (req, res) => {
  try {
    /* Sin `?grupo=` devuelve los tres bloques, que es lo que espera cualquier
       llamador anterior a esta pantalla. Con él, solo ese: la hoja de
       configuración pide uno por sección. */
    const grupo = req.query.grupo ? grupoValido(req.query.grupo) : null;
    if (req.query.grupo && !grupo) return res.status(400).json({ error: 'Bloque inválido.' });
    const dueno = await duenoDeLaCampana(req);
    const [filas] = await pool.query(
      `SELECT * FROM dia_d_candidatos WHERE aspirante_id = ?${grupo ? ' AND grupo = ?' : ''} ${ORDEN_CANDIDATOS}`,
      grupo ? [dueno, grupo] : [dueno]);
    /* CON `?grupo=` DEVUELVE EL ARREGLO DE SIEMPRE; sin él, la hoja completa:
       las filas y el orden de los bloques en un solo objeto. Se pide en una
       sola llamada a propósito — pedir las filas por un lado y el orden por
       otro deja una ventana en la que la pantalla puede pintar los bloques con
       un orden y las filas con otro. */
    res.json(grupo ? filas : { filas, bloques: await configuracionDeBloques(req) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error consultando los candidatos.' });
  }
});

// Mismo algoritmo que formatoNombrePropio() en public/js/common.js — acá se
// repite porque este archivo corre en el servidor (Node), no en el
// navegador. "juan PÉREZ gómez" -> "Juan Pérez Gómez".
function formatoNombrePropio(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/(^|[\s'-])([a-záéíóúñü])/g, (m, sep, letra) => sep + letra.toUpperCase());
}

router.post('/config/candidatos', requireRole('admin', 'aspirante'), async (req, res) => {
  // Siempre en formato Nombre Propio, sin importar cómo lo haya escrito el
  // admin — así el nombre queda consistente entre el formulario de reporte
  // del testigo, el gráfico de resultados y cualquier importación posterior.
  const nombre = formatoNombrePropio(req.body.nombre);
  if (!nombre) return res.status(400).json({ error: 'El nombre del candidato es obligatorio.' });
  const grupo = grupoValido(req.body.grupo) || 'candidato';
  try {
    // La campaña madre no tiene los bloques de corporación: si la pantalla no
    // los ofrece, la ruta tampoco los acepta. Un botón escondido no es una
    // guarda.
    if (!(await duenoDeLaCampana(req)) && grupo !== 'candidato') {
      return res.status(400).json({ error: 'Este bloque no existe en esta campaña.' });
    }
    /* AL FINAL DE SU BLOQUE, con un `orden` explicito. Dejarlo en el 0 por
       defecto lo mandaria al PRINCIPIO —0 es menor que cualquier posicion ya
       asignada—, asi que cada candidato nuevo se colaria delante del que
       encabeza el tarjeton. El subconsulta va dentro del mismo INSERT para que
       dos altas simultaneas no lean el mismo maximo. */
    const dueno = await duenoDeLaCampana(req);
    // Cada bloque lleva su propia numeración: mezclarlas dejaría huecos en las
    // tres y el primero de «otros votos» arrancaría en el 15.
    const [result] = await pool.query(
      `INSERT INTO dia_d_candidatos (nombre, created_by, aspirante_id, orden, grupo)
       SELECT ?, ?, ?, COALESCE(MAX(c.orden), 0) + 1, ?
         FROM dia_d_candidatos c WHERE c.aspirante_id = ? AND c.grupo = ?`,
      [nombre, req.session.usuario.id, dueno, grupo, dueno, grupo]
    );
    res.json({ ok: true, id: result.insertId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error creando el candidato.' });
  }
});

router.put('/config/candidatos/:id', requireRole('admin', 'aspirante'), async (req, res) => {
  const nombre = formatoNombrePropio(req.body.nombre);
  if (!nombre) return res.status(400).json({ error: 'El nombre del candidato es obligatorio.' });
  try {
    const [result] = await pool.query(`UPDATE dia_d_candidatos SET nombre = ? WHERE id = ? AND aspirante_id = ?`,
      [nombre, req.params.id, await duenoDeLaCampana(req)]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'No encontrado.' });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error editando el candidato.' });
  }
});

router.delete('/config/candidatos/:id', requireRole('admin', 'aspirante'), async (req, res) => {
  try {
    const [result] = await pool.query(`DELETE FROM dia_d_candidatos WHERE id = ? AND aspirante_id = ?`,
      [req.params.id, await duenoDeLaCampana(req)]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'No encontrado.' });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error eliminando el candidato.' });
  }
});

/**
 * Sube o baja un candidato una posición en la hoja.
 *
 * POR QUE UN BOTON Y NO ARRASTRAR. Esta pantalla se usa desde el celular
 * tanto como desde el escritorio, y arrastrar filas en una tabla táctil pelea
 * con el desplazamiento de la página. Dos flechas funcionan igual en los dos
 * sitios y no necesitan explicación.
 *
 * RENUMERA LA LISTA ENTERA, no solo intercambia dos valores. Suena a trabajo
 * de más para mover una fila, pero es lo que hace que la operación sea segura
 * en cualquier estado de la tabla: si dos candidatos comparten `orden` —lo que
 * pasa en cualquier base donde la migración no haya corrido y todo valga 0—,
 * intercambiar dos números los deja igual de empatados y la fila no se mueve.
 * Renumerando 1..N el resultado es correcto salga de donde salga. Son un puñado
 * de filas: el coste es irrelevante y la garantía no.
 *
 * `FOR UPDATE` y transacción porque dos administradores moviendo a la vez
 * podrían leer la misma lista y escribir posiciones cruzadas.
 */
router.post('/config/candidatos/:id/mover', requireRole('admin', 'aspirante'), async (req, res) => {
  const direccion = String(req.body && req.body.direccion || '').toLowerCase();
  if (direccion !== 'arriba' && direccion !== 'abajo') {
    return res.status(400).json({ error: 'Indica si el candidato sube o baja.' });
  }
  let conexion;
  try {
    const dueno = await duenoDeLaCampana(req);   // fuera de la transacción: es una lectura aparte
    conexion = await pool.getConnection();
    await conexion.beginTransaction();

    /* SOLO SE MUEVE DENTRO DE SU BLOQUE. Se lee primero el grupo de la fila y
       se renumera únicamente ese: con los tres seguidos, la flecha de arriba
       del primer «otro voto» lo habría metido en «nivelación» sin decir nada, y
       el testigo lo habría visto aparecer en la sección equivocada. */
    const [[cual]] = await conexion.query(
      'SELECT grupo FROM dia_d_candidatos WHERE id = ? AND aspirante_id = ?', [req.params.id, dueno]);
    if (!cual) {
      await conexion.rollback();
      return res.status(404).json({ error: 'No encontrado.' });
    }
    const [filas] = await conexion.query(
      `SELECT id FROM dia_d_candidatos WHERE aspirante_id = ? AND grupo = ? ${ORDEN_CANDIDATOS} FOR UPDATE`,
      [dueno, cual.grupo]);
    const desde = filas.findIndex(f => String(f.id) === String(req.params.id));
    if (desde === -1) {
      await conexion.rollback();
      return res.status(404).json({ error: 'No encontrado.' });
    }
    const hasta = direccion === 'arriba' ? desde - 1 : desde + 1;
    // Ya está en un extremo. No es un error: el botón simplemente no tenía a
    // dónde llevarlo, y responder 400 haría aparecer una alerta por nada.
    if (hasta < 0 || hasta >= filas.length) {
      await conexion.rollback();
      return res.json({ ok: true, sinCambio: true });
    }

    const ids = filas.map(f => f.id);
    [ids[desde], ids[hasta]] = [ids[hasta], ids[desde]];
    for (const [posicion, id] of ids.entries()) {
      await conexion.query(`UPDATE dia_d_candidatos SET orden = ? WHERE id = ? AND aspirante_id = ?`,
        [posicion + 1, id, dueno]);
    }

    await conexion.commit();
    res.json({ ok: true });
  } catch (err) {
    if (conexion) await conexion.rollback().catch(() => {});
    console.error(err);
    res.status(500).json({ error: 'Error cambiando el orden de los candidatos.' });
  } finally {
    if (conexion) conexion.release();
  }
});

/**
 * Sube o baja un BLOQUE entero en la hoja — Candidatos, Nivelación de la mesa,
 * Otros votos.
 *
 * Escribe las TRES filas, no solo las dos que se intercambian. Una campaña que
 * nunca movió nada no tiene ninguna fila aquí (usa el orden natural), así que
 * un intercambio de dos dejaría la tercera sin posición y el orden dependería
 * de con cuál se empezó. Escribiendo las tres, el resultado es el mismo salga
 * de donde salga.
 */
router.post('/config/bloques/:grupo/mover', requireRole('admin', 'aspirante'), async (req, res) => {
  const grupo = grupoValido(req.params.grupo);
  const direccion = String(req.body && req.body.direccion || '').toLowerCase();
  if (!grupo) return res.status(400).json({ error: 'Bloque inválido.' });
  if (direccion !== 'arriba' && direccion !== 'abajo') {
    return res.status(400).json({ error: 'Indica si el bloque sube o baja.' });
  }
  let conexion;
  try {
    const dueno = await duenoDeLaCampana(req);
    conexion = await pool.getConnection();
    await conexion.beginTransaction();

    const orden = await ordenDeLosBloques(req, conexion);
    const desde = orden.indexOf(grupo);
    const hasta = direccion === 'arriba' ? desde - 1 : desde + 1;
    // Ya está en un extremo. No es un error: el botón no tenía a dónde llevarlo.
    if (hasta < 0 || hasta >= orden.length) {
      await conexion.rollback();
      return res.json({ ok: true, sinCambio: true });
    }
    [orden[desde], orden[hasta]] = [orden[hasta], orden[desde]];

    for (const [posicion, g] of orden.entries()) {
      await conexion.query(
        `INSERT INTO dia_d_bloques (aspirante_id, grupo, orden) VALUES (?,?,?)
         ON DUPLICATE KEY UPDATE orden = VALUES(orden)`,
        [dueno, g, posicion + 1]);
    }
    await conexion.commit();
    res.json({ ok: true, orden });
  } catch (err) {
    if (conexion) await conexion.rollback().catch(() => {});
    console.error(err);
    res.status(500).json({ error: 'Error cambiando el orden de los bloques.' });
  } finally {
    if (conexion) conexion.release();
  }
});

/**
 * Si un bloque lleva numeración y desde qué número.
 *
 * Escribe una fila con el ORDEN que el bloque tiene ahora mismo, no con uno
 * inventado: si la campaña nunca movió nada, aquí nace su primera fila, y
 * ponerle un orden cualquiera cambiaría el orden de la hoja por tocar una
 * casilla de numeración.
 */
router.put('/config/bloques/:grupo', requireRole('admin', 'aspirante'), async (req, res) => {
  const grupo = grupoValido(req.params.grupo);
  if (!grupo) return res.status(400).json({ error: 'Bloque inválido.' });
  const numerado = ['1', 1, true, 'true'].includes(req.body && req.body.numerado) ? 1 : 0;
  /* El inicio se admite negativo: no se me ocurre un tarjetón que lo use, pero
     tampoco una razón para prohibirlo, y un límite inventado es lo que obliga a
     tocar el código el día que aparezca el caso. Lo que sí se rechaza es que no
     sea un número: un texto entraría como 0 sin avisar. */
  const inicio = Number(req.body && req.body.inicio);
  if (!Number.isInteger(inicio)) {
    return res.status(400).json({ error: 'El número inicial debe ser un número entero.' });
  }
  try {
    const dueno = await duenoDeLaCampana(req);
    const orden = (await ordenDeLosBloques(req)).indexOf(grupo) + 1;
    await pool.query(
      `INSERT INTO dia_d_bloques (aspirante_id, grupo, orden, numerado, numero_inicial)
       VALUES (?,?,?,?,?)
       ON DUPLICATE KEY UPDATE numerado = VALUES(numerado), numero_inicial = VALUES(numero_inicial)`,
      [dueno, grupo, orden, numerado, inicio]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error guardando la numeración del bloque.' });
  }
});

router.get('/config/candidatos/exportar-excel', requireRole('admin', 'aspirante'), requiereImportarExportar('configuracion'), async (req, res) => {
  try {
    /* Cada sección exporta e importa LO SUYO. Un solo Excel con los tres
       bloques obligaría a llevar una columna de bloque, y quien la borrara o la
       tradujera al reimportar movería filas de sección sin querer. */
    const grupo = grupoValido(req.query.grupo) || 'candidato';
    const [filas] = await pool.query(
      `SELECT id, nombre FROM dia_d_candidatos WHERE aspirante_id = ? AND grupo = ? ${ORDEN_CANDIDATOS}`,
      [await duenoDeLaCampana(req), grupo]);
    const columnas = ['ID', 'Nombre del candidato'];
    const datos = filas.map(f => ({ 'ID': f.id, 'Nombre del candidato': f.nombre }));
    const hoja = datos.length
      ? XLSX.utils.json_to_sheet(datos, { header: columnas })
      : XLSX.utils.aoa_to_sheet([columnas]);
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, 'Candidatos');
    const buffer = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${grupo === 'candidato' ? 'candidatos' : grupo}.xlsx"`);
    res.send(buffer);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error exportando los candidatos.' });
  }
});

// Importa candidatos desde un Excel con columnas: ID (opcional, solo para
// editar uno existente), Nombre del candidato. Los nuevos quedan al final,
// respetando el orden de entrada de cada fila del archivo.
router.post('/config/candidatos/importar-excel', requireRole('admin', 'aspirante'), requiereImportarExportar('configuracion'), uploadExcel.single('archivo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Debe adjuntar un archivo Excel (.xlsx).' });
  try {
    const libro = XLSX.read(req.file.buffer, { type: 'buffer' });
    const hoja = libro.Sheets[libro.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json(hoja, { defval: '' });
    const dueno = await duenoDeLaCampana(req);   // una vez, no una consulta por fila
    const grupo = grupoValido(req.body && req.body.grupo) || 'candidato';

    let insertados = 0;
    let actualizados = 0;
    const errores = [];

    for (const [i, fila] of filas.entries()) {
      const idFila = String(fila['ID'] || fila.id || '').trim() || null;
      const nombre = formatoNombrePropio(fila['Nombre del candidato'] || fila.Nombre || fila.nombre || '');
      if (!nombre) {
        errores.push({ fila: i + 2, error: 'El nombre del candidato es obligatorio.' });
        continue;
      }
      try {
        if (idFila) {
          /* El ID tiene que ser de ESTE bloque. Sin el `AND grupo`, exportar
             «Otros votos», pegar por error un ID de la hoja de candidatos y
             reimportar renombraría a un candidato del tarjetón desde la
             pantalla equivocada, sin que nada avisara. */
          const [result] = await pool.query(
            `UPDATE dia_d_candidatos SET nombre = ? WHERE id = ? AND aspirante_id = ? AND grupo = ?`,
            [nombre, idFila, dueno, grupo]);
          if (result.affectedRows === 0) {
            errores.push({ fila: i + 2, error: `No existe un registro con ID ${idFila} en esta sección.` });
            continue;
          }
          actualizados++;
        } else {
          // Mismo criterio que el alta manual: al final, con `orden` explicito.
          // El comentario de arriba ya prometia que "los nuevos quedan al
          // final"; sin esto los mandaba al principio, uno por uno y en orden
          // inverso al del archivo.
          await pool.query(
            `INSERT INTO dia_d_candidatos (nombre, created_by, aspirante_id, orden, grupo)
             SELECT ?, ?, ?, COALESCE(MAX(c.orden), 0) + 1, ?
               FROM dia_d_candidatos c WHERE c.aspirante_id = ? AND c.grupo = ?`,
            [nombre, req.session.usuario.id, dueno, grupo, dueno, grupo]);
          insertados++;
        }
      } catch (err) {
        errores.push({ fila: i + 2, error: 'Error guardando esta fila.' });
      }
    }
    res.json({ insertados, actualizados, errores });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error procesando el archivo Excel.' });
  }
});

/* LO QUE COMPARTE CON routes/resultadosDiaD.routes.js. Se exponen en vez de copiarse: la
   regla de «de qué campaña es esta jornada» y la de «quién es el candidato propio» ya
   costaron errores cuando divergieron (ver los comentarios de arriba), y el consolidado de
   resultados tiene que decir exactamente lo mismo que el tablero. */
router.compartido = {
  duenoDeLaCampana, acotaJornada, nombreDelCandidatoPropio, ORDEN_CANDIDATOS,
  GRUPOS, grupoValido, normalizarTexto, rutasDelArchivoDiaD,
};

module.exports = router;
