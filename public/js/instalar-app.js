/**
 * Instalar la aplicación en el celular (orden 207). Un solo archivo para el ingreso y las pantallas de /app/.
 *
 * TRES CASOS, en este orden:
 *   1. La página se abrió DENTRO de otra aplicación (WhatsApp, Facebook, Instagram, Telegram…): ahí no se puede instalar. Pantalla completa para salir a
 *      Chrome (Android) o a Safari (iPhone), con «Continuar aquí de todos modos» (vale mientras dure la pestaña).
 *   2. Navegador del celular, sin instalar: en Android el botón «Instalar la aplicación» (`beforeinstallprompt`); en iPhone la guía de 3 pasos, porque Apple
 *      no da botón. En el ingreso del iPhone la guía va ANTES de entrar: lo que se guarda en Safari no pasa al ícono.
 *   3. Ya instalada (`display-mode: standalone` o `navigator.standalone`): no se muestra nada.
 *
 * ORDEN 208: dentro de la app la invitación es un PANEL SOLO (pantalla completa) en la primera pantalla de cada rol (PRIMERAS_PANTALLAS; el invitado la pide
 * desde registro-votante). «Ahora no» y «Seguir aquí» lo cierran hasta el próximo ingreso; «Ya la instalé» y `appinstalled`, para siempre. Quien lo cerró
 * lo vuelve a abrir desde «Mi cuenta y ayuda» (`[data-instalar-app]`). El aviso dentro de la página (`#zona-instalar-app`) queda SOLO en el ingreso.
 * En el computador no se muestra nada (`js/es-celular.js`).
 * ORDEN 209: «sin clave cada día» solo se le dice a quien de verdad recibe la sesión de 30 días; y en iPhone, quien tocó «Ingresar sin instalar» no ve además el
 * panel en ese mismo ingreso.
 * La detección de «otra aplicación» es por el user agent; lo que no se anuncia ahí (p. ej. un visor de Safari dentro de otra app) no se puede reconocer.
 */
