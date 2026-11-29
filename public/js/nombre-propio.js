/**
 * NOMBRE PROPIO PARA LOS NOMBRES DE LUGAR — UN SOLO MÓDULO, SERVIDOR Y NAVEGADOR (orden 170).
 *
 * El catálogo guarda muchos territorios en mayúscula sostenida —«EL PESCADO», «ALTO DEL ABISMO»—. Aquí vive la regla que los escribe como
 * se escriben los nombres propios, y la usan LAS DOS ORILLAS con el mismo archivo:
 *
 *   · el navegador la carga con <script src="/js/nombre-propio.js"> y la ve como `nombrePropio()` (y `NombrePropio`); `nombreLugar()` de
 *     common.js y de ayudas-estructura.js la llaman, así que las ~90 pantallas que ya usaban `nombreLugar` la heredan sin tocarlas;
 *   · el servidor la carga con require('../public/js/nombre-propio.js'): convierte lo que se ENVÍA a Territorios y lo que sale en los Excel.
 *
 * LA REGLA (la de la orden 170):
 *
 *   1. Cada palabra, con la inicial en mayúscula y el resto en minúscula:  «EL PESCADO» → «El Pescado».
 *   2. LOS ENLACES —de, del, y, e, en, a— van SIEMPRE en minúscula, salvo al inicio del nombre (o de lo que sigue a un guion, una barra o un
 *      paréntesis, que empieza otro tramo) y salvo cuando no tienen nada detrás que unir —«Sector A», «Manzana A»—:
 *      «ALTO DEL ABISMO» → «Alto del Abismo»,  «11 DE NOVIEMBRE» → «11 de Noviembre»,  «NUÑEZ Y CARDONA» → «Nuñez y Cardona».
 *   2b. LOS ARTÍCULOS —el, la, los, las— van en minúscula SOLO justo después de «de» o «del»; en cualquier otro lugar llevan mayúscula:
 *      «PORTÓN DE LA VEGA» → «Portón de la Vega»,  «BRISAS DE LOS ANDES» → «Brisas de los Andes»,
 *      pero «HONDURAS LA MOTILONA» → «Honduras La Motilona»,  «BARRIO LA MUESTRA» → «Barrio La Muestra»,  «BRASIL - LA CARLOTA» → «Brasil - La Carlota»,
 *      «VILLA EN EL VALLE» → «Villa en El Valle»,  «LA ENEA» → «La Enea».
 *   3. Las tildes y la ñ se respetan:  «PEÑA BLANCA» → «Peña Blanca»,  «SAN JOSÉ» → «San José».
 *   4. Los números se quedan como están, y también los números romanos escritos en mayúscula (I… XXXIX):  «ETAPA III» → «Etapa III».
 *      Un ordinal pegado al número («3RA») baja a «3ra»; cualquier otra mezcla de letras y cifras («4A», «B2») se deja tal cual.
 *   5. Después de un guion, una barra o un paréntesis también va inicial en mayúscula:  «GUACIMAL - ALICANTE» → «Guacimal - Alicante».
 *   6. Las siglas con puntos se conservan en mayúscula:  «BOGOTÁ, D.C.» → «Bogotá, D.C.».
 *
 * ES IDEMPOTENTE: nombrePropio(nombrePropio(x)) === nombrePropio(x). Por eso «solo cambian las mayúsculas» se reconoce comparando la forma
 * propia de los dos nombres (mismoNombre), y por eso un nombre que Territorios devuelve ya escrito así no cambia al volver a pasar por aquí.
 *
 * HISTORIA DE LA REGLA DEL ARTÍCULO: la función que esto reemplaza (`nombreLugar`, antes de la orden 170) lo bajaba solo detrás de un enlace; la primera
 * versión de este módulo lo bajaba SIEMPRE («Honduras la Motilona», «Barrio la Muestra»); desde el parche 391 es la regla 2b de arriba, la que pidió
 * el dueño del producto. Está toda en `formar()`: `ENLACES` (minúscula siempre) y `ARTICULOS` (minúscula solo tras de/del).
 */
