const pool = require('../db');

async function listarTodos() {
  const [rows] = await pool.query(
    'SELECT id, nombre, creado_en FROM sectores ORDER BY nombre ASC'
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query('SELECT id, nombre, creado_en FROM sectores WHERE id = ?', [id]);
  return rows[0];
}

async function buscarPorNombre(nombre) {
  const [rows] = await pool.query('SELECT id FROM sectores WHERE nombre = ?', [nombre]);
  return rows[0];
}

async function crear(nombre) {
  const [result] = await pool.query('INSERT INTO sectores (nombre) VALUES (?)', [nombre]);
  return result.insertId;
}

async function actualizar(id, nombre) {
  await pool.query('UPDATE sectores SET nombre = ? WHERE id = ?', [nombre, id]);
}

// Antes de dejar borrar un sector, hay que confirmar que ningún cliente lo
// esté usando — si no, quedarían clientes con un rubro_id "huérfano".
async function estaEnUso(id) {
  const [rows] = await pool.query('SELECT COUNT(*) AS total FROM clientes WHERE rubro_id = ?', [id]);
  return rows[0].total > 0;
}

async function eliminar(id) {
  await pool.query('DELETE FROM sectores WHERE id = ?', [id]);
}

module.exports = { listarTodos, buscarPorId, buscarPorNombre, crear, actualizar, estaEnUso, eliminar };