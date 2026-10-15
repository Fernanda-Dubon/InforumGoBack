const pool = require('../db');

// Registra que un empleado trabajó un feriado (crea el "crédito" disponible).
async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO dias_compensatorios (empleado_id, fecha_feriado_trabajado, nota, registrado_por_usuario_id)
     VALUES (?, ?, ?, ?)`,
    [datos.empleadoId, datos.fechaFeriadoTrabajado, datos.nota || null, datos.registradoPorUsuarioId]
  );
  return result.insertId;
}

async function listarTodos() {
  const [rows] = await pool.query(
    //Se realiza JOIN 2 veces a la misma tabla porque son 2 columnas con personas diferentes:
    // 1. Quién registró que el empleado trabajó el feriado
    // 2. Quién canjeó ese día por un descanso
    `SELECT dc.*, e.nombre_completo, e.departamento_id, d.nombre AS departamento_nombre,
            ur.nombre AS registrado_por_nombre, uc.nombre AS canjeado_por_nombre
     FROM dias_compensatorios dc
     JOIN empleados e ON e.id = dc.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     LEFT JOIN usuarios ur ON ur.id = dc.registrado_por_usuario_id
     LEFT JOIN usuarios uc ON uc.id = dc.canjeado_por_usuario_id
     ORDER BY dc.creado_en DESC`
  );
  return rows;
}

async function listarPorDepartamentos(departamentoIds) {
  //sin departamento = sin resultados
  //Si no lidera ninguno departamento, no tiene días compensatorios de equipo que ver
  if (!departamentoIds || departamentoIds.length === 0) return []; //Sin esto daría error
  const [rows] = await pool.query(
    `SELECT dc.*, e.nombre_completo, e.departamento_id, d.nombre AS departamento_nombre,
            ur.nombre AS registrado_por_nombre, uc.nombre AS canjeado_por_nombre
     FROM dias_compensatorios dc
     JOIN empleados e ON e.id = dc.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     LEFT JOIN usuarios ur ON ur.id = dc.registrado_por_usuario_id
     LEFT JOIN usuarios uc ON uc.id = dc.canjeado_por_usuario_id
     WHERE e.departamento_id IN (?)
     ORDER BY dc.creado_en DESC`,
    [departamentoIds]
  );
  return rows;
}

async function listarPorEmpleado(empleadoId) {
  const [rows] = await pool.query(
    `SELECT dc.*, e.nombre_completo, e.departamento_id, d.nombre AS departamento_nombre,
            ur.nombre AS registrado_por_nombre, uc.nombre AS canjeado_por_nombre
     FROM dias_compensatorios dc
     JOIN empleados e ON e.id = dc.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     LEFT JOIN usuarios ur ON ur.id = dc.registrado_por_usuario_id
     LEFT JOIN usuarios uc ON uc.id = dc.canjeado_por_usuario_id
     WHERE dc.empleado_id = ?
     ORDER BY dc.creado_en DESC`,
    [empleadoId]
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT dc.*, e.nombre_completo, e.departamento_id, d.nombre AS departamento_nombre
     FROM dias_compensatorios dc
     JOIN empleados e ON e.id = dc.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     WHERE dc.id = ?`,
    [id]
  );
  return rows[0];
}

// Evita registrar el mismo feriado trabajado dos veces para el mismo empleado.
async function existeRegistro(empleadoId, fechaFeriadoTrabajado) {
  const [rows] = await pool.query(
    `SELECT id FROM dias_compensatorios WHERE empleado_id = ? AND fecha_feriado_trabajado = ? LIMIT 1`,
    [empleadoId, fechaFeriadoTrabajado]
  );
  return rows.length > 0; //T o F ¿ya existe un registro para este empleado en ese feriado?”
}

// Cuántos créditos tiene disponibles un empleado ahora mismo (sin usar).
async function contarDisponibles(empleadoId) {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS total FROM dias_compensatorios WHERE empleado_id = ? AND estado = 'Disponible'`,
    [empleadoId]
  );
  return Number(rows[0].total);
}

// Canjea un crédito disponible: le asigna la fecha en que se va a descansar.
async function canjear(id, fechaUso, canjeadoPorUsuarioId) {
  await pool.query(
    `UPDATE dias_compensatorios
     SET estado = 'Usado', fecha_uso = ?, canjeado_por_usuario_id = ?, fecha_canje = NOW()
     WHERE id = ?`,
    [fechaUso, canjeadoPorUsuarioId, id]
  );
}

async function eliminar(id) {
  await pool.query('DELETE FROM dias_compensatorios WHERE id = ?', [id]);
}

module.exports = {
  crear,
  listarTodos,
  listarPorDepartamentos,
  listarPorEmpleado,
  buscarPorId,
  existeRegistro,
  contarDisponibles,
  canjear,
  eliminar
};