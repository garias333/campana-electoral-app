#!/usr/bin/env node
// scripts/probar-semaforo-metas-pantallas.js — ORDEN 181: el semáforo por cortes y votantes verificados, de punta a punta por HTTP
// (rutas reales): /api/coordinador/mis-lideres, /api/territorial/estructura y el aviso de «sin fecha». Base desechable `simulada…`.
//   DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=root DB_PASSWORD= DB_NAME=simulada181 node scripts/probar-semaforo-metas-pantallas.js
require('dotenv').config();
if (!/^(simulada|prueba)/i.test(process.env.DB_NAME || '')) { console.error('Me niego: DB_NAME debe empezar por simulada o prueba.'); process.exit(2); }
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba';
process.env.LICENCIA_DOMINIO = 'campana.prueba';
process.env.CATALOGO_DB = 'catalogo_prueba_inexistente';
const http = require('http');
const pool = require('../config/db');
const S = require('../lib/semaforoMetas');
const { sembrar, crearApp, CLAVE_CORREO, CLAVE_ADMIN } = require('./fixtures/coordinadores-celular');

let fallos = 0;
const ok = (c, m, x) => { if (c) console.log('  ok   ' + m); else { fallos++; console.log('  FALLA ' + m + (x !== undefined ? ' → ' + JSON.stringify(x).slice(0, 300) : '')); } };
const q = async (sql, p) => (await pool.query(sql, p))[0];
let base = '';
function cliente() {
  let cookie = '';
  return async (m, ruta, cuerpo) => {
    const h = { 'Content-Type': 'application/json' }; if (cookie) h.Cookie = cookie;
    const r = await fetch(base + ruta, { method: m, headers: h, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const set = r.headers.getSetCookie ? r.headers.getSetCookie() : []; if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch (_) { /* */ }
    return { status: r.status, datos: d };
  };
}
const fechaEn = (meses, dias) => { const h = S.hoyBogota(); const [y, m, d] = h.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + meses, d + dias)).toISOString().slice(0, 10); };

