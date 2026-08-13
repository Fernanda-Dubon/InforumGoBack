const pool = require('../db');

async function listarTodos() {
  const [rows] = await pool.query(
    'SELECT id, nombre, descripcion, creado_en FROM departamentos ORDER BY nombre'
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    'SELECT id, nombre, descripcion, creado_en FROM departamentos WHERE id = ?',
    [id]
  );
  return rows[0];
}

async function crear(nombre, descripcion) {
  const [result] = await pool.query(
    'INSERT INTO departamentos (nombre, descripcion) VALUES (?, ?)',
    [nombre, descripcion || null]
  );
  return result.insertId;
}

async function actualizar(id, nombre, descripcion) {
  await pool.query(
    'UPDATE departamentos SET nombre = ?, descripcion = ? WHERE id = ?',
    [nombre, descripcion || null, id]
  );
}

async function eliminar(id) {
  await pool.query('DELETE FROM departamentos WHERE id = ?', [id]);
}

module.exports = { listarTodos, buscarPorId, crear, actualizar, eliminar };