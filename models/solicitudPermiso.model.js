const pool = require('../db');
const destinatarioModel = require('./destinatarioSolicitud.model');

async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO solicitudes_permiso
      (empleado_id, fecha_inicio, fecha_fin, horario, motivo, motivo_otro, comentario, creado_por_usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [datos.empleadoId, datos.fechaInicio, datos.fechaFin, datos.horario, datos.motivo, datos.motivoOtro || null, datos.comentario || null, datos.creadoPorUsuarioId]
  );
  return result.insertId;
}

// Permiso ASIGNADO por un jefe o por quien tenga el permiso: se crea directamente Aprobado (sin pasar por aprobación) y queda el
// registro de quién lo asignó y cuándo. No afecta ningún saldo. creado_por y revisado_por son quien asignó (el empleado no lo pidió).
async function crearAsignada(datos) {
  const [result] = await pool.query(
    `INSERT INTO solicitudes_permiso
      (empleado_id, fecha_inicio, fecha_fin, horario, motivo, motivo_otro, comentario, estado,
       creado_por_usuario_id, revisado_por_usuario_id, fecha_revision, asignado_por_usuario_id, asignado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'Aprobado', ?, ?, NOW(), ?, NOW())`,
    [datos.empleadoId, datos.fechaInicio, datos.fechaFin, datos.horario, datos.motivo, datos.motivoOtro || null, datos.comentario || null,
     datos.asignadoPorUsuarioId, datos.asignadoPorUsuarioId, datos.asignadoPorUsuarioId]
  );
  return result.insertId;
}

async function listarTodas() {
  const [rows] = await pool.query(
    `SELECT s.*, e.nombre_completo, e.codigo, d.nombre AS departamento_nombre,
            d.id AS departamento_id, p.nombre AS puesto_nombre, ur.nombre AS revisado_por_nombre
     FROM solicitudes_permiso s
     JOIN empleados e ON e.id = s.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = s.revisado_por_usuario_id
     ORDER BY s.creado_en DESC`
  );
  return rows;
}

// Solicitudes de los empleados que pertenecen a alguno de estos departamentos.
// Se usa para que un "Jefe de área" solo vea las solicitudes de su equipo.
async function listarPorDepartamentos(departamentoIds) {
  if (!departamentoIds || departamentoIds.length === 0) return [];

  const [rows] = await pool.query(
    `SELECT s.*, e.nombre_completo, e.codigo, d.nombre AS departamento_nombre,
            d.id AS departamento_id, p.nombre AS puesto_nombre, ur.nombre AS revisado_por_nombre
     FROM solicitudes_permiso s
     JOIN empleados e ON e.id = s.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = s.revisado_por_usuario_id
     WHERE e.departamento_id IN (?)
     ORDER BY s.creado_en DESC`,
    [departamentoIds]
  );
  return rows;
}

async function listarPorEmpleado(empleadoId) {
  const [rows] = await pool.query(
    `SELECT s.*, e.nombre_completo, e.codigo, d.nombre AS departamento_nombre, p.nombre AS puesto_nombre,
            ur.nombre AS revisado_por_nombre, uc.nombre AS cancelado_por_nombre
     FROM solicitudes_permiso s
     JOIN empleados e ON e.id = s.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = s.revisado_por_usuario_id
     LEFT JOIN usuarios uc ON uc.id = s.cancelado_por_usuario_id
     WHERE s.empleado_id = ?
     ORDER BY s.creado_en DESC`,
    [empleadoId]
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT s.*, e.nombre_completo, e.codigo, e.departamento_id, d.nombre AS departamento_nombre, p.nombre AS puesto_nombre,
            ur.nombre AS revisado_por_nombre, uc.nombre AS cancelado_por_nombre, uas.nombre AS asignado_por_nombre
     FROM solicitudes_permiso s
     JOIN empleados e ON e.id = s.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = s.revisado_por_usuario_id
     LEFT JOIN usuarios uc ON uc.id = s.cancelado_por_usuario_id
     LEFT JOIN usuarios uas ON uas.id = s.asignado_por_usuario_id
     WHERE s.id = ?`,
    [id]
  );
  return rows[0];
}

// Cancela (revierte) una solicitud APROBADA, solo para dejar historial: no devuelve días ni cambia saldos.
// Devuelve true si se canceló; false si ya no estaba Aprobada (por ejemplo, otra persona la cambió antes).
async function cancelar(id, usuarioId, motivo) {
  const [r] = await pool.query(
    `UPDATE solicitudes_permiso
     SET estado = 'Cancelada', cancelado_por_usuario_id = ?, cancelado_en = NOW(), motivo_cancelacion = ?
     WHERE id = ? AND estado = 'Aprobado'`,
    [usuarioId, motivo, id]
  );
  return r.affectedRows > 0;
}

async function actualizarEstado(id, estado, revisadoPorUsuarioId, comentario) {
  await pool.query(
    `UPDATE solicitudes_permiso
     SET estado = ?, revisado_por_usuario_id = ?, fecha_revision = NOW(), comentario_revision = ?
     WHERE id = ?`,
    [estado, revisadoPorUsuarioId, comentario || null, id]
  );
}

// Correo del empleado (a través de su usuario vinculado, si existe)
async function obtenerCorreoUsuarioDelEmpleado(empleadoId) {
  const [rows] = await pool.query(
    'SELECT email FROM usuarios WHERE empleado_id = ?',
    [empleadoId]
  );
  return rows[0]?.email || null;
}

// Correo del jefe del departamento de un empleado
async function obtenerCorreoJefeDeEmpleado(empleadoId) {
  const [rows] = await pool.query(
    `SELECT uj.email
     FROM empleados e
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN usuarios uj ON uj.id = d.jefe_usuario_id
     WHERE e.id = ?`,
    [empleadoId]
  );
  return rows[0]?.email || null;
}

// Correos de los destinatarios fijos de solicitudes (Configuración > Destinatarios de solicitudes): reciben siempre los correos
// de solicitudes además del jefe. Antes dependía del permiso general.notificar_rrhh.
async function obtenerCorreosRRHH() {
  return destinatarioModel.correos();
}
async function actualizar(id, datos) {
  await pool.query(
    `UPDATE solicitudes_permiso
     SET fecha_inicio = ?, fecha_fin = ?, horario = ?, motivo = ?, motivo_otro = ?, comentario = ?
     WHERE id = ?`,
    [datos.fechaInicio, datos.fechaFin, datos.horario, datos.motivo, datos.motivoOtro || null, datos.comentario || null, id]
  );
}

async function eliminar(id) {
  await pool.query('DELETE FROM solicitudes_permiso WHERE id = ?', [id]);
}

module.exports = {
  crear,
  crearAsignada,
  listarTodas,
  listarPorDepartamentos,
  listarPorEmpleado,
  buscarPorId,
  actualizarEstado,
  cancelar,
  obtenerCorreoUsuarioDelEmpleado,
  obtenerCorreoJefeDeEmpleado,
  obtenerCorreosRRHH,
  actualizar,
  eliminar
};