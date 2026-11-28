/**
 * ¿A QUÉ CUENTA SE LE PUEDE UNIR UNA FILA NUEVA? (orden 160)
 *
 * Las importaciones de Excel de estructura y de testigos, y el alta de un testigo
 * en «Agregar a la estructura», buscan antes de crear una cuenta si la persona ya
 * la tiene, para agregarle el cargo a ESA y no abrirle una segunda. La búsqueda era
 *
 *     WHERE numero_identificacion = ? OR email = ?
 *
 * y el «OR email» es el problema: una fila con la cédula de Ana y el correo de Luis
 * se unía a la cuenta de Luis (o de Ana, la que el motor encontrara primero) SIN
 * AVISAR. El cargo quedaba en la persona equivocada, y nadie se enteraba.
 *
 * LA REGLA. La cédula es la identidad; el correo solo ayuda a reconocer:
 *   · si hay una cuenta con ESA cédula → es la misma persona: se une, como siempre
 *     (la cédula se compara «como esté escrita»: «1.053.000» y «1053000» son la misma);
 *   · si no hay cuenta con esa cédula pero el CORREO ya lo usa alguien → es OTRA
 *     persona: la fila NO se une. Vale igual si la cuenta que tiene el correo es de
 *     otra cédula, no tiene cédula, o si la fila no trae cédula (sin ella no se puede
 *     comprobar que sea la misma persona);
 *   · si no hay ninguna de las dos → no hay cuenta: se crea (o, sin cédula, falla como antes).
 *
 * Devuelve `{ tipo: 'misma', id }`, `{ tipo: 'ajena', id }` o `{ tipo: 'ninguna' }`.
 */
'use strict';

const { normalizarCedula, buscarUsuarioPorCedula } = require('./normalizarCedula');

/** El texto que ve quien importa. La fila se nombra aparte (`{ fila, error }`). */
const MENSAJE_CORREO_AJENO =
  'Correo ya usado por otra persona: la cuenta que lo tiene no es la de esta cédula, así que la fila no se unió. ' +
  'Corrija el correo o la cédula.';

async function cuentaParaUnir(cx, { cedula, email }) {
  const ced = normalizarCedula(cedula);
  const correo = String(email === undefined || email === null ? '' : email).trim().toLowerCase();

  if (ced) {
    const porCedula = await buscarUsuarioPorCedula(cx, ced);
    if (porCedula) return { tipo: 'misma', id: porCedula.id };
  }
  if (correo) {
    const [[porCorreo]] = await cx.query('SELECT id FROM usuarios WHERE email = ? LIMIT 1', [correo]);
    if (porCorreo) return { tipo: 'ajena', id: porCorreo.id };
  }
  return { tipo: 'ninguna' };
}

module.exports = { cuentaParaUnir, MENSAJE_CORREO_AJENO };
