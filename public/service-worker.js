// Service worker único de toda la app (celular y escritorio) — cachea el
// "cascarón" (HTML, CSS y JS propios) de las pantallas que deben poder
// abrir sin ninguna conexión: los formularios de captura del celular
// (Registro de votante/sublíder, Día D), las pantallas de crear de
// escritorio (Votantes, Estructura territorial, Testigos) y el login
// (para poder cambiar de cuenta guardada en el dispositivo sin conexión).
// Antes había dos Service Workers separados (uno para /app/ y otro para
// escritorio); se unificaron en uno solo con alcance de todo el sitio
// para que ambos convivan sin pisarse — dos Service Workers con el mismo
// alcance ("/") no pueden coexistir de forma confiable en el mismo
// navegador.
// Deliberadamente NO cachea /api ni /uploads: eso siempre debe ir a la
// red — las pantallas de solo consulta (dashboard, listados completos,
// mapa, finanzas, reportes de Día D) siguen necesitando conexión porque
// muestran información compartida entre varios usuarios en tiempo real.
// ORDEN 203: los .js/.css con ?v=<huella> (esa dirección no cambia de contenido) salen de la copia.
// ORDEN 207: las pantallas /app/*.html volvieron a «red primero», con 3 segundos de espera: tras un parche no se ve lo viejo. El resto:
// Estrategia RED PRIMERO (con la copia guardada solo como respaldo si de
// verdad no hay conexión) — no "caché primero". Con caché primero, cada
// corrección que se publicaba en el servidor quedaba invisible hasta que
// el navegador decidiera por su cuenta revisar si había una versión
// nueva, lo que en la práctica obligaba a cerrar la app por completo cada
// vez. Con red primero, apenas hay señal siempre se usa lo último del
// servidor (y de paso se refresca la copia guardada); la copia guardada
// solo entra en juego cuando el intento de red falla por falta de señal
// — que es exactamente para lo que existe este Service Worker.
const CACHE_NAME = 'estrategia-v288';
const ARCHIVOS_CASCARON = [
  // Compartido / login (para poder cambiar de cuenta guardada sin conexión)
  '/login.html',
  '/css/style.css',
  '/css/controles-uniformes.css',            // orden 138: campos y botones uniformes en 4 zonas del escritorio
  '/css/datos-campana.css',                  // orden 144: «Datos de la campaña» con ficha azul lateral y 6 fichas
  /* Orden 147: la ficha «Barrios y veredas» de esa misma pantalla. Va junto a su hoja por
     el mismo criterio que la 144 — los dos archivos propios de «Datos de la campaña» se
     tratan igual. Ojo con lo que esto SÍ y NO hace: `configuracion.html` no está en el
     cascarón, así que sin señal esa pantalla no abre y el módulo no llega a usarse; lo que
     aporta es que al cambiar de versión el archivo se renueve con el resto y no quede una
     copia vieja conviviendo con una página nueva. La estrategia es red primero. */
  '/js/territorios-gestion.js',
  // Ayuda · Manuales (orden Manuales 2): la pantalla y sus dos archivos propios. El contenido viene de /api/manuales y no se guarda.
  '/ayuda.html',
  '/css/ayuda.css',
  '/js/ayuda.js',
  '/js/common.js',
  '/js/nombre-propio.js',                      // orden 170: la regla de «nombre propio» (la misma del servidor); nombreLugar() de common.js la llama
  '/js/cuentas-dispositivo.js',
  '/js/cerrar-sesion.js',                       // cerrar sesión sin señal (parche 329): sin él, cerrar sesión sin conexión no tendría con qué avisar al volver
  '/data/colombia.json',
  // App de captura (celular)
  '/app/inicio.html',
  '/app/panel-lider.js',   // el panel del líder de la pantalla de inicio; la copia de sus datos va en IndexedDB, por usuario
  '/app/panel-lider.css',
  '/app/estilos-app.css',
  '/app/js/transiciones.js',   // orden 203: el paso entre secciones (todas las pantallas de /app/ lo cargan)
  '/app/transiciones-fuera.css',   // orden 204: el mismo paso en las pantallas que están fuera de /app/
  // Orden 204: «Tipo (opcional)» según el perfil (lo carga Agregar a la estructura; sin señal usa la última lista guardada).
  '/js/tipos-perfil-reglas.js',
  '/js/tipos-perfil-formulario.js',
  '/app/biografia.html',
  '/app/informacion.html',
  '/app/politica-privacidad.html',
  '/app/puesto-votacion.html',
  '/app/legislacion.html',
  '/app/app-comun.js',
  '/app/manifest.json',
  '/app/icons/icon-192.png',
  '/app/icons/icon-512.png',
  '/app/apple-touch-icon.png',
  '/js/api-core.js',
  '/app/mis-registros.html',
  // Mis avisos (parche 316): la pantalla que abre una notificación del CRM. La dirección lleva ?id=: la caché distingue por dirección completa, así que sin señal
  // solo se abre la pantalla sin id (la lista no se guarda: viene de /api/).
  '/app/mis-avisos.html',
  // (Las pantallas de Solicitudes, Tareas, Puerta a puerta, Alertas y Logística —complementos que pueden estar apagados— van aparte: ver PANTALLAS_DE_COMPLEMENTOS.)
  // La zona de los formularios de campo (la usa «Reportar un problema»). Antes la compartía con «Aplicar una encuesta», que se eliminó (Orden menús 3).
  '/js/zona-campo.js',
  // Puerta a puerta (parche 309): las reglas son el mismo archivo que usa el servidor (la pantalla va en PANTALLAS_DE_COMPLEMENTOS).
  // Eventos en el celular (parche 313): mis eventos y la asistencia se trabajan sin señal (la copia —48 horas— y la cola de marcas viven en IndexedDB).
  '/app/eventos.html',
  '/js/puerta-reglas.js',
  // El mapa de Puerta a puerta (parche 310): Leaflet es de esta app (nunca de un CDN) para que dibuje los pines y la línea SIN señal. Las TESELAS del fondo no se
  // guardan: son de otro origen y este service worker no las toca (ver más abajo), y no se descargan por adelantado.
  '/vendor/leaflet/leaflet.js',
  '/vendor/leaflet/leaflet.css',
  // «Mi enlace de inscripción»: el QR se dibuja en el teléfono y se puede ENSEÑAR sin señal (el último enlace queda guardado).
  '/app/mi-enlace.html',
  '/js/qrcode-generator.js',
  '/app/avance-lideres.html',   // desde la orden 59 solo reenvía a «Mis líderes»; se conserva para que un marcador o la copia guardada no lleguen a un 404
  '/app/cambiar-clave.html',      // «Cambiar mi clave» (orden 66): el formulario va en el cascarón; la clave se manda a /api (nunca se cachea)
  '/app/mis-lideres.html',       // «Mis líderes» del coordinador (orden 59): la lista cacheada sin señal vive en IndexedDB, por usuario
  '/js/semaforo-metas.js',        // orden 181: las reglas del semáforo, copia de lib/semaforoMetas.js
  '/app/panel-coordinador.js',   // el encabezado del coordinador en el inicio
  '/app/avance-resumen.js',
  '/app/registro-votante.html',
  // El formulario de registro, paso a paso: sin estos dos, sin señal se vería el formulario largo (o sin estilos).
  '/app/pasos-formulario.js',
  '/app/pasos-formulario.css',
  // Día D, fase 2: el ranking. («Faltan por votar» es un complemento que puede estar apagado: va en PANTALLAS_DE_COMPLEMENTOS.)
  // Lo usa Faltantes para quitarle las tildes al SMS del botón «SMS» (se usa sin señal).
  '/js/segmentos-sms.js',
  // Día D, fase 4: el cuadro de alertas (con copia sin señal), el «Llegué a mi puesto» del testigo y lo que dibuja las alertas.
  '/app/checkin.js',
  '/js/alertas-dia-d.js',
  // Pantallas de ADMINISTRADOR del celular (+ su barra inferior). Leaflet NO va: viene de
  // unpkg (otro origen, que este service worker no toca) y sin red el mapa dice «Sin conexión».
  '/app/admin-nav.js',
  '/app/admin-panel.html',
  '/app/admin-votantes.html',
  '/app/admin-mapa.html',
  '/js/mapa-fondo.js',   // parche 314: el fondo del mapa (token de Mapbox u OpenStreetMap con Referer) es de esta app
  '/app/admin-contenido.html',
  // App del CANDIDATO PRINCIPAL (orden 70/71, solo lectura): sus cinco pantallas, «Cambiar mi clave», estilos y barra inferior. Los datos vienen de /api/candidato (no se guardan aquí:
  // la última copia vive en localStorage, por cuenta, para mostrar «Actualizado hace N min» sin señal). Leaflet es el de /vendor (ya está arriba) y el fondo del mapa necesita señal.
  '/app/candidato.html',
  '/app/candidato-equipo.html',
  '/app/candidato-mapa.html',
  '/app/candidato-agenda.html',
  '/app/candidato-mas.html',
  '/app/candidato-clave.html',
  '/app/candidato-seguimiento.html',   // orden 79: Solicitudes, Tareas, Puerta a puerta y Día D, cada una en su pantalla
  // «Tareas de dirección» (orden 116): la pantalla del candidato y lo que comparte con el tablero de escritorio. SIN SEÑAL SOLO SE ABRE LA PANTALLA: las tareas no se guardan en el teléfono ni se encolan
  // (la lista viene de /api/tareas-direccion, que el service worker no toca) y un cambio sin conexión se rechaza con un mensaje claro.
  '/app/candidato-tareas.html',
  '/app/tareas-aviso.js',    // orden 122: el aviso «Tareas programadas» del Inicio del candidato y del Panel del superadministrador
  '/app/tareas-aviso.css',
  '/app/tareas-mias.js',    // orden 183: filas y «Marcar realizada» de «Mis tareas de dirección» del coordinador
  '/js/tareas-direccion-reglas.js',
  '/js/tareas-direccion-ui.js',
  '/css/tareas-direccion.css',
  '/app/candidato-letra.css',          // tamaños de letra (también los usan las pantallas que abre en modo app)
  '/app/candidato.css',
  '/app/candidato-nav.js',
  '/app/admin-estructura.html',
  '/app/ayudas-estructura.js',
  '/js/form-utils.js',
  '/js/offline-utils.js',
  // Las casillas de «Apoya a» del formulario. Si falta, sin conexión el
  // script no carga, apoyosEnOrden() no existe y el formulario entero muere
  // con el mensaje de «no hay conexión» — que en ese caso sería cierto pero
  // por el motivo equivocado, y seguiría fallando al volver la señal.
  '/js/apoyos.js',
  /* El dictado va en la coraza aunque NECESITE señal para funcionar: sin el
     archivo, la persona sin conexión no ve el micrófono y no sabe que existe.
     Con él, ve el botón y este le explica que hace falta señal — que es una
     información distinta de «esta app no dicta». */
  '/js/dictado.js',
  '/js/firma.js',
  '/js/es-celular.js',
  // Copia la cédula antes de abrir la Registraduría (Registro de votantes y Estructura territorial).
  '/js/consulta-censo.js',
  '/js/instalar-app.js',
  '/js/version-nueva.js',                       // orden 207: el aviso «Hay una versión nueva»
  '/js/avisos-push.js',                         // orden 207: la casilla de avisos del testigo (Día D se usa sin señal)
  '/js/mesas-testigo.js',
  '/js/baja-manual.js',
  '/js/marcadores-whatsapp.js',   // parche 392: los marcadores de WhatsApp; lo cargan Votantes y Estructura territorial (asistente de escritorio), que están en esta coraza

  '/js/permitir-visitas.js',
  // Va en la coraza porque la app del celular lo usa SIN CONEXIÓN: sin él,
  // los campos con lista se quedan con el comportamiento del navegador y
  // hay que borrarlos a mano para volver a ver la lista.
  '/js/listas-desplegables.js',
  // Las fichas de «varios territorios por persona». Las cargan Estructura
  // territorial y Votantes, que SÍ están en la coraza: sin este archivo, esas
  // dos pantallas sin conexión se quedarían en un solo territorio (no se rompen:
  // revisan que exista antes de usarlo).
  '/js/territorios-multiples.js',
  // La pestaña «Autorización de datos» de Votantes y de Estructura (parche 325). Sin él, esas pantallas sin conexión darían un error al abrirse.
  '/js/autorizacion-datos.js',
  // El bloque «Autorización de la persona» del celular (orden 198): lo cargan el registro de votantes y Agregar a la estructura.
  '/app/autorizacion-persona.js',
  '/app/autorizacion-persona.css',
  // Las cinco vistas nuevas de Estructura territorial (orden 105): selector, Tarjetas, Por rol, Ranking, Explorador y Pendientes. La pantalla las revisa antes de usarlas.
  '/js/estructura-vistas.js',
  '/css/estructura-vistas.css',
  // Formularios de crear (escritorio)
  '/votantes.html',
  '/territorial.html',
  // La misma pantalla con `?app=1`, que es como la abre el menú de la app del administrador.
  // La caché distingue por dirección COMPLETA (consulta incluida): sin esta línea, sin señal y
  // antes de haberla abierto una vez con red, «Estructura territorial» no abriría aunque la
  // versión sin consulta sí esté guardada.
  '/territorial.html?app=1'
];

