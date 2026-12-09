/* ======================================================================
   js/territorios-gestion.js — ORDEN 147: gestionar comunas, barrios,
   corregimientos y veredas de la campaña.

   DE DÓNDE SALE. Hasta la orden 146 esto era un modal dentro de
   `territorial.html` («Gestionar territorios»), con su tabla, su formulario
   de agregar, su modal de editar y sus botones de Excel. Gildardo pidió que
   viviera en Configuración → Datos de la campaña, como séptima ficha. En vez
   de copiar 300 líneas de una pantalla a la otra, el modal se MUDÓ aquí: una
   pieza que se pinta sola dentro del contenedor que se le dé.

   POR QUÉ PINTA SU PROPIO HTML. La alternativa era dejar el marcado en
   `configuracion.html` y que este archivo solo lo cablease por ids. Eso es
   justo lo que hacía el modal, y es lo que hizo que mudarlo costara: el
   marcado y su lógica estaban en archivos distintos y había que casarlos a
   mano. Pintándolo aquí, quien quiera esta ficha en otra pantalla escribe un
   `<div>` vacío y una línea.

   DE QUÉ NO DEPENDE. De nada de `territorial.html`: pide por su cuenta la
   lista de territorios, el catálogo de departamentos y municipios y los
   cuatro interruptores de la campaña. `obtenerConCacheReferencia`
   (js/offline-utils.js) se usa SI está cargada; si no, se baja el catálogo
   directo. Así la ficha funciona en una pantalla que no lleva el resto del
   equipaje de Estructura territorial.

   QUIÉN MANDA LO DECIDE EL SERVIDOR. `GET /territorial/territorios/modo`
   devuelve `editable` (si `territorios` es tabla local y no una vista del
   Catálogo Territorial) y `mando` (si quien mira es administrador o
   superadministrador). La pantalla NO vuelve a deducirlo de `rol` y
   `es_aspirante`: esa doble regla fue lo que dejó al aspirante viendo
   botones que el servidor le negaba con un 403.
   ====================================================================== */
