/**
 * «AUTORIZACIÓN DE LA PERSONA» — UN SOLO BLOQUE para el celular (orden 198): lo usan «Nuevo registro» (app/registro-votante.html)
 * y «Agregar a la estructura» en modo app (territorial.html). Estilos: app/autorizacion-persona.css.
 *
 * Tres botones iguales (Firmar aquí ahora · Enviar autorización por WhatsApp · Leer la política) en acordeón. Este archivo SOLO
 * pinta y despliega: no guarda nada. Cada pantalla lee de aquí lo que la persona marcó y lo guarda como siempre.
 *
 *   const aut = montarAutorizacionPersona({
 *     contenedor,                       // se le reemplaza el contenido
 *     whatsapp(caja)                    // la pantalla pinta dentro de `caja` lo del envío por WhatsApp
 *   });
 *   aut.abrir('firmar'|'whatsapp'|'politica'), aut.cerrar(), aut.panel()
 *   aut.modo()        'whatsapp' si esa fue la forma elegida; si no, 'aqui' (leer la política no cambia la forma)
 *   aut.autoriza(), aut.canales() → { email, sms, whatsapp }, aut.hayModuloFirma(), aut.hayFirma(), aut.firmaPNG()
 *   aut.version()     la huella del texto de la política que se muestra ('' si no se pudo cargar)
 *   aut.reiniciar()   todo en blanco y cerrado (también lo hace solo con form.reset())
 *
 * Necesita `api()` y /js/firma.js. Si firma.js no cargó, el bloque funciona sin firma (como antes).
 */
