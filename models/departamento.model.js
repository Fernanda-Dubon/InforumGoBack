const pool = require('../db');

async function listarTodos() {
  const [rows] = await pool.query(
    'SELECT id, nombre, descripcion, creado_en FROM departamentos ORDER BY nombre'
  );
  return rows;
}

async function crear(nombre, descripcion, jefeUsuarioId) {
  const [result] = await pool.query(
    'INSERT INTO departamentos (nombre, descripcion, jefe_usuario_id) VALUES (?, ?, ?)',
    [nombre, descripcion || null, jefeUsuarioId || null]
  );
  return result.insertId;
}

async function actualizar(id, nombre, descripcion, jefeUsuarioId) {
  await pool.query(
    'UPDATE departamentos SET nombre = ?, descripcion = ?, jefe_usuario_id = ? WHERE id = ?',
    [nombre, descripcion || null, jefeUsuarioId || null, id]
  );
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT d.id, d.nombre, d.descripcion, d.creado_en,
            d.jefe_usuario_id, u.nombre AS jefe_nombre
     FROM departamentos d
     LEFT JOIN usuarios u ON u.id = d.jefe_usuario_id
     WHERE d.id = ?`,
    [id]
  );
  return rows[0];
}

//Para cuando se importa de excel, se evita duplicados
async function buscarPorNombre(nombre) {
  const [rows] = await pool.query('SELECT id, nombre FROM departamentos WHERE nombre = ?', [nombre]);
  return rows[0];
}

async function eliminar(id) {
  await pool.query('DELETE FROM departamentos WHERE id = ?', [id]);
}

// Departamentos donde este usuario es el jefe (jefe_usuario_id).
// Se usa para que un "Jefe de área" solo vea/apruebe solicitudes de su equipo.
async function listarPorJefe(usuarioId) {
  const [rows] = await pool.query(
    'SELECT id, nombre FROM departamentos WHERE jefe_usuario_id = ?',
    [usuarioId]
  );
  return rows;
}

//r.nombre IN ('Jefe de área', 'RRHH', 'Admin') AND
async function listarPosiblesJefes() {
  const [rows] = await pool.query(
    `SELECT u.id, u.nombre, u.email, r.nombre AS rol_nombre
     FROM usuarios u
     JOIN roles r ON r.id = u.rol_id
     WHERE u.activo = 1  
     ORDER BY u.nombre`
  );
  return rows;
}
module.exports = { 
  listarTodos, 
  buscarPorId, 
  buscarPorNombre,
  crear, 
  actualizar, 
  eliminar, 
  listarPosiblesJefes,
  listarPorJefe 
};