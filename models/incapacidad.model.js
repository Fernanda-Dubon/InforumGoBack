const pool = require('../db');
const destinatarioModel = require('./destinatarioSolicitud.model');

async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO incapacidades
      (empleado_id, tipo_incapacidad, tipo_otro, numero_incapacidad, fecha_inicio, fecha_fin,
       diagnostico, archivo_nombre, archivo_ruta, archivo_mime, creado_por_usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.empleadoId, datos.tipoIncapacidad, datos.tipoOtro || null, datos.numeroIncapacidad,
      datos.fechaInicio, datos.fechaFin, datos.diagnostico,
      datos.archivoNombre, datos.archivoRuta, datos.archivoMime,
      datos.creadoPorUsuarioId
    ]
  );
  return result.insertId;
}

// Incapacidad ASIGNADA por un jefe o por quien tenga el permiso: se crea directamente Aprobada y queda el registro de quién la
// asignó y cuándo. No afecta ningún saldo. La evidencia es opcional al asignar: sin archivo, sus 3 columnas quedan vacías ('').
async function crearAsignada(datos) {
  const [result] = await pool.query(
    `INSERT INTO incapacidades
      (empleado_id, tipo_incapacidad, tipo_otro, numero_incapacidad, fecha_inicio, fecha_fin,
       diagnostico, archivo_nombre, archivo_ruta, archivo_mime, estado,
       creado_por_usuario_id, revisado_por_usuario_id, fecha_revision, asignado_por_usuario_id, asignado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Aprobado', ?, ?, NOW(), ?, NOW())`,
    [
      datos.empleadoId, datos.tipoIncapacidad, datos.tipoOtro || null, datos.numeroIncapacidad || '',
      datos.fechaInicio, datos.fechaFin, datos.diagnostico,
      datos.archivoNombre || '', datos.archivoRuta || '', datos.archivoMime || '',
      datos.asignadoPorUsuarioId, datos.asignadoPorUsuarioId, datos.asignadoPorUsuarioId
    ]
  );
  return result.insertId;
}

async function listarTodas() {
  const [rows] = await pool.query(
    `SELECT i.*, e.nombre_completo, e.codigo, d.nombre AS departamento_nombre,
            d.id AS departamento_id, p.nombre AS puesto_nombre, ur.nombre AS revisado_por_nombre
     FROM incapacidades i
     JOIN empleados e ON e.id = i.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = i.revisado_por_usuario_id
     ORDER BY i.creado_en DESC`
  );
  return rows;
}

// Incapacidades de los empleados que pertenecen a alguno de estos departamentos.
// Se usa para que un "Jefe de área" solo vea las de su equipo.
async function listarPorDepartamentos(departamentoIds) {
  if (!departamentoIds || departamentoIds.length === 0) return [];

  const [rows] = await pool.query(
    `SELECT i.*, e.nombre_completo, e.codigo, d.nombre AS departamento_nombre,
            d.id AS departamento_id, p.nombre AS puesto_nombre, ur.nombre AS revisado_por_nombre
     FROM incapacidades i
     JOIN empleados e ON e.id = i.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = i.revisado_por_usuario_id
     WHERE e.departamento_id IN (?)
     ORDER BY i.creado_en DESC`,
    [departamentoIds]
  );
  return rows;
}

async function listarPorEmpleado(empleadoId) {
  const [rows] = await pool.query(
    `SELECT i.*, e.nombre_completo, e.codigo, d.nombre AS departamento_nombre, p.nombre AS puesto_nombre,
            ur.nombre AS revisado_por_nombre, uc.nombre AS cancelado_por_nombre
     FROM incapacidades i
     JOIN empleados e ON e.id = i.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = i.revisado_por_usuario_id
     LEFT JOIN usuarios uc ON uc.id = i.cancelado_por_usuario_id
     WHERE i.empleado_id = ?
     ORDER BY i.creado_en DESC`,
    [empleadoId]
  );
  return rows;
}