/* LAS PANTALLAS DE LOS COMPLEMENTOS (parche 318, «Activar complementos»). Cuando un complemento está APAGADO el servidor responde 403 a su pantalla
   (middleware/complemento.js): la que está encendida se guarda y la apagada se salta. (Si el complemento se enciende después, la pantalla se guarda la primera
   vez que se abre con señal, como cualquier otra.) Desde la orden 209 esta lista es informativa: NINGÚN archivo, esté en la lista que esté, puede tumbar la
   instalación (ver guardarUno). */
const PANTALLAS_DE_COMPLEMENTOS = [
  '/testigos.html',   // orden 209: es del complemento «Día D»; con él apagado responde 403
  // Orden 201: las dos pantallas del complemento «Día D».
  '/app/dia-d.html',
  '/app/ranking-dia-d.html',
  // Problemas comunitarios (parche 303): se registran y se consultan sin señal (la cola vive en IndexedDB).
  '/app/solicitud-nueva.html',
  '/app/mis-solicitudes.html',
  // Tareas (parche 305): se consultan y se trabajan sin señal (la cola vive en IndexedDB).
  '/app/mis-tareas.html',
  '/app/mis-tareas-direccion.html',    // orden 183: «Ver todas» las tareas de dirección del coordinador (solo lectura)
  '/app/coordinador-tareas.html',    // Orden 182: «Tareas de mis líderes» del coordinador (la lista se guarda en IndexedDB para mirarla sin señal)
  // Puerta a puerta (parche 309): la lista se trabaja sin señal (la copia —con caducidad de 48 horas— y la cola viven en IndexedDB).
  '/app/puerta-a-puerta.html',
  // Día D, fase 4: el cuadro de alertas (con copia sin señal) y la logística de puesto (orden 39: el coordinador de puesto la usa sin señal).
  '/app/alertas-dia-d.html',
  '/app/logistica.html',
  // «Faltan por votar» (parche 319): se usa sin señal (lista guardada y marcas en cola).
  '/app/faltantes.html',
  // «Enviar por WhatsApp» (parche 392): complemento apagado de fábrica (403 mientras lo esté). Necesita señal para armar la lista; sin ella solo abre la pantalla.
  '/app/enviar-whatsapp.html',
];

