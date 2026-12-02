/* LOS MARCADORES DE LOS MENSAJES DE WHATSAPP (parche 392): UNA sola copia, que usan el servidor (lib/whatsappCelular.js), el asistente de escritorio
   (public/js/whatsapp-lote.js) y la pantalla del celular (public/app/enviar-whatsapp.html).

   POR QUÉ UN SOLO ARCHIVO. El texto de cada persona se arma en el navegador, pero el servidor tiene que juzgar el MISMO texto antes de crear una lista
   (¿trae el cargo en precampaña?, ¿quedó un marcador sin llenar?, ¿pide el puesto de alguien que no lo tiene?). Dos copias de la misma regla se separan sin
   avisar; aquí no pueden separarse porque es el mismo archivo. Antes el reemplazo vivía solo dentro de whatsapp-lote.js.

   Se carga en el navegador con <script src="/js/marcadores-whatsapp.js"> (queda en `MarcadoresWhatsapp`) y en Node con require().

   LO QUE NO HACE: no manda nada. Un enlace wa.me abre UN chat con el texto escrito y el «enviar» lo toca la persona, desde su propio WhatsApp. */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.MarcadoresWhatsapp = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Los que cambian POR PERSONA y los de la campaña, que valen lo mismo para todos. `{enlace}` es el enlace de inscripción de QUIEN ESCRIBE (de la
     campaña, no de la persona): solo existe donde se sabe quién escribe (el celular); el asistente de escritorio no lo llena y por eso no ofrece
     las plantillas que lo usan. `{enlace_ya_vote}` es el de «Ya voté» y solo lo llena el asistente de escritorio. */
  const MARCADORES_PERSONA = ['{nombre}', '{primer_nombre}', '{puesto}', '{mesa}', '{enlace_ya_vote}'];
  const MARCADORES_CAMPANA = ['{candidato}', '{slogan}', '{enlace}'];
  const MARCADORES = MARCADORES_PERSONA.concat(MARCADORES_CAMPANA);
  /* Las fichas que se tocan en el celular, en este orden (sin {enlace_ya_vote}: ese es de escritorio). {enlace} se agrega solo si quien escribe tiene uno. */
  const MARCADORES_CELULAR = ['{primer_nombre}', '{nombre}', '{puesto}', '{mesa}', '{candidato}', '{slogan}'];

  /* El cargo se llama de muchas maneras: alcaldía, alcalde, alcaldesa; concejo, concejal; gobernación, gobernador; asamblea; diputado; senado, senador;
     edil (y su plural); JAL. `edil` va entero y no por raíz: «Edilberto» y «Edilson» son nombres de pila, y un mensaje que saluda a uno no es propaganda. */
  const PALABRAS_DE_CARGO = [
    'alcald\\w*', 'concej\\w*', 'gobernaci\\w*', 'gobernador\\w*', 'asamble\\w*', 'diputad\\w*', 'senad\\w*', 'edil(?:es)?', 'jal',
  ];

  function soloDigitos(t) { return String(t === null || t === undefined ? '' : t).replace(/\D/g, ''); }

  /** 57 delante, pero solo si no lo trae ya: si no, quedaría 5757… Devuelve null si no hay dígitos. */
  function aInternacional(telefono) {
    const d = soloDigitos(telefono);
    if (!d) return null;
    return d.startsWith('57') && d.length > 10 ? d : '57' + d;
  }

  /** El enlace que abre el chat con el texto ya escrito. `encodeURIComponent` codifica tildes, saltos de línea, «?» y «&». Sin teléfono, null. */
  function urlWhatsapp(telefono, texto) {
    const tel = aInternacional(telefono);
    if (!tel) return null;
    const t = String(texto === null || texto === undefined ? '' : texto);
    return `https://wa.me/${tel}` + (t.trim() ? `?text=${encodeURIComponent(t)}` : '');
  }

  /**
   * Llena los marcadores de UNA persona. Los de campaña quedan en blanco si no están configurados (nunca el marcador crudo: «Hola Ana, {slogan}»
   * es peor que la frase sin él) y no queda doble espacio donde faltó uno. Los saltos de línea se conservan.
   */
  function reemplazarMarcadores(texto, persona, campana, enlaceYaVote) {
    const p = persona || {};
    const c = campana || {};
    const nombre = String(p.nombre || '').trim();
    return String(texto === null || texto === undefined ? '' : texto)
      .replace(/\{nombre\}/gi, nombre)
      .replace(/\{primer_nombre\}/gi, nombre.split(/\s+/)[0] || nombre)
      .replace(/\{puesto\}/gi, String(p.puesto || '').trim())
      .replace(/\{mesa\}/gi, String(p.mesa === null || p.mesa === undefined ? '' : p.mesa).trim())
      .replace(/\{enlace_ya_vote\}/gi, enlaceYaVote || '')
      .replace(/\{candidato\}/gi, String(c.candidato || '').trim())
      .replace(/\{slogan\}/gi, String(c.slogan || '').trim())
      .replace(/\{enlace\}/gi, String(c.enlace || '').trim())
      .replace(/[ \t]{2,}/g, ' ')       // sin marcador, no queda doble espacio
      .trim();
  }

  /** Los marcadores `{…}` que trae el texto, sin repetir y en minúscula. */
  function marcadoresDelTexto(texto) {
    const hallados = String(texto || '').match(/\{[^{}\s]*\}/g) || [];
    return [...new Set(hallados.map((m) => m.toLowerCase()))];
  }

  /** Los que NO sabe llenar ninguna de las listas dadas (por omisión, los del celular más {enlace}). */
  function marcadoresDesconocidos(texto, permitidos) {
    const ok = new Set((permitidos || MARCADORES_CELULAR.concat(['{enlace}'])).map((m) => m.toLowerCase()));
    return marcadoresDelTexto(texto).filter((m) => !ok.has(m));
  }

  /** Lo que va entre corchetes —[día], [hora], [lugar]— lo completa quien escribe; si queda, el mensaje saldría con el hueco. */
  function huecosSinCompletar(texto) {
    const hallados = String(texto || '').match(/\[[^\]\n]{1,40}\]/g) || [];
    return [...new Set(hallados)];
  }

  /** ¿El texto pide el puesto o la mesa de la persona? (entonces quien no los tiene no puede recibirlo) */
  function usaLugarDeVotacion(texto) { return /\{puesto\}|\{mesa\}/i.test(String(texto || '')); }
  function usaEnlace(texto) { return /\{enlace\}/i.test(String(texto || '')); }

  function sinTildes(texto) {
    return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  /**
   * PRECAMPAÑA: la primera palabra de CARGO que trae el texto, o null.
   *
   * Se revisa el texto ya con lo de la CAMPAÑA puesto (el candidato y el eslogan salen en el mensaje: un eslogan «Por la alcaldía del cambio» es
   * propaganda aunque la plantilla no diga nada), pero SIN lo de la persona: su nombre, el puesto y la mesa no son lo que la campaña escribe. Una
   * persona llamada «Edilberto» no puede bloquear un mensaje.
   *
   * `cargoAspira` es el cargo que la campaña tiene configurado (alcaldia, concejo…): se suma a la lista por si el suyo no figura en ella.
   */
  function palabraDeCargo(texto, campana, cargoAspira) {
    const c = campana || {};
    const sinPersona = String(texto || '')
      .replace(/\{(?:nombre|primer_nombre|puesto|mesa|enlace_ya_vote)\}/gi, ' ')
      .replace(/\{candidato\}/gi, String(c.candidato || ''))
      .replace(/\{slogan\}/gi, String(c.slogan || ''))
      .replace(/\{enlace\}/gi, ' ');
    const extra = cargoAspira ? [sinTildes(cargoAspira).replace(/_/g, ' ').replace(/[^a-z0-9 ]/g, '').trim()].filter(Boolean) : [];
    const patrones = PALABRAS_DE_CARGO.concat(extra.map((e) => e.replace(/\s+/g, '\\s+')));
    const re = new RegExp('(^|[^a-z0-9])(' + patrones.join('|') + ')(?=[^a-z0-9]|$)', 'i');
    const m = re.exec(sinTildes(sinPersona));
    return m ? m[2] : null;
  }

  return {
    MARCADORES_PERSONA, MARCADORES_CAMPANA, MARCADORES, MARCADORES_CELULAR, PALABRAS_DE_CARGO,
    soloDigitos, aInternacional, urlWhatsapp, reemplazarMarcadores,
    marcadoresDelTexto, marcadoresDesconocidos, huecosSinCompletar, usaLugarDeVotacion, usaEnlace, palabraDeCargo,
  };
});
