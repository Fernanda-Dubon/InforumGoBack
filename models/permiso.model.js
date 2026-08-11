const pool = require('../db');

async function listarTodos() {
  const [rows] = await pool.query(
    'SELECT id, codigo, modulo, descripcion FROM permisos ORDER BY modulo, id'
  );
  return rows;
}

module.exports = { listarTodos };