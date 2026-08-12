const pool = require('../db'); //El pool es el que conecta con mi DB

async function buscarPorEmail(email) {
  const [rows] = await pool.query(
    'SELECT * FROM usuarios WHERE email = ?',
    [email]
  );
  return rows[0];
}

async function listarTodos() {
  const [rows] = await pool.query(
    `SELECT u.id, u.nombre, u.email, u.activo, u.creado_en,
            r.id AS rol_id, r.nombre AS rol_nombre
     FROM usuarios u
     LEFT JOIN roles r ON r.id = u.rol_id
     ORDER BY u.creado_en DESC`
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT u.id, u.nombre, u.email, u.activo, u.creado_en,
            r.id AS rol_id, r.nombre AS rol_nombre
     FROM usuarios u
     LEFT JOIN roles r ON r.id = u.rol_id
     WHERE u.id = ?`,
    [id]
  );
  return rows[0];
}

async function crear(nombre, email, passwordHash, rolId) {
  const [result] = await pool.query(
    'INSERT INTO usuarios (nombre, email, password_hash, rol_id, activo) VALUES (?, ?, ?, ?, 1)',
    [nombre, email, passwordHash, rolId]
  );
  return result.insertId;
}

async function actualizar(id, nombre, email, rolId) {
  await pool.query(
    'UPDATE usuarios SET nombre = ?, email = ?, rol_id = ? WHERE id = ?',
    [nombre, email, rolId, id]
  );
}

async function actualizarPassword(id, passwordHash) {
  await pool.query(
    'UPDATE usuarios SET password_hash = ? WHERE id = ?',
    [passwordHash, id]
  );
}

async function actualizarEstado(id, activo) {
  await pool.query('UPDATE usuarios SET activo = ? WHERE id = ?', [activo, id]);
}

async function eliminar(id) {
  await pool.query('DELETE FROM usuarios WHERE id = ?', [id]);
}

//Función para obtener los permisos de rol y utilizarlos al logearse
async function obtenerPermisosPorRol(rolId) {
  if (!rolId) return [];

  const [rows] = await pool.query(
    `SELECT p.codigo
     FROM roles_permisos rp
     JOIN permisos p ON p.id = rp.permiso_id
     WHERE rp.rol_id = ?`,
    [rolId]
  );

  return rows.map(r => r.codigo); // ej: ['empleados.crear', 'empleados.ver', ...]
}

module.exports = {
  buscarPorEmail,
  listarTodos,
  buscarPorId,
  crear,
  actualizar,
  actualizarPassword,
  actualizarEstado,
  eliminar,
  obtenerPermisosPorRol
};