(async () => {
  const servidor = http.createServer(crearApp(pool));
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
  const { ids, votantes } = await sembrar(pool);

  // Verificación: Diego 9/9 con puesto y mesa; Beto 3 con puesto y mesa (2 sin); Ana 4 con datos_verificados (3 sin) — Sara sus 2 sin verificar.
  for (const v of votantes.diego) await q("UPDATE votantes SET puesto_votacion = 'Puesto 1', mesa_votacion = 4 WHERE id = ?", [v]);
  for (const v of votantes.beto.slice(0, 3)) await q("UPDATE votantes SET puesto_votacion = 'Puesto 1', mesa_votacion = 2 WHERE id = ?", [v]);
  await q("UPDATE votantes SET puesto_votacion = 'Solo puesto' WHERE id = ?", [votantes.beto[3]]);          // puesto sin mesa: NO verificado
  for (const v of [...votantes.ana.slice(0, 2), ...votantes.sara]) await q('UPDATE votantes SET datos_verificados = 1 WHERE id = ?', [v]);

  const marta = cliente();
  let r = await marta('POST', '/api/auth/login', { email: 'marta@ejemplo.co', password: CLAVE_CORREO });
  ok(r.status === 200, 'Marta entra');

  console.log('\n[1] Elección a 10 días (corte 100 %)');
  await q('UPDATE configuracion_campana SET fecha_eleccion = ? WHERE id = 1', [fechaEn(0, 10)]);
  r = await marta('GET', '/api/coordinador/mis-lideres');
  const d = r.datos; const por = (n) => d.miembros.find((m) => m.nombre.startsWith(n));
  const diego = por('Diego'); const beto = por('Beto'); const ana = por('Ana'); const carla = por('Carla'); const sara = por('Sara');
  ok(diego.verificados === 9 && diego.meta_al_corte === 10 && diego.semaforo === 'verde', 'Diego: 9 verificados de 10 al corte → verde', diego.sem);
  ok(beto.verificados === 3 && beto.sin_verificar === 2 && beto.semaforo === 'rojo' && beto.motivo === S.MOTIVO_SIN_VERIFICAR, 'Beto: 3 verificados; 2 de 5 sin verificar (40 %) → rojo por verificación', beto.sem);
  ok(ana.registros === 7 && ana.verificados === 4 && ana.semaforo === 'rojo', 'Ana: 7 registros (con Sara), 4 verificados → rojo', ana.sem);
  ok(carla.semaforo === 'sin_meta', 'Carla sin meta → gris');
  ok(sara.rol === 'sublider' && sara.sem === null && sara.semaforo === null && sara.sin_semaforo === true && sara.registros === 2, 'Sara (sublíder, orden 188): SIN semáforo ni meta, pero conserva sus 2 registros', sara);
  ok(d.corte.pct === 100 && d.corte.fecha_limite === fechaEn(0, -20), 'corte 100 % y fecha límite = elección − 30 días', d.corte);
  const sc = d.semaforo;
  ok(sc.meta === 70 && sc.verificados === 16, 'coordinador: meta 70 = suma de sus líderes; 16 verificados de la rama', sc);
  ok(sc.color === 'rojo' && d.resumen.compromiso_total === 70, 'coordinador en rojo (16/70)');
  ok(JSON.stringify(d.reglas).includes('Verde ≥ 90 %'), 'las reglas llevan la leyenda');

  console.log('\n[2] Elección a 7 meses y 24 días (corte 30 %)');
  await q('UPDATE configuracion_campana SET fecha_eleccion = ? WHERE id = 1', [fechaEn(7, 24)]);
  r = await marta('GET', '/api/coordinador/mis-lideres');
  const d2 = r.datos; const di2 = d2.miembros.find((m) => m.nombre.startsWith('Diego'));
  ok(d2.corte.pct === 30 && di2.meta_al_corte === 3 && di2.semaforo === 'verde' && di2.porcentaje === 300, 'corte 30 % (orden 186): Diego meta al corte 3 → 9/3 verde (300 %)', di2.sem);

  console.log('\n[3] Sin fecha de elecciones');
  await q('UPDATE configuracion_campana SET fecha_eleccion = NULL WHERE id = 1');
  r = await marta('GET', '/api/coordinador/mis-lideres');
  const d3 = r.datos; const di3 = d3.miembros.find((m) => m.nombre.startsWith('Diego'));
  ok(d3.corte.sin_fecha && di3.meta_al_corte === 10 && di3.sem.aviso === S.AVISO_SIN_FECHA, 'se mide contra la meta total y trae el aviso', di3.sem);

  console.log('\n[4] Estructura (escritorio) trae lo mismo');
  await q('UPDATE configuracion_campana SET fecha_eleccion = ? WHERE id = 1', [fechaEn(0, 10)]);
  const admin = cliente();
  r = await admin('POST', '/api/auth/login', { email: 'admin.ej@ejemplo.co', password: CLAVE_ADMIN });
  r = await admin('GET', '/api/territorial/estructura');
  ok(r.status === 200 && Array.isArray(r.datos), 'estructura responde', r.status);
  const filas = r.datos; const f = (id, cargo) => filas.find((x) => x.usuario_id === id && x.cargo === cargo);
  const fm = f(ids.coord1, 'coordinador'); const fd = f(ids.diego, 'lider'); const fb = f(ids.beto, 'lider');
  ok(fd.sem.color === 'verde' && fd.sem.verificados === 9, 'estructura: Diego verde con 9 verificados', fd.sem);
  ok(fb.sem.color === 'rojo' && fb.sem.motivo === S.MOTIVO_SIN_VERIFICAR, 'estructura: Beto rojo por verificación', fb.sem);
  ok(fm.sem.meta === 70 && fm.sem.verificados === 16, 'estructura: coordinador meta 70 y 16 verificados', fm.sem);
  ok(f(ids.carla, 'lider').sem.color === 'sin_meta', 'estructura: Carla gris');

  await pool.end(); servidor.close();
  console.log(fallos ? `\n${fallos} FALLO(S)` : '\nTODO OK');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
