#!/usr/bin/env node
// scripts/probar-correo-repetido-importar.js
//
// ORDEN 160, B — UN CORREO REPETIDO YA NO UNE UNA FILA A OTRA PERSONA. Backend puro, contra las rutas reales.
//
// Antes, importar estructura (o testigos) por Excel, y dar de alta un testigo en «Agregar a la estructura», buscaban la
// cuenta con `numero_identificacion = ? OR email = ?`: una fila con la cédula de Ana y el correo de Luis se unía a la cuenta
// de Luis sin avisar. Ahora (lib/cuentaParaUnir.js) manda la cédula:
//
//   · misma cédula (aunque esté escrita distinto: «1.060.000.111» y «1060000111»)  → se une, como siempre, y el resumen la
//     cuenta en `yaExistian`;
//   · correo que ya usa OTRA persona (cédula distinta, cuenta sin cédula, o fila sin cédula) → NO se une: error «Correo ya usado
//     por otra persona» en esa fila, y el resto del archivo sigue;
//   · nada que coincida → se crea.
//
// USO (base desechable ya inicializada con init-db):
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada160 node scripts/probar-correo-repetido-importar.js
require('dotenv').config();
const nombreBase = process.env.DB_NAME || '';
if (!/^(simulada|prueba)/i.test(nombreBase)) { console.error(`Me niego: DB_NAME="${nombreBase}" no empieza por «simulada» ni «prueba».`); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';

const http = require('http');
const express = require('express');
const bcrypt = require('bcryptjs');
const XLSX = require('xlsx');
const pool = require('../config/db');
const { cuentaParaUnir } = require('../lib/cuentaParaUnir');

let fallos = 0;
function ok(cond, texto, extra) {
  if (cond) console.log('  ok   ' + texto);
  else { fallos++; console.log('  FALLA ' + texto + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 600) : '')); }
}
async function q(sql, p) { const [f] = await pool.query(sql, p); return f; }
async function uno(sql, p) { return (await q(sql, p))[0]; }

