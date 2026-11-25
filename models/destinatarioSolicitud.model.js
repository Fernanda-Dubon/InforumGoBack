const pool = require('../db');

// "Destinatarios de solicitudes": personas (cuentas de usuario) que reciben SIEMPRE por correo lo relacionado con las
// solicitudes de permisos, incapacidades y vacaciones (nueva, aprobada o rechazada, cancelada, acortada, asignada y los
// avisos automáticos de aniversario y de regreso), además del jefe del departamento. Se eligen por cuenta, así que no
// dependen del nombre, del departamento ni del rol. Sin límite de cantidad.

async function listar() {
  const [rows] = await pool.query(
    `SELECT d.usuario_id, u.nombre, u.email, u.activo, r.nombre AS rol_nombre, d.creado_en
     FROM destinatarios_solicitudes d
     JOIN usuarios u ON u.id = d.usuario_id
     LEFT JOIN roles r ON r.id = u.rol_id
     ORDER BY u.nombre`
  );
  return rows;
}

// Usuarios activos con correo que todavía no están en la lista (para agregarlos).
async function candidatos() {
  const [rows] = await pool.query(
    `SELECT u.id, u.nombre, u.email, r.nombre AS rol_nombre
     FROM usuarios u
     LEFT JOIN roles r ON r.id = u.rol_id
     WHERE u.activo = 1 AND u.email IS NOT NULL AND u.email <> ''
       AND u.id NOT IN (SELECT usuario_id FROM destinatarios_solicitudes)
     ORDER BY u.nombre`
  );
  return rows;
}

async function buscarUsuario(usuarioId) {
  const [rows] = await pool.query('SELECT id, nombre, email, activo FROM usuarios WHERE id = ?', [usuarioId]);
  return rows[0];
}

async function agregar(usuarioId, agregadoPorUsuarioId) {
  await pool.query(
    'INSERT INTO destinatarios_solicitudes (usuario_id, agregado_por_usuario_id) VALUES (?, ?)',
    [usuarioId, agregadoPorUsuarioId]
  );
}

// Devuelve true si estaba en la lista y se quitó.
async function quitar(usuarioId) {
  const [r] = await pool.query('DELETE FROM destinatarios_solicitudes WHERE usuario_id = ?', [usuarioId]);
  return r.affectedRows > 0;
}

// Correos de los destinatarios que están activos y tienen correo: es la lista a la que se envían los correos de solicitudes.
async function correos() {
  const [rows] = await pool.query(
    `SELECT DISTINCT u.email
     FROM destinatarios_solicitudes d
     JOIN usuarios u ON u.id = d.usuario_id
     WHERE u.activo = 1 AND u.email IS NOT NULL AND u.email <> ''`
  );
  return rows.map(r => r.email);
}

// ¿Esta persona es destinataria fija? Puede abrir las solicitudes de los correos (solo lectura) aunque su rol no tenga permiso de ver.
async function esDestinatario(usuarioId) {
  const [rows] = await pool.query('SELECT 1 FROM destinatarios_solicitudes WHERE usuario_id = ? LIMIT 1', [usuarioId]);
  return rows.length > 0;
}

module.exports = { listar, candidatos, buscarUsuario, agregar, quitar, correos, esDestinatario };
