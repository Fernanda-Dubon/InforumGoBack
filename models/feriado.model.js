const pool = require('../db');

//Trae todos los feriados
async function listarTodos() {
  const [rows] = await pool.query('SELECT * FROM feriados ORDER BY fecha ASC');
  return rows;
}

// Devuelve un Set con las fechas (YYYY-MM-DD) de los feriados dentro de un rango.
// Se usa para excluirlos del conteo de días laborables de una solicitud.
async function listarFechasEnRango(fechaInicio, fechaFin) {
  const [rows] = await pool.query(
    'SELECT fecha FROM feriados WHERE fecha BETWEEN ? AND ?',
    [fechaInicio, fechaFin]
  );
  return new Set(rows.map(r => r.fecha.toISOString().substring(0, 10)));
}

// Feriados que caen exactamente en alguna de las fechas indicadas (AAAA-MM-DD), con su nombre.
async function buscarEnFechas(fechas) {
  const [rows] = await pool.query('SELECT fecha, nombre FROM feriados WHERE fecha IN (?)', [fechas]);
  return rows;
}

async function crear(fecha, nombre) {
  const [result] = await pool.query('INSERT INTO feriados (fecha, nombre) VALUES (?, ?)', [fecha, nombre]);
  return result.insertId;
}

async function eliminar(id) {
  const [result] = await pool.query('DELETE FROM feriados WHERE id = ?', [id]);
  return result.affectedRows > 0;
}

module.exports = { 
  listarTodos, 
  listarFechasEnRango, 
  buscarEnFechas,
  crear, 
  eliminar 
};