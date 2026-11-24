// Migración: medio día de vacaciones.
//  1) solicitudes_vacaciones.dias_solicitados pasa de INT a DECIMAL(4,1) (para guardar 0.5, 1.5, ...).
//  2) solicitudes_vacaciones.medio_dia ('AM' | 'PM', NULL = día completo): qué mitad del día se toma.
//  3) vacaciones_ajustes.dias pasa de INT a DECIMAL(5,1) (para rebajar medio día en la cuenta de vacaciones).
// Los datos que ya existen NO cambian: un 3 queda como 3.0 y todas las solicitudes existentes quedan como día completo (NULL).
// Se puede ejecutar más de una vez: lo que ya está hecho no se vuelve a tocar.
// IMPORTANTE: ejecutarlo ANTES de iniciar el servidor con esta versión del código.
//
//   node scripts/agregar-medio-dia-vacaciones.js

require('dotenv').config();
const pool = require('../db');

async function tipoColumna(tabla, columna) {
  const [rows] = await pool.query(`SHOW COLUMNS FROM ${tabla} LIKE ?`, [columna]);
  return rows.length ? rows[0].Type.toLowerCase() : null;
}

async function resumen() {
  const [[a]] = await pool.query('SELECT COUNT(*) AS filas, COALESCE(SUM(dias_solicitados),0) AS suma FROM solicitudes_vacaciones');
  const [[b]] = await pool.query('SELECT COUNT(*) AS filas, COALESCE(SUM(dias),0) AS suma FROM vacaciones_ajustes');
  return { solicitudes: { filas: a.filas, suma_dias: Number(a.suma) }, ajustes: { filas: b.filas, suma_dias: Number(b.suma) } };
}

(async () => {
  const antes = await resumen();
  console.log('ANTES  ', JSON.stringify(antes));

  if ((await tipoColumna('solicitudes_vacaciones', 'dias_solicitados')) !== 'decimal(4,1)') {
    await pool.query('ALTER TABLE solicitudes_vacaciones MODIFY dias_solicitados DECIMAL(4,1) NOT NULL');
    console.log('solicitudes_vacaciones.dias_solicitados -> DECIMAL(4,1)');
  } else console.log('solicitudes_vacaciones.dias_solicitados ya era DECIMAL(4,1).');

  if ((await tipoColumna('solicitudes_vacaciones', 'medio_dia')) === null) {
    await pool.query("ALTER TABLE solicitudes_vacaciones ADD COLUMN medio_dia ENUM('AM','PM') NULL AFTER dias_solicitados");
    console.log("solicitudes_vacaciones.medio_dia creada (NULL = día completo).");
  } else console.log('solicitudes_vacaciones.medio_dia ya existía.');

  if ((await tipoColumna('vacaciones_ajustes', 'dias')) !== 'decimal(5,1)') {
    await pool.query('ALTER TABLE vacaciones_ajustes MODIFY dias DECIMAL(5,1) NOT NULL');
    console.log('vacaciones_ajustes.dias -> DECIMAL(5,1)');
  } else console.log('vacaciones_ajustes.dias ya era DECIMAL(5,1).');

  const despues = await resumen();
  console.log('DESPUÉS', JSON.stringify(despues));
  const igual = JSON.stringify(antes) === JSON.stringify(despues);
  console.log(igual ? 'OK: las filas y la suma de días son exactamente las mismas.' : 'ATENCIÓN: los totales cambiaron, revisar.');
  process.exit(igual ? 0 : 1);
})().catch(err => { console.error('Error:', err.message); process.exit(1); });
