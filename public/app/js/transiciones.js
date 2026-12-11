/* ORDEN 203 — EL PASO ENTRE SECCIONES EN EL CELULAR: «Zoom desde el botón», sin saltos y sin demoras.

   Un solo módulo para TODAS las pantallas de /app/ (y, desde la orden 204, las que el celular abre fuera de /app/). Cada sección sigue siendo un .html distinto (recarga completa); lo que cambia es:
     · se carga en el <head> (antes del primer pintado) y su `listo()` se llama al final del <body>;
     · el movimiento lo dibuja el navegador (View Transitions entre documentos, estilos en estilos-app.css) y aquí solo se dice HACIA DÓNDE
       (entrar o volver) y DESDE QUÉ PUNTO (el botón tocado). Sin View Transitions se anima la entrada del contenido (respaldo);
     · entre secciones de una misma sesión la estructura de la pantalla se ve desde el primer cuadro (no espera a /api/auth/me).
   Nada de esto decide permisos ni datos: eso sigue siendo del servidor. Todo lo que guarda vive en sessionStorage con el prefijo `tr_`
   y /login.html lo borra (ahí terminan todos los cierres de sesión). */
(function () {
  'use strict';
  var raiz = document.documentElement;
  var ruta = location.pathname;
  /* ORDEN 204: las pantallas que el celular abre fuera de /app/ también cargan este módulo; en el computador no hace nada en ellas. */
  var FUERA = /^\/(territorial|tareas|solicitudes|ayuda|dia-d|puerta-listas|contenido|configuracion)\.html$/;
  var DE_LA_APP = ruta.indexOf('/app/') === 0;
  if (!DE_LA_APP && !(window.matchMedia && window.matchMedia('(max-width: 820px)').matches)) return;
  var VOLVER = '.volver, .btn-volver, #btn-volver-menu, #barra-volver-app, #btn-app';
  var RAICES = ['/app/inicio.html', '/app/candidato.html'];
  var NAV_CANDIDATO = { '/app/candidato.html': 'inicio', '/app/candidato-equipo.html': 'equipo', '/app/candidato-mapa.html': 'mapa',
    '/app/candidato-agenda.html': 'agenda', '/app/candidato-mas.html': 'mas', '/app/candidato-clave.html': 'mas', '/app/candidato-seguimiento.html': 'mas' };
  var NAV_ADMIN = { '/app/admin-panel.html': 'panel', '/app/admin-votantes.html': 'votantes', '/app/admin-mapa.html': 'mapa', '/app/admin-contenido.html': 'compartir' };

  function lee(k) { try { return JSON.parse(sessionStorage.getItem('tr_' + k)); } catch (e) { return null; } }
  function pon(k, v) { try { sessionStorage.setItem('tr_' + k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento: no hay zoom desde el botón y ya */ } }
  function quiereMovimiento() { return !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }

  /* ---- 1. La estructura desde el primer cuadro ----
     Las pantallas nacen con el cuerpo oculto hasta que /api/auth/me confirma la sesión (orden 184). Si en ESTA pestaña la sesión ya se confirmó Y se llega por un
     toque dentro de la app o con «atrás», se muestra la estructura de una vez; el contenido no se puede tocar hasta que la sesión se confirme otra vez (`tr-esperando`).
     Al abrir la app, recargar o llegar por una dirección, como antes: oculto hasta que haya sesión. */
  var activacion = window.navigation && window.navigation.activation;
  var tocado = lee('toque');
  var pronto = DE_LA_APP && !!lee('sesion') && (!!(tocado && Date.now() - tocado.t < 6000) || !!(activacion && activacion.navigationType === 'traverse'));
  if (pronto) {
    var oculta = document.getElementById('app-oculta-hasta-sesion');
    if (oculta) {
      oculta.remove();
      raiz.classList.add('tr-esperando');
      setTimeout(function () { raiz.classList.remove('tr-esperando'); }, 15000);
    }
    // El candidato en una pantalla compartida: la letra grande va desde el primer cuadro, no cuando llega la sesión (si no, el texto cambia de tamaño a la vista).
    if (lee('cand') && !NAV_CANDIDATO[ruta]) {
      var hoja = document.createElement('link');
      hoja.id = 'cand-letra-css'; hoja.rel = 'stylesheet'; hoja.href = '/app/candidato-letra.css' + versionPropia();
      hoja.setAttribute('blocking', 'render');
      document.head.appendChild(hoja);
      raiz.classList.add('cand-app');
    }
  }
  function versionPropia() {
    var s = document.currentScript && document.currentScript.src;
    var i = s ? s.indexOf('?v=') : -1;
    return i < 0 ? '' : s.slice(i);
  }

  /* ---- 2. Qué se tocó (el origen del zoom), sin doble navegación ---- */
  var navegando = 0;
  function destinoDe(el) {
    if (!el) return null;
    if (el.matches(VOLVER)) return el.getAttribute('href') || '(volver)';
    if (el.tagName !== 'A' || el.hasAttribute('download') || (el.target && el.target !== '_self') || el.getAttribute('role') === 'button') return null;
    var h = el.getAttribute('href');
    if (!h || h.charAt(0) === '#' || el.origin !== location.origin) return null;     // tel:, wa.me, anclas
    if (el.pathname === ruta && el.search === location.search) return null;
    return h;
  }
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('a[href], button, [role=button], [onclick]') : null;
    if (!el) return;
    var destino = destinoDe(el);
    if (destino && navegando && Date.now() - navegando < 1500) { e.preventDefault(); e.stopImmediatePropagation(); return; }   // el segundo toque de un doble toque
    var r = el.getBoundingClientRect();
    pon('toque', { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), t: Date.now(),
      volver: el.matches(VOLVER), barraAbajo: !!el.closest('.nav, .nav-admin') });
    if (destino && !e.ctrlKey && !e.metaKey && !e.shiftKey) setTimeout(function () { if (!e.defaultPrevented) navegando = Date.now(); }, 0);
  }, true);

  /* ---- 3. Precarga del destino al poner el dedo (prefetch: se pide el .html, no se ejecuta nada) ---- */
  var pedidas = {};
  function precargar(e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || a.origin !== location.origin || a.pathname === ruta || !(/^\/app\/[^/]+\.html$/.test(a.pathname) || FUERA.test(a.pathname)) || pedidas[a.pathname]) return;
    pedidas[a.pathname] = true;
    var l = document.createElement('link'); l.rel = 'prefetch'; l.href = a.getAttribute('href');
    document.head.appendChild(l);
  }
  document.addEventListener('pointerdown', precargar, { capture: true, passive: true });
  document.addEventListener('touchstart', precargar, { capture: true, passive: true });

  /* ---- 4. ¿Se entra o se vuelve, y desde qué punto? ----
     `pila` recuerda por dónde se fue entrando: volver a una pantalla de la pila (con «‹», con el botón de Android o con un enlace) encoge hacia el botón del que se salió. */
  var decidido = null;
  function rutaDe(u) { try { return new URL(u, location.href).pathname; } catch (e) { return null; } }
  function decidir() {
    if (decidido) return decidido;
    var act = window.navigation && window.navigation.activation;
    var salida = lee('salida');
    var de = (act && act.from && rutaDe(act.from.url)) || (salida && Date.now() - salida.t < 15000 ? salida.ruta : null);
    var toque = lee('toque');
    if (toque && Date.now() - toque.t > 6000) toque = null;
    var pila = lee('pila') || [];
    var centro = { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2) };
    var dir = 'fundido', punto = centro, i;
    for (i = pila.length - 1; i >= 0 && pila[i].de !== ruta; i--) { /* buscar */ }
    if (de && de !== ruta) {
      var atras = act && act.navigationType === 'traverse' && act.from && act.entry && act.entry.index < act.from.index;
      if (toque && toque.barraAbajo && !atras && RAICES.indexOf(ruta) < 0) { dir = 'entrar'; punto = toque; pila.push({ de: de, x: toque.x, y: toque.y }); }
      else if (i >= 0) { dir = 'volver'; punto = pila[i]; pila = pila.slice(0, i); }
      else if (atras || (toque && toque.volver) || RAICES.indexOf(ruta) >= 0 && de.indexOf('/app/') === 0) { dir = 'volver'; if (RAICES.indexOf(ruta) >= 0) pila = []; }
      else if (toque) { dir = 'entrar'; punto = toque; pila.push({ de: de, x: toque.x, y: toque.y }); }
      pon('pila', pila.slice(-12));
    }
    raiz.style.setProperty('--tr-x', punto.x + 'px');
    raiz.style.setProperty('--tr-y', punto.y + 'px');
    decidido = { dir: dir, x: punto.x, y: punto.y, de: de };
    return decidido;
  }

  window.addEventListener('pagereveal', function (e) {
    if (!e.viewTransition) return;
    var d = decidir();
    raiz.setAttribute('data-tr', d.de === ruta ? 'fundido' : d.dir);
    var quitar = function () { raiz.removeAttribute('data-tr'); };
    e.viewTransition.finished.then(quitar, quitar);
  });

  window.addEventListener('pagehide', function () {
    pon('salida', { ruta: ruta, t: Date.now() });
    var b = document.body;
    if (b && (b.classList.contains('cand') || b.classList.contains('cand-app'))) pon('cand', 1);
    else if (NAV_ADMIN[ruta] || ruta === '/app/inicio.html') pon('cand', 0);
    if (ruta === '/app/inicio.html') guardarInicio();
    navegando = 0;
    decidido = null;
  });
  window.addEventListener('pageshow', function () { navegando = 0; });

  /* ---- 5. El Inicio se repinta con lo último que mostró (en esta pestaña) para que al volver no haya huecos que se llenan y empujan ----
     El script del Inicio lo reescribe con lo que diga el servidor en cuanto llega. */
  var PIEZAS = ['saludo', 'campana-card', 'panel-lider', 'panel-coordinador', 'menu-app'];
  var CLASES = ['inicio-coordinador', 'inicio-con-cifras'];
  function guardarInicio() {
    var menu = document.getElementById('menu-app');
    if (!menu || !menu.children.length || menu.hasAttribute('data-tr-copia')) return;
    var copia = { clases: CLASES.filter(function (c) { return document.body.classList.contains(c); }), piezas: {} };
    PIEZAS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) copia.piezas[id] = { html: el.innerHTML, oculto: el.hidden, estilo: el.getAttribute('style'), alto: el.offsetHeight };
    });
    pon('inicio', copia);
  }
  function restaurarInicio() {
    var copia = lee('inicio');
    if (!copia) return;
    CLASES.forEach(function (c) { if (copia.clases.indexOf(c) >= 0) document.body.classList.add(c); });
    PIEZAS.forEach(function (id) {
      var el = document.getElementById(id), g = copia.piezas[id];
      if (!el || !g || el.children.length) return;
      el.innerHTML = g.html;
      el.hidden = g.oculto;
      if (g.estilo !== null) el.setAttribute('style', g.estilo);
      if (id === 'menu-app') el.setAttribute('data-tr-copia', '1');
      if (id.indexOf('panel-') === 0 && g.alto) { el.style.minHeight = g.alto + 'px'; setTimeout(function () { el.style.minHeight = ''; }, 4000); }
    });
  }

  /* ---- 6. Al final del <body> ---- */
  function listo() {
    /* ORDEN 204: fuera de /app/ la barra «☰ Menú» la arma common.js cuando llega la sesión. Mientras tanto va una igual en su sitio, para que esté quieta
       desde el primer cuadro y el contenido no salte; la hoja la esconde en cuanto aparece la de verdad (`.con-barra`). */
    var shell = !DE_LA_APP && document.getElementById('app-shell');
    if (shell && !shell.classList.contains('con-barra') && !raiz.classList.contains('modo-app')) {
      var hueco = document.createElement('div');
      hueco.className = 'menu-movil-barra tr-hueco';
      hueco.setAttribute('aria-hidden', 'true');
      hueco.innerHTML = '<span class="menu-movil-btn"><span class="menu-movil-ico">☰</span> <span>Menú</span></span>';
      shell.insertBefore(hueco, shell.firstChild);
    }
    if (pronto) {
      if (ruta === '/app/inicio.html') restaurarInicio();
      // Las barras fijas (abajo) y «Salir» van desde el primer cuadro; las funciones son las mismas de siempre y no repiten lo ya puesto.
      if (NAV_CANDIDATO[ruta] && window.montarNavCandidato) { window.montarNavCandidato(NAV_CANDIDATO[ruta]); window.cMontarSalir(); }
      if (NAV_ADMIN[ruta] && window.montarNavAdmin) window.montarNavAdmin(NAV_ADMIN[ruta]);
      if (raiz.classList.contains('cand-app')) document.body.classList.add('cand-app');
    }
    // Respaldo (navegadores sin View Transitions entre documentos): entra el contenido desde el punto tocado. No bloquea nada.
    if (window.CSSViewTransitionRule || !quiereMovimiento()) return;
    var d = decidir();
    if (d.dir === 'fundido') return;
    var nodos = document.querySelectorAll(DE_LA_APP ? 'body > main, body > .cand-ancho' : 'main');
    Array.prototype.forEach.call(nodos, function (n) {
      if (!n.animate) return;
      var r = n.getBoundingClientRect();
      n.style.transformOrigin = d.dir === 'entrar' ? (d.x - r.left) + 'px ' + (d.y - r.top) + 'px' : '50% ' + (window.innerHeight / 2 - r.top) + 'px';
      n.animate([{ transform: 'scale(' + (d.dir === 'entrar' ? 0.3 : 0.94) + ')', opacity: 0, borderRadius: '28px' }, { transform: 'none', opacity: 1, borderRadius: '0px' }],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
  }

  window.Transiciones = {
    listo: listo,
    /* app-comun.js la llama cuando la sesión quedó confirmada. */
    sesionOk: function () {
      var primera = !lee('sesion');
      pon('sesion', 1); raiz.classList.remove('tr-esperando');
      // Con sesión, el service worker guarda las pantallas que le falten (una vez por pestaña).
      if (primera && navigator.serviceWorker) navigator.serviceWorker.ready.then(function (r) { if (r.active) r.active.postMessage('completar-pantallas'); }).catch(function () {});
    },
    ultima: function () { return decidido; }      // para las pruebas
  };
})();