(function () {
  if (window.InstalarApp) return;

  var CLAVE_CONTINUAR = 'instalar_continuar_aqui';   // sessionStorage: «Continuar aquí de todos modos»
  var CLAVE_SIN_INSTALAR = 'instalar_sin_instalar';  // sessionStorage: «Ingresar sin instalar» (iPhone)
  var CLAVE_YA = 'instalar_ya';                      // localStorage: 'persona' (tocó «Ya la instalé») o 'navegador' (avisó `appinstalled`)

  var CLAVE_AHORA_NO = 'instalar_ahora_no';          // sessionStorage: «Ahora no» / «Seguir aquí» (el ingreso la borra)
  // Los mismos de ROLES_CON_30_DIAS (middleware/sesionInstalada.js). El administrador y el asistente entran cada día.
  var ROLES_30_DIAS = ['lider', 'sublider', 'usuario', 'invitado', 'testigo', 'aspirante_concejo', 'coordinador', 'candidato'];
  var sesionLarga = false;   // hasta saber el rol se dice el texto que le sirve a todos
  var PRIMERAS_PANTALLAS = ['/app/inicio.html', '/app/dia-d.html', '/app/candidato.html', '/app/admin-panel.html'];

  var estadoPanel = null;   // null (cerrado) | 'mirando' | 'instalar' | 'instalada' | 'instalando' | 'listo'
  var avisoGuardado = null;
  var verAyuda = false;
  var yaPregunto = false;

  function agente() { return navigator.userAgent || ''; }
  function esIOS(ua) {
    ua = ua || agente();
    return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  }
  function esAndroid(ua) { return /Android/i.test(ua || agente()); }

  /** ¿Dentro de qué aplicación se abrió la página? Devuelve el nombre, o null si es un navegador normal. */
  function navegadorInterno(ua) {
    ua = ua || agente();
    if (/FBAN|FBAV|FB_IAB/.test(ua)) return 'Facebook';
    if (/Instagram/.test(ua)) return 'Instagram';
    if (/WhatsApp/i.test(ua)) return 'WhatsApp';
    if (/Telegram/i.test(ua)) return 'Telegram';
    if (/\bLine\//.test(ua)) return 'Line';
    if (/Android/i.test(ua) && /; wv\)/.test(ua)) return 'otra aplicación';
    return null;
  }

  function yaInstalada() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }
  function enCelular() { return typeof window.esCelular === 'function' && window.esCelular(); }
  function esIngreso() { return /\/login\.html$/.test(location.pathname) || location.pathname === '/'; }

  function leer(almacen, clave) { try { return window[almacen].getItem(clave); } catch (e) { return null; } }
  function escribir(almacen, clave, v) { try { window[almacen].setItem(clave, v); } catch (e) { /* sin almacenamiento: vale solo esta vez */ } }
  function borrar(almacen, clave) { try { window[almacen].removeItem(clave); } catch (e) { /* sin almacenamiento */ } }

  /* ------------------------------------------------------------------ estilos ------------------------------------------------------------------ */
  function estilos() {
    if (document.getElementById('ia-estilos')) return;
    var s = document.createElement('style');
    s.id = 'ia-estilos';
    s.textContent = [
      '.ia-pantalla{position:fixed;inset:0;z-index:2147483000;visibility:visible;overflow-y:auto;background:#fff;color:#10233F;font-family:system-ui,-apple-system,sans-serif;text-align:center}',
      '.ia-pantalla *{box-sizing:border-box}',
      '.ia-caja{max-width:420px;margin:0 auto;padding:22px 20px 150px}',
      '.ia-pantalla h2{margin:0 0 8px;font-size:1.35rem;line-height:1.25;color:#084298}',
      '.ia-pantalla p{margin:0 0 12px;font-size:1rem;line-height:1.45}',
      '.ia-boton{display:block;width:100%;border:0;border-radius:14px;padding:16px 14px;font-size:1.12rem;font-weight:700;text-align:center;text-decoration:none;cursor:pointer;background:#FFC300;color:#084298}',
      '.ia-boton.ia-azul{background:#0B5ED7;color:#fff}',
      '.ia-enlace{display:inline-block;background:none;border:0;padding:10px 8px;margin-top:6px;font-size:.95rem;color:#0B5ED7;text-decoration:underline;cursor:pointer}',
      '.ia-url{width:100%;margin-top:10px;padding:10px;border:2px solid #0B5ED7;border-radius:10px;font-size:.9rem;color:#10233F;background:#fff}',
      '.ia-paso{text-align:left;border:2px solid #0B5ED7;border-radius:14px;padding:12px;margin:0 0 12px}',
      '.ia-paso h3{margin:0 0 8px;font-size:1.05rem;color:#084298;display:flex;gap:8px;align-items:center}',
      '.ia-num{flex:0 0 28px;height:28px;border-radius:50%;background:#FFC300;color:#084298;display:flex;align-items:center;justify-content:center;font-weight:800}',
      '.ia-paso svg{display:block;width:100%;height:auto;margin:6px 0 2px}',
      '.ia-paso small{display:block;font-size:.88rem;line-height:1.4;color:#10233F}',
      '.ia-flecha{position:fixed;z-index:2147483001;visibility:visible;width:44px;height:60px;pointer-events:none;animation:ia-rebote 1s ease-in-out infinite}',
      '.ia-flecha.ia-abajo-derecha{right:10px;bottom:6px}',
      '.ia-flecha.ia-abajo-centro{left:calc(50% - 22px);bottom:6px}',
      '.ia-flecha.ia-arriba-derecha{right:10px;top:6px;transform:rotate(180deg);animation-name:ia-rebote-arriba}',
      '@keyframes ia-rebote{0%,100%{transform:translateY(0)}50%{transform:translateY(-12px)}}',
      '@keyframes ia-rebote-arriba{0%,100%{transform:rotate(180deg) translateY(0)}50%{transform:rotate(180deg) translateY(-12px)}}',
      '@media (prefers-reduced-motion: reduce){.ia-flecha{animation:none}}',
      '.ia-tarjeta{visibility:visible;border:2px solid #0B5ED7;border-radius:16px;padding:14px;background:#fff;color:#10233F;text-align:center;font-family:system-ui,-apple-system,sans-serif}',
      '.ia-tarjeta p{margin:0 0 10px;font-size:.98rem;line-height:1.4;color:#10233F}',
      '.ia-tarjeta .ia-ayuda{margin-top:8px;padding:10px;border-radius:10px;background:#FFF4CC;font-size:.92rem;text-align:left}',
      '#ia-panel .ia-caja{padding-top:calc(28px + env(safe-area-inset-top))}',
      '.ia-logo{display:block;width:88px;height:88px;border-radius:20px;margin:0 auto 16px}',
      '.ia-pie{display:flex;justify-content:center;gap:18px;margin-top:18px}',
      '.ia-pie .ia-enlace{font-size:.92rem}',
      '.ia-dibujo{display:block;width:100%;height:auto;margin:10px 0}'
    ].join('');
    document.head.appendChild(s);
  }

  /* ------------------------------------------------------------------ dibujos (SVG, sin imágenes de fuera) ---------------------------------------- */
  var FLECHA = '<svg viewBox="0 0 44 60" aria-hidden="true"><path d="M16 2h12v32h12L22 58 4 34h12z" fill="#FFC300" stroke="#084298" stroke-width="3" stroke-linejoin="round"/></svg>';
  function iconoCompartir(x, y, color) {
    return '<g transform="translate(' + x + ',' + y + ')" fill="none" stroke="' + color + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'
      + '<path d="M6 10H3v16h18V10h-3"/><path d="M12 18V2"/><path d="M7 6l5-5 5 5"/></g>';
  }
  var DIBUJO_COMPARTIR_26 = '<svg viewBox="0 0 300 74" role="img" aria-label="Botón de tres puntos abajo a la derecha">'
    + '<rect x="4" y="4" width="292" height="66" rx="14" fill="#EEF3FC"/>'
    + '<rect x="16" y="22" width="206" height="32" rx="16" fill="#fff" stroke="#9BB8E8"/><text x="119" y="43" font-size="13" text-anchor="middle" fill="#10233F">la dirección de la página</text>'
    + '<circle cx="258" cy="38" r="22" fill="#FFC300" stroke="#084298" stroke-width="3"/><g fill="#084298"><circle cx="248" cy="38" r="3.5"/><circle cx="258" cy="38" r="3.5"/><circle cx="268" cy="38" r="3.5"/></g></svg>';
  var DIBUJO_COMPARTIR_ANTES = '<svg viewBox="0 0 300 74" role="img" aria-label="Botón Compartir abajo en el centro">'
    + '<rect x="4" y="4" width="292" height="66" rx="14" fill="#EEF3FC"/>'
    + '<g fill="none" stroke="#0B5ED7" stroke-width="3" stroke-linecap="round"><path d="M38 28l-10 10 10 10"/><path d="M86 28l10 10-10 10"/><rect x="204" y="29" width="20" height="18" rx="3"/><rect x="258" y="30" width="18" height="18" rx="3"/></g>'
    + '<circle cx="150" cy="37" r="25" fill="#FFC300" stroke="#084298" stroke-width="3"/>' + iconoCompartir(138, 23, '#084298') + '</svg>';
  var DIBUJO_AGREGAR = '<svg viewBox="0 0 300 112" role="img" aria-label="Opción Agregar a inicio">'
    + '<rect x="4" y="4" width="292" height="104" rx="14" fill="#EEF3FC"/>'
    + '<rect x="16" y="16" width="268" height="30" rx="8" fill="#fff"/><text x="30" y="36" font-size="13" fill="#7C8698">Copiar</text>'
    + '<rect x="16" y="56" width="268" height="40" rx="8" fill="#FFC300" stroke="#084298" stroke-width="3"/><text x="30" y="81" font-size="15" font-weight="700" fill="#084298">Agregar a inicio</text>'
    + '<g transform="translate(246,64)" fill="none" stroke="#084298" stroke-width="2.6" stroke-linecap="round"><rect width="24" height="24" rx="5"/><path d="M12 6v12M6 12h12"/></g></svg>';
  var DIBUJO_ICONO = '<svg viewBox="0 0 300 112" role="img" aria-label="Botón Agregar y el ícono de la app">'
    + '<rect x="4" y="4" width="292" height="104" rx="14" fill="#EEF3FC"/>'
    + '<rect x="20" y="40" width="104" height="34" rx="17" fill="#FFC300" stroke="#084298" stroke-width="3"/><text x="72" y="62" font-size="15" font-weight="700" text-anchor="middle" fill="#084298">Agregar</text>'
    + '<path d="M140 57h34m-10-9l11 9-11 9" fill="none" stroke="#0B5ED7" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<rect x="204" y="20" width="58" height="58" rx="14" fill="#084298"/><path d="M219 50l10 10 19-22" fill="none" stroke="#FFC300" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<text x="233" y="96" font-size="13" text-anchor="middle" fill="#10233F">Estrategia</text></svg>';
  var DIBUJO_MENU_ANDROID = '<svg class="ia-dibujo" viewBox="0 0 300 150" role="img" aria-label="Menú de tres puntos arriba a la derecha y la opción Instalar app">'
    + '<rect x="4" y="4" width="292" height="142" rx="14" fill="#EEF3FC"/>'
    + '<rect x="16" y="18" width="224" height="30" rx="15" fill="#fff" stroke="#9BB8E8"/><text x="128" y="38" font-size="13" text-anchor="middle" fill="#10233F">la dirección de la página</text>'
    + '<circle cx="268" cy="33" r="20" fill="#FFC300" stroke="#084298" stroke-width="3"/><g fill="#084298"><circle cx="268" cy="23" r="3.2"/><circle cx="268" cy="33" r="3.2"/><circle cx="268" cy="43" r="3.2"/></g>'
    + '<rect x="108" y="62" width="176" height="74" rx="10" fill="#fff" stroke="#9BB8E8"/><text x="122" y="82" font-size="13" fill="#7C8698">Pestaña nueva</text>'
    + '<rect x="114" y="92" width="164" height="36" rx="8" fill="#FFC300" stroke="#084298" stroke-width="3"/><text x="126" y="115" font-size="15" font-weight="700" fill="#084298">Instalar app</text></svg>';
  var DIBUJO_SALIR_IOS = '<svg viewBox="0 0 240 230" role="img" aria-label="El menú de tres puntos arriba o la brújula de Safari abajo" style="display:block;width:100%;max-width:270px;margin:0 auto 12px;height:auto">'
    + '<rect x="30" y="4" width="180" height="222" rx="24" fill="#EEF3FC" stroke="#084298" stroke-width="3"/>'
    + '<rect x="44" y="52" width="152" height="12" rx="6" fill="#C9D8F2"/><rect x="44" y="76" width="120" height="12" rx="6" fill="#C9D8F2"/><rect x="44" y="100" width="140" height="12" rx="6" fill="#C9D8F2"/>'
    + '<circle cx="180" cy="26" r="17" fill="#FFC300" stroke="#084298" stroke-width="3"/><g fill="#084298"><circle cx="172" cy="26" r="2.8"/><circle cx="180" cy="26" r="2.8"/><circle cx="188" cy="26" r="2.8"/></g>'
    + '<circle cx="180" cy="199" r="18" fill="#FFC300" stroke="#084298" stroke-width="3"/><circle cx="180" cy="199" r="10" fill="none" stroke="#084298" stroke-width="2"/><path d="M185 194l-3 8-7 3 3-8z" fill="#084298"/>'
    + '<path d="M96 40l52-12m-12-7l13 7-9 11" fill="none" stroke="#0B5ED7" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<path d="M104 160l46 32m-14 1l15-1-5-14" fill="none" stroke="#0B5ED7" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<text x="112" y="148" font-size="14" font-weight="700" text-anchor="middle" fill="#084298">toque aquí</text></svg>';

  function crearPantalla(id, html) {
    estilos();
    quitarPantalla(id);
    var d = document.createElement('div');
    d.id = id; d.className = 'ia-pantalla'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    d.innerHTML = '<div class="ia-caja">' + html + '</div>';
    document.body.appendChild(d);
    return d;
  }
  function quitarPantalla(id) {
    var d = document.getElementById(id); if (d) d.remove();
    var f = document.getElementById(id + '-flecha'); if (f) f.remove();
  }

  /* ------------------------------------------------------------------ 1) dentro de otra aplicación ------------------------------------------------ */
  function enlaceChrome() {
    return 'intent://' + location.host + location.pathname + location.search + '#Intent;scheme=https;package=com.android.chrome;end';
  }

  function copiarEnlace(caja) {
    var url = location.href;
    var aviso = caja.querySelector('.ia-copiado');
    var aMano = function () {
      var c = caja.querySelector('.ia-url');
      c.hidden = false; c.value = url; c.focus(); c.select();
      aviso.textContent = 'Mantenga presionado el enlace y elija «Copiar».';
    };
    if (!navigator.clipboard || !navigator.clipboard.writeText) { aMano(); return; }
    navigator.clipboard.writeText(url).then(function () { aviso.textContent = 'Enlace copiado. Péguelo en el navegador.'; }, aMano);
  }

  function pantallaOtraApp() {
    var ios = esIOS();
    var comun = '<p class="ia-copiado" role="status"></p><input class="ia-url" readonly hidden aria-label="Enlace de la aplicación">';
    var seguir = '<div><button type="button" class="ia-enlace ia-seguir">Continuar aquí de todos modos</button></div>';
    var d = crearPantalla('ia-otra-app', ios
      ? '<h2>Ábrala en Safari para instalar la app</h2>' + DIBUJO_SALIR_IOS
        + '<p>Toque el menú <strong>···</strong> o la <strong>brújula de Safari</strong> y elija <strong>«Abrir en Safari»</strong> (o «Abrir en el navegador»).</p>'
        + '<button type="button" class="ia-boton ia-azul ia-copiar">Copiar enlace</button>' + comun + seguir
      : '<h2>Para instalar la app, ábrala en Chrome</h2><p>Aquí, dentro de otra aplicación, no se puede instalar.</p>'
        + '<a class="ia-boton ia-chrome">Abrir en Chrome</a>'
        + '<div><button type="button" class="ia-enlace ia-copiar">Copiar enlace</button></div>' + comun + seguir);
    var chrome = d.querySelector('.ia-chrome'); if (chrome) chrome.setAttribute('href', enlaceChrome());
    d.querySelector('.ia-copiar').addEventListener('click', function () { copiarEnlace(d); });
    d.querySelector('.ia-seguir').addEventListener('click', function () {
      escribir('sessionStorage', CLAVE_CONTINUAR, '1'); quitarPantalla('ia-otra-app');
    });
  }

  /* ------------------------------------------------------------------ 2) iPhone: la guía --------------------------------------------------------- */
  function zonaDeLaFlecha() {
    var ua = agente();
    if (/CriOS|EdgiOS|FxiOS/.test(ua)) return 'ia-arriba-derecha';
    var v = /Version\/(\d+)/.exec(ua);
    return v && Number(v[1]) >= 26 ? 'ia-abajo-derecha' : 'ia-abajo-centro';
  }

  function pasosIphone() {
    var chromeIOS = /CriOS|EdgiOS|FxiOS/.test(agente());
    return '<div class="ia-paso"><h3><span class="ia-num">1</span>Toque Compartir</h3>'
      + (chromeIOS ? '<small>En Chrome: el cuadro con la flecha, <strong>arriba a la derecha</strong>.</small>' : '')
      + '<small><strong>iPhone nuevo (iOS 26):</strong> toque <strong>···</strong> abajo a la derecha y luego <strong>Compartir</strong>.</small>' + DIBUJO_COMPARTIR_26
      + '<small><strong>iPhone anterior:</strong> toque el cuadro con la flecha, abajo en el centro.</small>' + DIBUJO_COMPARTIR_ANTES + '</div>'
      + '<div class="ia-paso"><h3><span class="ia-num">2</span>«Agregar a inicio»</h3>' + DIBUJO_AGREGAR + '<small>Si no la ve, deslice la lista hacia arriba.</small></div>'
      + '<div class="ia-paso"><h3><span class="ia-num">3</span>Toque «Agregar»</h3>' + DIBUJO_ICONO + '<small>Después, abra la app desde el ícono nuevo y ahí ingrese.</small></div>';
  }

  function ponerFlecha(id) {
    var f = document.createElement('div');
    f.id = id + '-flecha'; f.className = 'ia-flecha ' + zonaDeLaFlecha(); f.innerHTML = FLECHA;
    document.body.appendChild(f);
  }

  function abrirGuia(opciones) {
    var antesDeIngresar = !!(opciones && opciones.antesDeIngresar);
    if (!esIOS()) return;
    var d = crearPantalla('ia-guia',
      '<h2>Instale la app en su iPhone</h2>'
      + '<p>' + (antesDeIngresar ? 'Hágalo <strong>antes de ingresar</strong>: lo que guarde en el navegador no pasa al ícono.' : 'Son tres pasos y queda un ícono en su pantalla.') + '</p>'
      + pasosIphone()
      + '<button type="button" class="ia-enlace ia-cerrar">' + (antesDeIngresar ? 'Ingresar sin instalar' : 'Cerrar') + '</button>');
    ponerFlecha('ia-guia');
    d.querySelector('.ia-cerrar').addEventListener('click', function () {
      if (antesDeIngresar) {
        escribir('sessionStorage', CLAVE_SIN_INSTALAR, '1');
        escribir('sessionStorage', CLAVE_AHORA_NO, '1');   // orden 209: ya la vio; el panel no sale en este ingreso (el próximo ingreso borra la marca)
      }
      quitarPantalla('ia-guia');
    });
  }

  /* ------------------------------------------------------------------ el panel solo (orden 208) --------------------------------------------------- */
  /** ¿Tiene sentido ofrecer la instalación en este aparato? (La tarjeta de «Mi cuenta y ayuda» sale con esto.) */
  function puedeOfrecer() {
    return !yaInstalada() && (esIOS() || esAndroid()) && !navegadorInterno() && enCelular() && !leer('localStorage', CLAVE_YA);
  }

  /** Android: ¿esta app ya está instalada, aunque se esté mirando desde el navegador? (`related_applications` del manifest). */
  function instaladaEnElAparato() {
    if (!navigator.getInstalledRelatedApps) return Promise.resolve(false);
    return new Promise(function (ok) {
      setTimeout(function () { ok(false); }, 1500);
      navigator.getInstalledRelatedApps().then(function (l) { ok(!!(l && l.length)); }, function () { ok(false); });
    });
  }

  /** ¿La cuenta que está mirando recibe la sesión de 30 días? Sin respuesta (o sin señal) se asume que no: no se promete de más. */
  function conSesionDe30Dias() {
    return new Promise(function (ok) {
      setTimeout(function () { ok(false); }, 1500);
      fetch('/api/auth/me').then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { ok(!!(j && j.usuario && ROLES_30_DIAS.indexOf(j.usuario.rol) >= 0)); }, function () { ok(false); });
    });
  }

  function quitarTarjetas() {
    var t = document.querySelectorAll('[data-instalar-app]');
    for (var i = 0; i < t.length; i++) t[i].remove();
  }

  function cerrarPanel() { estadoPanel = null; quitarPantalla('ia-panel'); }

  function abrirPanel() {
    if (document.getElementById('ia-panel')) return;
    estadoPanel = 'mirando';
    pintarPanel();
    Promise.all([instaladaEnElAparato(), conSesionDe30Dias()]).then(function (r) {
      if (estadoPanel !== 'mirando') return;
      var si = r[0];
      sesionLarga = r[1];
      estadoPanel = si ? 'instalada' : 'instalar';
      pintarPanel();
      if (!si && !esIOS()) setTimeout(function () { yaPregunto = true; pintarPanel(); }, 2500);
    });
  }

  function pintarPanel() {
    if (!estadoPanel) return;
    var ios = esIOS();
    var mensaje = { instalada: 'Ya tiene la app instalada: ábrala desde el ícono', instalando: 'Instalando la aplicación…', listo: 'Listo. Abra la app desde el ícono en su pantalla de inicio' }[estadoPanel];
    var html = '<img class="ia-logo" src="/app/icons/icon-192.png" alt="">';
    if (mensaje) {
      html += '<h2>' + mensaje + '</h2><button type="button" class="ia-boton ia-azul ia-seguir-aqui">Seguir aquí</button>';
    } else {
      html += '<h2>Instale la aplicación en este celular</h2>';
      if (estadoPanel !== 'mirando') html += '<p>' + (sesionLarga ? 'Entra más rápido, sin clave cada día, y recibe avisos.' : 'Entra más rápido y recibe avisos.') + '</p>';
      if (estadoPanel === 'instalar') {
        if (ios) html += pasosIphone();
        else if (avisoGuardado) html += '<button type="button" class="ia-boton ia-instalar">Instalar la aplicación</button>';
        else if (yaPregunto) html += '<p>Abra el menú <strong>⋮</strong> de Chrome (arriba a la derecha) y toque <strong>«Instalar app»</strong> o «Agregar a la pantalla principal».</p>' + DIBUJO_MENU_ANDROID;
        else html += '<p>Un momento…</p>';
      }
      html += '<div class="ia-pie"><button type="button" class="ia-enlace ia-ya-instale">Ya la instalé</button><button type="button" class="ia-enlace ia-ahora-no">Ahora no</button></div>';
    }
    var d = crearPantalla('ia-panel', html);
    if (ios && estadoPanel === 'instalar') ponerFlecha('ia-panel');

    var al = function (clase, hacer) { var b = d.querySelector(clase); if (b) b.addEventListener('click', hacer); };
    var porAhora = function () { escribir('sessionStorage', CLAVE_AHORA_NO, '1'); cerrarPanel(); };
    al('.ia-ahora-no', porAhora);
    al('.ia-seguir-aqui', porAhora);
    al('.ia-ya-instale', function () { escribir('localStorage', CLAVE_YA, 'persona'); quitarTarjetas(); cerrarPanel(); });
    al('.ia-instalar', function () {
      var aviso = avisoGuardado;
      if (!aviso) return;
      aviso.prompt();
      Promise.resolve(aviso.userChoice).then(function (r) {
        avisoGuardado = null;   // el aviso sirve una sola vez
        yaPregunto = true;
        if (estadoPanel !== 'instalar') return;
        if (r && r.outcome === 'accepted') estadoPanel = 'instalando';
        pintarPanel();
      });
    });
  }

  // «Mi cuenta y ayuda»: delegado, porque el menú se pinta (y se repinta desde su copia) después.
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-instalar-app]') : null;
    if (!t) return;
    e.preventDefault();
    abrirPanel();
  });

  /* ------------------------------------------------------------------ el aviso dentro de la página (solo el ingreso) ------------------------------ */
  function zona() { return document.getElementById('zona-instalar-app'); }
  function ocultarZona() { var z = zona(); if (z) { z.innerHTML = ''; z.style.display = 'none'; } }

  function pintar() {
    var z = zona();
    if (!z) return;
    if (yaInstalada() || !enCelular() || leer('localStorage', CLAVE_YA)) { ocultarZona(); return; }
    var ios = esIOS();
    // En Android, sin aviso del navegador todavía, se espera un momento antes de decir nada.
    if (!ios && !avisoGuardado && !yaPregunto) return;
    estilos();
    var cuerpo = ios
      ? '<p>Instale la app en su iPhone y ábrala desde el ícono.</p><button type="button" class="ia-boton ia-ver-guia">Instalar la aplicación</button>'
      : (avisoGuardado
        ? '<button type="button" class="ia-boton" id="btn-instalar-app">Instalar la aplicación</button>'
        : '<p>Instale la app para abrirla desde un ícono.</p><button type="button" class="ia-enlace ia-no-sale">No me aparece el botón</button>'
          + (verAyuda ? '<div class="ia-ayuda">Abra el menú <strong>⋮</strong> de Chrome (arriba a la derecha) y elija <strong>Instalar aplicación</strong> o <strong>Agregar a la pantalla principal</strong>. Si ya la instaló, ábrala desde el ícono.</div>' : ''));
    z.innerHTML = '<div class="ia-tarjeta">' + cuerpo + '<div><button type="button" class="ia-enlace ia-ya">Ya la instalé</button></div></div>';
    z.style.display = 'block';
    var guia = z.querySelector('.ia-ver-guia'); if (guia) guia.addEventListener('click', function () { abrirGuia(); });
    var no = z.querySelector('.ia-no-sale'); if (no) no.addEventListener('click', function () { verAyuda = true; pintar(); });
    z.querySelector('.ia-ya').addEventListener('click', function () { escribir('localStorage', CLAVE_YA, 'persona'); ocultarZona(); });
    var boton = z.querySelector('#btn-instalar-app');
    if (boton) boton.addEventListener('click', function () {
      var aviso = avisoGuardado;
      if (!aviso) return;
      aviso.prompt();
      Promise.resolve(aviso.userChoice).then(function (r) {
        avisoGuardado = null;   // el aviso sirve una sola vez
        yaPregunto = true;
        if (r && r.outcome === 'accepted') ocultarZona(); else pintar();
      });
    });
  }

  window.addEventListener('beforeinstallprompt', function (evento) {
    evento.preventDefault();
    avisoGuardado = evento;
    // Si el navegador vuelve a ofrecerla después de haberla instalado, es que la desinstalaron.
    if (leer('localStorage', CLAVE_YA) === 'navegador') borrar('localStorage', CLAVE_YA);
    pintar();
    if (estadoPanel === 'instalar') pintarPanel();
  });
  window.addEventListener('appinstalled', function () {
    avisoGuardado = null;
    escribir('localStorage', CLAVE_YA, 'navegador');
    ocultarZona();
    quitarTarjetas();
    if (estadoPanel) { estadoPanel = 'listo'; pintarPanel(); }
  });

  function arrancar() {
    if (esIngreso()) borrar('sessionStorage', CLAVE_AHORA_NO);   // cada ingreso vuelve a ofrecerla mientras no esté instalada
    if (yaInstalada() || !(esIOS() || esAndroid())) return;
    if (navegadorInterno()) {
      if (!leer('sessionStorage', CLAVE_CONTINUAR)) pantallaOtraApp();
      return;   // dentro de otra aplicación no hay nada que instalar
    }
    if (!enCelular()) return;
    if (esIOS() && esIngreso() && !leer('sessionStorage', CLAVE_SIN_INSTALAR) && !leer('localStorage', CLAVE_YA)) abrirGuia({ antesDeIngresar: true });
    if (PRIMERAS_PANTALLAS.indexOf(location.pathname) >= 0) ofrecerPanel();
    if (!zona()) return;
    pintar();
    setTimeout(function () { yaPregunto = true; pintar(); }, 2500);
  }

  /** El panel, si toca: celular sin instalar, fuera de otra aplicación, sin «Ya la instalé» y sin «Ahora no» en este ingreso. */
  function ofrecerPanel() {
    if (puedeOfrecer() && !leer('sessionStorage', CLAVE_AHORA_NO)) abrirPanel();
  }

  window.InstalarApp = {
    navegadorInterno: navegadorInterno, yaInstalada: yaInstalada, esIOS: esIOS, esAndroid: esAndroid,
    abrirGuia: abrirGuia, enlaceChrome: enlaceChrome,
    puedeOfrecer: puedeOfrecer, ofrecerPanel: ofrecerPanel, abrirPanel: abrirPanel
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar); else arrancar();
})();
