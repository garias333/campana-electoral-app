/**
 * «Hay una versión nueva de la app» (orden 207).
 *
 * La pantalla trae escrita la versión con la que se entregó (<meta name="app-version">, la pone el servidor). Se compara con GET /api/version al abrir, al volver
 * del segundo plano y cada 30 minutos. Si difieren, sale una barra abajo con «Actualizar».
 *
 * «Actualizar» borra SOLO las cachés del service worker (pantallas, .js y .css) y recarga. NO toca IndexedDB (lo capturado sin señal), localStorage ni cookies.
 * Si hay un formulario con cambios desde que se abrió o se guardó (orden 212), no recarga: pide guardar primero. Sin cambios pendientes, recarga directo.
 */
(function () {
  if (window.VersionNueva) return;
  var meta = document.querySelector('meta[name="app-version"]');
  var cargada = meta ? meta.getAttribute('content') : '';
  /* ORDEN 212: «sin guardar» = el valor de HOY difiere de la foto tomada al abrir el campo o al guardar con éxito. Antes bastaba con que el campo siguiera lleno, y un formulario
     ya guardado (que la pantalla deja lleno) avisaba «Guarde primero» de más. La foto se toma la primera vez que se toca el campo (antes del cambio) y se vuelve a tomar
     cuando una petición de escritura (POST/PUT/PATCH/DELETE) termina bien, para los campos que no se tocaron mientras iba. */
  var campos = new Map();   // control -> { base, t }

  function valorDe(c) {
    if (c.type === 'checkbox' || c.type === 'radio') return c.checked ? '1' : '0';
    if (c.type === 'file') return c.files ? String(c.files.length) : '0';
    return String(c.value || '').trim();
  }
  function esCampo(el) { return el && el.form && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName); }
  function mirar(el, tocar) {
    if (!esCampo(el)) return;
    var f = campos.get(el);
    if (!f) { f = { base: tocar ? (el.type === 'checkbox' || el.type === 'radio' ? (el.defaultChecked ? '1' : '0') : String(el.defaultValue || '').trim()) : valorDe(el), t: 0 }; campos.set(el, f); }
    if (tocar) f.t = Date.now();
  }
  // Antes de que cambie: la foto de cómo estaba.
  ['focusin', 'pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function (e) { mirar(e.target, false); }, true); });
  document.addEventListener('input', function (e) { if (e.isTrusted) mirar(e.target, true); }, true);
  document.addEventListener('change', function (e) { if (e.isTrusted) mirar(e.target, true); }, true);
  document.addEventListener('reset', function (e) { campos.forEach(function (f, c) { if (c.form === e.target) campos.delete(c); }); }, true);

  /** Se guardó: lo que hay escrito ahora pasa a ser lo «guardado» (salvo lo que se tocó mientras la petición iba). */
  function marcarGuardado(desde) {
    campos.forEach(function (f, c) { if (f.t <= desde) { f.base = valorDe(c); } });
  }
  if (window.fetch && !window.__versionNuevaFetch) {
    window.__versionNuevaFetch = true;
    var original = window.fetch;
    window.fetch = function (entrada, opciones) {
      var metodo = String((opciones && opciones.method) || (entrada && entrada.method) || 'GET').toUpperCase();
      var inicio = Date.now();
      var p = original.apply(this, arguments);
      if (metodo !== 'GET' && metodo !== 'HEAD') {
        p.then(function (r) { if (r && r.ok) marcarGuardado(inicio); }, function () {});
      }
      return p;
    };
  }

  function sinGuardar() {
    return Array.from(campos).some(function (par) {
      var c = par[0];
      if (!c.isConnected || !c.getClientRects().length) return false;          // el formulario se cerró
      return valorDe(c) !== par[1].base;
    });
  }

  function consultar() {
    return fetch('/api/version', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return j ? j.version + '|' + j.sw : null; })
      .catch(function () { return null; });   // sin señal: no se dice nada
  }

  function revisar() {
    if (!cargada) return;
    consultar().then(function (hay) { if (hay && hay !== cargada) barra(); });
  }

  function barra() {
    if (document.getElementById('barra-version-nueva') || !document.body) return;
    var d = document.createElement('div');
    d.id = 'barra-version-nueva';
    d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147482000;visibility:visible;background:#084298;color:#fff;padding:12px 14px calc(12px + env(safe-area-inset-bottom));'
      + 'display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-family:system-ui,-apple-system,sans-serif;box-shadow:0 -4px 16px rgba(0,0,0,.25)';
    d.innerHTML = '<span style="flex:1 1 160px;font-size:.98rem;line-height:1.35">Hay una versión nueva de la app</span>'
      + '<button type="button" style="border:0;border-radius:10px;padding:11px 20px;font-size:1rem;font-weight:700;background:#FFC300;color:#084298;cursor:pointer">Actualizar</button>';
    var texto = d.querySelector('span');
    var boton = d.querySelector('button');
    boton.addEventListener('click', function () {
      if (sinGuardar()) { texto.textContent = 'Guarde primero: hay datos sin guardar en el formulario.'; return; }
      boton.disabled = true; boton.textContent = 'Actualizando…';
      actualizar().catch(function () { return false; }).then(function (ok) {
        if (ok) { location.reload(); return; }
        boton.disabled = false; boton.textContent = 'Actualizar';
        texto.textContent = 'No hay señal. Intente de nuevo cuando la tenga.';
      });
    });
    document.body.appendChild(d);
  }

  function conPlazo(promesa, ms) {
    return Promise.race([promesa, new Promise(function (ok) { setTimeout(ok, ms); })]);
  }

  /** Devuelve false si no hay señal: sin ella no se borra nada (la app se quedaría sin sus copias). */
  async function actualizar() {
    if (!(await consultar())) return false;
    var registro = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (window.caches) {
      var nombres = await caches.keys();
      await Promise.all(nombres.filter(function (n) { return n.indexOf('estrategia-') === 0; }).map(function (n) { return caches.delete(n); }));
    }
    if (registro) {
      await conPlazo(registro.update().catch(function () {}), 6000);
      var nuevo = registro.installing || registro.waiting;
      if (nuevo) {
        await conPlazo(new Promise(function (ok) {
          var mirar = function () { if (nuevo.state === 'activated' || nuevo.state === 'redundant') ok(); };
          nuevo.addEventListener('statechange', mirar); mirar();
        }), 10000);
      } else if (registro.active) {
        // Mismo service worker: se le pide volver a guardar lo que sirve sin señal.
        await conPlazo(new Promise(function (ok) {
          var canal = new MessageChannel();
          canal.port1.onmessage = function () { ok(); };
          registro.active.postMessage('rellenar-cache', [canal.port2]);
        }), 10000);
      }
    }
    return true;
  }

  /* Orden 209: si «Actualizar» se tocó mientras el service worker nuevo todavía se estaba instalando, se le borró la caché que estaba llenando y lo que sirve sin
     señal quedaba a medias. Cada pantalla mira que esté un archivo que siempre debe estar y, si falta, pide que se vuelva a guardar todo. */
  function reponerCopias() {
    if (!('serviceWorker' in navigator) || !window.caches) return;
    navigator.serviceWorker.ready.then(function (r) {
      return caches.match('/js/offline-utils.js').then(function (copia) { if (!copia && r.active) r.active.postMessage('rellenar-cache'); });
    }).catch(function () {});
  }
  if (document.readyState === 'complete') reponerCopias(); else window.addEventListener('load', reponerCopias);

  window.VersionNueva = { revisar: revisar, sinGuardar: sinGuardar };
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') revisar(); });
  setInterval(revisar, 30 * 60 * 1000);
  if (document.readyState === 'complete') revisar(); else window.addEventListener('load', revisar);
})();