/* Orden 204: las pantallas de fuera de /app/ que abre el menú del celular. En un teléfono salen de la copia como las de /app/ (así el zoom no espera a la red);
   en el computador siguen «red primero». */
const PANTALLAS_FUERA_DE_APP = ['/territorial.html', '/tareas.html', '/solicitudes.html', '/ayuda.html', '/dia-d.html', '/puerta-listas.html', '/contenido.html', '/configuracion.html'];
const ES_TELEFONO = /Mobi|Android|iPhone|iPod/i.test((self.navigator && self.navigator.userAgent) || '');

function esPantallaApp(ruta) {
  return /^\/app\/[^/]+\.html$/.test(ruta) || (ES_TELEFONO && PANTALLAS_FUERA_DE_APP.includes(ruta));
}

/* Pantallas de /app/ (orden 207): RED PRIMERO. Si en 3 segundos no contestó (o no hay señal, o el servidor está reiniciando), sale la copia guardada. Si el
   servidor redirige (sin sesión) o niega (complemento apagado), la copia se BORRA. La clave es la ruta sin «?…». */
const ESPERA_RED_MS = 3000;

function pantallaRedPrimero(evento, url) {
  const abrir = caches.open(CACHE_NAME);
  const copia = () => abrir.then((cache) => cache.match(url.pathname)).then((c) => (c && !c.redirected ? c : null));
  const deLaRed = fetch(new Request(evento.request, { cache: 'no-cache' })).then(async (respuesta) => {
    const cache = await abrir;
    if (respuesta.ok && !respuesta.redirected) await cache.put(url.pathname, respuesta.clone());
    else if (respuesta.redirected || respuesta.type === 'opaqueredirect' || respuesta.status === 403 || respuesta.status === 404) await cache.delete(url.pathname);
    return respuesta;
  });
  evento.waitUntil(deLaRed.catch(() => {}));
  evento.respondWith(new Promise((entregar) => {
    const plazo = setTimeout(() => { copia().then((c) => { if (c) entregar(c); }); }, ESPERA_RED_MS);
    deLaRed.then(async (respuesta) => {
      clearTimeout(plazo);
      entregar(respuesta.status >= 500 ? (await copia()) || respuesta : respuesta);
    }, async () => {
      clearTimeout(plazo);
      entregar((await copia()) || (await caches.match(evento.request, { ignoreSearch: true })) || Response.error());
    });
  }));
}

