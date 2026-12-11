/* ORDEN 204 — «Tipo (opcional)» según el perfil. Las reglas, en UN solo archivo para el navegador y el servidor (como nombre-propio.js):
   la lista de fábrica, cómo se compara un nombre y qué tipos valen para cada perfil. La lista de cada campaña vive en la tabla `estructura_tipos`;
   la de aquí solo la siembra (init-db) y sirve de respaldo si no se puede leer.
   Lo que se guarda en usuarios.tipo_cargo es la CLAVE: renombrar un tipo no toca ningún registro.
   «Aspirante al concejo» NO es un tipo de la lista: es la marca interna de la categoría (cargo «lider» + tipo_cargo «aspirante_concejo», orden 191). */
(function (raiz) {
  'use strict';
  var ASPIRANTE = 'aspirante_concejo';
  var PERFILES = ['coordinador', 'coordinador_organizaciones', 'lider', 'usuario'];
  var ETIQUETAS_PERFIL = { coordinador: 'Coordinador de territorio', coordinador_organizaciones: 'Coordinador de organizaciones', lider: 'Líder', usuario: 'Sublíder' };

  var T = ['coordinador', 'lider', 'usuario'];                    // los de territorio
  var G = ['coordinador_organizaciones', 'lider', 'usuario'];     // los de gremios y organizaciones
  var DEFECTO = [
    ['concejal', 'Concejal', T], ['edil', 'Edil', T], ['aspirante_jal', 'Aspirante a JAL', T], ['presidente_jal', 'Presidente de JAL', T],
    ['presidente_jac', 'Presidente de JAC', T], ['miembro_jal', 'Miembro de JAL', T], ['miembro_jac', 'Miembro de JAC', T],
    ['presidente_gremio', 'Presidente de gremio', G], ['presidente_asociacion', 'Presidente de asociación', G],
    ['organizaciones_sociales', 'Organizaciones sociales', G], ['organizaciones_religiosas', 'Organizaciones religiosas', G],
    ['empresario_comerciante', 'Empresario – Comerciante', G]
  ].map(function (t, i) { return { clave: t[0], nombre: t[1], perfiles: t[2].slice(), activo: true, orden: (i + 1) * 10 }; });

  /** Para comparar nombres: sin mayúsculas, tildes, espacios de más ni diferencia entre guion y raya. */
  function normalizar(texto) {
    return String(texto == null ? '' : texto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[‐-―-]+/g, '-').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim();
  }

  /** El perfil del formulario o de la fila: el aspirante al Concejo se distingue por el par (cargo, tipo). */
  function perfilDe(cargo, tipo) {
    return cargo === 'lider' && tipo === ASPIRANTE ? ASPIRANTE : cargo;
  }

  function buscar(tipos, clave) {
    for (var i = 0; i < tipos.length; i++) if (tipos[i].clave === clave) return tipos[i];
    return null;
  }

  /** Los que se ofrecen para un perfil (el aspirante no tiene ninguno). */
  function opciones(tipos, perfil) {
    return tipos.filter(function (t) { return t.activo && t.perfiles.indexOf(perfil) >= 0; });
  }

  /** ¿Vale ese tipo para ese perfil? Vacío siempre vale; la marca del aspirante solo en la categoría de aspirante. */
  function vale(tipos, cargo, tipo) {
    if (!tipo) return true;
    if (tipo === ASPIRANTE) return cargo === 'lider';
    var t = buscar(tipos, tipo);
    return !!t && t.activo && t.perfiles.indexOf(cargo) >= 0;
  }

  /** Nombre visible de una clave guardada. */
  function nombreDe(tipos, clave) {
    if (!clave) return '';
    if (clave === ASPIRANTE) return 'Aspirante al concejo';
    var t = buscar(tipos, clave);
    return t ? t.nombre : clave;
  }

  var api = { ASPIRANTE: ASPIRANTE, PERFILES: PERFILES, ETIQUETAS_PERFIL: ETIQUETAS_PERFIL, DEFECTO: DEFECTO,
    normalizar: normalizar, perfilDe: perfilDe, buscar: buscar, opciones: opciones, vale: vale, nombreDe: nombreDe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.TiposPerfil = api;
})(this);