const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use((req, res, next) => {
  const u = req.headers['x-test-user'];
  req.session = { usuario: u ? JSON.parse(u) : undefined };
  req.sublicencia = null;
  next();
});
app.use('/api/territorial', require('../routes/territorial.routes'));
let base = '';
let ipN = 0;
async function pedir(metodo, ruta, { json, usuario, form } = {}) {
  const h = { 'X-Forwarded-For': `198.51.100.${(ipN++ % 200) + 1}` };
  let body;
  if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) body = form;
  if (usuario) h['X-Test-User'] = JSON.stringify(usuario);
  const r = await fetch(base + '/api' + ruta, { method: metodo, headers: h, body });
  const texto = await r.text();
  let datos = null; try { datos = JSON.parse(texto); } catch (_) { /* no json */ }
  return { status: r.status, datos, texto };
}
function excel(filas) {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas), 'Hoja1');
  const fd = new FormData();
  fd.append('archivo', new Blob([XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' })]), 'prueba.xlsx');
  return fd;
}
const importar = (ruta, filas, usuario) => pedir('POST', ruta, { form: excel(filas), usuario });

const sello = String(Date.now()).slice(-6);
let n = 0;
async function cuenta(nombre, rol, { cedula, email }) {
  n++;
  const [r] = await pool.query(
    `INSERT INTO usuarios (nombre, numero_identificacion, nombre_usuario, password_hash, rol_id, activo, email)
     VALUES (?, ?, ?, ?, (SELECT id FROM roles WHERE nombre = ?), 1, ?)`,
    [nombre, cedula, `u160${sello}${n}`, bcrypt.hashSync('clave-ejemplo', 4), rol, email]);
  return { id: r.insertId, rol, nombre, cedula, email };
}
const contarCuentas = async () => (await uno('SELECT COUNT(*) n FROM usuarios')).n;
const contarCargos = async (usuarioId, cargo) => (await uno('SELECT COUNT(*) n FROM estructura WHERE usuario_id = ? AND cargo = ?', [usuarioId, cargo])).n;
const cuentaDe = (cedula) => uno('SELECT id FROM usuarios WHERE numero_identificacion = ?', [cedula]);
const hayError = (r, fila) => (r.datos.errores || []).find((e) => e.fila === fila);
const ES_AJENO = /Correo ya usado por otra persona/;

(async () => {
  const servidor = http.createServer(app);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
  const admin = await cuenta('Admin Prueba 160', 'admin', { cedula: `96${sello}0`, email: `admin160${sello}@x.test` });
  const adminSesion = { id: admin.id, nombre: admin.nombre, rol: 'admin', email: admin.email };

  const C = (k) => `97${sello}${k}`;        // cédulas de la prueba
  const E = (k) => `p160${sello}${k}@x.test`; // correos de la prueba

  /* Las personas que YA tienen cuenta. */
  const ana = await cuenta('Ana Existente', 'lider', { cedula: C(1), email: E(1) });
  const luisSinCedula = await cuenta('Luis Sin Cedula', 'lider', { cedula: null, email: E(2) });
  const puntos = await cuenta('Pedro Con Puntos', 'lider', { cedula: '1.060.000.111', email: E(3) });

  /* ================================================================ la regla, sola */
  console.log('\n[A. La regla de lib/cuentaParaUnir.js]');
  let r = await cuentaParaUnir(pool, { cedula: C(1), email: E(1) });
  ok(r.tipo === 'misma' && r.id === ana.id, 'misma cédula y mismo correo → misma persona', r);
  r = await cuentaParaUnir(pool, { cedula: C(1), email: E(99) });
  ok(r.tipo === 'misma' && r.id === ana.id, 'misma cédula y correo nuevo → misma persona (manda la cédula)', r);
  r = await cuentaParaUnir(pool, { cedula: C(1), email: E(2) });
  ok(r.tipo === 'misma' && r.id === ana.id, 'cédula de Ana y correo de Luis → Ana, NUNCA Luis', r);
  r = await cuentaParaUnir(pool, { cedula: C(9), email: E(1) });
  ok(r.tipo === 'ajena' && r.id === ana.id, 'cédula nueva y correo de Ana → ajena', r);
  r = await cuentaParaUnir(pool, { cedula: '', email: E(1) });
  ok(r.tipo === 'ajena', 'sin cédula y con el correo de Ana → ajena (no se puede comprobar que sea ella)', r);
  r = await cuentaParaUnir(pool, { cedula: C(9), email: E(2) });
  ok(r.tipo === 'ajena' && r.id === luisSinCedula.id, 'el correo lo tiene una cuenta SIN cédula → ajena', r);
  r = await cuentaParaUnir(pool, { cedula: '1060000111', email: E(3) });
  ok(r.tipo === 'misma' && r.id === puntos.id, 'cédula escrita distinto («1060000111» vs «1.060.000.111») → misma persona', r);
  r = await cuentaParaUnir(pool, { cedula: C(8), email: E(88) });
  ok(r.tipo === 'ninguna', 'nada coincide → ninguna', r);
  r = await cuentaParaUnir(pool, { cedula: C(8), email: '  ' + E(1).toUpperCase() + ' ' });
  ok(r.tipo === 'ajena', 'el correo se compara sin mayúsculas ni espacios', r);

  /* ================================================================ importar estructura */
  console.log('\n[B. Importar estructura por Excel]');
  const FILA = (extra) => ({ Cargo: 'Coordinador Organizaciones', Organización: 'Gremio 160', Teléfono: '3060000160', ...extra });
  const cuentasAntes = await contarCuentas();

  r = await importar('/territorial/estructura/importar-excel', [
    FILA({ Nombre: 'Ana Existente', 'Número de identificación': C(1), Email: E(1) }),                 // fila 2: la misma persona
    FILA({ Nombre: 'Intruso Uno', 'Número de identificación': C(9), Email: E(1) }),                    // fila 3: correo de Ana, otra cédula
    FILA({ Nombre: 'Intruso Dos', Email: E(1) }),                                                      // fila 4: correo de Ana, sin cédula
    FILA({ Nombre: 'Intruso Tres', 'Número de identificación': C(10), Email: E(2) }),                  // fila 5: correo de una cuenta sin cédula
    FILA({ Nombre: 'Pedro Con Puntos', 'Número de identificación': '1060000111', Email: E(3) }),       // fila 6: misma cédula, escrita distinto
    FILA({ Nombre: 'Nueva Persona', 'Número de identificación': C(11), Email: E(11) })                 // fila 7: nueva de verdad
  ], adminSesion);
  ok(r.status === 200 && r.datos && r.datos.ok, 'el archivo se procesa entero (200)', r);
  ok(r.datos.insertados === 3 && r.datos.yaExistian === 2, 'insertados 3 (Ana, Pedro y la nueva) de los cuales 2 «ya existían» (Ana y Pedro)', { i: r.datos.insertados, y: r.datos.yaExistian });
  ok((r.datos.errores || []).length === 3 && [3, 4, 5].every((f) => hayError(r, f) && ES_AJENO.test(hayError(r, f).error)),
    'las filas 3, 4 y 5 quedan como error «Correo ya usado por otra persona»', r.datos.errores);
  ok(!(r.datos.errores || []).some((e) => /Falta la cédula/.test(e.error)), 'la fila sin cédula dice lo del correo, no «Falta la cédula»', r.datos.errores);
  ok(await contarCargos(ana.id, 'coordinador_organizaciones') === 1, 'Ana tiene su cargo nuevo (la misma persona se une como siempre)');
  ok(await contarCargos(puntos.id, 'coordinador_organizaciones') === 1, 'Pedro (cédula con puntos) también');
  ok(await contarCargos(luisSinCedula.id, 'coordinador_organizaciones') === 0, 'Luis (cuenta sin cédula) NO recibió ningún cargo');
  ok(!(await cuentaDe(C(9))) && !(await cuentaDe(C(10))), 'y no se creó ninguna cuenta con esas cédulas ajenas');
  ok(await cuentaDe(C(11)) && (await contarCuentas()) === cuentasAntes + 1, 'la persona realmente nueva sí se creó (una cuenta más)');
  ok(r.datos.errores.length === 3 && r.datos.insertados === 3, 'el resto del archivo siguió pese a los errores');

  r = await importar('/territorial/estructura/importar-excel', [
    FILA({ Nombre: 'Primera', 'Número de identificación': C(20), Email: E(20) }),     // fila 2: crea
    FILA({ Nombre: 'Segunda', 'Número de identificación': C(21), Email: E(20) }),     // fila 3: mismo correo dentro del archivo
    FILA({ Nombre: 'Tercera', 'Número de identificación': C(22), Email: E(22) })      // fila 4: crea
  ], adminSesion);
  ok(r.datos.insertados === 2 && r.datos.yaExistian === 0 && (r.datos.errores || []).length === 1 && hayError(r, 3) && ES_AJENO.test(hayError(r, 3).error),
    'dos filas del MISMO archivo con el mismo correo y distinta cédula: la segunda es error y la tercera entra', r.datos);
  ok(await cuentaDe(C(20)) && !(await cuentaDe(C(21))) && await cuentaDe(C(22)), 'quedan las cuentas 20 y 22, y no la 21');

  r = await importar('/territorial/estructura/importar-excel', [
    FILA({ Nombre: 'Ana Otra Vez', 'Número de identificación': C(1) })   // la misma cédula, sin correo, y ya tiene ese cargo
  ], adminSesion);
  ok((r.datos.errores || []).length === 1 && /ya tiene ese cargo/.test(r.datos.errores[0].error), 'lo de siempre sigue: «ya tiene ese cargo» (no se duplica)', r.datos.errores);

  /* ================================================================ importar testigos */
  console.log('\n[C. Importar testigos por Excel]');
  const luisT = await cuenta('Marta Sin Cedula', 'lider', { cedula: null, email: E(40) });
  const marcos = await cuenta('Marcos Existente', 'lider', { cedula: C(41), email: E(41) });
  const T = (extra) => ({ Puesto: 'Puesto Prueba 160', Teléfono: '3071600160', ...extra });
  const cuentasAntesT = await contarCuentas();
  r = await importar('/territorial/testigos/importar-excel', [
    T({ Nombre: 'Marcos Existente', 'Número de identificación': C(41), Email: E(41), Mesa: '1' }),    // fila 2: misma persona
    T({ Nombre: 'Intruso Testigo', 'Número de identificación': C(42), Email: E(41), Mesa: '2' }),      // fila 3: correo de Marcos
    T({ Nombre: 'Sin Cedula', Email: E(40), Mesa: '3' }),                                              // fila 4: correo de una cuenta sin cédula
    T({ Nombre: 'Testigo Nuevo', 'Número de identificación': C(43), Email: E(43), Mesa: '4' })         // fila 5: nuevo
  ], adminSesion);
  ok(r.status === 200 && r.datos.insertados === 2 && r.datos.yaExistian === 1, 'insertados 2 (Marcos y el nuevo), de los cuales 1 «ya existía» (Marcos)', { i: r.datos.insertados, y: r.datos.yaExistian, e: r.datos.errores });
  ok((r.datos.errores || []).length === 2 && [3, 4].every((f) => hayError(r, f) && ES_AJENO.test(hayError(r, f).error)), 'las filas 3 y 4: «Correo ya usado por otra persona»', r.datos.errores);
  ok(await contarCargos(marcos.id, 'testigo') === 1 && await contarCargos(luisT.id, 'testigo') === 0, 'Marcos quedó como testigo y la cuenta sin cédula no');
  ok(!(await cuentaDe(C(42))) && (await contarCuentas()) === cuentasAntesT + 1, 'ninguna cuenta ajena creada: solo la del testigo nuevo');

  /* ================================================================ POST /estructura (testigo, uno por uno) */
  console.log('\n[D. «Agregar a la estructura», un testigo]');
  const CUERPO = (extra) => ({ cargo: 'testigo', nombre: 'Testigo Manual', telefono: '3081600160', puesto_votacion: 'Puesto Manual 160', departamento_votacion: 'Caldas', municipio_votacion: 'Manizales', tipo_testigo: 'mesa', ...extra });
  const cuentasAntesM = await contarCuentas();
  r = await pedir('POST', '/territorial/estructura', { json: CUERPO({ numero_identificacion: C(51), email: E(1), mesa_votacion: '7' }), usuario: adminSesion });
  ok(r.status === 400 && ES_AJENO.test((r.datos || {}).error || ''), 'cédula nueva con el correo de Ana: 400 «Correo ya usado por otra persona»', r);
  ok(!(await cuentaDe(C(51))) && (await contarCargos(ana.id, 'testigo')) === 0, 'no se creó la cuenta ni se le puso el cargo a Ana');
  r = await pedir('POST', '/territorial/estructura', { json: CUERPO({ numero_identificacion: C(1), email: E(1), mesa_votacion: '8' }), usuario: adminSesion });
  ok(r.status === 200 && r.datos && r.datos.ok && r.datos.usuarioId === ana.id, 'la cédula y el correo de Ana: se le agrega la capacidad de testigo a SU cuenta', r);
  r = await pedir('POST', '/territorial/estructura', { json: CUERPO({ numero_identificacion: C(52), email: E(52), mesa_votacion: '9' }), usuario: adminSesion });
  ok(r.status === 200 && r.datos && r.datos.ok, 'un testigo realmente nuevo se crea como siempre', r);
  ok((await contarCuentas()) === cuentasAntesM + 1, 'y es una sola cuenta más');

  /* ================================================================ lo que ve quien importa */
  console.log('\n[E. Las pantallas]');
  const fs = require('fs');
  const tHtml = fs.readFileSync(require('path').join(__dirname, '../public/territorial.html'), 'utf8');
  const tgHtml = fs.readFileSync(require('path').join(__dirname, '../public/testigos.html'), 'utf8');
  ok(/yaExistian/.test(tHtml) && /ya existía\(n\)/.test(tHtml), 'Estructura: el resumen cuenta las que «ya existía(n)» aparte de las creadas');
  ok(/yaExistian/.test(tgHtml) && /ya existía\(n\)/.test(tgHtml), 'Testigos: igual');

  servidor.close();
  await pool.end();
  console.log(fallos ? `\n${fallos} FALLA(S)` : '\nTodo en orden: 0 fallas.');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