/* .js y .css con ?v=<huella del contenido> (middleware/versionEstaticos.js): si cambia el código cambia la dirección, así que la copia exacta sirve siempre. */
function archivoVersionado(evento) {
  evento.respondWith(caches.match(evento.request).then((copia) => copia || fetch(new Request(evento.request, { cache: 'no-cache' }))
    .then((respuesta) => {
      if (respuesta.ok && !respuesta.redirected) {
        const otra = respuesta.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(evento.request, otra)).catch(() => {});
      }
      return respuesta;
    })
    .catch(() => caches.match(evento.request, { ignoreSearch: true }))));
}

/* ORDEN 209: CADA ARCHIVO POR SEPARADO Y CON TIEMPO MÁXIMO. Antes era `cache.addAll`, que falla ENTERA con una sola respuesta que no sea 2xx: con «Día D» apagado,
   /testigos.html daba 403 y el service worker no se instalaba (ni había nada sin señal). Ahora un fallo se anota en la consola y los demás se guardan.
     · El servidor lo NIEGA (403, 404 o redirección al ingreso): no se guarda nada.
     · Falla la red, se pasa del plazo o el servidor da otro error: se conserva la copia que ya hubiera de la versión anterior (al activar se borran las cachés viejas;
       sin esto, actualizar con mala señal dejaría al teléfono con menos de lo que tenía). */
