const pool = require('../db');

async function obtener() {
  const [rows] = await pool.query('SELECT dias_alerta_sin_seguimiento FROM configuracion_comercial WHERE id = 1'); //Solo existe id=1
  return rows[0]; //Devuelve un objeto, sino hay filas sería undefined
}

async function actualizar(dias) {
  await pool.query('UPDATE configuracion_comercial SET dias_alerta_sin_seguimiento = ? WHERE id = 1', [dias]);
}

module.exports = { obtener, actualizar };