(function (global) {
  'use strict';

  const ICONO_LAPIZ = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19 4 20zM13.5 7l3.5 3.5"/></svg>';
  const ICONO_WA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="#fff" stroke-width="1.9" stroke-linejoin="round" d="M12 2.8a9.1 9.1 0 0 0-7.8 13.8L3 21.2l4.7-1.2A9.1 9.1 0 1 0 12 2.8z"/>'
    + '<path fill="#fff" d="M8.7 7.4c.2-.4.4-.4.7-.4h.5c.2 0 .4.1.5.4l.8 1.9c.1.2 0 .4-.1.6l-.6.7c-.1.2-.1.3 0 .5.7 1.2 1.7 2.2 3 2.8.2.1.4.1.5-.1l.7-.9c.2-.2.4-.2.6-.1l1.8.9c.2.1.4.2.4.4 0 .5-.2 1.2-.6 1.5-.5.5-1.2.8-2 .7-1-.1-2.3-.5-4-2-1.4-1.3-2.4-2.9-2.7-3.9-.2-1 .1-2.3.5-3z"/></svg>';
  const ICONO_DOC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7"/></svg>';
  const SIN_POLITICA = 'No se pudo cargar la política. Conéctese una vez a internet para descargarla y poder mostrársela a la persona.';

  function leer(clave) { try { return global.localStorage.getItem(clave) || ''; } catch (e) { return ''; } }

  function montar(op) {
    const cont = op.contenedor;
    if (!cont) return null;

    const medio = (id, texto) => '<label class="ap-medio"><input type="checkbox" id="' + id + '"><span>' + texto + '</span></label>';
    const boton = (id, panel, clase, icono, texto) => '<button type="button" class="ap-btn ' + clase + '" id="' + id + '" data-ap="' + panel
      + '" aria-expanded="false">' + icono + '<span>' + texto + '</span></button>';

    cont.innerHTML = '<div class="ap" id="ap-raiz">'
      + '<h3 class="ap-titulo">Autorización de la persona</h3>'
      + '<div class="ap-botones" role="group" aria-label="Cómo autoriza la persona">'
      + boton('aut-modo-aqui', 'firmar', 'ap-firmar', ICONO_LAPIZ, 'Firmar aquí ahora')
      + boton('aut-modo-wa', 'whatsapp', 'ap-wa', ICONO_WA, 'Enviar autorización por WhatsApp')
      + boton('btn-ver-politica', 'politica', 'ap-politica', ICONO_DOC, 'Leer la política de tratamiento de datos')
      + '</div>'
      + '<p class="ap-guia">Toque una opción para continuar</p>'

      + '<div class="ap-panel" id="aut-bloque-aqui" data-ap-panel="firmar" hidden>'
      + '<label class="ap-casilla"><input type="checkbox" id="f-consentimiento"><span>Le leí o le mostré la política y <strong>autoriza el tratamiento de sus datos</strong>.</span></label>'
      + '<p class="ap-sub">¿Por cuáles medios autoriza que le escribamos?</p>'
      + '<div class="ap-medios">' + medio('f-consentimiento-email', 'Correo') + medio('f-consentimiento-sms', 'SMS') + medio('f-consentimiento-whatsapp', 'WhatsApp') + '</div>'
      + '<p class="ap-nota">Puede autorizar unos y otros no. Si no marca ninguno queda registrada igual, pero no le llegarán mensajes de la campaña.</p>'
      + '<div id="caja-firma">'
      + '<p class="ap-sub">Firma de la persona</p>'
      + '<canvas id="lienzo-firma" class="ap-lienzo"></canvas>'
      + '<p class="ap-nota" id="firma-estado">Pásele el teléfono para que firme con el dedo.</p>'
      + '<div class="ap-dos"><button type="button" class="ap-chico" id="btn-borrar-firma">Borrar firma</button>'
      + '<button type="button" class="ap-chico" id="ap-ver-politica">Ver política</button></div>'
      + '</div></div>'

      + '<div class="ap-panel" id="aut-bloque-wa" data-ap-panel="whatsapp" hidden></div>'

      + '<div class="ap-panel" data-ap-panel="politica" hidden>'
      + '<div id="texto-politica" class="ap-texto-politica" tabindex="0"></div>'
      + '<button type="button" class="ap-volver" id="ap-ya-lei">Ya la leí · Volver</button>'
      + '</div></div>';

    const raiz = cont.firstElementChild;
    const q = (s) => raiz.querySelector(s);
    const botones = Array.from(raiz.querySelectorAll('.ap-btn'));
    const paneles = Array.from(raiz.querySelectorAll('.ap-panel'));
    let abierto = null;
    let modo = 'aqui';

    const firma = typeof global.activarFirma === 'function'
      ? global.activarFirma({ lienzo: '#lienzo-firma', estado: '#firma-estado', borrar: '#btn-borrar-firma' }) : null;
    if (!firma) q('#caja-firma').hidden = true;
    // El paso a paso marca el lienzo en rojo si falta la firma: al empezar a firmar se quita (un canvas no dispara `input`).
    q('#lienzo-firma').addEventListener('pointerdown', (e) => e.currentTarget.classList.remove('campo-error'));

    /* LA POLÍTICA: la misma de siempre, con copia en el teléfono para poder mostrarla sin señal. La VERSIÓN viaja con la autorización:
       es lo que permite demostrar después a qué texto dijo que sí la persona. */
    let texto = leer('politica_texto');
    let version = leer('politica_version');
    function pintarPolitica() { q('#texto-politica').textContent = texto || SIN_POLITICA; }
    (async () => {
      try {
        const p = await global.api('/contenido/politica_privacidad');
        texto = p.contenido || '';
        version = p.version || '';
        try { global.localStorage.setItem('politica_texto', texto); global.localStorage.setItem('politica_version', version); } catch (e) { /* sin almacenamiento */ }
        pintarPolitica();
      } catch (e) { /* sin red se usa la copia guardada */ }
    })();
    pintarPolitica();

    function pintar() {
      raiz.classList.toggle('ap-con-panel', !!abierto);
      botones.forEach((b) => {
        const activo = b.dataset.ap === abierto;
        b.classList.toggle('activo', activo);
        b.setAttribute('aria-expanded', activo ? 'true' : 'false');
      });
      paneles.forEach((p) => { p.hidden = p.dataset.apPanel !== abierto; });
    }

    function abrir(nombre) {
      if (nombre === 'firmar') modo = 'aqui';
      if (nombre === 'whatsapp') modo = 'whatsapp';
      const cambia = abierto !== nombre;
      abierto = nombre;
      pintar();
      if (nombre === 'firmar' && firma) firma.alMostrar();   // el lienzo solo se puede dimensionar visible
      if (cambia && typeof op.alAbrir === 'function') op.alAbrir(nombre);
    }
    function cerrar() { abierto = null; modo = 'aqui'; pintar(); }

    botones.forEach((b) => b.addEventListener('click', () => {
      if (abierto === b.dataset.ap) { cerrar(); return; }
      abrir(b.dataset.ap);
      const panel = paneles.find((p) => p.dataset.apPanel === abierto);
      if (panel) panel.scrollIntoView({ block: 'nearest' });
    }));
    q('#ap-ya-lei').addEventListener('click', () => { abrir('firmar'); q('#aut-modo-aqui').scrollIntoView({ block: 'nearest' }); });
    q('#ap-ver-politica').addEventListener('click', () => { abrir('politica'); q('#btn-ver-politica').scrollIntoView({ block: 'nearest' }); });

    function reiniciar() {
      raiz.querySelectorAll('input[type="checkbox"]').forEach((c) => { c.checked = false; });
      if (firma) firma.limpiar();   // `form.reset()` no toca un canvas: el trazo de la persona anterior se guardaría como firma de la siguiente
      cerrar();
    }
    const form = cont.closest('form');
    if (form) form.addEventListener('reset', reiniciar);

    if (typeof op.whatsapp === 'function') op.whatsapp(q('#aut-bloque-wa'));
    pintar();

    return {
      abrir, cerrar, reiniciar,
      panel: () => abierto,
      modo: () => modo,
      autoriza: () => q('#f-consentimiento').checked,
      canales: () => ({ email: q('#f-consentimiento-email').checked, sms: q('#f-consentimiento-sms').checked, whatsapp: q('#f-consentimiento-whatsapp').checked }),
      hayModuloFirma: () => !!firma,
      hayFirma: () => !!(firma && firma.hayFirma()),
      firmaPNG: () => (firma ? firma.comoPNG() : ''),
      version: () => version
    };
  }

  global.montarAutorizacionPersona = montar;
})(window);