const ESPERA_ARCHIVO_MS = 10000;
const A_LA_VEZ = 6;

async function guardarUno(cache, url) {
  const corte = new AbortController();
  const plazo = setTimeout(() => corte.abort(), ESPERA_ARCHIVO_MS);
  try {
    const r = await fetch(url, { cache: 'no-cache', signal: corte.signal });
    if (r.ok && !r.redirected) { await cache.put(url, r); return; }
    console.warn('[sin señal] no se guardó ' + url + ': ' + (r.redirected ? 'redirige' : 'HTTP ' + r.status));
    if (r.redirected || r.status === 403 || r.status === 404) return;
  } catch (e) {
    console.warn('[sin señal] no se guardó ' + url + ': ' + (corte.signal.aborted ? 'sin respuesta en ' + ESPERA_ARCHIVO_MS / 1000 + ' s' : e.message));
  } finally {
    clearTimeout(plazo);
  }
  try {
    const anterior = await caches.match(url);
    if (anterior && !anterior.redirected) await cache.put(url, anterior);
  } catch (e) { /* sin copia anterior */ }
}

/* Pocas a la vez: así el plazo de cada archivo cuenta desde que de verdad se pide, no mientras hace fila. */
async function guardarVarios(cache, urls) {
  const fila = [...urls];
  const obrero = async () => { while (fila.length) await guardarUno(cache, fila.shift()); };
  await Promise.all(Array.from({ length: A_LA_VEZ }, obrero));
}

