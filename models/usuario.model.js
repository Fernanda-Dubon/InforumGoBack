const pool = require('../db'); // tu conexión/pool de MySQL

async function buscarPorEmail(email) {
  const [rows] = await pool.query(
    'SELECT * FROM usuarios WHERE email = ?',
    [email]
  );
  return rows[0]; // undefined si no existe
}

module.exports = { buscarPorEmail };