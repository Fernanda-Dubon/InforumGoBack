const pool = require('../db');

// expira_en se calcula con el reloj de la propia base de datos (NOW()), no
// con un Date de JavaScript — así coincide siempre con creado_en
// (CURRENT_TIMESTAMP), sin importar en qué zona horaria corra el servidor
// de Node. Antes se calculaba en JS y mysql2 lo guardaba usando la hora
// LOCAL del proceso de Node en vez de UTC, lo que dejaba el enlace vencido
// desde el momento en que se creaba si el servidor no corría en UTC.
async function crear(usuarioId, token, horasValidez = 1) {
  const [result] = await pool.query(
    'INSERT INTO tokens_recuperacion (usuario_id, token, expira_en) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))',
    [usuarioId, token, horasValidez]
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

// La comparación de vencimiento se hace en SQL (expira_en > NOW()), con el
// reloj de la propia base de datos — nunca comparando fechas en JavaScript,
// para no depender de la zona horaria del servidor de Node.
async function esValido(token) {
  const [rows] = await pool.query(
    'SELECT 1 FROM tokens_recuperacion WHERE token = ? AND usado = 0 AND expira_en > NOW() LIMIT 1',
    [token]
  );
  return rows.length > 0;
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

module.exports = { crear, buscarPorToken, esValido, marcarComoUsado, invalidarTokensDeUsuario };