async function llenarCache() {
  const cache = await caches.open(CACHE_NAME);
  await guardarVarios(cache, ARCHIVOS_CASCARON.concat(PANTALLAS_DE_COMPLEMENTOS).filter((url) => !esPantallaApp(url)));
  await guardarPantallasQueFalten(cache);
}

self.addEventListener('install', (evento) => {
  evento.waitUntil(llenarCache());
  self.skipWaiting();
});

/* Las pantallas de /app/ una por una: sin sesión el servidor redirige al login (orden 184) y esa respuesta no es copia de la pantalla. Por eso, además de al
   instalar, se completan cuando una pantalla confirma la sesión (mensaje desde app/js/transiciones.js): el service worker suele instalarse en el login, sin sesión. */
async function guardarPantallasQueFalten(cache) {
  const pantallas = [...new Set(ARCHIVOS_CASCARON.concat(PANTALLAS_DE_COMPLEMENTOS, PANTALLAS_FUERA_DE_APP))].filter(esPantallaApp);
  const estan = await Promise.all(pantallas.map((url) => cache.match(url)));
  await guardarVarios(cache, pantallas.filter((url, i) => !estan[i]));
}

self.addEventListener('message', (evento) => {
  if (evento.data === 'completar-pantallas') evento.waitUntil(caches.open(CACHE_NAME).then(guardarPantallasQueFalten));
  // Orden 207: tras «Actualizar» (que borra las cachés) se vuelve a guardar lo que sirve sin señal, y se avisa a quien lo pidió.
  if (evento.data === 'rellenar-cache') evento.waitUntil(llenarCache().catch(() => {}).then(() => { if (evento.ports[0]) evento.ports[0].postMessage('listo'); }));
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys().then((nombres) =>
      Promise.all(nombres.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (evento) => {
  const url = new URL(evento.request.url);
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) {
    return;
  }
  // Nunca cachear recursos de otro origen (ej. los tiles/estilos de
  // Mapbox en mapa.html): son datos vivos de un tercero, no forman parte
  // del "cascarón" de esta app. Antes se cacheaban igual que cualquier
  // otra solicitud, y si alguna vez fallaban (o llegaban a devolver un
  // error, ver más abajo) esa copia mala quedaba guardada — el mapa se
  // veía gris hasta forzar un refresco (Ctrl+Shift+R) porque el navegador
  // seguía sirviendo esa respuesta cacheada ante cualquier tropiezo de red.
  if (url.origin !== self.location.origin) return;
  if (evento.request.method === 'GET' && esPantallaApp(url.pathname)) return pantallaRedPrimero(evento, url);
  if (evento.request.method === 'GET' && url.searchParams.has('v') && /\.(js|css)$/.test(url.pathname)) return archivoVersionado(evento);
  // "no-cache" en la propia solicitud: sin esto, un fetch() normal puede resolverse con la caché HTTP del navegador sin preguntar. Con "no-cache" SIEMPRE
  // se pregunta al servidor mientras haya señal; si el archivo no cambió contesta 304 y no se vuelve a bajar entero (orden 203; antes "no-store").
  const solicitudSinCache = new Request(evento.request, { cache: 'no-cache' });
  evento.respondWith(
    fetch(solicitudSinCache)
      .then((respuesta) => {
        // Solo se guarda copia si la respuesta fue exitosa (2xx) — un
        // error (403/500/etc.) nunca se cachea, para que no quede
        // "atrapado" y se sirva de nuevo ante un fallo de red futuro.
        /* Orden 184: si el servidor contestó con una redirección (302 a /login.html porque no hay sesión), `fetch` la sigue (o, en una navegación, la devuelve como
           «opaqueredirect») y entrega el login con ok=true bajo la dirección de la pantalla pedida: guardarla pondría el LOGIN como «copia» de /app/inicio.html. Con `redirected` no se guarda
           nada y, además, se BORRA la copia vieja de esa pantalla: la sesión terminó, así que esa copia ya no es de nadie. */
        if (respuesta.redirected || respuesta.type === 'opaqueredirect') {
          caches.open(CACHE_NAME).then((cache) => cache.delete(evento.request)).catch(() => {});
          return respuesta;
        }
        if (respuesta.ok) {
          const copia = respuesta.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(evento.request, copia)).catch(() => {});
        }
        return respuesta;
      })
      // Orden 187: las páginas ahora piden sus scripts con ?v=<versión>; sin señal, si no está esa dirección exacta, vale la copia guardada de la misma ruta.
      .catch(() => caches.match(evento.request).then((c) => c || caches.match(evento.request, { ignoreSearch: true })))
  );
});

/* ==================================================================
   NOTIFICACIONES PUSH

   El navegador entrega el aviso a este archivo aunque la aplicación esté
   cerrada — por eso vive aquí y no en una página: una página cerrada no
   ejecuta nada.
   ================================================================== */

/**
 * Llega un aviso.
 *
 * EL PAYLOAD PUEDE VENIR VACÍO, y hay que sobrevivir a eso.
 *   Algunos servicios entregan el aviso sin contenido (por tamaño, o
 *   porque el servidor lo mandó así). Si aquí se reventara al leer un JSON
 *   ausente, el navegador mostraría igual una notificación genérica del
 *   sistema, del tipo «Este sitio se actualizó en segundo plano», que es
 *   peor que un mensaje propio y no dice nada.
 *
 * `waitUntil` NO es opcional: sin él, el navegador puede dar por
 * terminado este trabajador antes de que la notificación alcance a
 * mostrarse, y el aviso se pierde sin dejar rastro.
 */
self.addEventListener('push', (evento) => {
  let datos = {};
  try {
    datos = evento.data ? evento.data.json() : {};
  } catch (err) {
    // Vino algo que no era JSON: se usa como texto del aviso.
    datos = { cuerpo: evento.data ? evento.data.text() : '' };
  }

  const titulo = datos.titulo || 'Estrategia';
  const opciones = {
    body: datos.cuerpo || 'Tienes un aviso nuevo.',
    icon: '/app/icons/icon-192.png',
    badge: '/app/icons/icon-192.png',
    // `tag` hace que un aviso nuevo REEMPLACE al anterior del mismo tipo en
    // vez de apilarse. En el Día D importa: tres recordatorios seguidos de
    // la misma mesa deben verse como uno, no como tres.
    tag: datos.tag || 'estrategia-general',
    renotify: true,
    data: { url: datos.url || '/app/inicio.html' },
  };
  evento.waitUntil(self.registration.showNotification(titulo, opciones));
});

/**
 * La persona tocó el aviso.
 *
 * Si ya hay una ventana de la aplicación abierta, se le trae al frente en
 * vez de abrir otra: llegar a un segundo formulario en blanco, con el que
 * ya se estaba llenando perdido detrás, es la peor forma de atender un
 * aviso durante la jornada electoral.
 */
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  const destino = (evento.notification.data && evento.notification.data.url) || '/app/inicio.html';

  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
      for (const ventana of ventanas) {
        // Misma aplicación abierta: se enfoca y se le pide navegar. El
        // `focus()` va primero porque en algunos navegadores `navigate()`
        // sobre una ventana sin foco no hace nada visible.
        if ('focus' in ventana) {
          return ventana.focus().then((v) => ('navigate' in v ? v.navigate(destino) : v));
        }
      }
      return self.clients.openWindow(destino);
    })
  );
});
