/* ORDEN 204 — Estructura territorial: (1) «Tipo (opcional)» según la categoría marcada y (2) la ventana «Tipos de perfil» (admin y superadmin).
   Las reglas están en tipos-perfil-reglas.js; el servidor comprueba lo mismo al guardar. Usa `api()` de common.js. */
(function () {
  'use strict';
  var R = window.TiposPerfil;
  var select = document.getElementById('select-tipo-cargo-persona');
  var selCargo = document.getElementById('select-cargo-persona');
  var campo = document.getElementById('campo-tipo-cargo-persona');
  var aviso = document.getElementById('aviso-tipo-cargo');
  var form = document.getElementById('form-estructura');
  if (!R || !select || !selCargo || !campo || !aviso || !form) return;

  var COPIA = 'tipos_perfil_v1';
  var tipos = copiaGuardada() || R.DEFECTO;
  var original = null;   // al editar: { clave, cargo } que ya tenía la persona; no se le borra mientras no la cambien
  var limpiado = '';     // lo que se quitó al cambiar de categoría: vuelve si se regresa a una donde sí vale

  function copiaGuardada() {
    try { var c = JSON.parse(localStorage.getItem(COPIA)); return Array.isArray(c) && c.length ? c : null; } catch (e) { return null; }
  }
  function opcion(valor, texto, oculta) {
    var o = document.createElement('option');
    o.value = valor; o.textContent = texto; o.hidden = !!oculta;
    return o;
  }
  function esLaOriginal(clave, cargo) { return !!original && original.clave === clave && original.cargo === cargo; }

  function pintar(pedido) {
    var cargo = selCargo.value;
    var valor = pedido === undefined ? select.value : (pedido || '');
    var texto = '';
    if (!valor && limpiado && (R.vale(tipos, cargo, limpiado) || esLaOriginal(limpiado, cargo))) { valor = limpiado; limpiado = ''; }

    select.textContent = '';
    select.appendChild(opcion('', 'Sin especificar'));
    // La marca del aspirante tiene que existir como opción (la categoría se deduce de este valor), pero nunca se ofrece.
    select.appendChild(opcion(R.ASPIRANTE, 'Aspirante al concejo', true));
    var lista = R.opciones(tipos, cargo);
    lista.forEach(function (t) { select.appendChild(opcion(t.clave, t.nombre)); });

    var aspirante = R.perfilDe(cargo, valor) === R.ASPIRANTE;
    if (valor && !aspirante && !lista.some(function (t) { return t.clave === valor; })) {
      if (esLaOriginal(valor, cargo)) {
        var t = R.buscar(tipos, valor);
        var marca = t && !t.activo && t.perfiles.indexOf(cargo) >= 0 ? ' (tipo oculto)' : ' (no corresponde a este perfil)';
        if (valor === R.ASPIRANTE) select.remove(1);
        select.appendChild(opcion(valor, R.nombreDe(tipos, valor) + marca));
        // El desplegable puede cortar el texto: se repite debajo, entero.
        texto = '«' + R.nombreDe(tipos, valor) + '»' + marca.replace(/[()]/g, '') + ': se conserva hasta que lo cambie.';
      } else {
        if (valor !== R.ASPIRANTE) {
          limpiado = valor;
          texto = 'Se quitó el Tipo «' + R.nombreDe(tipos, valor) + '»: no está en la lista de este perfil.';
        }
        valor = '';
      }
    }
    select.value = valor;
    campo.style.display = aspirante ? 'none' : '';
    aviso.textContent = texto;
    aviso.hidden = !texto;
  }

  selCargo.addEventListener('change', function () { pintar(); });
  select.addEventListener('change', function (e) {
    if (select.value || e.isTrusted) { limpiado = ''; aviso.hidden = true; }
    campo.style.display = R.perfilDe(selCargo.value, select.value) === R.ASPIRANTE ? 'none' : '';
  });
  form.addEventListener('reset', function () { setTimeout(function () { original = null; limpiado = ''; pintar(''); }, 0); });

  function cargar() {
    return api('/territorial/tipos-perfil').then(function (r) {
      if (!r || !Array.isArray(r.tipos)) return r;
      tipos = r.tipos;
      try { localStorage.setItem(COPIA, JSON.stringify(r.tipos.map(function (t) { return { clave: t.clave, nombre: t.nombre, perfiles: t.perfiles, activo: t.activo }; }))); } catch (e) { /* sin sitio */ }
      pintar();
      return r;
    });
  }

  /* ---- La ventana «Tipos de perfil» ---- */
  var boton = document.getElementById('btn-tipos-perfil');
  var capa = document.getElementById('overlay-tipos-perfil');
  var lista = document.getElementById('lista-tipos-perfil');
  var error = document.getElementById('error-tipos-perfil');
  var nuevo = document.getElementById('form-nuevo-tipo');

  function decir(texto) { error.textContent = texto || ''; error.classList.toggle('visible', !!texto); if (texto) error.scrollIntoView({ block: 'nearest' }); }
  function casillas(marcadas) {
    var caja = document.createElement('div');
    caja.className = 'tp-perfiles';
    R.PERFILES.forEach(function (p) {
      var l = document.createElement('label');
      var c = document.createElement('input');
      c.type = 'checkbox'; c.value = p; c.checked = marcadas.indexOf(p) >= 0;
      l.appendChild(c); l.appendChild(document.createTextNode(' ' + R.ETIQUETAS_PERFIL[p]));
      caja.appendChild(l);
    });
    return caja;
  }
  var marcadasDe = function (raiz) { return Array.prototype.map.call(raiz.querySelectorAll('.tp-perfiles input:checked'), function (c) { return c.value; }); };
  function btn(texto, clase, alTocar) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = clase; b.textContent = texto;
    b.addEventListener('click', alTocar);
    return b;
  }
  function enviar(ruta, metodo, cuerpo) {
    decir('');
    return api(ruta, { method: metodo, body: cuerpo })
      .then(function () { return cargar().then(dibujar); })
      .catch(function (e) { decir(e.message); throw e; });
  }
  function dibujar() {
    lista.textContent = '';
    tipos.forEach(function (t) {
      var fila = document.createElement('div');
      fila.className = 'tp-fila' + (t.activo ? '' : ' tp-oculto');
      fila.dataset.clave = t.clave;
      var nombre = document.createElement('input');
      nombre.type = 'text'; nombre.value = t.nombre; nombre.maxLength = 80; nombre.setAttribute('aria-label', 'Nombre del tipo');
      var perfiles = casillas(t.perfiles);
      var pie = document.createElement('div');
      pie.className = 'tp-pie';
      var estado = document.createElement('span');
      estado.textContent = (t.activo ? '' : 'Oculto · ') + (t.en_uso ? 'Lo tienen ' + t.en_uso + ' persona(s)' : 'Sin uso');
      var datos = function (activo) { return { nombre: nombre.value, perfiles: marcadasDe(fila), activo: activo }; };
      var guardar = btn('Guardar cambios', 'btn-primario btn-sm tp-guardar', function () { enviar('/territorial/tipos-perfil/' + t.id, 'PUT', datos(t.activo)).catch(function () {}); });
      guardar.hidden = true;
      fila.addEventListener('input', function () { guardar.hidden = false; });
      pie.appendChild(estado);
      pie.appendChild(guardar);
      pie.appendChild(btn(t.activo ? 'Ocultar' : 'Mostrar', 'btn-secundario btn-sm tp-ocultar', function () {
        enviar('/territorial/tipos-perfil/' + t.id, 'PUT', { nombre: t.nombre, perfiles: t.perfiles, activo: !t.activo }).catch(function () {});
      }));
      if (!t.en_uso) {
        pie.appendChild(btn('Eliminar', 'btn-neutro btn-peligro-borde btn-sm tp-eliminar', function () {
          if (window.confirm('¿Eliminar el tipo «' + t.nombre + '»?')) enviar('/territorial/tipos-perfil/' + t.id, 'DELETE').catch(function () {});
        }));
      }
      fila.appendChild(nombre); fila.appendChild(perfiles); fila.appendChild(pie);
      lista.appendChild(fila);
    });
  }
  function abrirNuevo(ver) {
    nuevo.hidden = !ver;
    if (!ver) return;
    nuevo.reset();
    var donde = document.getElementById('perfiles-nuevo-tipo');
    donde.textContent = '';
    donde.appendChild(casillas(['lider', 'usuario']));   // Líder y Sublíder ven todos: vienen marcados
    document.getElementById('nombre-nuevo-tipo').focus();
  }
  if (boton && capa) {
    boton.addEventListener('click', function () {
      decir(''); abrirNuevo(false);
      cargar().then(function () { dibujar(); capa.classList.add('abierto'); }).catch(function (e) { alert(e.message); });
    });
    document.getElementById('cerrar-modal-tipos-perfil').addEventListener('click', function () { capa.classList.remove('abierto'); });
    document.getElementById('btn-agregar-tipo').addEventListener('click', function () { abrirNuevo(true); });
    document.getElementById('btn-cancelar-tipo').addEventListener('click', function () { abrirNuevo(false); decir(''); });
    nuevo.addEventListener('submit', function (e) {
      e.preventDefault();
      enviar('/territorial/tipos-perfil', 'POST', { nombre: document.getElementById('nombre-nuevo-tipo').value, perfiles: marcadasDe(nuevo) })
        .then(function () { abrirNuevo(false); }).catch(function () {});
    });
  }

  window.TiposFormulario = {
    /** Al abrir la edición de una persona (con la categoría ya puesta). */
    abrir: function (clave) {
      original = clave ? { clave: clave, cargo: selCargo.value } : null;
      limpiado = '';
      pintar(clave);
    },
    /** Trae la lista de la campaña y, a quien puede administrarla, le muestra el botón. Sin señal queda la copia guardada. */
    iniciar: function () {
      return cargar().then(function (r) { if (boton && r && r.puede_administrar) boton.hidden = false; }).catch(function () {});
    }
  };
  pintar('');
})();
