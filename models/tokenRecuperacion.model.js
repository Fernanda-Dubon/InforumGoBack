const pool = require('../db');

async function crear(usuarioId, token, expiraEn) {
  const [result] = await pool.query(
    'INSERT INTO tokens_recuperacion (usuario_id, token, expira_en) VALUES (?, ?, ?)',
    [usuarioId, token, expiraEn]
  );
  return result.insertId;
}

async function buscarPorToken(token) {
  const [rows] = await pool.query(
    'SELECT * FROM tokens_recuperacion WHERE token = ?',
    [token]
  );
  return rows[0];
}

async function marcarComoUsado(id) {
  await pool.query('UPDATE tokens_recuperacion SET usado = 1 WHERE id = ?', [id]);
}

// Antes de crear un token nuevo, se invalidan los anteriores del mismo
// usuario que sigan sin usarse — así un enlace viejo nunca queda "vivo" al
// mismo tiempo que uno nuevo.
async function invalidarTokensDeUsuario(usuarioId) {
  await pool.query('UPDATE tokens_recuperacion SET usado = 1 WHERE usuario_id = ? AND usado = 0', [usuarioId]);
}

module.exports = { crear, buscarPorToken, marcarComoUsado, invalidarTokensDeUsuario };