(function (global) {
  'use strict';

  var TIPOS_EDITABLES = ['comuna', 'corregimiento', 'barrio', 'vereda'];

  /* Los helpers de common.js, pedidos en el momento de usarlos y no al
     cargar: este archivo puede ir antes que common.js en el HTML. */
  function esc(t) { return typeof escaparHtml === 'function' ? escaparHtml(t) : String(t == null ? '' : t); }
  function lugar(t) { return typeof nombreLugar === 'function' ? nombreLugar(t) : String(t == null ? '' : t); }
  function norm(t) {
    if (typeof normalizarTexto === 'function') return normalizarTexto(t);
    return String(t == null ? '' : t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  }
  function aviso(texto, tipo) {
    if (typeof mostrarToast === 'function') mostrarToast(texto, tipo);
    else console.warn('[territorios]', tipo, texto);
  }

  /** El catálogo DANE de departamentos y municipios, con caché si la hay. */
  function bajarCatalogoColombia() {
    var traer = function () { return fetch('/data/colombia.json').then(function (r) { return r.json(); }); };
    if (typeof obtenerConCacheReferencia === 'function') return obtenerConCacheReferencia('colombia', traer);
    return traer();
  }

  /**
   * El marcado de la ficha. `id` prefija TODO, para que dos instancias en la
   * misma página no se pisen los ids (hoy hay una; mañana puede haberla en
   * un asistente de arranque de campaña).
   */
  function marcado(p) {
    return '' +
      '<div class="tg-ayuda" id="' + p + '-ayuda">' +
        '<strong>Cómo subir muchos de una vez.</strong> ' +
        'Suba un Excel con las columnas <b>Departamento</b>, <b>Municipio</b>, <b>Área</b>, <b>Tipo</b>, ' +
        '<b>Nombre</b> y <b>Pertenece</b>. En <b>Tipo</b>: Comuna, Barrio, Corregimiento o Vereda. ' +
        'En <b>Pertenece</b>, la comuna de cada barrio o el corregimiento de cada vereda. ' +
        'Solo se cargan los tipos que estén en «Sí» en la ficha <b>Territorio</b>. ' +
        '<span class="tg-ayuda-nota">La columna Área es informativa: el que manda es el Tipo.</span>' +
        '<div class="tg-ayuda-acc">' +
          '<a class="tg-enlace-plantilla" id="' + p + '-plantilla" ' +
             'href="/api/territorial/territorios/exportar-excel?plantilla=1">⬇ Descargar plantilla de ejemplo</a>' +
        '</div>' +
      '</div>' +

      '<div class="mensaje-error" id="' + p + '-error"></div>' +
      '<div class="mensaje-ok" id="' + p + '-ok"></div>' +

      /* El texto lo escribe `aplicarModo()`: cambia según si la campaña está
         conectada con Territorios y según si quien mira puede subir algo. */
      '<div class="mensaje-ok tg-aviso-catalogo" id="' + p + '-aviso-vista" style="display:none;"></div>' +

      /* EL AVISO AMARILLO (orden 165): hay registros de ESTA campaña que todavía apuntan a territorios que Territorios ya eliminó. No se borran ni se
         mueven solos —no hay a dónde—: se avisa y el enlace enseña cuáles son, por módulo. */
      '<div class="tg-aviso-eliminados" id="' + p + '-eliminados" style="display:none;" role="status">' +
        '<span id="' + p + '-eliminados-texto"></span> <a href="#" id="' + p + '-eliminados-ver">Ver el detalle</a>' +
        '<div class="tg-eliminados-detalle" id="' + p + '-eliminados-detalle" style="display:none;"></div>' +
      '</div>' +

      '<div id="' + p + '-form">' +
        '<div class="dc-sub">Agregar uno</div>' +
        '<div class="dc-g2">' +
          '<div class="campo">' +
            '<label for="' + p + '-departamento">Departamento</label>' +
            '<input id="' + p + '-departamento" list="' + p + '-lista-departamentos" autocomplete="off">' +
            '<datalist id="' + p + '-lista-departamentos"></datalist>' +
          '</div>' +
          '<div class="campo">' +
            '<label for="' + p + '-municipio">Municipio / Ciudad</label>' +
            '<input id="' + p + '-municipio" list="' + p + '-lista-municipios" autocomplete="off">' +
            '<datalist id="' + p + '-lista-municipios"></datalist>' +
          '</div>' +
        '</div>' +
        '<div class="dc-g2">' +
          '<div class="campo">' +
            '<label for="' + p + '-area">Área</label>' +
            '<select id="' + p + '-area">' +
              '<option value="">Selecciona...</option>' +
              '<option value="urbano">Urbano</option>' +
              '<option value="rural">Rural</option>' +
            '</select>' +
          '</div>' +
          '<div class="campo">' +
            '<label for="' + p + '-tipo">Tipo de zona</label>' +
            '<select id="' + p + '-tipo" data-sin-ordenar disabled>' +
              '<option value="">Elige primero el área</option>' +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div class="campo" id="' + p + '-campo-comuna" data-campo="comuna" style="display:none;">' +
          '<label for="' + p + '-comuna-padre">Comuna a la que pertenece</label>' +
          '<select id="' + p + '-comuna-padre"><option value="">Sin comuna específica</option></select>' +
        '</div>' +
        '<div class="campo" id="' + p + '-campo-corregimiento" data-campo="corregimiento" style="display:none;">' +
          '<label for="' + p + '-corregimiento-padre">Corregimiento al que pertenece</label>' +
          '<select id="' + p + '-corregimiento-padre"><option value="">Sin corregimiento específico</option></select>' +
        '</div>' +
        '<div class="campo">' +
          '<label for="' + p + '-nombre" id="' + p + '-label-nombre">Nombre de la zona</label>' +
          '<input id="' + p + '-nombre">' +
        '</div>' +
      '</div>' +

      /* EL FORMULARIO DE MODO CATÁLOGO (orden 152). Es otro bloque y no el de
         arriba con campos escondidos, a propósito: aquel crea en la tabla local
         y este le PIDE a Territorios que cree. Mezclarlos habría sido un solo
         formulario con dos destinos según una variable, que es como se mandan
         cosas al sitio equivocado. El Departamento y el Municipio no se piden:
         son los de la campaña y los pone el servidor. */
      '<div id="' + p + '-form-catalogo" style="display:none;">' +
        '<div class="dc-sub">Agregar uno</div>' +
        '<div class="tg-ambito" id="' + p + '-ambito"></div>' +
        /* TRES CAMPOS EN UNA FILA (orden 158): Tipo, Nombre y Pertenece. El
           «Pertenece» NO desaparece cuando el tipo no tiene padre (Comuna,
           Corregimiento): queda deshabilitado, para que la fila no salte de
           alto ni de ancho al cambiar el tipo. */
        '<div class="tg-fila-agregar" id="' + p + '-cat-fila">' +
          '<div class="campo">' +
            '<label for="' + p + '-cat-tipo">Tipo</label>' +
            '<select id="' + p + '-cat-tipo" data-sin-ordenar>' +
              '<option value="">Selecciona...</option>' +
              '<option value="Comuna">Comuna</option>' +
              '<option value="Barrio">Barrio</option>' +
              '<option value="Corregimiento">Corregimiento</option>' +
              '<option value="Vereda">Vereda</option>' +
            '</select>' +
          '</div>' +
          '<div class="campo">' +
            '<label for="' + p + '-cat-nombre">Nombre</label>' +
            '<input id="' + p + '-cat-nombre" autocomplete="off">' +
          '</div>' +
          '<div class="campo" id="' + p + '-cat-campo-pertenece">' +
            '<label for="' + p + '-cat-pertenece" id="' + p + '-cat-label-pertenece">Pertenece a</label>' +
            '<select id="' + p + '-cat-pertenece" disabled><option value="">Elige un tipo</option></select>' +
          '</div>' +
        '</div>' +
      '</div>' +

      /* LOS BOTONES DE LA FICHA, EN UNA SOLA LÍNEA (orden 158, B2). El de agregar
         (uno por modo: «Agregar» en la tabla local, «Enviar a Territorios» en el
         catálogo) vivía dentro de cada formulario y el par de Excel en otra barra
         más abajo; ahora comparten fila. Los tres del mismo alto, ancho, letra y
         radio (rejilla de tres columnas iguales: el ancho lo reparte la rejilla, no
         el texto). Cuál de los dos de agregar se ve lo decide aplicarModo(). El
         «Eliminar todos» va aparte, a la derecha: es otra clase de acción. */
      '<div class="tg-botones" id="' + p + '-barra">' +
        '<div class="tg-tres">' +
          '<button type="button" class="cfg-btn cfg-btn-amarillo" id="' + p + '-agregar">Agregar</button>' +
          '<button type="button" class="cfg-btn cfg-btn-amarillo" id="' + p + '-cat-agregar" style="display:none;">Enviar a Territorios</button>' +
          '<a class="cfg-btn cfg-btn-excel" id="' + p + '-exportar" ' +
             'href="/api/territorial/territorios/exportar-excel" target="_blank" rel="noopener">⬇ Exportar a Excel</a>' +
          '<label class="cfg-btn cfg-btn-excel" id="' + p + '-label-importar">' +
            '⬆ Importar desde Excel' +
            '<input type="file" id="' + p + '-importar" accept=".xlsx,.xls" style="display:none;">' +
          '</label>' +
        '</div>' +
        '<button type="button" class="cfg-btn btn-peligro" id="' + p + '-eliminar-todos">🗑 Eliminar todos</button>' +
      '</div>' +
      /* ORDEN 170: la casilla de importar «dejando el municipio igual a mi hoja». Solo en modo Catálogo con llave y solo para quien tiene mando
         (aplicarModo la muestra). Desmarcada por omisión: sin ella la importación es la de siempre. */
      '<div class="tg-reorganizar" id="' + p + '-fila-reorganizar" style="display:none;">' +
        '<label class="tg-reorg-check" for="' + p + '-reorganizar">' +
          '<input type="checkbox" id="' + p + '-reorganizar">' +
          '<span>Dejar el municipio igual a mi hoja (mover lo que esté en otro lugar)</span>' +
        '</label>' +
        '<div class="tg-reorg-ayuda">Marcada, además de crear lo que falta, se mueve a su lugar lo que el catálogo tiene bajo otro «Pertenece», y se le dice cuál de lo que hay en el municipio NO está en su hoja. ' +
          'Siempre se simula primero: nada se envía hasta que usted lo confirme.</div>' +
      '</div>' +

      '<div class="tg-resultado" id="' + p + '-resultado" style="display:none;"></div>' +

      '<div class="dc-sub">Lo que hay hoy</div>' +
      '<div class="tg-filtros">' +
        '<div class="campo">' +
          '<label for="' + p + '-buscar">Buscar</label>' +
          '<input id="' + p + '-buscar" placeholder="Nombre de la comuna, barrio, corregimiento o vereda" autocomplete="off">' +
        '</div>' +
        '<div class="campo">' +
          '<label for="' + p + '-filtro-tipo">Tipo</label>' +
          '<select id="' + p + '-filtro-tipo" data-sin-ordenar>' +
            '<option value="">Todos los tipos</option>' +
            '<option value="departamento">Departamento</option>' +
            '<option value="municipio">Municipio</option>' +
            '<option value="comuna">Comuna</option>' +
            '<option value="corregimiento">Corregimiento</option>' +
            '<option value="barrio">Barrio</option>' +
            '<option value="vereda">Vereda</option>' +
          '</select>' +
        '</div>' +
        '<div class="tg-conteo" id="' + p + '-conteo"></div>' +
      '</div>' +
      '<div class="tabla-contenedor">' +
        '<table class="tabla-alineada">' +
          '<thead><tr><th>Tipo</th><th>Nombre</th><th>Pertenece a</th><th></th></tr></thead>' +
          '<tbody id="' + p + '-tbody"></tbody>' +
        '</table>' +
      '</div>' +
      '<div class="vacio" id="' + p + '-vacio" style="display:none;"><div class="icono-vacio">▲</div>Aún no hay territorios registrados.</div>';
  }

  /** El modal de editar, que vive en <body> — nunca dentro de otro formulario. */
  function marcadoEditar(p) {
    return '' +
      '<div class="modal" style="max-width:420px;">' +
        '<div class="modal-header"><h3>Editar territorio</h3>' +
          '<button class="modal-cerrar" type="button" id="' + p + '-ed-cerrar">×</button></div>' +
        '<p style="color:var(--color-text-muted); font-size:0.85rem;">Los cambios se reflejan automáticamente en Estructura, Votantes y Eventos que ya usan este territorio. Si cambias el nombre, también se actualizan las personas cuyo campo «Comuna/Corregimiento de residencia» o «Barrio/Vereda de residencia» coincidía con el nombre anterior.</p>' +
        '<div class="mensaje-error" id="' + p + '-ed-error"></div>' +
        '<div class="mensaje-ok" id="' + p + '-ed-ok"></div>' +
        '<form id="' + p + '-ed-form">' +
          '<input type="hidden" id="' + p + '-ed-id">' +
          '<div class="campo"><label for="' + p + '-ed-tipo">Tipo</label><input id="' + p + '-ed-tipo" disabled></div>' +
          '<div class="campo"><label for="' + p + '-ed-nombre">Nombre</label><input id="' + p + '-ed-nombre" required></div>' +
          '<div class="campo" id="' + p + '-ed-campo-padre" style="display:none;">' +
            '<label for="' + p + '-ed-padre" id="' + p + '-ed-label-padre">Pertenece a</label>' +
            '<select id="' + p + '-ed-padre"></select>' +
          '</div>' +
          '<button type="submit" class="btn-primario">Guardar cambios</button>' +
        '</form>' +
      '</div>';
  }

  /**
   * LA CAJA DE «CORREGIR NOMBRE» (orden 160), solo en modo Catálogo. También vive
   * en <body>. Dos pasos: «Revisar corrección» simula (`?simular=1`: Territorios
   * dice qué pasaría, sin escribir) y solo entonces aparece «Enviar a Territorios».
   * Los errores salen en esta misma caja, nunca en un `alert`.
   */
  function marcadoCorregir(p) {
    return '' +
      '<div class="modal" style="max-width:480px;">' +
        '<div class="modal-header"><h3>Corregir nombre</h3>' +
          '<button class="modal-cerrar" type="button" id="' + p + '-co-cerrar">×</button></div>' +
        '<p class="tg-co-ayuda">Solo se corrige el nombre: el tipo y a qué pertenece no cambian aquí. ' +
          'La corrección se le envía a Territorios, que la revisa; cuando la aprueben, el nombre cambia solo en todas las campañas del municipio.</p>' +
        '<form id="' + p + '-co-form" autocomplete="off">' +
          '<input type="hidden" id="' + p + '-co-id">' +
          '<div class="campo"><label for="' + p + '-co-tipo">Tipo</label><input id="' + p + '-co-tipo" disabled></div>' +
          '<div class="campo"><label for="' + p + '-co-actual">Nombre actual</label><input id="' + p + '-co-actual" disabled></div>' +
          '<div class="campo"><label for="' + p + '-co-nuevo">Nombre nuevo</label><input id="' + p + '-co-nuevo" maxlength="120"></div>' +
          '<div class="campo"><label for="' + p + '-co-motivo">Motivo <small>(opcional)</small></label>' +
            '<textarea id="' + p + '-co-motivo" rows="3" maxlength="300" placeholder="Por qué se corrige: ayuda a quien lo revisa en Territorios."></textarea></div>' +
          /* EL RESULTADO VA JUSTO ENCIMA DE LOS BOTONES (orden 163): con la caja más alta que la pantalla, un resumen arriba y el «Enviar» abajo
             obligaba a subir para leer y bajar para enviar. */
          '<div class="mensaje-error" id="' + p + '-co-error"></div>' +
          '<div class="tg-resultado tg-resultado-ok" id="' + p + '-co-resumen" style="display:none;"></div>' +
          '<div class="tg-co-botones">' +
            /* type="button" Y NO "submit", A PROPÓSITO: common.js pone en «Guardando…» el botón submit de CUALQUIER
               formulario y solo lo suelta cuando aparece un .mensaje-ok, así que tras simular se quedaba diciendo
               «Guardando…» hasta que saltara el plazo de 12 s. Esto no guarda nada: revisa. */
            '<button type="button" class="cfg-btn btn-secundario" id="' + p + '-co-revisar">Revisar corrección</button>' +
            '<button type="button" class="cfg-btn cfg-btn-amarillo" id="' + p + '-co-enviar" style="display:none;">Enviar a Territorios</button>' +
            '<button type="button" class="cfg-btn btn-secundario" id="' + p + '-co-cancelar">Cancelar</button>' +
          '</div>' +
        '</form>' +
      '</div>';
  }

  /**
   * LA CAJA DE «ELIMINAR» (órdenes 163 y 165), solo en modo Catálogo, en <body> como las otras.
   *
   * LO PRIMERO QUE PREGUNTA ES «¿POR QUÉ SE ELIMINA?», porque de eso depende todo lo demás:
   *   · «Está repetido» → la fusión de la orden 163: se elige de cuál es duplicado (el que se queda) y sus registros pasan solos;
   *   · «No pertenece a este municipio», «No existe» y «Otro» → no hay a dónde pasar nada: si ALGÚN registro de esta campaña lo usa, no
   *     se deja enviar y se dice cuáles hay que pasar a otro territorio (o que use «Está repetido»). «Otro» pide el motivo en texto.
   * Dos pasos, como «Corregir nombre»: «Revisar» simula (`?simular=1`) y solo entonces aparece «Enviar a Territorios». Errores en esta caja.
   */
  function marcadoEliminar(p) {
    var opcion = function (valor, texto) {
      return '<label class="tg-el-op"><input type="radio" name="' + p + '-el-por" value="' + valor + '"> <span>' + texto + '</span></label>';
    };
    return '' +
      '<div class="modal" style="max-width:560px;">' +
        '<div class="modal-header"><h3>Eliminar</h3>' +
          '<button class="modal-cerrar" type="button" id="' + p + '-el-cerrar">×</button></div>' +
        '<form id="' + p + '-el-form" autocomplete="off">' +
          '<input type="hidden" id="' + p + '-el-id">' +
          '<div class="tg-fila-el">' +
            '<div class="campo"><label for="' + p + '-el-tipo">Tipo</label><input id="' + p + '-el-tipo" disabled></div>' +
            '<div class="campo"><label for="' + p + '-el-actual">El que se elimina</label><input id="' + p + '-el-actual" disabled></div>' +
          '</div>' +
          '<div class="campo" role="radiogroup" aria-labelledby="' + p + '-el-por-rotulo"><div class="tg-el-pregunta" id="' + p + '-el-por-rotulo">¿Por qué se elimina?</div>' +
            '<div class="tg-el-opciones">' +
              opcion('repetido', 'Está repetido') + opcion('no_corresponde', 'No pertenece a este municipio') +
              opcion('no_existe', 'No existe') + opcion('otro', 'Otro') +
            '</div></div>' +
          '<div id="' + p + '-el-sec-dup" style="display:none;"><div class="campo"><label for="' + p + '-el-buscar">Es duplicado de <small>(el que se queda)</small></label>' +
            '<input id="' + p + '-el-buscar" placeholder="Buscar por nombre…" aria-label="Buscar el territorio que se queda">' +
            '<select id="' + p + '-el-destino" size="3" aria-label="Territorios del mismo tipo y municipio" class="tg-el-lista"></select>' +
            '<small id="' + p + '-el-lista-nota" class="tg-el-nota"></small></div></div>' +
          '<div class="campo" id="' + p + '-el-sec-motivo" style="display:none;"><label for="' + p + '-el-motivo" id="' + p + '-el-rotulo-motivo">Motivo <small>(opcional)</small></label>' +
            '<textarea id="' + p + '-el-motivo" class="tg-el-motivo" rows="2" maxlength="300" placeholder="Ayuda a quien lo revisa en Territorios."></textarea></div>' +
          '<div class="tg-el-uso" id="' + p + '-el-uso">Contando los registros de esta campaña…</div>' +
          /* El resultado, JUSTO ENCIMA de los botones (ver la nota de marcadoCorregir). */
          '<div class="mensaje-error" id="' + p + '-el-error"></div>' +
          '<div class="tg-resultado tg-resultado-ok" id="' + p + '-el-resumen" style="display:none;"></div>' +
          '<div class="tg-co-botones">' +
            /* type="button" Y NO "submit": ver la nota de marcadoCorregir (el «Guardando…» global de common.js). */
            '<button type="button" class="cfg-btn btn-secundario" id="' + p + '-el-revisar">Revisar</button>' +
            '<button type="button" class="cfg-btn cfg-btn-amarillo" id="' + p + '-el-enviar" style="display:none;">Enviar a Territorios</button>' +
            '<button type="button" class="cfg-btn btn-secundario" id="' + p + '-el-cancelar">Cancelar</button>' +
          '</div>' +
        '</form>' +
      '</div>';
  }

  /**
   * LA CAJA DE «QUITAR AVISO» (orden 168). Una confirmación PROPIA —nunca el `confirm` del navegador—, en <body> como las otras. Quitar el aviso de
   * una solicitud RECHAZADA no toca nada en Territorios (sigue rechazada allá): solo deja de verse en esta campaña, y la caja lo dice.
   */
  function marcadoQuitarAviso(p) {
    return '' +
      '<div class="modal" style="max-width:460px;">' +
        '<div class="modal-header"><h3>Quitar aviso</h3>' +
          '<button class="modal-cerrar" type="button" id="' + p + '-qa-cerrar">×</button></div>' +
        '<p id="' + p + '-qa-texto" class="tg-qa-texto"></p>' +
        '<div class="mensaje-error" id="' + p + '-qa-error"></div>' +
        '<div class="tg-co-botones">' +
          /* type="button": ver la nota de marcadoCorregir (el «Guardando…» global de common.js solo engancha los submit). */
          '<button type="button" class="cfg-btn cfg-btn-amarillo" id="' + p + '-qa-confirmar">Quitar aviso</button>' +
          '<button type="button" class="cfg-btn btn-secundario" id="' + p + '-qa-cancelar">Cancelar</button>' +
        '</div>' +
      '</div>';
  }

  /** Una fecha UTC (con Z) en hora de Colombia, que es la que lee quien la mira. */
  function fechaColombia(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    } catch (_) { return ''; }
  }

  /**
   * @param {object} opciones
   *   raiz       {HTMLElement|string} contenedor (o su id) donde se pinta.
   *   prefijo    {string}  prefijo de los ids. Por omisión 'tg'.
   *   alCambiar  {function} se llama tras cada cambio que afecte a otros
   *              (crear, editar, borrar, importar). La pantalla que la pase
   *              puede refrescar lo suyo; la ficha no sabe qué hay alrededor.
   */
  function crearGestionTerritorios(opciones) {
    var cfg = opciones || {};
    var raiz = typeof cfg.raiz === 'string' ? document.getElementById(cfg.raiz) : cfg.raiz;
    if (!raiz) throw new Error('crearGestionTerritorios: falta el contenedor.');
    var p = cfg.prefijo || 'tg';
    var alCambiar = typeof cfg.alCambiar === 'function' ? cfg.alCambiar : function () {};

    var lista = [];
    var catalogo = null;
    var editable = true;     // hasta que el servidor diga lo contrario
    var mando = false;       // falla cerrado: sin respuesta, no se ofrece escribir
    var conectado = false;   // ¿la campaña tiene llave de Territorios? (orden 152)
    var ambito = null;       // { departamento, municipio } del ámbito, para el formulario de catálogo
    var pendienteDeEnviar = null;   // las filas ya simuladas, esperando el «Enviar a Territorios»
    var simuladaReorganizar = null; // { archivo, cuerpo } de la última simulación «dejando el municipio igual a mi hoja» (orden 170)
    var pendientes = {};            // territorio_id → solicitud pendiente en Territorios: corrección de nombre (160) o eliminación (163)
    var rechazadas = {};            // territorio_id → eliminación que Territorios rechazó hace poco, con su motivo (orden 163)
    var simuladaEliminar = null;    // { id, por, destino, motivo } de la última simulación buena de «Eliminar»
    var quitando = null;            // { solicitud_id, territorio_id } mientras la caja de «Quitar aviso» está abierta (orden 168)
    var eliminadosEnUso = { total: 0, territorios: [] };   // territorios eliminados que aún usan registros de esta campaña (orden 165)
    var simuladaCorreccion = null;  // { id, nuevo, motivo } de la última simulación buena de «Corregir nombre»
    var usa = { comunas: true, barrios: true, corregimientos: true, veredas: true };
    var iniciado = false;

    var el = function (sufijo) { return document.getElementById(p + '-' + sufijo); };

    /* ---------------------------------------------------------------- pintar */

    raiz.innerHTML = marcado(p);
    var overlayEditar = document.createElement('div');
    overlayEditar.className = 'overlay';
    overlayEditar.id = p + '-ed-overlay';
    overlayEditar.innerHTML = marcadoEditar(p);
    document.body.appendChild(overlayEditar);
    var overlayCorregir = document.createElement('div');
    overlayCorregir.className = 'overlay';
    overlayCorregir.id = p + '-co-overlay';
    overlayCorregir.innerHTML = marcadoCorregir(p);
    document.body.appendChild(overlayCorregir);
    var overlayEliminar = document.createElement('div');
    overlayEliminar.className = 'overlay';
    overlayEliminar.id = p + '-el-overlay';
    overlayEliminar.innerHTML = marcadoEliminar(p);
    document.body.appendChild(overlayEliminar);
    var overlayQuitar = document.createElement('div');
    overlayQuitar.className = 'overlay';
    overlayQuitar.id = p + '-qa-overlay';
    overlayQuitar.innerHTML = marcadoQuitarAviso(p);
    document.body.appendChild(overlayQuitar);

    function mostrar(sufijo, visible) {
      var e = el(sufijo);
      if (e) e.style.display = visible ? '' : 'none';
    }

    function limpiarMensajes() {
      ['error', 'ok'].forEach(function (s) {
        var e = el(s);
        if (e) { e.classList.remove('visible'); e.textContent = ''; }
      });
    }

    function decir(sufijo, texto) {
      var e = el(sufijo);
      if (!e) return;
      e.textContent = texto;
      e.classList.add('visible');
    }

    /* ------------------------------------------------- lo que se puede hacer */

    /**
     * Aplica el modo que dijo el servidor. Lo que decide es `modo`, no el rol:
     * `editable` apaga TODA escritura (campaña conectada al catálogo) y `mando`
     * distingue a quien puede escribir de quien solo mira.
     */
    function aplicarModo() {
      var puedeEscribir = editable && mando;
      /* EN MODO CATÁLOGO TAMBIÉN SE PUEDE SUBIR (orden 152), pero no a la base
         de la campaña: a Territorios, y solo si hay llave. Son tres estados y
         no dos, así que se nombran. */
      var subeAlCatalogo = !editable && mando && conectado;

      mostrar('form', puedeEscribir);
      mostrar('agregar', puedeEscribir);              // orden 158: el botón ya no vive dentro del formulario
      mostrar('cat-agregar', subeAlCatalogo);
      mostrar('eliminar-todos', puedeEscribir);
      mostrar('form-catalogo', subeAlCatalogo);
      mostrar('label-importar', puedeEscribir || subeAlCatalogo);
      mostrar('fila-reorganizar', subeAlCatalogo);     // orden 170
      mostrar('ayuda', puedeEscribir || subeAlCatalogo);
      mostrar('aviso-vista', !editable);

      if (!editable) {
        var aviso = el('aviso-vista');
        if (aviso) {
          if (!mando) {
            /* Quien solo mira: el texto de siempre. */
            aviso.textContent = 'Los territorios de esta campaña vienen del Catálogo Territorial y no se '
              + 'editan aquí: si falta alguno, o hay un nombre mal escrito, se corrige una vez en el '
              + 'catálogo y el cambio aparece solo en todas las campañas.';
          } else if (!conectado) {
            aviso.textContent = 'Esta campaña aún no está conectada con Territorios. Los territorios se '
              + 'ven, pero para agregar o importar hay que generarle su llave primero.';
          } else {
            aviso.textContent = 'Los territorios vienen del Catálogo Territorial y los comparten todas '
              + 'las campañas del municipio. Lo que agregue o importe aquí se envía a Territorios: lo '
              + 'correcto entra al momento; lo dudoso queda pendiente de revisión.';
          }
        }
      }
      /* Exportar NO es escribir: se ofrece siempre que la ruta lo acepte, y la
         ruta lo acepta a quien tenga mando o el permiso «Importar / Exportar».
         Si no hay mando se deja igual: un 403 legible es mejor que esconder
         una descarga a quien la matriz sí le dio. */
      var barra = el('barra');
      if (barra) barra.style.display = '';
    }

    /* ------------------------------------------------------------ la tabla */

    function filtradas() {
      var texto = norm(el('buscar') ? el('buscar').value : '');
      var tipo = el('filtro-tipo') ? el('filtro-tipo').value : '';
      return lista.filter(function (t) {
        if (tipo && t.tipo !== tipo) return false;
        if (texto && norm(t.nombre).indexOf(texto) === -1) return false;
        return true;
      });
    }

    function renderTabla() {
      var tbody = el('tbody');
      if (!tbody) return;
      var filas = filtradas();
      var porId = {};
      lista.forEach(function (t) { porId[t.id] = t; });

      var vacio = el('vacio');
      if (vacio) {
        vacio.style.display = filas.length ? 'none' : 'block';
        vacio.lastChild.textContent = lista.length
          ? 'Ningún territorio coincide con la búsqueda.'
          : 'Aún no hay territorios registrados.';
      }
      var conteo = el('conteo');
      if (conteo) {
        conteo.textContent = lista.length
          ? (filas.length === lista.length
              ? filas.length + ' territorio(s)'
              : filas.length + ' de ' + lista.length + ' territorio(s)')
          : '';
      }

      tbody.innerHTML = filas.map(function (t) {
        var padre = t.padre_id && porId[t.padre_id] ? lugar(porId[t.padre_id].nombre) : '—';
        var acciones = '';
        if (editable && mando && TIPOS_EDITABLES.indexOf(t.tipo) !== -1) {
          acciones += '<button type="button" class="btn-secundario btn-sm" data-tg-editar="' + t.id + '" title="Editar">✏️ Editar</button> ';
          acciones += '<button type="button" class="btn-peligro btn-sm" data-tg-eliminar="' + t.id + '">Eliminar</button>';
        }
        /* EN MODO CATÁLOGO (orden 160): quien tiene mando puede PEDIR la corrección del nombre
           de una comuna, corregimiento, barrio o vereda. Con una corrección ya pendiente se
           muestra la etiqueta y no el botón: una segunda sería un 409 de Territorios. */
        var etiquetaPendiente = '';
        var corrige = !editable && mando && conectado && TIPOS_EDITABLES.indexOf(t.tipo) !== -1;
        var pend = corrige ? pendientes[t.id] : null;
        if (pend) {
          etiquetaPendiente = ' <span class="tg-tag-pendiente" data-tg-pendiente="' + t.id + '" title="' + esc(tituloPendiente(pend)) + '">' +
            (esEliminacion(pend) ? 'Eliminación pendiente' : (pend.tipo === 'mover' ? 'Movimiento pendiente' : 'Corrección pendiente')) + '</span>';
        } else if (corrige) {
          var rech = rechazadas[t.id];
          if (rech) {
            etiquetaPendiente = ' <span class="tg-tag-rechazada" data-tg-rechazada="' + t.id + '" title="' + esc(tituloRechazada(rech)) + '">' +
              (rech.tipo === 'cambio_nombre' ? 'Corrección rechazada' : (rech.tipo === 'mover' ? 'Movimiento rechazado' : 'Eliminación rechazada')) + '</span>' +
              /* Orden 168: solo las RECHAZADAS llevan «Quitar aviso» (las pendientes no: están esperando a Territorios). */
              ' <button type="button" class="btn-secundario btn-sm tg-btn-quitar" data-tg-quitar-aviso="' + rech.solicitud_id + '" title="Quitar el aviso de rechazo. La solicitud sigue rechazada en Territorios; solo deja de verse en esta campaña.">✕ Quitar aviso</button>';
          }
          acciones += '<button type="button" class="btn-secundario btn-sm" data-tg-corregir="' + t.id + '" title="Pedirle a Territorios que corrija el nombre">✏️ Corregir nombre</button> ';
          acciones += '<button type="button" class="btn-secundario btn-sm" data-tg-eliminar-cat="' + t.id + '" title="Pedirle a Territorios que lo elimine (está repetido, no corresponde o no existe)">🗑 Eliminar</button>';
        }
        return '<tr>' +
          '<td><span class="tag-tipo">' + esc(t.tipo) + '</span></td>' +
          '<td><strong>' + esc(lugar(t.nombre)) + '</strong>' + etiquetaPendiente + '</td>' +
          '<td>' + esc(padre) + '</td>' +
          /* Las acciones BAJAN DE LÍNEA si no caben (orden 163): a 1366 px, «Corregir nombre» + «Eliminar duplicado» no entran en una sola y la segunda se cortaba. */
          '<td><div class="tg-acciones-fila">' + acciones + '</div></td>' +
        '</tr>';
      }).join('');
    }

    var RAZONES = { no_corresponde: 'No pertenece a este municipio', no_existe: 'No existe', otro: 'Otro' };

    /** ¿Es una eliminación (con duplicado o sin él) y no una corrección de nombre? */
    function esEliminacion(x) { return x && (x.tipo === 'eliminar_duplicado' || x.tipo === 'eliminar'); }

    /** De qué padre a cuál, para el título de un movimiento (orden 170). */
    function deA(x) {
      var a = x.padre_actual && x.padre_actual.nombre ? '«' + lugar(x.padre_actual.nombre) + '»' : 'su lugar actual';
      var b = x.padre_nuevo && x.padre_nuevo.nombre ? '«' + lugar(x.padre_nuevo.nombre) + '»' : 'otro lugar';
      return 'de ' + a + ' a ' + b;
    }

    function tituloPendiente(pend) {
      var cuando = fechaColombia(pend.creada_en);
      var fecha = cuando ? ' (' + cuando + ')' : '';
      if (pend.tipo === 'mover') {
        return 'Pedida a Territorios: pasar «' + lugar(pend.nombre_actual) + '» ' + deA(pend) + (pend.lote ? ' (lote #' + pend.lote + ')' : '') + fecha +
          '. Cuando la aprueben, cambia de lugar en todas las campañas del municipio.';
      }
      if (pend.tipo === 'eliminar_duplicado') {
        return 'Pedida a Territorios: eliminar «' + lugar(pend.nombre_actual) + '» como duplicado de «' + lugar(pend.duplicado_de ? pend.duplicado_de.nombre : '') + '»' + fecha +
          '. Cuando la aprueben, desaparece en todas las campañas del municipio y sus registros pasan al que se queda.';
      }
      if (pend.tipo === 'eliminar') {
        return 'Pedida a Territorios: eliminar «' + lugar(pend.nombre_actual) + '» (' + (RAZONES[pend.motivo_eliminar] || 'sin duplicado') +
          (pend.motivo ? ': ' + pend.motivo : '') + ')' + fecha + '. Cuando la aprueben, desaparece en todas las campañas del municipio.';
      }
      return 'Pedida a Territorios: «' + lugar(pend.nombre_actual) + '» → «' + lugar(pend.nombre_nuevo) + '»' + fecha +
        '. Cuando la aprueben, el nombre cambia solo en todas las campañas del municipio.';
    }

    function tituloRechazada(rech) {
      var cuando = fechaColombia(rech.resuelta_en);
      var motivo = rech.motivo_rechazo_texto || rech.motivo_rechazo;
      var que = rech.tipo === 'mover'
        ? 'Territorios no aprobó pasar «' + lugar(rech.nombre_actual) + '» ' + deA(rech)
        : (rech.tipo === 'cambio_nombre'
        ? 'Territorios no aprobó cambiar el nombre' + (rech.nombre_nuevo ? ' a «' + lugar(rech.nombre_nuevo) + '»' : '')
        : (rech.tipo === 'eliminar'
          ? 'Territorios no aprobó eliminarlo (' + (RAZONES[rech.motivo_eliminar] || 'sin duplicado') + ')'
          : 'Territorios no aprobó eliminarlo como duplicado' + (rech.duplicado_de && rech.duplicado_de.nombre ? ' de «' + lugar(rech.duplicado_de.nombre) + '»' : '')));
      return que + (cuando ? ' (' + cuando + ')' : '') + (motivo ? '. Motivo: ' + motivo : '.') + ' Puede volver a pedirlo.';
    }

    /**
     * Las correcciones pendientes, para las etiquetas. SI FALLA, LA TABLA SALE
     * IGUAL SIN ETIQUETAS: es información de cortesía, no puede estropear la
     * ficha. (La ruta del servidor ya contesta 200 con `disponible: false`; el
     * catch es por si ni eso llega.)
     */
    async function cargarPendientes() {
      pendientes = {};
      rechazadas = {};
      if (!(!editable && mando && conectado)) return;
      try {
        var r = await api('/territorial/territorios/catalogo/solicitudes');
        ((r && r.pendientes) || []).forEach(function (x) { pendientes[x.territorio_id] = x; });
        ((r && r.rechazadas) || []).forEach(function (x) { rechazadas[x.territorio_id] = x; });
      } catch (_) { pendientes = {}; rechazadas = {}; }
    }

    /**
     * AL ABRIR LA FICHA (orden 163): pide al servidor que pase al que se queda los registros de los territorios que Territorios fusionó
     * desde la última vez. No espera ni da error: si movió algo, se vuelve a leer la lista; si no, no pasó nada.
     */
    function reapuntarAlAbrir() {
      if (!(!editable && mando && conectado)) return;
      cargarEliminadosEnUso();       // la vista ya dice cuáles están eliminados: el aviso no espera a Territorios
      api('/territorial/territorios/catalogo/reapuntar', { method: 'POST' }).then(function (r) {
        if (r && r.aplicadas > 0) return cargarLista().then(function () { return cargarPendientes(); }).then(renderTabla);
      }).catch(function () { /* Territorios no contestó: se reintenta en el próximo ciclo */ })
        .then(cargarEliminadosEnUso);   // y se repinta con lo que haya dicho Territorios en este ciclo
    }

    /* ------------------------------------------------- aviso: registros que usan territorios eliminados (orden 165) */

    async function cargarEliminadosEnUso() {
      if (!(!editable && mando && conectado)) { eliminadosEnUso = { total: 0, territorios: [] }; pintarEliminados(); return; }
      try {
        var r = await api('/territorial/territorios/catalogo/eliminados-en-uso');
        eliminadosEnUso = { total: Number(r && r.total) || 0, territorios: (r && r.territorios) || [] };
      } catch (_) { eliminadosEnUso = { total: 0, territorios: [] }; }
      pintarEliminados();
    }

    function pintarEliminados() {
      var caja = el('eliminados');
      if (!caja) return;
      var n = eliminadosEnUso.total;
      caja.style.display = n > 0 ? 'block' : 'none';
      if (!(n > 0)) { el('eliminados-detalle').style.display = 'none'; return; }
      el('eliminados-texto').innerHTML = '⚠ <b>' + n + '</b> registro' + (n === 1 ? '' : 's') + ' usa' + (n === 1 ? '' : 'n') + ' territorios eliminados.';
      el('eliminados-detalle').innerHTML = '<p>Territorios ya eliminó ' + (eliminadosEnUso.territorios.length === 1 ? 'este territorio' : 'estos territorios') +
        ' y a estos registros no se les puede dar otro lugar solos: <b>no se borran ni se mueven</b>. Abra cada ficha y cámbiele el territorio.</p><ul>' +
        eliminadosEnUso.territorios.map(function (t) {
          return '<li><b>«' + esc(lugar(t.nombre || ('id ' + t.id))) + '»</b>' + (t.tipo ? ' (' + esc(t.tipo) + ')' : '') + ': ' +
            t.modulos.map(function (m) { return '<span class="tg-el-mod"><b>' + m.cantidad + '</b> ' + esc(m.etiqueta) + '</span>'; }).join(' · ') + '</li>';
        }).join('') + '</ul>';
    }

    /* --------------------------------------------------------- cargar datos */

    async function cargarLista() {
      lista = await api('/territorial/territorios');
      renderTabla();
    }

    async function cargarModo() {
      try {
        var r = await api('/territorial/territorios/modo');
        editable = r.editable !== false;
        mando = r.mando === true;
        conectado = r.catalogoConectado === true;
      } catch (_) {
        /* FALLA CERRADO. Sin respuesta no se ofrece escribir: un botón que
           siempre contesta 403 es peor que no estar. */
        mando = false;
        conectado = false;
      }
      aplicarModo();
    }

    async function cargarFlagsCampana() {
      try {
        var c = await api('/configuracion/campana');
        usa.comunas = c.ciudad_tiene_comunas !== 0;
        usa.barrios = c.usar_nombre_barrios !== 0;
        usa.corregimientos = c.usar_nombre_corregimientos !== 0;
        usa.veredas = c.usar_nombre_veredas !== 0;
      } catch (_) { /* si falla, se asume que los usa todos (como antes) */ }
    }

    async function cargarCatalogo() {
      if (catalogo) return;
      catalogo = await bajarCatalogoColombia();
      var dl = el('lista-departamentos');
      if (dl) {
        dl.innerHTML = catalogo.departamentos.map(function (d) {
          return '<option value="' + esc(d) + '">';
        }).join('');
      }
    }

    function municipiosDelDepartamento() {
      var depto = el('departamento') ? el('departamento').value.trim() : '';
      var municipios = (catalogo && catalogo.municipiosPorDepartamento[depto]) || [];
      var dl = el('lista-municipios');
      if (dl) {
        dl.innerHTML = municipios.map(function (m) {
          return '<option value="' + esc(m) + '">';
        }).join('');
      }
    }

    /* ------------------------------------------------- área, tipo y el padre */

    function tiposDelArea() {
      var sel = el('tipo');
      var label = el('label-nombre');
      var area = el('area') ? el('area').value : '';
      var tipos = [];
      if (area === 'urbano') {
        // Solo los tipos que la campaña sí usa (ficha «Territorio»): ofrecer
        // uno apagado crearía zonas que después ningún formulario deja elegir.
        if (usa.comunas) tipos.push(['comuna', 'Comuna']);
        if (usa.barrios) tipos.push(['barrio', 'Barrio']);
        label.textContent = usa.comunas && usa.barrios ? 'Nombre de la comuna o barrio'
          : (usa.comunas ? 'Nombre de la comuna' : 'Nombre del barrio');
        if (!tipos.length) label.textContent = 'Nombre de la zona';
        sel.innerHTML = tipos.length
          ? tipos.map(function (t) { return '<option value="' + t[0] + '">' + t[1] + '</option>'; }).join('')
          : '<option value="">La campaña no usa comunas ni barrios</option>';
        sel.disabled = tipos.length === 0;
      } else if (area === 'rural') {
        if (usa.corregimientos) tipos.push(['corregimiento', 'Corregimiento']);
        if (usa.veredas) tipos.push(['vereda', 'Vereda']);
        label.textContent = usa.corregimientos && usa.veredas ? 'Nombre del corregimiento o vereda'
          : (usa.corregimientos ? 'Nombre del corregimiento' : 'Nombre de la vereda');
        if (!tipos.length) label.textContent = 'Nombre de la zona';
        sel.innerHTML = tipos.length
          ? tipos.map(function (t) { return '<option value="' + t[0] + '">' + t[1] + '</option>'; }).join('')
          : '<option value="">La campaña no usa corregimientos ni veredas</option>';
        sel.disabled = tipos.length === 0;
      } else {
        sel.disabled = true;
        sel.innerHTML = '<option value="">Elige primero el área</option>';
        label.textContent = 'Nombre de la zona';
      }
      camposPadre();
    }

    /** El municipio ya creado que coincide con el Departamento + Municipio escritos. */
    function municipioActual() {
      var nd = norm(el('departamento') ? el('departamento').value : '');
      var nm = norm(el('municipio') ? el('municipio').value : '');
      if (!nd || !nm) return null;
      var depto = lista.find(function (t) { return t.tipo === 'departamento' && norm(t.nombre) === nd; });
      if (!depto) return null;
      return lista.find(function (t) {
        return t.tipo === 'municipio' && t.padre_id === depto.id && norm(t.nombre) === nm;
      }) || null;
    }

    /**
     * Muestra y llena el selector de Comuna (para un Barrio) o de
     * Corregimiento (para una Vereda). Sin elegir ninguno, la zona cuelga del
     * municipio — que es lo que significa «Sin comuna específica».
     */
    function camposPadre() {
      var tipo = el('tipo') ? el('tipo').value : '';
      mostrar('campo-comuna', false);
      mostrar('campo-corregimiento', false);
      var muni = municipioActual();
      if (tipo === 'barrio') {
        el('campo-comuna').style.display = 'block';
        var comunas = muni ? lista.filter(function (t) { return t.tipo === 'comuna' && t.padre_id === muni.id; }) : [];
        el('comuna-padre').innerHTML = '<option value="">Sin comuna específica</option>' +
          comunas.map(function (c) { return '<option value="' + c.id + '">' + esc(lugar(c.nombre)) + '</option>'; }).join('');
      } else if (tipo === 'vereda') {
        el('campo-corregimiento').style.display = 'block';
        var corr = muni ? lista.filter(function (t) { return t.tipo === 'corregimiento' && t.padre_id === muni.id; }) : [];
        el('corregimiento-padre').innerHTML = '<option value="">Sin corregimiento específico</option>' +
          corr.map(function (c) { return '<option value="' + c.id + '">' + esc(lugar(c.nombre)) + '</option>'; }).join('');
      }
    }

    /* La última ubicación usada se recuerda en ESTE navegador, con la misma
       clave que usaba el modal — quien ya la tenía no la pierde. */
    function precargarUbicacion() {
      var guardado = null;
      try { guardado = localStorage.getItem('ultimaUbicacionTerritorio'); } catch (_) { return; }
      if (!guardado) return;
      try {
        var u = JSON.parse(guardado);
        el('departamento').value = u.departamento || '';
        municipiosDelDepartamento();
        el('municipio').value = u.municipio || '';
      } catch (_) { /* ignorar */ }
    }


    /* ============================================================ CATÁLOGO
       Lo de aquí abajo solo corre en modo Catálogo: no escribe en la base de
       la campaña, le pide a Territorios que escriba en el catálogo que todas
       comparten. (Orden 152.)
       ==================================================================== */

    /** El Departamento y el Municipio de la campaña, sacados de lo que ya ve. */
    function calcularAmbito() {
      var municipios = lista.filter(function (t) { return t.tipo === 'municipio'; });
      if (!municipios.length) { ambito = null; return; }
      var m = municipios[0];
      var porId = {};
      lista.forEach(function (t) { porId[t.id] = t; });
      var d = m.padre_id && porId[m.padre_id] ? porId[m.padre_id] : null;
      ambito = {
        municipio: m.nombre,
        municipioId: m.id,
        departamento: d ? d.nombre : '',
        varios: municipios.length > 1,
        municipios: municipios
      };
      var caja = el('ambito');
      if (!caja) return;
      caja.innerHTML = ambito.varios
        ? 'Esta campaña abarca <b>' + municipios.length + ' municipios</b>. Para subir uno a uno, elija el municipio en el Excel: aquí se agrega en <b>' + esc(lugar(m.nombre)) + '</b>.'
        : 'Se agregará en <b>' + esc(lugar(m.nombre)) + '</b>' + (ambito.departamento ? ', ' + esc(lugar(ambito.departamento)) : '') + '.';
    }

    /**
     * El «Pertenece a» del formulario de catálogo: comunas para un barrio,
     * corregimientos para una vereda. Para comuna y corregimiento no se
     * pregunta — cuelgan del municipio — y el campo QUEDA A LA VISTA pero
     * deshabilitado (orden 158): si desapareciera, la fila de tres campos
     * saltaría cada vez que se cambia el tipo.
     *
     * Para una vereda, «Sin corregimiento» es una opción legítima y no un
     * descuido: en el catálogo la inmensa mayoría de las veredas cuelgan
     * directamente del municipio.
     */
    function catalogoCamposPadre() {
      var tipo = el('cat-tipo') ? el('cat-tipo').value : '';
      var sel = el('cat-pertenece');
      var rotulo = el('cat-label-pertenece');
      if (!sel || !rotulo) return;
      if (tipo !== 'Barrio' && tipo !== 'Vereda') {
        sel.disabled = true;
        sel.innerHTML = '<option value="">' + (tipo ? 'No aplica' : 'Elige un tipo') + '</option>';
        rotulo.textContent = 'Pertenece a';
        return;
      }
      sel.disabled = false;
      var tipoPadre = tipo === 'Barrio' ? 'comuna' : 'corregimiento';
      rotulo.textContent = tipo === 'Barrio' ? 'Pertenece a la comuna' : 'Pertenece al corregimiento';
      var muniId = ambito ? ambito.municipioId : null;
      var padres = lista.filter(function (t) { return t.tipo === tipoPadre && (!muniId || t.padre_id === muniId); });
      sel.innerHTML = '<option value="">' + (tipo === 'Barrio' ? 'Sin comuna' : 'Sin corregimiento') + '</option>'
        + padres.map(function (x) { return '<option value="' + esc(x.nombre) + '">' + esc(lugar(x.nombre)) + '</option>'; }).join('');
    }

    /** Lo que contestó Territorios para UNA fila, dicho en palabras. */
    function palabrasDelResultado(estado, motivo) {
      if (estado === 'insertada') return 'Entró al catálogo.';
      if (estado === 'existia') return 'Ya existía: no se tocó.';
      if (estado === 'repetida') return 'Viene repetida en el archivo.';
      if (estado === 'pendiente') return 'Quedó pendiente de revisión' + (motivo ? ': ' + motivo : '.');
      return motivo || 'No se pudo crear.';
    }

    /** Cuenta por estado lo que devolvió Territorios, sea cual sea el envoltorio. */
    function contarResultados(cuerpo) {
      var filas = (cuerpo && (cuerpo.filas || cuerpo.resultados || cuerpo.detalle)) || [];
      if (!Array.isArray(filas)) filas = [];
      var cuenta = { insertada: 0, existia: 0, repetida: 0, pendiente: 0, error: 0 };
      filas.forEach(function (f) {
        var e = f && (f.estado || f.resultado);
        if (cuenta[e] === undefined) cuenta.error++; else cuenta[e]++;
      });
      return { filas: filas, cuenta: cuenta };
    }

    /** Pinta el resumen de un envío (o de una simulación) en la caja de siempre. */
    function pintarResumenCatalogo(cuerpo, simulado) {
      var r = contarResultados(cuerpo);
      var c = r.cuenta;
      var verbo = simulado
        ? ['Se insertarían', 'ya existían', 'quedarían pendientes', 'errores']
        : ['Se insertaron', 'ya existían', 'quedaron pendientes', 'errores'];
      var html = '<div class="tg-res-titulo">' + (simulado ? 'Esto es lo que pasaría' : 'Envío terminado') + '</div>' +
        '<ul class="tg-res-lista">' +
          '<li><b>' + c.insertada + '</b> ' + verbo[0].toLowerCase().replace('se ', '') + '</li>' +
          '<li><b>' + c.existia + '</b> ' + verbo[1] + '</li>' +
          '<li><b>' + c.pendiente + '</b> ' + verbo[2] + '</li>' +
          '<li><b>' + (c.error + c.repetida) + '</b> ' + verbo[3] + '</li>' +
        '</ul>';
      var noCorrectas = r.filas.filter(function (f) {
        var e = f && (f.estado || f.resultado);
        return e !== 'insertada' && e !== 'existia';
      });
      if (noCorrectas.length) {
        html += '<div class="tg-res-errores"><b>Filas que hay que mirar</b><ul>' +
          noCorrectas.slice(0, 20).map(function (f) {
            var donde = f.fila ? 'Fila ' + f.fila : (f.Nombre || f.nombre || '');
            return '<li>' + esc(donde) + ': ' + esc(palabrasDelResultado(f.estado || f.resultado, f.motivo || f.mensaje)) + '</li>';
          }).join('') + '</ul>' +
          (noCorrectas.length > 20 ? '<small>Se muestran las primeras 20 de ' + noCorrectas.length + '.</small>' : '') +
          '</div>';
      }
      var caja = el('resultado');
      caja.className = 'tg-resultado' + ((c.error + c.repetida) ? ' tg-resultado-aviso' : ' tg-resultado-ok');
      caja.innerHTML = html;
      caja.style.display = 'block';
      return r;
    }

    /**
     * Importar al catálogo va en DOS pasos: primero se simula y se enseña lo
     * que pasaría, y solo si la persona lo acepta se envía de verdad.
     *
     * No es ceremonia: lo que se sube acaba en el catálogo que leen TODAS las
     * campañas del municipio, así que ver antes cuántas entrarían, cuántas ya
     * estaban y cuáles quedarían pendientes es lo que separa una carga de un
     * accidente compartido.
     */
    async function importarAlCatalogo(input) {
      var archivo = input.files[0];
      if (!archivo) return;
      /* Orden 170: con la casilla marcada es OTRA importación («dejar el municipio igual a mi hoja»). Sin ella, todo sigue como siempre. */
      if (el('reorganizar') && el('reorganizar').checked) return importarReorganizando(input);
      simuladaReorganizar = null;
      var caja = el('resultado');
      caja.className = 'tg-resultado';
      caja.textContent = 'Comprobando con Territorios…';
      caja.style.display = 'block';
      pendienteDeEnviar = null;
      var fd = new FormData();
      fd.append('archivo', archivo);
      try {
        var r = await api('/territorial/territorios/catalogo/importar-excel?simular=1', { method: 'POST', body: fd });
        var res = pintarResumenCatalogo(r, true);
        if (res.cuenta.insertada > 0 || res.cuenta.pendiente > 0) {
          pendienteDeEnviar = archivo;
          var acc = document.createElement('div');
          acc.className = 'tg-res-acciones';
          acc.innerHTML = '<button type="button" class="btn-primario btn-sm" id="' + p + '-confirmar-envio">Enviar a Territorios</button>' +
            '<button type="button" class="btn-secundario btn-sm" id="' + p + '-cancelar-envio">Cancelar</button>';
          caja.appendChild(acc);
          el('confirmar-envio').addEventListener('click', enviarAlCatalogo);
          el('cancelar-envio').addEventListener('click', function () {
            pendienteDeEnviar = null;
            caja.style.display = 'none';
          });
        }
      } catch (err) {
        caja.className = 'tg-resultado tg-resultado-mal';
        caja.textContent = err.message;
      } finally {
        input.value = '';
      }
    }

    /** El segundo paso: ahora sí, de verdad. */
    async function enviarAlCatalogo() {
      if (!pendienteDeEnviar) return;
      var caja = el('resultado');
      caja.className = 'tg-resultado';
      caja.textContent = 'Enviando a Territorios…';
      var fd = new FormData();
      fd.append('archivo', pendienteDeEnviar);
      pendienteDeEnviar = null;
      try {
        var r = await api('/territorial/territorios/catalogo/importar-excel', { method: 'POST', body: fd });
        pintarResumenCatalogo(r, false);
        await cargarLista();
        calcularAmbito();
        catalogoCamposPadre();
        alCambiar();
      } catch (err) {
        caja.className = 'tg-resultado tg-resultado-mal';
        caja.textContent = err.message;
      }
    }

    /* ====================================================================
       ORDEN 170 — IMPORTAR «DEJANDO EL MUNICIPIO IGUAL A MI HOJA»

       Con la casilla marcada la importación va a `?modo=reorganizar`: además de crear lo que falta, Territorios dice qué territorios están
       bajo otro «Pertenece» (se MUEVEN) y cuáles tiene el municipio que la hoja no trae (SOBRAN). Dos pasos, como siempre: se simula y se
       enseña TODO el detalle —no solo 20 filas—, y solo entonces se envía. Lo que sobra no se pide eliminar solo: cada uno lleva su casilla
       «Pedir eliminarlo», apagada, y solo se pide lo que la persona marcó.
       ==================================================================== */

    /** Lo que dice Territorios de una fila con error, en español. El código puede venir en `error`, `codigo` o `motivo`. */
    var ERRORES_FILA = {
      solicitud_abierta: function (f) {
        var a = f.solicitud_abierta || {};
        return 'Tiene la solicitud #' + (a.id !== undefined && a.id !== null ? a.id : '?') + ' abierta en Territorios; cuando se resuelva, suba la hoja otra vez.';
      },
      fila_contradictoria: function () { return 'La hoja dice dos cosas distintas del mismo territorio (con otro «Pertenece»). Deje una sola fila.'; },
      padre_invalido: function () { return 'Ese «Pertenece» no sirve para este tipo: un barrio va en una comuna o en el municipio, y una vereda en un corregimiento o en el municipio.'; },
      ciclo: function () { return 'Moverlo ahí lo dejaría dentro de sí mismo. Revise el «Pertenece» de esa fila.'; },
      fuera_del_ambito: function () { return 'Queda fuera del municipio de esta campaña.'; },
      tipo_no_movible: function () { return 'Ese tipo de territorio no se puede mover.'; }
    };

    function codigoDeError(f) {
      var candidatos = [f && f.error, f && f.codigo, f && f.motivo];
      for (var i = 0; i < candidatos.length; i++) if (typeof candidatos[i] === 'string' && ERRORES_FILA[candidatos[i]]) return candidatos[i];
      return null;
    }

    function textoDeError(f) {
      var c = codigoDeError(f);
      return c ? ERRORES_FILA[c](f) : palabrasDelResultado(f.estado || f.resultado, f.motivo || f.mensaje);
    }

    /** La acción de una fila. Si Territorios no la trae (una versión anterior), se deduce del estado de siempre. */
    function accionDe(f) {
      if (f && f.accion) return f.accion;
      var e = f && (f.estado || f.resultado);
      return e === 'insertada' ? 'crear' : e === 'existia' ? 'sin_cambio' : e === 'pendiente' ? 'pendiente' : e === 'repetida' ? 'repetida' : 'error';
    }

    function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }

    /** Una fila del detalle: «Fila 7: Barrio «El Pescado»», más lo propio de cada grupo. */
    function lineaDeFila(f, grupo) {
      var tipo = f.Tipo || f.tipo || '';
      var nombre = lugar(f.Nombre || f.nombre || '');
      var base = (f.fila ? 'Fila ' + esc(f.fila) + ': ' : '') + (tipo ? esc(tipo) + ' ' : '') + '<b>«' + esc(nombre) + '»</b>';
      var extra = '';
      if (grupo === 'crear') {
        if (f.Pertenece) extra = ' — en «' + esc(lugar(f.Pertenece)) + '»';
      } else if (grupo === 'mover') {
        var de = f.padre_actual && f.padre_actual.nombre ? lugar(f.padre_actual.nombre) : '—';
        var a = f.padre_nuevo && f.padre_nuevo.nombre ? lugar(f.padre_nuevo.nombre) : '—';
        extra = ': <span class="tg-r-de">de «' + esc(de) + '»</span> → <span class="tg-r-a">a «' + esc(a) + '»</span>' +
          (f.padre_nuevo && f.padre_nuevo.nuevo ? ' <em>(ese padre también es nuevo)</em>' : '');
      } else if (grupo === 'pendiente') {
        /* El motivo de Territorios solo se agrega si dice algo más que «pendiente de revisión» (eso ya lo dice la línea). */
        extra = ' — queda pendiente de revisión' + (f.depende_de ? ', y espera a que se apruebe su padre' : '') +
          (f.motivo && typeof f.motivo === 'string' && !ERRORES_FILA[f.motivo] && !/pendiente/i.test(f.motivo) ? ' (' + esc(f.motivo) + ')' : '');
      } else if (grupo === 'repetida') {
        extra = ' — viene repetida en la hoja';
      } else if (grupo === 'error') {
        extra = ': ' + esc(textoDeError(f));
      }
      if (f.estado === 'ya_estaba_pendiente') extra += ' <em>(ya estaba pedido: no se duplica)</em>';
      return '<li data-tg-fila="' + esc(f.fila || '') + '">' + base + extra + '</li>';
    }

    /** Un grupo plegable con TODAS sus filas (la lista, si es larga, se desplaza dentro de su caja: la ficha no se alarga). */
    function grupoDeFilas(clave, titulo, filas, grupo, abierto) {
      if (!filas.length) return '';
      return '<details class="tg-r-grupo tg-r-g-' + clave + '" id="' + p + '-r-g-' + clave + '"' + (abierto ? ' open' : '') + '>' +
        '<summary><span class="tg-r-g-titulo">' + esc(titulo) + '</span> <b class="tg-r-g-n">' + filas.length + '</b></summary>' +
        '<ul class="tg-r-lista">' + filas.map(function (f) { return lineaDeFila(f, grupo); }).join('') + '</ul></details>';
    }

    /** ¿Se puede marcar «Pedir eliminarlo»? Solo si ninguna solicitud lo tiene abierto y NINGÚN registro de esta campaña lo usa. */
    function motivoSinCasilla(x) {
      if (x.solicitud_abierta) return 'Ya tiene la solicitud #' + x.solicitud_abierta.id + ' abierta en Territorios.';
      if (!x.uso_campana) return 'No se pudo comprobar si esta campaña lo usa.';
      if (x.uso_campana.total > 0) return 'Esta campaña lo usa (' + x.uso_campana.total + ' registro' + (x.uso_campana.total === 1 ? '' : 's') + '): pásenlos a otro territorio antes.';
      return '';
    }

    function lineaDeSobrante(x, ofrecer, resultadoEliminar) {
      var bloqueo = motivoSinCasilla(x);
      var uso = x.uso_campana
        ? (x.uso_campana.total > 0
            ? '<span class="tg-r-etq tg-r-etq-uso">La usa esta campaña: ' + x.uso_campana.total + ' registro' + (x.uso_campana.total === 1 ? '' : 's') + '</span>'
            : '<span class="tg-r-etq">Esta campaña no la usa</span>')
        : '<span class="tg-r-etq tg-r-etq-uso">No se pudo comprobar el uso</span>';
      var abierta = x.solicitud_abierta
        ? '<span class="tg-r-etq tg-r-etq-uso">Problema comunitario #' + esc(x.solicitud_abierta.id) + ' abierta' + (x.solicitud_abierta.es_de_esta_campana === false ? ' (de otra campaña)' : '') + '</span>'
        : '';
      var hijos = Number(x.hijos_activos) > 0 ? '<span class="tg-r-etq">' + x.hijos_activos + ' dentro</span>' : '';
      var parecidos = (x.parecido_con || []).length
        ? '<span class="tg-r-parecido">Se parece a ' + x.parecido_con.map(function (q) { return '«' + esc(lugar(q.nombre)) + '» (fila ' + esc(q.fila) + ')'; }).join(', ') + ': si es el mismo, corrija el nombre en la hoja.</span>'
        : '';
      var casilla = '';
      if (resultadoEliminar) {
        casilla = '<span class="tg-r-pedido ' + (resultadoEliminar.ok ? 'tg-r-pedido-ok' : 'tg-r-pedido-mal') + '">' + esc(resultadoEliminar.texto) + '</span>';
      } else if (ofrecer) {
        casilla = '<label class="tg-r-pedir"' + (bloqueo ? ' title="' + esc(bloqueo) + '"' : '') + '><input type="checkbox" data-tg-sobra-pedir="' + esc(x.id) + '"' + (bloqueo ? ' disabled' : '') + '> Pedir eliminarlo</label>';
      }
      return '<li class="tg-r-sobra" data-tg-sobra="' + esc(x.id) + '">' +
        '<div class="tg-r-sobra-cab">' + casilla +
          '<span class="tag-tipo">' + esc(x.tipo || '') + '</span> <b>«' + esc(lugar(x.nombre)) + '»</b>' +
          (x.padre && x.padre.nombre ? ' <span class="tg-r-padre">en «' + esc(lugar(x.padre.nombre)) + '»</span>' : '') +
        '</div>' +
        '<div class="tg-r-sobra-etq">' +
          '<span class="tg-r-etq ' + (x.oficial ? 'tg-r-etq-oficial' : '') + '">' + (x.oficial ? 'Oficial' : 'No oficial') + '</span>' + uso + abierta + hijos +
          (x.datos_propios ? '<span class="tg-r-etq tg-r-etq-uso" title="Códigos, geometría, resultados o puestos: Territorios podría negarse a eliminarlo.">Con datos propios</span>' : '') +
        '</div>' + parecidos +
        (ofrecer && bloqueo ? '<div class="tg-r-sin-casilla">' + esc(bloqueo) + '</div>' : '') +
        '</li>';
    }

    /**
     * Pinta el resultado de una importación reorganizando: cifras, detalle completo por grupos y los que sobran.
     * `simulado`: «esto es lo que pasaría»; si no, «lo que quedó». `eliminaciones` (opcional): lo que pasó con cada «Pedir eliminarlo».
     * Devuelve las cuentas que decidirán si hay algo que enviar.
     */
    function pintarReorganizar(cuerpo, simulado, eliminaciones) {
      var filas = Array.isArray(cuerpo && cuerpo.filas) ? cuerpo.filas : [];
      var sobran = Array.isArray(cuerpo && cuerpo.sobran) ? cuerpo.sobran : [];
      var g = { crear: [], mover: [], sin_cambio: [], pendiente: [], repetida: [], error: [] };
      filas.forEach(function (f) { var a = accionDe(f); (g[a] || g.error).push(f); });
      var r = (cuerpo && cuerpo.resumen) || {};
      var n = function (clave, respaldo) { return r[clave] !== undefined && r[clave] !== null ? Number(r[clave]) : respaldo; };
      var cifras = {
        leidas: n('leidas', filas.length), crear: n('crear', g.crear.length), mover: n('mover', g.mover.length), sin_cambio: n('sin_cambio', g.sin_cambio.length),
        pendientes: n('pendientes', g.pendiente.length), repetidas: n('repetidas', g.repetida.length), errores: n('errores', g.error.length), sobran: n('sobran', sobran.length)
      };
      var celda = function (clave, valor, texto) { return '<div class="tg-r-cifra" data-tg-cifra="' + clave + '"><b>' + valor + '</b><span>' + texto + '</span></div>'; };
      var html = '<div class="tg-res-titulo">' + (simulado ? 'Esto es lo que pasaría, dejando el municipio igual a su hoja' : 'Envío terminado') + '</div>' +
        '<div class="tg-r-cifras">' +
          celda('leidas', cifras.leidas, 'filas leídas') + celda('crear', cifras.crear, simulado ? 'se crean' : 'creados') + celda('mover', cifras.mover, simulado ? 'se mueven' : 'movimientos') +
          celda('sin_cambio', cifras.sin_cambio, 'sin cambio') + celda('pendientes', cifras.pendientes, 'pendientes') + celda('repetidas', cifras.repetidas, 'repetidas') +
          celda('errores', cifras.errores, 'con error') + celda('sobran', cifras.sobran, 'sobran') +
        '</div>';
      if (cuerpo && cuerpo.advertencia) html += '<div class="tg-r-advertencia">' + esc(cuerpo.advertencia) + '</div>';
      html += grupoDeFilas('crear', simulado ? 'Se crean' : 'Se crearon', g.crear, 'crear', true) +
        grupoDeFilas('mover', simulado ? 'Se mueven (de → a)' : 'Movimientos pedidos (de → a)', g.mover, 'mover', true) +
        grupoDeFilas('pendiente', 'Pendientes de revisión', g.pendiente, 'pendiente', true) +
        grupoDeFilas('error', 'Errores', g.error, 'error', true) +
        grupoDeFilas('repetida', 'Repetidas en la hoja', g.repetida, 'repetida', false) +
        grupoDeFilas('sin_cambio', 'Sin cambio', g.sin_cambio, 'sin_cambio', false);
      if (sobran.length) {
        var porId = {};
        (eliminaciones || []).forEach(function (e) { porId[e.id] = e; });
        html += '<details class="tg-r-grupo tg-r-g-sobran" id="' + p + '-r-g-sobran" open>' +
          '<summary><span class="tg-r-g-titulo">Sobran: están en el catálogo y no en su hoja</span> <b class="tg-r-g-n">' + sobran.length + '</b></summary>' +
          '<p class="tg-r-nota">Nada se pide eliminar por sí solo: marque «Pedir eliminarlo» en los que de verdad no existen. ' +
            'Solo se pueden marcar los que ninguna solicitud tiene abiertos y que esta campaña no usa.</p>' +
          '<ul class="tg-r-lista tg-r-lista-sobran">' + sobran.map(function (x) { return lineaDeSobrante(x, simulado, porId[x.id] || null); }).join('') + '</ul></details>';
      }
      var caja = el('resultado');
      caja.className = 'tg-resultado' + ((cifras.errores + cifras.repetidas) ? ' tg-resultado-aviso' : ' tg-resultado-ok');
      caja.innerHTML = html;
      caja.style.display = 'block';
      return cifras;
    }

    /** Los ids de los que sobran y la persona marcó con «Pedir eliminarlo». */
    function sobrantesMarcados() {
      var ids = [];
      Array.prototype.forEach.call(el('resultado').querySelectorAll('[data-tg-sobra-pedir]:checked'), function (c) { ids.push(Number(c.getAttribute('data-tg-sobra-pedir'))); });
      return ids;
    }

    function actualizarEnvioReorganizar() {
      var b = el('confirmar-reorganizar');
      if (!b || !simuladaReorganizar) return;
      var c = simuladaReorganizar.cifras;
      var hayQueImportar = (c.crear + c.mover + c.pendientes) > 0;
      var marcados = sobrantesMarcados().length;
      b.disabled = !(hayQueImportar || marcados > 0);
      b.title = b.disabled ? 'No hay nada que crear ni mover. Si quiere pedir que se eliminen los que sobran, márquelos.' : '';
    }

    /** El primer paso: simula con `modo=reorganizar` y enseña todo. */
    async function importarReorganizando(input) {
      var archivo = input.files[0];
      if (!archivo) return;
      var caja = el('resultado');
      caja.className = 'tg-resultado';
      caja.textContent = 'Comprobando con Territorios…';
      caja.style.display = 'block';
      pendienteDeEnviar = null;
      simuladaReorganizar = null;
      var fd = new FormData();
      fd.append('archivo', archivo);
      try {
        var r = await api('/territorial/territorios/catalogo/importar-excel?simular=1&modo=reorganizar', { method: 'POST', body: fd });
        var cifras = pintarReorganizar(r, true);
        simuladaReorganizar = { archivo: archivo, cuerpo: r, cifras: cifras };
        var acc = document.createElement('div');
        acc.className = 'tg-res-acciones';
        acc.innerHTML = '<button type="button" class="btn-primario btn-sm" id="' + p + '-confirmar-reorganizar">Enviar a Territorios</button>' +
          '<button type="button" class="btn-secundario btn-sm" id="' + p + '-cancelar-reorganizar">Cancelar</button>';
        caja.appendChild(acc);
        el('confirmar-reorganizar').addEventListener('click', enviarReorganizando);
        el('cancelar-reorganizar').addEventListener('click', function () { simuladaReorganizar = null; caja.style.display = 'none'; });
        caja.addEventListener('change', function (e) { if (e.target && e.target.matches && e.target.matches('[data-tg-sobra-pedir]')) actualizarEnvioReorganizar(); });
        actualizarEnvioReorganizar();
      } catch (err) {
        caja.className = 'tg-resultado tg-resultado-mal';
        caja.textContent = err.message;
      } finally {
        input.value = '';
      }
    }

    /**
     * El segundo paso: envía de verdad (crea y pide los movimientos) y, después, pide eliminar SOLO los que la persona marcó, con la misma ruta de «Eliminar»
     * (motivo «No existe»). Cada eliminación va por su lado: si Territorios rechaza una (tiene hijos, solicitud abierta…), las demás siguen y el
     * resultado dice cuál falló y por qué.
     */
    async function enviarReorganizando() {
      var sim = simuladaReorganizar;
      if (!sim) return;
      var marcados = sobrantesMarcados();
      simuladaReorganizar = null;
      var caja = el('resultado');
      caja.className = 'tg-resultado';
      caja.textContent = 'Enviando a Territorios…';
      var cuerpo = null;
      var c = sim.cifras;
      try {
        if ((c.crear + c.mover + c.pendientes) > 0) {
          var fd = new FormData();
          fd.append('archivo', sim.archivo);
          cuerpo = await api('/territorial/territorios/catalogo/importar-excel?modo=reorganizar', { method: 'POST', body: fd });
        }
      } catch (err) {
        caja.className = 'tg-resultado tg-resultado-mal';
        caja.textContent = err.message;
        return;
      }
      var eliminaciones = [];
      for (var i = 0; i < marcados.length; i++) {
        try {
          await api('/territorial/territorios/catalogo/' + marcados[i] + '/eliminar', { method: 'POST', body: { motivo_eliminar: 'no_existe' } });
          eliminaciones.push({ id: marcados[i], ok: true, texto: 'Pedida: queda pendiente de revisión en Territorios.' });
        } catch (err) {
          eliminaciones.push({ id: marcados[i], ok: false, texto: 'No se pudo pedir: ' + err.message });
        }
      }
      var enviado = cuerpo || { filas: sim.cuerpo.filas, resumen: { leidas: c.leidas, crear: 0, mover: 0, sin_cambio: c.sin_cambio, pendientes: 0, repetidas: c.repetidas, errores: c.errores, sobran: c.sobran }, sobran: sim.cuerpo.sobran };
      var cifras = pintarReorganizar(enviado, false, eliminaciones);
      var lote = enviado.lote !== undefined && enviado.lote !== null ? enviado.lote : (enviado.carga_id !== undefined ? enviado.carga_id : null);
      var frase = 'Los cambios quedaron en Territorios: ' + plural(cifras.crear, 'creado', 'creados') + ', ' + plural(cifras.mover, 'movimiento esperando aprobación', 'movimientos esperando aprobación') +
        (lote !== null && lote !== undefined ? ' (lote #' + lote + ')' : '') + '.';
      var extras = [];
      if (cifras.pendientes > 0) extras.push(plural(cifras.pendientes, 'alta quedó pendiente de revisión', 'altas quedaron pendientes de revisión') + '.');
      if (cifras.errores > 0) extras.push(plural(cifras.errores, 'fila con error no se envió', 'filas con error no se enviaron') + '.');
      var pedidas = eliminaciones.filter(function (e) { return e.ok; }).length;
      var falladas = eliminaciones.length - pedidas;
      if (eliminaciones.length) extras.push('Eliminaciones pedidas: ' + pedidas + (falladas ? ' (y ' + plural(falladas, 'no se pudo', 'no se pudieron') + ', abajo dice por qué)' : '') + '.');
      var resumen = document.createElement('div');
      resumen.className = 'tg-r-frase';
      resumen.id = p + '-r-frase';
      resumen.textContent = frase + (extras.length ? ' ' + extras.join(' ') : '');
      caja.insertBefore(resumen, caja.firstChild.nextSibling);
      if (falladas || cifras.errores) caja.className = 'tg-resultado tg-resultado-aviso';
      await cargarLista();
      await cargarPendientes();      // las etiquetas «Movimiento pendiente» y «Eliminación pendiente» salen al momento
      renderTabla();
      calcularAmbito();
      catalogoCamposPadre();
      alCambiar();
    }

    /** Agregar UNO al catálogo. Aquí no hace falta simular: es una fila y se ve. */
    async function agregarAlCatalogo() {
      limpiarMensajes();
      var tipo = el('cat-tipo').value;
      var nombre = el('cat-nombre').value.trim();
      if (!tipo || !nombre) return decir('error', 'Elija el tipo y escriba el nombre.');
      var cuerpo = { tipo: tipo, nombre: nombre };
      var padre = el('cat-pertenece');
      if (padre && !padre.disabled && padre.value) cuerpo.pertenece = padre.value;
      if (ambito && ambito.varios) cuerpo.municipio = ambito.municipio;
      try {
        var r = await api('/territorial/territorios/catalogo/agregar', { method: 'POST', body: cuerpo });
        var estado = (r && (r.estado || r.resultado)) || 'insertada';
        decir('ok', palabrasDelResultado(estado, r && (r.motivo || r.mensaje)));
        el('cat-nombre').value = '';
        el('cat-nombre').focus();
        await cargarLista();
        calcularAmbito();
        catalogoCamposPadre();
        alCambiar();
      } catch (err) {
        /* 202 (pendiente) llega aquí como error si `api()` lo trata así; el
           mensaje del servidor ya lo explica, así que se muestra tal cual. */
        decir('error', err.message);
      }
    }

    /* ----------------------------------------------------------- acciones */

    async function agregar() {
      limpiarMensajes();
      var datos = {
        departamento: el('departamento').value.trim(),
        municipio: el('municipio').value.trim(),
        tipoZona: el('tipo').value,
        nombreZona: el('nombre').value.trim()
      };
      if (!datos.departamento || !datos.municipio || !datos.tipoZona || !datos.nombreZona) {
        return decir('error', 'Departamento, municipio, tipo de zona y nombre son obligatorios.');
      }
      if (datos.tipoZona === 'barrio' && el('comuna-padre').value) {
        datos.padreZonaId = el('comuna-padre').value;
      } else if (datos.tipoZona === 'vereda' && el('corregimiento-padre').value) {
        datos.padreZonaId = el('corregimiento-padre').value;
      }
      try {
        await api('/territorial/territorios/crear-zona', { method: 'POST', body: datos });
        try {
          localStorage.setItem('ultimaUbicacionTerritorio', JSON.stringify({
            departamento: datos.departamento, municipio: datos.municipio
          }));
        } catch (_) { /* navegador sin almacenamiento: no importa */ }
        await cargarLista();
        camposPadre();
        decir('ok', 'Zona agregada correctamente.');
        el('nombre').value = '';
        el('nombre').focus();
        alCambiar();
      } catch (err) {
        decir('error', err.message);
      }
    }

    async function eliminar(id) {
      if (!confirm('¿Eliminar este territorio? Esto puede afectar registros que lo usen.')) return;
      try {
        await api('/territorial/territorios/' + id, { method: 'DELETE' });
        await cargarLista();
        alCambiar();
      } catch (err) {
        aviso(err.message, 'error');
      }
    }

    async function eliminarTodos() {
      if (!confirm('¿Está seguro de eliminar TODOS los territorios? Esta acción no se puede deshacer.')) return;
      var password = await solicitarPasswordAdmin('Confirmar eliminación de territorios');
      if (!password) return;
      try {
        await api('/territorial/territorios/eliminar-todo', { method: 'POST', body: { password } });
        aviso('Todos los territorios fueron eliminados.', 'ok');
        await cargarLista();
        alCambiar();
      } catch (err) {
        aviso(err.message, 'error');
      }
    }

    /* EL RESUMEN DE LA IMPORTACIÓN, EN UNA CAJA Y NO EN UN `alert`. Un aviso
       que se cierra con un clic se lleva por delante el número de la fila que
       falló, que es justo el dato que sirve para arreglar el archivo. */
    async function importar(input) {
      var archivo = input.files[0];
      if (!archivo) return;
      var caja = el('resultado');
      caja.className = 'tg-resultado';
      caja.textContent = 'Importando…';
      caja.style.display = 'block';
      var fd = new FormData();
      fd.append('archivo', archivo);
      try {
        var r = await api('/territorial/territorios/importar-excel', { method: 'POST', body: fd });
        var html = '<div class="tg-res-titulo">Importación terminada</div><ul class="tg-res-lista">' +
          '<li><b>' + r.insertados + '</b> fila(s) procesada(s)</li>' +
          '<li><b>' + r.creados + '</b> territorio(s) nuevo(s)</li>' +
          '<li><b>' + r.reparentados + '</b> con la jerarquía corregida' +
            ' <small>(barrio o vereda que colgaba directamente del municipio)</small></li>' +
          '<li><b>' + (r.erroresTotal || 0) + '</b> fila(s) con error</li>' +
        '</ul>';
        if (r.errores && r.errores.length) {
          html += '<div class="tg-res-errores"><b>Filas con problema</b><ul>' +
            r.errores.slice(0, 20).map(function (e) {
              return '<li>Fila ' + e.fila + ': ' + esc(e.error) + '</li>';
            }).join('') + '</ul>' +
            (r.erroresTotal > 20 ? '<small>Se muestran las primeras 20 de ' + r.erroresTotal + '.</small>' : '') +
            '</div>';
        }
        caja.className = 'tg-resultado' + (r.erroresTotal ? ' tg-resultado-aviso' : ' tg-resultado-ok');
        caja.innerHTML = html;
        await cargarLista();
        camposPadre();
        alCambiar();
      } catch (err) {
        caja.className = 'tg-resultado tg-resultado-mal';
        caja.textContent = 'Error importando el archivo: ' + err.message;
      } finally {
        input.value = '';
      }
    }

    /* ------------------------------------------------------------- editar */

    function abrirEditar(id) {
      var t = lista.find(function (x) { return x.id === id; });
      if (!t) return;
      el('ed-id').value = t.id;
      el('ed-tipo').value = t.tipo.charAt(0).toUpperCase() + t.tipo.slice(1);
      el('ed-nombre').value = t.nombre;
      el('ed-error').classList.remove('visible');
      el('ed-ok').classList.remove('visible');

      var campoPadre = el('ed-campo-padre');
      if (t.tipo === 'barrio' || t.tipo === 'vereda') {
        campoPadre.style.display = 'block';
        var tipoPadre = t.tipo === 'barrio' ? 'comuna' : 'corregimiento';
        el('ed-label-padre').textContent = t.tipo === 'barrio'
          ? 'Comuna a la que pertenece' : 'Corregimiento al que pertenece';
        el('ed-padre').innerHTML = lista.filter(function (x) { return x.tipo === tipoPadre; })
          .map(function (o) {
            return '<option value="' + o.id + '"' + (o.id === t.padre_id ? ' selected' : '') + '>' +
              esc(lugar(o.nombre)) + '</option>';
          }).join('');
      } else {
        campoPadre.style.display = 'none';
      }
      overlayEditar.classList.add('abierto');
    }

    function cerrarEditar() { overlayEditar.classList.remove('abierto'); }

    async function guardarEditar(e) {
      e.preventDefault();
      var error = el('ed-error');
      var ok = el('ed-ok');
      error.classList.remove('visible');
      ok.classList.remove('visible');
      var id = el('ed-id').value;
      var datos = { nombre: el('ed-nombre').value.trim() };
      if (el('ed-campo-padre').style.display !== 'none') datos.padre_id = el('ed-padre').value;
      try {
        var r = await api('/territorial/territorios/' + id, { method: 'PUT', body: datos });
        ok.textContent = 'Territorio actualizado.' + (r.actualizadosResidencia
          ? ' Se actualizaron ' + r.actualizadosResidencia + ' persona(s) cuyo campo de residencia hacía referencia al nombre anterior.'
          : '');
        ok.classList.add('visible');
        await cargarLista();
        camposPadre();
        alCambiar();
        setTimeout(cerrarEditar, 1600);
      } catch (err) {
        error.textContent = err.message;
        error.classList.add('visible');
      }
    }

    /* ---------------------------------------------- corregir nombre (orden 160) */

    /**
     * LLEVA A LA VISTA LA FILA DE BOTONES de una de las cajas (el resultado está pegado encima). La caja es más alta que una pantalla
     * de 768 px y se desplaza por dentro: sin esto, el error o el resumen salían fuera de vista, o el resumen sí y el «Enviar» no.
     */
    function verLosBotones(prefijo) {
      var boton = el(prefijo + '-revisar');
      if (boton && boton.parentNode && boton.parentNode.scrollIntoView) boton.parentNode.scrollIntoView({ block: 'end' });
    }

    function coError(texto) {
      var e = el('co-error');
      e.textContent = texto || '';
      e.classList.toggle('visible', !!texto);
      if (texto) verLosBotones('co');
    }

    function coReiniciarPasos() {
      simuladaCorreccion = null;
      el('co-resumen').style.display = 'none';
      el('co-resumen').innerHTML = '';
      mostrar('co-enviar', false);
      mostrar('co-revisar', true);
    }

    function abrirCorregir(id) {
      var t = lista.find(function (x) { return x.id === id; });
      if (!t) return;
      coError('');
      coReiniciarPasos();
      el('co-id').value = t.id;
      el('co-tipo').value = t.tipo.charAt(0).toUpperCase() + t.tipo.slice(1);
      el('co-actual').value = t.nombre;
      el('co-nuevo').value = '';
      el('co-nuevo').disabled = false;
      el('co-motivo').value = '';
      el('co-motivo').disabled = false;
      el('co-cancelar').textContent = 'Cancelar';
      overlayCorregir.classList.add('abierto');
      el('co-nuevo').focus();
    }

    function cerrarCorregir() { overlayCorregir.classList.remove('abierto'); }

    function coCuerpo() {
      return { nombre_nuevo: el('co-nuevo').value.trim(), motivo: el('co-motivo').value.trim() };
    }

    function coLlamar(simular) {
      return api('/territorial/territorios/catalogo/' + encodeURIComponent(el('co-id').value) + '/corregir-nombre' + (simular ? '?simular=1' : ''),
        { method: 'POST', body: coCuerpo() });
    }

    /** Primer paso: simular. Territorios dice qué pasaría y no escribe nada. */
    async function coRevisar(e) {
      if (e) e.preventDefault();
      coError('');
      coReiniciarPasos();
      var c = coCuerpo();
      if (!c.nombre_nuevo) { coError('Escriba el nombre nuevo.'); el('co-nuevo').focus(); return; }
      var boton = el('co-revisar');
      boton.disabled = true;
      try {
        var r = await coLlamar(true);
        simuladaCorreccion = { id: el('co-id').value, nuevo: c.nombre_nuevo, motivo: c.motivo };
        var caja = el('co-resumen');
        caja.className = 'tg-resultado tg-resultado-ok';
        caja.innerHTML = '<div class="tg-res-titulo">Esto es lo que pasaría</div>' +
          '<p style="margin:0 0 6px;">La corrección de <b>«' + esc(lugar(el('co-actual').value)) + '»</b> a <b>«' + esc(lugar(c.nombre_nuevo)) +
          '»</b> quedaría <b>pendiente de revisión</b> en Territorios. Si está de acuerdo, pulse «Enviar a Territorios».</p>' +
          (r && r.aviso ? '<p class="tg-co-aviso">' + esc(r.aviso) + '</p>' : '');
        caja.style.display = 'block';
        mostrar('co-enviar', true);
        verLosBotones('co');
      } catch (err) {
        coError(err.message);
      } finally {
        boton.disabled = false;
      }
    }

    /** Segundo paso: enviar de verdad lo que se simuló (y solo eso). */
    async function coEnviar() {
      coError('');
      var c = coCuerpo();
      if (!simuladaCorreccion || simuladaCorreccion.nuevo !== c.nombre_nuevo || simuladaCorreccion.motivo !== c.motivo) {
        coReiniciarPasos();
        coError('Cambió el texto después de revisarlo: vuelva a pulsar «Revisar corrección».');
        return;
      }
      var boton = el('co-enviar');
      boton.disabled = true;
      try {
        await coLlamar(false);
        simuladaCorreccion = null;
        var caja = el('co-resumen');
        caja.className = 'tg-resultado tg-resultado-ok';
        caja.innerHTML = '<div class="tg-res-titulo">Enviada</div>' +
          'La corrección quedó pendiente de revisión en Territorios. Cuando la aprueben, el nombre cambia solo en todas las campañas del municipio.';
        caja.style.display = 'block';
        mostrar('co-enviar', false);
        mostrar('co-revisar', false);
        el('co-nuevo').disabled = true;
        el('co-motivo').disabled = true;
        el('co-cancelar').textContent = 'Cerrar';
        await cargarPendientes();
        renderTabla();
      } catch (err) {
        coError(err.message);
        /* Un 409 (ya hay una pendiente) cambia la tabla: se vuelve a leer. */
        if (err && err.status === 409) { await cargarPendientes(); renderTabla(); }
      } finally {
        boton.disabled = false;
      }
    }

    /* ---------------------------------------------- eliminar (órdenes 163 y 165) */

    var usoDelDuplicado = null;      // { modulos, total, hijos } de ESTA campaña, o null si no se pudo contar
    var contandoUso = false;         // mientras llega el conteo: sin saberlo no se deja enviar un motivo sin duplicado
    var TOPE_CANDIDATOS = 300;

    function elError(texto) {
      var e = el('el-error');
      e.textContent = texto || '';
      e.classList.toggle('visible', !!texto);
      if (texto) verLosBotones('el');
    }

    /** El motivo elegido en «¿Por qué se elimina?»: '' | 'repetido' | 'no_corresponde' | 'no_existe' | 'otro'. */
    function porQueSeElimina() {
      var marcado = document.querySelector('input[name="' + p + '-el-por"]:checked');
      return marcado ? marcado.value : '';
    }

    /** Sin duplicado no hay a dónde pasar los registros: si alguno de ESTA campaña usa el territorio, no se deja enviar. */
    function eliminarBloqueado() {
      var por = porQueSeElimina();
      if (!por || por === 'repetido') return false;
      return contandoUso || !!(usoDelDuplicado && usoDelDuplicado.total > 0);   // sin el conteo no se sabe si hay registros: se espera
    }

    function elReiniciarPasos() {
      simuladaEliminar = null;
      el('el-resumen').style.display = 'none';
      el('el-resumen').innerHTML = '';
      mostrar('el-enviar', false);
      mostrar('el-revisar', true);
      el('el-revisar').disabled = eliminarBloqueado();
    }

    /** El municipio de un territorio: se sube por `padre_id` hasta uno de tipo municipio (null si no hay). */
    function municipioDeTerritorio(t, porId) {
      var actual = t;
      for (var i = 0; i < 8 && actual; i++) {
        if (actual.tipo === 'municipio') return actual.id;
        actual = actual.padre_id ? porId[actual.padre_id] : null;
      }
      return null;
    }

    /** Los que pueden quedarse: del MISMO tipo y del MISMO municipio, y no él mismo. Territorios lo vuelve a comprobar. */
    function candidatosDe(t) {
      var porId = {};
      lista.forEach(function (x) { porId[x.id] = x; });
      var muni = municipioDeTerritorio(t, porId);
      return lista.filter(function (x) {
        return x.id !== t.id && x.tipo === t.tipo && municipioDeTerritorio(x, porId) === muni;
      }).map(function (x) {
        return { id: x.id, nombre: x.nombre, padre: x.padre_id && porId[x.padre_id] ? porId[x.padre_id].nombre : '' };
      }).sort(function (a, b) { return norm(a.nombre) < norm(b.nombre) ? -1 : (norm(a.nombre) > norm(b.nombre) ? 1 : 0); });
    }

    var candidatosActuales = [];

    function pintarCandidatos() {
      var sel = el('el-destino');
      var texto = norm(el('el-buscar').value);
      var previo = sel.value;
      var visibles = candidatosActuales.filter(function (c) { return !texto || norm(c.nombre).indexOf(texto) !== -1; });
      var recortados = visibles.length > TOPE_CANDIDATOS;
      if (recortados) visibles = visibles.slice(0, TOPE_CANDIDATOS);
      sel.innerHTML = visibles.map(function (c) {
        return '<option value="' + c.id + '">' + esc(lugar(c.nombre)) + (c.padre ? ' — ' + esc(lugar(c.padre)) : '') + '</option>';
      }).join('');
      if (previo && visibles.some(function (c) { return String(c.id) === previo; })) sel.value = previo; else sel.selectedIndex = -1;
      el('el-lista-nota').textContent = !candidatosActuales.length
        ? 'No hay otro de este tipo en el mismo municipio.'
        : (!visibles.length ? 'Ninguno coincide con la búsqueda.'
          : (recortados ? 'Se muestran los primeros ' + TOPE_CANDIDATOS + ': escriba para acotar.' : visibles.length + ' del mismo tipo y municipio.'));
    }

    function nombreDelDestino() {
      var id = el('el-destino').value;
      var c = candidatosActuales.find(function (x) { return String(x.id) === id; });
      return c ? c.nombre : '';
    }

    function listaDeModulos(modulos) {
      return modulos.map(function (m) { return '<span class="tg-el-mod"><b>' + m.cantidad + '</b> ' + esc(m.etiqueta) + '</span>'; }).join(' · ');
    }

    /** Lo que se pasa, o lo que impide eliminar: depende de POR QUÉ se elimina. */
    function pintarUso() {
      var caja = el('el-uso');
      var por = porQueSeElimina();
      var actual = lugar(el('el-actual').value);
      caja.classList.toggle('tg-el-uso-bloquea', !contandoUso && eliminarBloqueado());
      if (contandoUso) { caja.innerHTML = 'Contando los registros de esta campaña…'; return; }
      if (!usoDelDuplicado) { caja.innerHTML = 'No se pudo contar los registros de esta campaña' + (por && por !== 'repetido' ? '; el servidor lo vuelve a comprobar al enviar.' : '; la solicitud se puede enviar igual.'); return; }
      var u = usoDelDuplicado;
      var hijos = u.hijos ? ' Tiene ' + u.hijos + ' territorio(s) que cuelgan de él' + (por && por !== 'repetido' ? ': Territorios no lo elimina mientras los tenga.' : ' y también pasarán.') : '';
      if (por && por !== 'repetido') {
        if (u.total > 0) {
          /* SIN DUPLICADO NO HAY A DÓNDE PASARLOS: no se deja enviar. */
          caja.innerHTML = '<b>Antes de eliminarlo, pase estos ' + u.total + ' registros a otro territorio:</b> ' + listaDeModulos(u.modulos) + '. ' +
            'Si está repetido, elija «Está repetido» y se pasan solos.' + hijos;
        } else {
          caja.innerHTML = 'Esta campaña no tiene registros que usen «' + esc(actual) + '»: se puede eliminar.' + hijos;
        }
        return;
      }
      if (!u.total && !u.hijos) { caja.innerHTML = 'Esta campaña no tiene registros que usen «' + esc(actual) + '»' + (por ? ': no hay nada que pasar.' : '.'); return; }
      var destino = nombreDelDestino();
      var adonde = destino ? 'a «' + esc(lugar(destino)) + '»' : 'al que se queda';
      caja.innerHTML = '<b>' + u.total + '</b> registro(s) de esta campaña usan «' + esc(actual) + '»' +
        (u.modulos.length ? ': ' + listaDeModulos(u.modulos) + '. ' : '. ') +
        (por === 'repetido' ? 'Se pasarán ' + adonde + ' cuando Territorios apruebe la eliminación.' : 'Elija por qué se elimina para ver qué pasaría con ellos.') + hijos;
    }

    /** Muestra lo que corresponde al motivo elegido: el buscador del que se queda, o el cuadro del motivo (obligatorio con «Otro»). */
    function aplicarPorQue() {
      var por = porQueSeElimina();
      el('el-sec-dup').style.display = por === 'repetido' ? 'block' : 'none';
      el('el-sec-motivo').style.display = por ? 'block' : 'none';
      el('el-rotulo-motivo').innerHTML = 'Motivo <small>(' + (por === 'otro' ? 'obligatorio' : 'opcional') + ')</small>';
      el('el-motivo').placeholder = por === 'repetido' ? 'Por qué es un duplicado: ayuda a quien lo revisa en Territorios.' : 'Ayuda a quien lo revisa en Territorios.';
      elReiniciarPasos();
      pintarUso();
    }

    async function abrirEliminar(id) {
      var t = lista.find(function (x) { return x.id === id; });
      if (!t) return;
      elError('');
      var porId = {};
      lista.forEach(function (x) { porId[x.id] = x; });
      el('el-id').value = t.id;
      el('el-tipo').value = t.tipo.charAt(0).toUpperCase() + t.tipo.slice(1);
      el('el-actual').value = t.nombre + (t.padre_id && porId[t.padre_id] ? ' — ' + porId[t.padre_id].nombre : '');
      Array.prototype.forEach.call(document.getElementsByName(p + '-el-por'), function (r) { r.checked = false; r.disabled = false; });
      el('el-buscar').value = '';
      el('el-buscar').disabled = false;
      el('el-destino').disabled = false;
      el('el-motivo').value = '';
      el('el-motivo').disabled = false;
      el('el-cancelar').textContent = 'Cancelar';
      candidatosActuales = candidatosDe(t);
      pintarCandidatos();
      usoDelDuplicado = null;
      contandoUso = true;
      el('el-uso').classList.remove('tg-el-uso-bloquea');
      el('el-uso').innerHTML = 'Contando los registros de esta campaña…';
      aplicarPorQue();
      overlayEliminar.classList.add('abierto');
      try {
        usoDelDuplicado = await api('/territorial/territorios/catalogo/' + encodeURIComponent(id) + '/uso');
      } catch (_) { usoDelDuplicado = null; }
      if (el('el-id').value === String(id)) {
        contandoUso = false;
        if (overlayEliminar.classList.contains('abierto')) { elReiniciarPasos(); pintarUso(); }
      }
    }

    function cerrarEliminar() { overlayEliminar.classList.remove('abierto'); }

    function elCuerpo() {
      var por = porQueSeElimina();
      var c = { por: por, motivo: el('el-motivo').value.trim() };
      if (por === 'repetido') c.duplicado_de = Number(el('el-destino').value) || null;
      else c.motivo_eliminar = por;
      return c;
    }

    /** «Está repetido» va por la ruta de la fusión (orden 163); los otros tres motivos, por la de eliminar (orden 165). */
    function elLlamar(simular) {
      var c = elCuerpo();
      var base = '/territorial/territorios/catalogo/' + encodeURIComponent(el('el-id').value);
      var cuerpo = c.por === 'repetido' ? { duplicado_de: c.duplicado_de, motivo: c.motivo } : { motivo_eliminar: c.motivo_eliminar, motivo: c.motivo };
      return api(base + (c.por === 'repetido' ? '/eliminar-duplicado' : '/eliminar') + (simular ? '?simular=1' : ''), { method: 'POST', body: cuerpo });
    }

    /** «tiene datos propios (codigos 2, geometria)»: lo que Territorios contó, sin inventar nombres. */
    function datosPropiosEnTexto(d) {
      return Object.keys(d || {}).filter(function (k) { return d[k]; }).map(function (k) {
        return k.replace(/_/g, ' ') + (typeof d[k] === 'number' ? ' ' + d[k] : '');
      }).join(', ');
    }

    /** Primer paso: simular. Sin motivo, sin «Es duplicado de» (si está repetido) o sin texto (con «Otro») no se envía nada. */
    async function elRevisar() {
      elError('');
      elReiniciarPasos();
      var c = elCuerpo();
      if (!c.por) { elError('Elija por qué se elimina.'); return; }
      if (c.por === 'repetido' && !c.duplicado_de) { elError('Elija de cuál territorio es duplicado.'); el('el-buscar').focus(); return; }
      if (c.por === 'otro' && !c.motivo) { elError('Con «Otro» el motivo es obligatorio: escríbalo.'); el('el-motivo').focus(); return; }
      if (eliminarBloqueado()) { elError('Antes de eliminarlo, pase estos ' + usoDelDuplicado.total + ' registros a otro territorio (o elija «Está repetido»).'); return; }
      var boton = el('el-revisar');
      boton.disabled = true;
      try {
        var r = await elLlamar(true);
        simuladaEliminar = { id: el('el-id').value, por: c.por, destino: c.duplicado_de || null, motivo: c.motivo };
        var caja = el('el-resumen');
        caja.className = 'tg-resultado tg-resultado-ok';
        var html = '<div class="tg-res-titulo">Esto es lo que pasaría</div><p style="margin:0 0 6px;"><b>«' + esc(lugar(el('el-actual').value)) + '»</b> ';
        if (c.por === 'repetido') {
          html += 'se eliminaría como duplicado de <b>«' + esc(lugar(nombreDelDestino())) + '»</b>: quedaría <b>pendiente de revisión</b> en Territorios.' +
            (usoDelDuplicado && usoDelDuplicado.total ? ' Sus ' + usoDelDuplicado.total + ' registro(s) de esta campaña pasarían al que se queda cuando lo aprueben.' : '') +
            (r && r.hijos_a_mover ? ' Los ' + r.hijos_a_mover + ' territorio(s) que cuelgan de él también pasarían.' : '');
        } else {
          html += 'se eliminaría (<b>' + esc(RAZONES[c.por]) + '</b>): quedaría <b>pendiente de revisión</b> en Territorios.';
        }
        html += ' Si está de acuerdo, pulse «Enviar a Territorios».</p>';
        if (r && r.tiene_datos_propios) {
          var propios = datosPropiosEnTexto(r.datos_propios);
          html += '<p class="tg-co-aviso">Territorios avisa que tiene datos propios' + (propios ? ' (' + esc(propios) + ')' : '') + ': al aprobarlo podría negarse.</p>';
        }
        if (r && r.hijos_activos) html += '<p class="tg-co-aviso">Tiene ' + r.hijos_activos + ' territorio(s) activo(s) que cuelgan de él.</p>';
        if (r && r.aviso) html += '<p class="tg-co-aviso">' + esc(r.aviso) + '</p>';
        caja.innerHTML = html;
        caja.style.display = 'block';
        mostrar('el-enviar', true);
        verLosBotones('el');
      } catch (err) {
        elError(err.message);
      } finally {
        boton.disabled = eliminarBloqueado();
      }
    }

    /** Segundo paso: enviar de verdad lo que se simuló (y solo eso). */
    async function elEnviar() {
      elError('');
      var c = elCuerpo();
      if (!simuladaEliminar || simuladaEliminar.por !== c.por || simuladaEliminar.destino !== (c.duplicado_de || null) || simuladaEliminar.motivo !== c.motivo) {
        elReiniciarPasos();
        elError('Cambió algo después de revisarlo: vuelva a pulsar «Revisar».');
        return;
      }
      var boton = el('el-enviar');
      boton.disabled = true;
      var nombreQueSeQueda = nombreDelDestino();
      try {
        await elLlamar(false);
        simuladaEliminar = null;
        var caja = el('el-resumen');
        caja.className = 'tg-resultado tg-resultado-ok';
        caja.innerHTML = '<div class="tg-res-titulo">Enviada</div>' + (c.por === 'repetido'
          ? 'La eliminación quedó pendiente de revisión en Territorios. Cuando la aprueben, desaparece en todas las campañas del municipio y sus registros pasan a "' + esc(lugar(nombreQueSeQueda)) + '".'
          : 'La eliminación quedó pendiente de revisión en Territorios. Cuando la aprueben, desaparece en todas las campañas del municipio.');
        caja.style.display = 'block';
        mostrar('el-enviar', false);
        mostrar('el-revisar', false);
        el('el-buscar').disabled = true;
        el('el-destino').disabled = true;
        el('el-motivo').disabled = true;
        Array.prototype.forEach.call(document.getElementsByName(p + '-el-por'), function (r) { r.disabled = true; });
        el('el-cancelar').textContent = 'Cerrar';
        await cargarPendientes();
        renderTabla();
      } catch (err) {
        elError(err.message);
        if (err && err.status === 409) { await cargarPendientes(); renderTabla(); }
      } finally {
        boton.disabled = false;
      }
    }

    /* ---------------------------------------------- quitar aviso de una solicitud rechazada (orden 168) */

    function qaError(texto) {
      var e = el('qa-error');
      e.textContent = texto || '';
      e.classList.toggle('visible', !!texto);
    }

    function abrirQuitarAviso(solicitudId) {
      var rech = null;
      Object.keys(rechazadas).forEach(function (k) { if (String(rechazadas[k].solicitud_id) === String(solicitudId)) rech = rechazadas[k]; });
      if (!rech) return;
      var t = lista.find(function (x) { return x.id === rech.territorio_id; });
      quitando = { solicitud_id: rech.solicitud_id, territorio_id: rech.territorio_id };
      qaError('');
      el('qa-texto').textContent = '¿Quitar el aviso de rechazo de "' + lugar(t ? t.nombre : (rech.nombre_actual || ('id ' + rech.territorio_id))) +
        '"? La solicitud sigue rechazada en Territorios; solo deja de verse en esta campaña.';
      el('qa-confirmar').disabled = false;
      overlayQuitar.classList.add('abierto');
    }

    function cerrarQuitarAviso() { overlayQuitar.classList.remove('abierto'); quitando = null; }

    /** Confirmado: el servidor lo comprueba contra Territorios y lo guarda; la etiqueta se va SIN recargar la página. */
    async function confirmarQuitarAviso() {
      if (!quitando) return;
      var q = quitando;
      qaError('');
      var boton = el('qa-confirmar');
      boton.disabled = true;
      try {
        await api('/territorial/territorios/catalogo/solicitudes/' + encodeURIComponent(q.solicitud_id) + '/descartar', { method: 'POST', body: {} });
        if (rechazadas[q.territorio_id] && String(rechazadas[q.territorio_id].solicitud_id) === String(q.solicitud_id)) delete rechazadas[q.territorio_id];
        renderTabla();
        cerrarQuitarAviso();
      } catch (err) {
        qaError(err.message);
        boton.disabled = false;
        /* Un 409 (ya no figura como rechazada) cambia lo que hay que mostrar: se vuelve a leer. */
        if (err && err.status === 409) { await cargarPendientes(); renderTabla(); }
      }
    }

    /* ------------------------------------------------------------- cablear */

    el('departamento').addEventListener('input', function () { municipiosDelDepartamento(); camposPadre(); });
    el('municipio').addEventListener('change', camposPadre);
    el('municipio').addEventListener('input', camposPadre);
    el('area').addEventListener('change', tiposDelArea);
    el('tipo').addEventListener('change', camposPadre);
    el('agregar').addEventListener('click', agregar);
    el('eliminar-todos').addEventListener('click', eliminarTodos);
    /* UN SOLO BOTÓN DE IMPORTAR, DOS DESTINOS. En modo propio el archivo va a
       la tabla de la campaña; en modo Catálogo, a Territorios y en dos pasos.
       Lo decide el modo que contestó el servidor, no el navegador. */
    el('importar').addEventListener('change', function (e) {
      if (!editable && mando && conectado) importarAlCatalogo(e.target);
      else importar(e.target);
    });
    el('cat-tipo').addEventListener('change', catalogoCamposPadre);
    el('cat-agregar').addEventListener('click', agregarAlCatalogo);
    el('buscar').addEventListener('input', renderTabla);
    el('filtro-tipo').addEventListener('change', renderTabla);

    /* ENTER NO PUEDE GUARDAR LA CAMPAÑA. Esta ficha vive DENTRO de
       `form-campana` (no se puede anidar un <form>), así que un Enter en
       cualquiera de sus campos dispararía «Guardar datos de la campaña». Se
       corta aquí y se interpreta como lo que la persona quería: agregar. */
    raiz.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      /* Los enlaces y los botones se activan con Enter y tienen que seguir
         haciéndolo: «Descargar plantilla», «Exportar», «Agregar», «Editar».
         Cortar ahí dejaría la ficha sin teclado. */
      if (e.target.closest('a, button, label')) return;
      var dentro = e.target.closest('#' + p + '-form');
      var dentroCatalogo = e.target.closest('#' + p + '-form-catalogo');
      e.preventDefault();
      if (dentro && editable && mando) agregar();
      else if (dentroCatalogo && !editable && mando && conectado) agregarAlCatalogo();
    });

    /* Un solo oyente para toda la tabla: las filas se repintan en cada
       cambio y volver a cablear botón por botón es cómo se acumulan los
       oyentes duplicados. */
    el('tbody').addEventListener('click', function (e) {
      var bEditar = e.target.closest('[data-tg-editar]');
      if (bEditar) return abrirEditar(Number(bEditar.getAttribute('data-tg-editar')));
      var bBorrar = e.target.closest('[data-tg-eliminar]');
      if (bBorrar) return eliminar(Number(bBorrar.getAttribute('data-tg-eliminar')));
      var bCorregir = e.target.closest('[data-tg-corregir]');
      if (bCorregir) return abrirCorregir(Number(bCorregir.getAttribute('data-tg-corregir')));
      var bQuitar = e.target.closest('[data-tg-eliminar-cat]');
      if (bQuitar) return abrirEliminar(Number(bQuitar.getAttribute('data-tg-eliminar-cat')));
      var bAviso = e.target.closest('[data-tg-quitar-aviso]');
      if (bAviso) return abrirQuitarAviso(bAviso.getAttribute('data-tg-quitar-aviso'));
    });

    el('qa-confirmar').addEventListener('click', confirmarQuitarAviso);
    el('qa-cancelar').addEventListener('click', cerrarQuitarAviso);
    el('qa-cerrar').addEventListener('click', cerrarQuitarAviso);
    overlayQuitar.addEventListener('click', function (e) { if (e.target === overlayQuitar) cerrarQuitarAviso(); });
    el('eliminados-ver').addEventListener('click', function (e) {
      e.preventDefault();
      var d = el('eliminados-detalle');
      d.style.display = d.style.display === 'none' ? 'block' : 'none';
      el('eliminados-ver').textContent = d.style.display === 'none' ? 'Ver el detalle' : 'Ocultar el detalle';
    });
    el('el-form').addEventListener('submit', function (e) { e.preventDefault(); });
    el('el-revisar').addEventListener('click', elRevisar);
    el('el-enviar').addEventListener('click', elEnviar);
    el('el-cancelar').addEventListener('click', cerrarEliminar);
    el('el-cerrar').addEventListener('click', cerrarEliminar);
    Array.prototype.forEach.call(document.getElementsByName(p + '-el-por'), function (r) { r.addEventListener('change', aplicarPorQue); });
    el('el-buscar').addEventListener('input', function () { pintarCandidatos(); elReiniciarPasos(); pintarUso(); });
    el('el-buscar').addEventListener('keydown', function (e) { if (e.key === 'Enter') e.preventDefault(); });
    el('el-destino').addEventListener('change', function () { elReiniciarPasos(); pintarUso(); });
    el('el-motivo').addEventListener('input', function () { if (simuladaEliminar) elReiniciarPasos(); });
    overlayEliminar.addEventListener('click', function (e) { if (e.target === overlayEliminar) cerrarEliminar(); });
    el('co-form').addEventListener('submit', function (e) { e.preventDefault(); });   // Enter no envía el formulario: revisa (abajo)
    el('co-revisar').addEventListener('click', coRevisar);
    el('co-nuevo').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); coRevisar(); } });
    el('co-enviar').addEventListener('click', coEnviar);
    el('co-cancelar').addEventListener('click', cerrarCorregir);
    el('co-cerrar').addEventListener('click', cerrarCorregir);
    /* Tocar el texto después de revisar obliga a revisar otra vez: lo que se envía es lo que se simuló. */
    ['co-nuevo', 'co-motivo'].forEach(function (s) {
      el(s).addEventListener('input', function () { if (simuladaCorreccion) { coReiniciarPasos(); } });
    });
    overlayCorregir.addEventListener('click', function (e) {
      if (e.target === overlayCorregir) cerrarCorregir();
    });
    el('ed-cerrar').addEventListener('click', cerrarEditar);
    el('ed-form').addEventListener('submit', guardarEditar);
    overlayEditar.addEventListener('click', function (e) {
      if (e.target === overlayEditar) cerrarEditar();
    });

    /* --------------------------------------------------------------- API */

    /**
     * Primera carga. Es idempotente: llamarla dos veces no duplica nada ni
     * vuelve a pedir el catálogo (la ficha se abre y se cierra muchas veces).
     */
    async function iniciar() {
      if (iniciado) {
        renderTabla();
        /* Al volver a abrir la ficha se vuelve a mirar qué correcciones siguen pendientes. */
        if (!editable && mando && conectado) { cargarPendientes().then(renderTabla); reapuntarAlAbrir(); }
        return;
      }
      iniciado = true;
      aplicarModo();                       // el modo cerrado, antes de pintar nada
      await cargarModo();
      await cargarFlagsCampana();
      try { await cargarCatalogo(); } catch (_) { /* sin catálogo, los datalist quedan vacíos */ }
      await cargarLista();
      await cargarPendientes();           // orden 160: las etiquetas «Corrección pendiente»
      renderTabla();
      tiposDelArea();
      precargarUbicacion();
      camposPadre();
      /* El ámbito y el «Pertenece a» del formulario de catálogo salen de la
         lista, así que se arman cuando ya está cargada. */
      calcularAmbito();
      catalogoCamposPadre();
      reapuntarAlAbrir();                 // orden 163: pasa lo que Territorios fusionó (no espera, no da error)
    }

    return {
      iniciar: iniciar,
      recargar: cargarLista,
      /** Para las pruebas y para quien necesite saber si se puede escribir. */
      estado: function () { return { editable: editable, mando: mando, total: lista.length, conectado: conectado, pendientes: Object.keys(pendientes).length, rechazadas: Object.keys(rechazadas).length, eliminadosEnUso: eliminadosEnUso.total }; }
    };
  }

  global.crearGestionTerritorios = crearGestionTerritorios;
})(window);
