#!/usr/bin/env node
// scripts/contar-tipos-no-corresponden.js — ORDEN 204. SOLO LEE. Cuenta, en la instalación de la carpeta actual (su .env), los «Tipo (opcional)» guardados
// y cuántos no corresponden al perfil de la persona (con la lista de la campaña, o la de fábrica si todavía no existe la tabla). Sin nombres ni cédulas.
// USO: cd /home/<usuario>/htdocs/<dominio> && node /ruta/a/la/Base/scripts/contar-tipos-no-corresponden.js
'use strict';
const path = require('path');
const aqui = (m) => require(require.resolve(m, { paths: [process.cwd()] }));
aqui('dotenv').config({ path: path.join(process.cwd(), '.env') });
const mysql = aqui('mysql2/promise');
const Reglas = require('../public/js/tipos-perfil-reglas.js');
const { listar } = require('../lib/tiposPerfil');

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: process.env.DB_PORT || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  const tipos = await listar(db);
  const [filas] = await db.query(`SELECT e.cargo, u.tipo_cargo AS tipo, COUNT(*) AS n FROM estructura e JOIN usuarios u ON u.id = e.usuario_id
    WHERE e.cargo <> 'testigo' AND u.tipo_cargo IS NOT NULL AND u.tipo_cargo <> '' GROUP BY e.cargo, u.tipo_cargo ORDER BY e.cargo, u.tipo_cargo`);
  let no = 0;
  console.log(`== ${process.env.DB_NAME}`);
  for (const f of filas) {
    const vale = Reglas.vale(tipos, f.cargo, f.tipo);
    if (!vale) no += Number(f.n);
    console.log(`  ${f.cargo} · ${f.tipo}: ${f.n}${vale ? '' : '   <- no corresponde'}`);
  }
  console.log(`  NO CORRESPONDEN: ${no}`);
  await db.end();
})().catch((e) => { console.error(process.cwd() + ': ' + (e.code || e.message)); process.exit(1); });