// Evita registrar 2 veces el mismo número de incapacidad para el mismo
// empleado. "excluirId" se usa al editar, para no comparar el registro
// contra sí mismo.
async function buscarPorNumeroYEmpleado(empleadoId, numeroIncapacidad, excluirId) {
  let query = 'SELECT id FROM incapacidades WHERE empleado_id = ? AND numero_incapacidad = ?';
  const params = [empleadoId, numeroIncapacidad];

  if (excluirId) {
    query += ' AND id != ?';
    params.push(excluirId);
  }

  const [rows] = await pool.query(query, params);
  return rows[0];
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT i.*, e.nombre_completo, e.codigo, e.departamento_id, d.nombre AS departamento_nombre, p.nombre AS puesto_nombre,
            ur.nombre AS revisado_por_nombre, uc.nombre AS cancelado_por_nombre, uas.nombre AS asignado_por_nombre
     FROM incapacidades i
     JOIN empleados e ON e.id = i.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = i.revisado_por_usuario_id
     LEFT JOIN usuarios uc ON uc.id = i.cancelado_por_usuario_id
     LEFT JOIN usuarios uas ON uas.id = i.asignado_por_usuario_id
     WHERE i.id = ?`,
    [id]
  );
  return rows[0];
}

// Cancela (revierte) una solicitud APROBADA, solo para dejar historial: no devuelve días ni cambia saldos.
// Devuelve true si se canceló; false si ya no estaba Aprobada (por ejemplo, otra persona la cambió antes).
async function cancelar(id, usuarioId, motivo) {
  const [r] = await pool.query(
    `UPDATE incapacidades
     SET estado = 'Cancelada', cancelado_por_usuario_id = ?, cancelado_en = NOW(), motivo_cancelacion = ?
     WHERE id = ? AND estado = 'Aprobado'`,
    [usuarioId, motivo, id]
  );
  return r.affectedRows > 0;
}

async function actualizarEstado(id, estado, revisadoPorUsuarioId, comentario) {
  await pool.query(
    `UPDATE incapacidades
     SET estado = ?, revisado_por_usuario_id = ?, fecha_revision = NOW(), comentario_revision = ?
     WHERE id = ?`,
    [estado, revisadoPorUsuarioId, comentario || null, id]
  );
}

async function actualizar(id, datos) {
  // Si viene un archivo nuevo, se reemplazan también las 3 columnas del archivo.
  if (datos.archivoRuta) {
    await pool.query(
      `UPDATE incapacidades
       SET tipo_incapacidad = ?, tipo_otro = ?, numero_incapacidad = ?, fecha_inicio = ?, fecha_fin = ?,
           diagnostico = ?, archivo_nombre = ?, archivo_ruta = ?, archivo_mime = ?
       WHERE id = ?`,
      [
        datos.tipoIncapacidad, datos.tipoOtro || null, datos.numeroIncapacidad, datos.fechaInicio, datos.fechaFin,
        datos.diagnostico, datos.archivoNombre, datos.archivoRuta, datos.archivoMime, id
      ]
    );
  } else {
    //Este solo hace UPDATE en los datos y no en el archivo - es un seguro por si el router falla
    //Evita reemplazar con un archivo vacío
    await pool.query(
      `UPDATE incapacidades
       SET tipo_incapacidad = ?, tipo_otro = ?, numero_incapacidad = ?, fecha_inicio = ?, fecha_fin = ?, diagnostico = ?
       WHERE id = ?`,
      [datos.tipoIncapacidad, datos.tipoOtro || null, datos.numeroIncapacidad, datos.fechaInicio, datos.fechaFin, datos.diagnostico, id]
    );
  }
}

async function eliminar(id) {
  await pool.query('DELETE FROM incapacidades WHERE id = ?', [id]);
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

module.exports = {
  crear,
  crearAsignada,
  listarTodas,
  listarPorDepartamentos,
  listarPorEmpleado,
  buscarPorNumeroYEmpleado,
  buscarPorId,
  actualizarEstado,
  cancelar,
  actualizar,
  eliminar,
  obtenerCorreoUsuarioDelEmpleado,
  obtenerCorreoJefeDeEmpleado,
  obtenerCorreosRRHH
};