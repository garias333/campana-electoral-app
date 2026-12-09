/* «Mis tareas de dirección» del COORDINADOR (orden 183): las filas y el botón «Marcar realizada», compartidos por la tarjeta del Inicio (panel-coordinador.js) y la
   vista «Ver todas» (/app/mis-tareas-direccion.html). Los datos salen de GET /api/tareas-direccion/mias; marcar es POST /api/tareas-direccion/mias/:id/realizada
   (solo las suyas: el servidor responde 404 a una ajena). Aquí NO se crea, edita ni borra nada. El botón pide confirmar con un segundo toque (no hay «deshacer»).
   Pide api-core.js (api). */
(function (global) {
  'use strict';
  var MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
  var MESES_LARGOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dia(t) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(t || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; }
  function dias(desde, hasta) { return Math.round((dia(hasta) - dia(desde)) / 86400000); }
  function nb(n, u) { return n + ' ' + (n === 1 ? u : u + 's'); }

  /** { texto, color } — «Vence hoy», «Vence en N días», «Vencida hace N días». Rojo: vencida; amarillo: hoy; azul: a tiempo. */
  function vencimiento(fecha, hoy) {
    var d = dias(hoy, fecha);
    if (d < 0) return { texto: 'Vencida hace ' + nb(-d, 'día'), color: 'rojo' };
    if (d === 0) return { texto: 'Vence hoy', color: 'amarillo' };
    return { texto: 'Vence en ' + nb(d, 'día'), color: 'azul' };
  }

  /** La fila de una tarea PENDIENTE (con su botón) o HECHA (sin botón, con «Realizada el …»). */
  function fila(t, hoy, o) {
    o = o || {};
    var f = String(t.fecha_limite || '').slice(0, 10);
    var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(f);
    var hecha = t.estado === 'hecha';
    var v = vencimiento(f, hoy);
    var urg = t.prioridad === 'urgente' && !hecha;
    var color = hecha ? 'azul' : (v.color === 'azul' && urg ? 'amarillo' : v.color);
    var estado;
    if (hecha) {
      var r = /^\d{4}-(\d{2})-(\d{2})/.exec(String(t.realizada_en || ''));
      estado = '<span class="tm-venc hecha">✔ Realizada' + (r ? ' el ' + Number(r[2]) + ' ' + MESES_LARGOS[Number(r[1]) - 1] : '') + '</span>';
    } else {
      estado = '<span class="tm-venc ' + v.color + '">' + esc(v.texto) + '</span>';
    }
    return '<div class="tm-fila' + (urg ? ' urgente' : '') + (hecha ? ' hecha' : '') + '" data-id="' + esc(t.id) + '">'
      + '<div class="tm-sup"><span class="tav-hoja ' + color + '" aria-hidden="true"><b>' + (m ? Number(m[2]) : '—') + '</b><small>' + (m ? MESES[Number(m[1]) - 1] : '') + '</small></span>'
      + '<span class="tm-txt">' + (urg ? '<span class="tm-urg">⚡ Urgente</span>' : '') + '<span class="tm-t">' + esc(t.titulo) + '</span>' + estado + '</span></div>'
      + (!hecha && o.boton !== false ? '<button type="button" class="tm-boton" data-realizada="' + esc(t.id) + '">Marcar realizada</button><p class="tm-error" role="alert" hidden></p>' : '')
      + '</div>';
  }

  /** Conecta los botones «Marcar realizada» dentro de `raiz`. `despues()` se llama cuando el servidor la marcó (para volver a pedir la lista). */
  function conectar(raiz, despues) {
    raiz.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-realizada]') : null;
      if (!b || !raiz.contains(b)) return;
      var error = b.parentNode.querySelector('.tm-error');
      if (error) { error.hidden = true; error.textContent = ''; }
      if (b.dataset.confirmar !== '1') {
        // Primer toque: pide confirmar (no hay «deshacer»). Si no confirma en 5 segundos, vuelve a lo de antes.
        b.dataset.confirmar = '1'; b.textContent = 'Toque otra vez para confirmar'; b.classList.add('confirmar');
        setTimeout(function () { if (b.dataset.confirmar === '1' && !b.disabled) { b.dataset.confirmar = ''; b.textContent = 'Marcar realizada'; b.classList.remove('confirmar'); } }, 5000);
        return;
      }
      b.disabled = true; b.textContent = 'Marcando…';
      global.api('/tareas-direccion/mias/' + encodeURIComponent(b.dataset.realizada) + '/realizada', { method: 'POST', body: {} }).then(function () {
        if (despues) despues();
      }).catch(function (err) {
        b.disabled = false; b.dataset.confirmar = ''; b.classList.remove('confirmar'); b.textContent = 'Marcar realizada';
        if (error) { error.textContent = (err && err.esErrorDeRed) ? 'Sin señal: intente de nuevo cuando vuelva.' : 'No se pudo marcar. Intente de nuevo.'; error.hidden = false; }
      });
    });
  }

  global.TareasMias = { fila: fila, vencimiento: vencimiento, conectar: conectar, esc: esc };
})(window);
