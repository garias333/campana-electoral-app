#!/usr/bin/env node
// scripts/probar-nombre-propio.js
//
// ORDEN 170 — LA REGLA DE «NOMBRE PROPIO» (public/js/nombre-propio.js), sola, sin base ni navegador.
//
// El módulo es UNO para el servidor y el navegador, así que aquí se prueba la regla y, además, que sea
// idempotente (volver a pasar un nombre ya escrito no lo cambia: de eso depende que «solo cambian las
// mayúsculas» no genere solicitudes en Territorios) y que el mismo archivo se pueda cargar como lo
// carga el navegador (script suelto, con `window`).
//
// USO:  node scripts/probar-nombre-propio.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { nombrePropio, mismoNombre, enCampos } = require('../public/js/nombre-propio.js');

let fallos = 0;
function ok(cond, texto, extra) {
  if (cond) console.log('  ok   ' + texto);
  else { fallos++; console.log('  FALLA ' + texto + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

/* [entrada, esperado, qué prueba]. Los cuatro primeros son los ejemplos de la orden, tal cual. */
const CASOS = [
  ['EL PESCADO',                    'El Pescado',                   'orden: partícula al inicio con mayúscula'],
  ['ALTO DEL ABISMO',               'Alto del Abismo',              'orden: «del» en minúscula'],
  ['11 DE NOVIEMBRE',               '11 de Noviembre',              'orden: número al inicio y «de» en minúscula'],
  ['GUACIMAL - ALICANTE',           'Guacimal - Alicante',          'orden: palabras tras guion'],
  ['LA ENEA',                       'La Enea',                      'artículo al inicio'],
  ['LAS PALMAS',                    'Las Palmas',                   'artículo plural al inicio'],
  ['PORTÓN DE LA VEGA',             'Portón de la Vega',            'orden 391: «la» baja justo después de «de»'],
  ['BRASIL - LA CARLOTA',           'Brasil - La Carlota',          'orden 391: tras un guion abre un tramo, y el artículo lleva mayúscula'],
  ['BARRIO LA MUESTRA',             'Barrio La Muestra',            'orden 391: artículo tras una palabra cualquiera, con mayúscula'],
  ['BARRIO LOS EJEMPLOS',           'Barrio Los Ejemplos',          'ídem, plural'],
  ['PÉREZ Y LA CRUZ',               'Pérez y La Cruz',              '«y» en minúscula; el artículo tras «y», con mayúscula'],
  ['LOS PINOS DE LA ESPERANZA',     'Los Pinos de la Esperanza',    'el que abre, con mayúscula; el que sigue a «de», en minúscula'],
  ['VEREDA LA PALMA',               'Vereda La Palma',              'artículo tras una palabra cualquiera, con mayúscula'],
  ['LOS PINOS',                     'Los Pinos',                    'artículo al inicio'],
  ['BRISAS DE LOS ANDES',           'Brisas de los Andes',          'de + los en minúscula'],
  ['SAN JOSÉ DE LA MONTAÑA',        'San José de la Montaña',       'tildes respetadas, de + la'],
  ['PEÑA BLANCA',                   'Peña Blanca',                  'ñ respetada'],
  ['NUÑEZ Y CARDONA',               'Nuñez y Cardona',              '«y» en minúscula'],
  ['SANTA FE E HIJOS',              'Santa Fe e Hijos',             '«e» en minúscula'],
  ['VILLA EN EL VALLE',             'Villa en El Valle',            '«en» en minúscula; el artículo, tras «en», con mayúscula (solo baja tras de/del)'],
  ['PUERTO A LA DEFENSA',           'Puerto a La Defensa',          '«a» entre palabras en minúscula; «La», con mayúscula'],
  ['ETAPA III',                     'Etapa III',                    'romano en mayúscula tal cual'],
  ['SECTOR XIV - ZONA IV',          'Sector XIV - Zona IV',         'dos romanos'],
  ['SIGLO XXI',                     'Siglo XXI',                    'romano de tres letras'],
  ['MI ESPERANZA',                  'Mi Esperanza',                 '«MI» NO es un romano (1001): se limita a I–XXXIX'],
  ['COMUNA 02 - SAN JOSE',          'Comuna 02 - San Jose',         'números con cero a la izquierda tal cual'],
  ['20 DE JULIO',                   '20 de Julio',                  'número al inicio'],
  ['3RA ETAPA',                     '3ra Etapa',                    'ordinal pegado al número en minúscula'],
  ['MANZANA 4A',                    'Manzana 4A',                   'letra y cifra mezcladas, tal cual'],
  ['SECTOR A',                      'Sector A',                     '«A» sin nada detrás es una etiqueta, no una partícula'],
  ['MANZANA A - ETAPA 2',           'Manzana A - Etapa 2',          'la etiqueta antes de un guion también se queda'],
  ['BOGOTÁ, D.C.',                  'Bogotá, D.C.',                 'sigla con puntos en mayúscula'],
  ['INSTITUCIÓN I.E. LA PAZ',       'Institución I.E. La Paz',      'sigla I.E. conservada; el artículo, con mayúscula'],
  ['PITAL (CHIMBUZAL)',             'Pital (Chimbuzal)',            'inicial tras el paréntesis'],
  ['SAN PEDRO-LA ESTRELLA',         'San Pedro-La Estrella',        'guion pegado: lo que sigue abre un tramo y lleva mayúscula'],
  ["O'HIGGINS",                     "O'Higgins",                    'apóstrofe tras una sola letra'],
  ['  alto    del   abismo  ',      'Alto del Abismo',              'espacios de más fuera'],
  ['comuna 02 - san josé',          'Comuna 02 - San José',         'minúsculas de entrada'],
  ['Alto del Abismo',               'Alto del Abismo',              'ya escrito: no cambia'],
  ['ÁLAMOS',                        'Álamos',                       'mayúscula acentuada al inicio'],
  ['ÁLAMOS',                  'Álamos',                       'tilde suelta (NFD) se une a su letra y no parte la palabra'],
  ['HONDURAS LA MOTILONA',          'Honduras La Motilona',         'orden 391: el artículo NO baja si no va justo después de de/del'],
  ['DE LA CRUZ',                    'De la Cruz',                   'la partícula que abre el nombre lleva mayúscula'],
  ['SAN JOSÉ - DE LAS PALMAS',      'San José - De las Palmas',     'tras un guion se abre otro tramo: mayúscula'],
  ['',                              '',                             'vacío'],
  [null,                            '',                             'nulo'],
  [undefined,                       '',                             'indefinido'],
  [2024,                            '2024',                         'un número se vuelve texto'],
];

console.log('\n[La regla, caso por caso]');
for (const [entrada, esperado, motivo] of CASOS) {
  const salida = nombrePropio(entrada);
  ok(salida === esperado, `${JSON.stringify(entrada)} → ${JSON.stringify(esperado)}  (${motivo})`, salida);
}

console.log('\n[Idempotencia: pasarlo dos veces da lo mismo]');
const raros = CASOS.map((c) => c[0]).concat(['VEREDA LA CRISTALINA', 'BARRIO LOS EJEMPLOS', 'CORREGIMIENTO SUR', 'CIUDAD DE EJEMPLO', 'SANTA ROSA DE CABAL', 'EL PORVENIR - ETAPA II', 'III', 'XL']);
const noIdem = raros.filter((t) => nombrePropio(nombrePropio(t)) !== nombrePropio(t));
ok(noIdem.length === 0, `${raros.length} entradas: ninguna cambia al volver a pasar`, noIdem);

console.log('\n[«Solo cambian las mayúsculas» no es un cambio de nombre]');
ok(mismoNombre('EL PESCADO', 'El Pescado'), 'EL PESCADO y El Pescado son el mismo nombre');
ok(mismoNombre('el   pescado', 'El Pescado'), 'y los espacios de más no cuentan');
ok(mismoNombre('Barrio Los Ejemplos', 'BARRIO LOS EJEMPLOS'), 'ni siquiera cuando la mezcla es distinta');
ok(!mismoNombre('Peña Blanca', 'Pena Blanca'), 'pero Peña y Pena SÍ son distintos (una tilde es una corrección de verdad)');
ok(!mismoNombre('El Pescado', 'El Pecado'), 'y una letra distinta, también');
ok(!mismoNombre('Alto del Abismo', 'Alto de Abismo'), 'y una palabra distinta, también');

console.log('\n[enCampos: las filas de un Excel]');
const fila = { Nombre: 'EL PESCADO', Pertenece: 'COMUNA 02 - SAN JOSE', Tipo: 'BARRIO', Vacio: '', Num: 5 };
enCampos(fila, ['Nombre', 'Pertenece', 'Vacio', 'Num', 'NoExiste']);
ok(fila.Nombre === 'El Pescado' && fila.Pertenece === 'Comuna 02 - San Jose', 'convierte los campos pedidos', fila);
ok(fila.Tipo === 'BARRIO' && fila.Vacio === '' && fila.Num === 5, 'y no toca los demás ni lo que no es texto', fila);
ok(enCampos(null, ['x']) === null, 'una fila nula no revienta');

console.log('\n[El mismo archivo, cargado como lo carga el navegador]');
{
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'nombre-propio.js'), 'utf8');
  const ventana = {};
  const contexto = vm.createContext({ window: ventana });
  vm.runInContext(codigo, contexto);
  ok(typeof ventana.nombrePropio === 'function' && typeof ventana.NombrePropio === 'object', 'deja `nombrePropio` y `NombrePropio` en window');
  ok(ventana.nombrePropio('ALTO DEL ABISMO') === 'Alto del Abismo', 'y funciona igual', ventana.nombrePropio('ALTO DEL ABISMO'));
  ok(!/\brequire\(|\bimport\s/.test(codigo.replace(/\/\*[\s\S]*?\*\//g, '')), 'no usa require ni import (corre en un script suelto)');
}

console.log('');
if (fallos) { console.log(`FALLARON ${fallos}`); process.exit(1); }
console.log('Todo en verde.');