(function (raiz, fabricar) {
  'use strict';
  var modulo = fabricar();
  if (typeof module === 'object' && module && module.exports) module.exports = modulo;
  if (raiz) {
    raiz.NombrePropio = modulo;
    raiz.nombrePropio = modulo.nombrePropio;
  }
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  /** Los enlaces: en minúscula siempre que no abran el nombre (ni un tramo nuevo) y haya algo detrás que unir. */
  var ENLACES = { de: 1, del: 1, y: 1, e: 1, en: 1, a: 1 };

  /** Los artículos: en minúscula SOLO justo después de «de» o «del» («de la Vega»); en cualquier otro lugar, con mayúscula («La Motilona»). */
  var ARTICULOS = { el: 1, la: 1, los: 1, las: 1 };

  /** Romanos del I al XXXIX en mayúscula. Se limita a 39 a propósito: con la numeración completa «MI», «DI», «LI» o «MIX» —que son palabras— pasarían por romanos. */
  var ROMANO = /^(?:X{0,3})(?:IX|IV|V?I{0,3})$/;

  /** Un número seguido de su terminación de ordinal: «3RA», «1ER», «2DO», «5º». */
  var ORDINAL = /^\d+(?:ra|da|er|ro|to|vo|mo|no|ª|º)$/i;

  /** Una sigla con puntos («D.C.», «S.A.S.», «I.E.») o una palabra (letras y cifras, con apóstrofes por dentro: «O'Higgins»). */
  var PALABRA = /(\p{L}(?:\.\p{L})+\.?)|([\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*)/gu;

  function inicial(p) {
    return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
  }

  /**
   * Una palabra suelta, ya sabiendo si abre el nombre (o un tramo nuevo), si detrás viene otra palabra y si la palabra anterior es «de» o
   * «del». Sin lo segundo, «Sector A», «Manzana A» o «Etapa E» perderían la letra: un enlace sin nada que unir no es un enlace, es la etiqueta
   * de la manzana.
   */
  function formar(palabra, abre, sigueLetra, trasDe) {
    if (/^\d+$/.test(palabra)) return palabra;                                // 11, 02, 2024
    if (/\d/.test(palabra)) return ORDINAL.test(palabra) ? palabra.toLowerCase() : palabra;   // 3RA → 3ra; 4A, B2 → tal cual
    if (palabra === palabra.toUpperCase() && palabra.length <= 6 && palabra !== '' && ROMANO.test(palabra) && /^[IVX]+$/.test(palabra)) return palabra;   // III, XIV
    var baja = palabra.toLowerCase();
    if (!abre && sigueLetra && ENLACES[baja] === 1) return baja;     // de, del, y, e, en, a
    if (!abre && trasDe && ARTICULOS[baja] === 1) return baja;       // «de la», «del»+artículo: solo aquí baja el artículo
    if (palabra.indexOf("'") !== -1 || palabra.indexOf('’') !== -1) {
      var pedazos = palabra.split(/(['’])/);
      // «O'HIGGINS», «D'ELIA»: con una sola letra delante del apóstrofe, las dos partes llevan inicial.
      if (pedazos[0].length === 1) return pedazos.map(function (x) { return /^['’]$/.test(x) ? x : inicial(x); }).join('');
      return inicial(pedazos[0]) + pedazos.slice(1).join('').toLowerCase();
    }
    return inicial(palabra);
  }

  /**
   * El nombre en nombre propio. Acepta cualquier cosa: nulo o indefinido dan '' y un número se convierte en texto. Los espacios de más
   * (dobles, al principio o al final) se quitan: un nombre con tres espacios seguidos no es otro nombre.
   */
  function nombrePropio(texto) {
    var bruto = (texto === undefined || texto === null) ? '' : String(texto);
    bruto = bruto.normalize('NFC').replace(/\s+/g, ' ').trim();      // NFC: una «É» compuesta con tilde suelta no se parte en dos palabras
    if (!bruto) return '';
    return bruto.replace(PALABRA, function (todo, sigla, palabra, posicion, entero) {
      if (sigla) return sigla.toUpperCase();
      var antes = entero.slice(0, posicion);
      // Abre el nombre, o sigue a un guion, una raya, una barra o un paréntesis que abre.
      var abre = /^\s*$/.test(antes) || /[-–—\/(]\s*$/.test(antes);
      var sigueLetra = /^\s*\p{L}/u.test(entero.slice(posicion + todo.length));
      var trasDe = /(?:^|[\s(\-\/])(?:de|del)\s+$/i.test(antes);   // la palabra anterior, entera, es «de» o «del»
      return formar(palabra, abre, sigueLetra, trasDe);
    });
  }

  /**
   * ¿Son el mismo nombre salvo mayúsculas y espacios? Se comparan las formas propias, con las tildes tal cual: «Peña» y «Pena» SÍ son
   * distintos (eso es una corrección de verdad). Es lo que decide que «EL PESCADO» → «El Pescado» no genere una solicitud en Territorios.
   */
  function mismoNombre(a, b) {
    return nombrePropio(a) === nombrePropio(b);
  }

  /** Aplica nombrePropio a los campos indicados de un objeto (para filas de un Excel). Devuelve el mismo objeto. */
  function enCampos(fila, campos) {
    if (!fila) return fila;
    for (var i = 0; i < campos.length; i++) {
      var c = campos[i];
      if (typeof fila[c] === 'string' && fila[c]) fila[c] = nombrePropio(fila[c]);
    }
    return fila;
  }

  return { nombrePropio: nombrePropio, mismoNombre: mismoNombre, enCampos: enCampos, ENLACES: ENLACES, ARTICULOS: ARTICULOS };
});
