const pool = require('../db'); //El pool es el que conecta con mi DB

async function buscarPorEmail(email) {
  const [rows] = await pool.query(
    `SELECT u.*, r.nombre AS rol_nombre
     FROM usuarios u
     LEFT JOIN roles r ON r.id = u.rol_id
     WHERE u.email = ?`,
    [email]
  );
  return rows[0];
}

async function listarTodos() {
  const [rows] = await pool.query(
    `SELECT u.id, u.nombre, u.email, u.activo, u.creado_en, u.debe_cambiar_password,
            r.id AS rol_id, r.nombre AS rol_nombre,
            u.empleado_id, e.nombre_completo AS empleado_nombre
     FROM usuarios u
     LEFT JOIN roles r ON r.id = u.rol_id
     LEFT JOIN empleados e ON e.id = u.empleado_id
     ORDER BY u.creado_en DESC`
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT u.id, u.nombre, u.email, u.activo, u.creado_en, u.debe_cambiar_password,
            r.id AS rol_id, r.nombre AS rol_nombre,
            u.empleado_id, e.nombre_completo AS empleado_nombre
     FROM usuarios u
     LEFT JOIN roles r ON r.id = u.rol_id
     LEFT JOIN empleados e ON e.id = u.empleado_id
     WHERE u.id = ?`,
    [id]
  );
  return rows[0];
}

// Todo usuario nuevo nace con una contraseña temporal: debe cambiarla la primera vez que ingrese.
async function crear(nombre, email, passwordHash, rolId, empleadoId) {
  const [result] = await pool.query(
    'INSERT INTO usuarios (nombre, email, password_hash, rol_id, empleado_id, activo, debe_cambiar_password) VALUES (?, ?, ?, ?, ?, 1, 1)',
    [nombre, email, passwordHash, rolId, empleadoId || null]
  );
  return result.insertId;
}

async function actualizar(id, nombre, email, rolId, empleadoId) {
  await pool.query(
    'UPDATE usuarios SET nombre = ?, email = ?, rol_id = ?, empleado_id = ? WHERE id = ?',
    [nombre, email, rolId, empleadoId || null, id]
  );
}

// debeCambiar = true cuando es una contraseña temporal puesta por un administrador (hay que cambiarla al ingresar).
async function actualizarPassword(id, passwordHash, debeCambiar = false) {
  await pool.query(
    'UPDATE usuarios SET password_hash = ?, debe_cambiar_password = ? WHERE id = ?',
    [passwordHash, debeCambiar ? 1 : 0, id]
  );
}

async function actualizarEstado(id, activo) {
  await pool.query('UPDATE usuarios SET activo = ? WHERE id = ?', [activo, id]);
}

async function eliminar(id) {
  await pool.query('DELETE FROM usuarios WHERE id = ?', [id]);
}

// Todo lo que necesita la pantalla "Mi Perfil": datos del usuario, su rol,
// y los datos del empleado vinculado (si tiene uno), en una sola consulta.
async function obtenerMiPerfil(usuarioId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.nombre, u.email, u.foto_perfil, u.creado_en,
            r.nombre AS rol_nombre,
            e.id AS empleado_id, e.codigo AS empleado_codigo, e.nombre_completo AS empleado_nombre,
            d.nombre AS departamento_nombre, p.nombre AS puesto_nombre
     FROM usuarios u
     LEFT JOIN roles r ON r.id = u.rol_id
     LEFT JOIN empleados e ON e.id = u.empleado_id
     LEFT JOIN departamentos d ON d.id = e.departamento_id
     LEFT JOIN puestos p ON p.id = e.puesto_id
     WHERE u.id = ?`,
    [usuarioId]
  );
  return rows[0];
}

async function actualizarNombre(id, nombre) {
  await pool.query('UPDATE usuarios SET nombre = ? WHERE id = ?', [nombre, id]);
}

async function actualizarFotoPerfil(id, fotoPerfil) {
  await pool.query('UPDATE usuarios SET foto_perfil = ? WHERE id = ?', [fotoPerfil, id]);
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

//Función para saber que empleado pertenece a que usuario logueado
async function obtenerEmpleadoDeUsuario(usuarioId) {
  const [rows] = await pool.query(
    `SELECT e.id, e.nombre_completo, e.codigo, e.fecha_nacimiento,
            e.departamento_id, d.nombre AS departamento_nombre,
            e.puesto_id, p.nombre AS puesto_nombre
     FROM usuarios u
     JOIN empleados e ON e.id = u.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     WHERE u.id = ?`,
    [usuarioId]
  );
  return rows[0]; // undefined si el usuario no tiene empleado vinculado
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
  obtenerPermisosPorRol,
  obtenerEmpleadoDeUsuario,
  obtenerMiPerfil,
  actualizarNombre,
  actualizarFotoPerfil
};

