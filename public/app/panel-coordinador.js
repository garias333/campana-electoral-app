/**
 * EL ENCABEZADO DEL COORDINADOR en app/inicio.html (orden 59): las cifras de su rama en tarjetas, y el paso a «Mis líderes».
 *
 * Una sola llamada, GET /api/coordinador/mis-lideres (el servidor sabe quién es por la sesión; aquí nunca se manda un id de persona). Dibuja con
 * las mismas tarjetas (`pl-*`) del panel del líder (panel-lider.css), para que las dos secciones se vean iguales.
 *
 * SIN SEÑAL se muestra la última copia DE ESTE USUARIO con su hora (la misma que usa la pantalla «Mis líderes»; vive en IndexedDB, por usuario, y se
 * borra al cerrar sesión o al entrar otra cuenta: ver offline-utils.js y cuentas-dispositivo.js).
 *
 * Requiere api-core.js, offline-utils.js y app-comun.js (escaparAppHtml).
 */
(function () {
  'use strict';

  var STORE = 'panel_lider_cache';
  var CLAVE = 'coordinador_mis_lideres';
  var numero = function (n) { return Number(n || 0).toLocaleString('es-CO'); };
  var porcentaje = function (p) { return Number(p).toLocaleString('es-CO', { maximumFractionDigits: 1 }) + ' %'; };
  var $ = function (id) { return document.getElementById(id); };
  var hora = function (ms) { return new Date(ms).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }); };

  /** Una de las cuatro tarjetas: cifra grande y su texto. `clase` pone el color del borde izquierdo. */
  function tarjeta(cifra, texto, clase) {
    return '<div class="pc-k' + (clase ? ' ' + clase : '') + '"><b>' + cifra + '</b><span>' + texto + '</span></div>';
  }

  /**
   * El cuadro de estado (orden 68, reescrito en la orden 181): semáforo vertical de tres luces y la frase. NADA SE CALCULA AQUÍ: el color, la meta
   * al corte, los verificados y el motivo llegan ya hechos en `d.semaforo` (lib/semaforoMetas.js). Sin meta, apagado.
   */
  function cuadroDeEstado(d) {
    var S = window.SemaforoMetas; var sem = d.semaforo;
    if (!sem) return '';
    var color = sem.color === 'sin_meta' ? '' : sem.color;
    var frase;
    if (!color) {
      frase = 'Su equipo aún no tiene compromiso de registros.';
    } else {
      frase = '<b>' + S.textoCorte(sem) + '</b><br>' + S.textoVerificados(sem) +
        ' (' + porcentaje(sem.porcentaje) + ')<br><small>' + S.textoSinVerificar(sem) + '</small>' +
        (sem.color === 'rojo' && sem.motivo === S.MOTIVO_SIN_VERIFICAR ? '<br><small><b>' + sem.motivo + '</b></small>' : '') +
        (sem.aviso ? '<br><small>' + sem.aviso + '</small>' : '');
    }
    var nombreColor = color || 'apagado';
    var luces = ['rojo', 'amarillo', 'verde'].map(function (l) { return '<i class="' + (l === color ? 'on ' + l : '') + '"></i>'; }).join('');
    return '<div class="pc-estado ' + nombreColor + '"><div class="pc-luz" role="img" aria-label="Semáforo: ' + (color || 'sin compromiso') + '">' + luces + '</div><p>' + frase + '</p></div>';
  }

  /**
   * «Mis tareas de dirección» (orden 183): hasta 3 pendientes, las de fecha más próxima, con «Marcar realizada». Va ANTES del cuadro del semáforo. Sin tareas pendientes
   * no se muestra la tarjeta (ni siquiera el título). El servidor ya las trae ordenadas: las vencidas y las próximas primero.
   */
  function tarjetaTareas(t) {
    var M = window.TareasMias;
    if (!M || !t || !t.pendientes || !t.pendientes.length) return '';
    var lista = t.pendientes.slice(0, 3);
    return '<div class="tm-card" id="tm-card"><div class="tm-cab"><h2 class="tm-tit"><span aria-hidden="true">📌</span> Mis tareas de dirección</h2>' +
      '<a class="tm-todas" href="/app/mis-tareas-direccion.html">Ver todas (' + numero(t.total_pendientes) + ')</a></div>' +
      lista.map(function (x) { return M.fila(x, t.hoy); }).join('') + '</div>';
  }

  function dibujar(d, sinSenal, guardadoEn, tareas) {
    var cont = $('panel-coordinador');
    if (!cont || !d) return;
    var r = d.resumen;
    var tieneEquipo = d.miembros && d.miembros.length > 0;
    var franja = $('franja-avisos-alertas');       // el aviso de activar los avisos va debajo de la tarjeta; se conserva al redibujar

    var cuerpo;
    if (tieneEquipo) {
      var sub = r.sublideres ? ' · ' + numero(r.sublideres) + (r.sublideres === 1 ? ' sublíder' : ' sublíderes') : '';
      var atencion = '';
      if (r.lideres_sin_registrar_7 > 0) {
        atencion = '<a class="pc-alerta" href="/app/mis-lideres.html?filtro=sin7">' +
          '<span class="pc-n">' + numero(r.lideres_sin_registrar_7) + '</span><span>' + (r.lideres_sin_registrar_7 === 1 ? 'líder lleva' : 'líderes llevan') +
          ' 7 días o más sin registrar</span><span class="pc-ir" aria-hidden="true">›</span></a>';
      }
      cuerpo = tarjetaTareas(tareas) + cuadroDeEstado(d) +
        '<div class="pc-kpis">' +
          tarjeta(numero(r.lideres_activos), (r.lideres_activos === 1 ? 'Líder activo' : 'Líderes activos') + sub) +
          tarjeta(numero(r.personas_registradas), r.personas_registradas === 1 ? 'Persona registrada' : 'Personas registradas', 'azo') +
          tarjeta(numero(r.compromiso_total), 'Compromiso total', 'am') +
          tarjeta(numero(r.registros_7_dias), r.registros_7_dias === 1 ? 'Registro últimos 7 días' : 'Registros últimos 7 días', 'vd') +
        '</div>' + atencion +
        '<a class="pc-boton" href="/app/mis-lideres.html">Ver mis líderes</a>';
    } else {
      cuerpo = tarjetaTareas(tareas) + '<div class="pl-vacio">Todavía no tiene líderes a su cargo.</div>';
    }
    var pie = sinSenal
      ? '<div class="pl-sin-senal">Sin señal: esta es la copia de las ' + hora(guardadoEn) + '. Solo puede mirarla.</div>'
      : '<div class="pl-pie">Actualizado a las ' + hora(guardadoEn) + '</div>';

    cont.innerHTML = '<div class="pc-card">' + cuerpo + '</div>';
    if (franja) cont.appendChild(franja);
    cont.insertAdjacentHTML('beforeend', pie);
    cont.hidden = false;
  }

  async function cargar() {
    var datos = null; var sinSenal = false; var guardadoEn = Date.now();
    try {
      datos = await window.api('/coordinador/mis-lideres');
      if (!datos) return;
      try { await window.guardarCopiaOffline(STORE, CLAVE, Object.assign({}, datos, { guardadoEn: guardadoEn })); } catch (_) { /* sin copia */ }
    } catch (err) {
      if (!err || !err.esErrorDeRed) return;       // un error de verdad del servidor: el encabezado simplemente no se muestra
      var copia = null;
      try { copia = await window.leerCopiaOffline(STORE, CLAVE); } catch (_) { copia = null; }
      if (!copia) return;
      datos = copia.datos; sinSenal = true; guardadoEn = copia.guardadoEn;
    }
    // Sus tareas de dirección: si fallan (sin señal o sin la ruta), la tarjeta simplemente no sale; el resto del Inicio no se entera.
    var tareas = null;
    if (!sinSenal) { try { tareas = await window.api('/tareas-direccion/mias'); } catch (_) { tareas = null; } }
    dibujar(datos, sinSenal, guardadoEn, tareas);
  }

  window.PanelCoordinador = {
    iniciar: function () { var c = $('panel-coordinador'); if (c && window.TareasMias) window.TareasMias.conectar(c, function () { cargar(); }); cargar(); window.addEventListener('online', cargar); },
    recargar: cargar,
  };
})();
