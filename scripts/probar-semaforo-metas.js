#!/usr/bin/env node
// scripts/probar-semaforo-metas.js — ORDEN 181: pruebas unitarias de lib/semaforoMetas.js (sin base de datos).
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const S = require('../lib/semaforoMetas');
let fallos = 0;
const ok = (c, m) => { if (!c) { fallos++; console.error('  ✗ ' + m); } else console.log('  ✓ ' + m); };
const eq = (a, b, m) => ok(a === b, `${m} (obtuvo ${JSON.stringify(a)}, esperaba ${JSON.stringify(b)})`);

console.log('Copia del navegador idéntica');
const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(path.join(__dirname, '..', f))).digest('hex');
eq(md5('lib/semaforoMetas.js'), md5('public/js/semaforo-metas.js'), 'public/js/semaforo-metas.js es copia exacta');

console.log('Tabla de cortes (elección 2027-10-25; corte vigente = último hito alcanzado, orden 186)');
const E = '2027-10-25';
const pct = (hoy) => S.corteVigente(hoy, E).pct;
eq(pct('2026-11-25'), 10, '11 meses antes → 10 %');
eq(pct('2026-12-24'), 10, 'un día antes del hito de 10 meses → 10 % (primer corte)');
eq(pct('2026-12-25'), 10, '10 meses justos → 10 %');
eq(pct('2027-01-10'), 10, '9,5 meses antes → 10 %');
eq(pct('2027-01-25'), 20, 'día exacto del hito de 9 meses → 20 %');
eq(pct('2027-02-24'), 20, 'día anterior al hito de 8 meses → 20 %');
eq(pct('2027-02-25'), 30, 'día exacto del hito de 8 meses → 30 %');
eq(pct('2027-03-01'), 30, 'ejemplo: 7 m 24 d (ya pasó el hito de 8, no el de 7) → 30 %');
eq(S.corteVigente('2027-03-01', E).etiqueta, 'febrero 2027', 'etiqueta «febrero 2027» (mes del hito alcanzado)');
eq(pct('2027-03-24'), 30, '2027-03-24 → 30 %');
eq(pct('2027-03-25'), 40, '2027-03-25 (hito de 7 meses) → 40 %');
eq(pct('2027-07-25'), 80, '3 meses → 80 %');
eq(pct('2027-08-24'), 80, 'día anterior al hito de 2 meses → 80 %');
eq(pct('2027-08-25'), 90, '2 meses → 90 %');
eq(pct('2027-09-24'), 90, 'día anterior a la fecha límite → 90 %');
eq(pct('2027-09-25'), 100, '2027-09-25 (1 mes, fecha límite) → 100 %');
eq(pct('2027-10-25'), 100, 'el día de la elección → 100 %');
eq(pct('2027-11-30'), 100, 'después de la elección → 100 %');
eq(S.corteVigente('2027-03-01', E).fecha_limite, '2027-09-25', 'fecha límite = elección − 30 días');
const sf = S.corteVigente('2027-03-01', null);
ok(sf.sin_fecha && sf.pct === 100, 'sin fecha → 100 %');

console.log('Colores en los bordes (meta 100, 100 % del corte, 12 verificados por cada 1 = sin pasar verificación no aplica)');
const corte100 = S.corteVigente('2027-10-01', E);
const col = (v) => S.calcularSemaforo({ meta: 100, verificados: v, sin_verificar: 0, corte: corte100 }).color;
eq(col(59), 'rojo', '59 % rojo'); eq(col(60), 'amarillo', '60 % amarillo'); eq(col(89), 'amarillo', '89 % amarillo'); eq(col(90), 'verde', '90 % verde');
eq(col(150), 'verde', '150 % verde');

console.log('Meta al corte y avance');
const s40 = S.calcularSemaforo({ meta: 300, verificados: 108, sin_verificar: 0, corte: S.corteVigente('2027-03-25', E) });
eq(s40.meta_al_corte, 120, 'meta al corte 120 de 300 (40 %)'); eq(s40.color, 'verde', '108/120 = 90 % verde');
eq(S.textoCorte(s40), 'Corte de marzo 2027: 40 % · meta al corte 120 de 300', 'texto de corte');
eq(S.calcularSemaforo({ meta: 7, verificados: 0, sin_verificar: 0, corte: S.corteVigente('2026-12-25', E) }).meta_al_corte, 1, 'ceil: 10 % de 7 = 1');

console.log('Rojo por verificación');
const v = (ver, sin, meta = 10) => S.calcularSemaforo({ meta, verificados: ver, sin_verificar: sin, corte: corte100 });
eq(v(40, 11, 10).color, 'rojo', '11 de 51 sin verificar (21,6 %) → rojo aunque pase la meta');
eq(v(40, 10, 10).color, 'verde', '10 de 50 (20 %) exacto → no es «más del 20 %» → verde');
eq(v(3, 1, 3).color, 'verde', 'con 4 votantes no aplica la regla');
eq(v(3, 2, 3).color, 'rojo', 'con 5 votantes y 40 % sin verificar → rojo');
eq(v(40, 11).motivo, S.MOTIVO_SIN_VERIFICAR, 'motivo «Más del 20 % …»');

console.log('Sin meta y sin fecha');
eq(S.calcularSemaforo({ meta: 0, verificados: 9, sin_verificar: 0, corte: corte100 }).color, 'sin_meta', 'meta 0 → gris');
const g = S.calcularSemaforo({ meta: 100, verificados: 50, sin_verificar: 0, corte: sf });
ok(g.meta_al_corte === 100 && g.aviso === S.AVISO_SIN_FECHA, 'sin fecha: contra 100 % y con aviso');

console.log('Verificado');
ok(S.esVotanteVerificado({ puesto_votacion: 'X', mesa_votacion: 3, datos_verificados: 0 }), 'puesto y mesa');
ok(!S.esVotanteVerificado({ puesto_votacion: 'X', mesa_votacion: null, datos_verificados: 0 }), 'sin mesa no');
ok(S.esVotanteVerificado({ puesto_votacion: '', mesa_votacion: null, datos_verificados: 1 }), 'datos_verificados = 1 sí');
console.log(fallos ? `\n${fallos} FALLO(S)` : '\nTODO OK');
process.exit(fallos ? 1 : 0);
