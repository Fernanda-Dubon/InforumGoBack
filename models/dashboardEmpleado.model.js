const pool = require('../db');
const vacacionModel = require('./vacaciones.model');
const empleadoModel = require('./empleado.model');

async function saldoVacaciones(empleadoId) {
  const empleado = await empleadoModel.buscarPorId(empleadoId);
  if (!empleado) return null;

  const saldo = await vacacionModel.obtenerSaldoEmpleado(
    empleado.id,
    empleado.fecha_ingreso,
    empleado.dias_vacaciones_fijos
  );
  return saldo.diasDisponibles;
}

async function totalMisPendientes(empleadoId) {
  const [rows] = await pool.query(
    `SELECT
      (SELECT COUNT(*) FROM solicitudes_permiso WHERE empleado_id = ? AND estado = 'Pendiente') AS permisos,
      (SELECT COUNT(*) FROM incapacidades WHERE empleado_id = ? AND estado = 'Pendiente') AS incapacidades,
      (SELECT COUNT(*) FROM solicitudes_vacaciones WHERE empleado_id = ? AND estado = 'Pendiente') AS vacaciones`,
    [empleadoId, empleadoId, empleadoId]
  );
  const r = rows[0];
  return Number(r.permisos) + Number(r.incapacidades) + Number(r.vacaciones);
}

async function ultimosAnuncios(departamentoId) {
  const [rows] = await pool.query(
    `SELECT titulo, contenido, fecha_publicacion
     FROM anuncios
     WHERE fecha_publicacion <= NOW() AND (departamento_id IS NULL OR departamento_id = ?)
     ORDER BY fecha_publicacion DESC
     LIMIT 5`,
    [departamentoId]
  );
  return rows;
}

async function cumpleanosDeLaSemana() {
  // Se calculan los próximos 7 días (incluyendo hoy) como "MM-DD" en JS, para
  // evitar problemas de aritmética de fechas al cruzar de diciembre a enero.
  const dias = [];
  const cursor = new Date();
  for (let i = 0; i < 7; i++) {
    const mm = String(cursor.getMonth() + 1).padStart(2, '0');
    const dd = String(cursor.getDate()).padStart(2, '0');
    dias.push(`${mm}-${dd}`);
    cursor.setDate(cursor.getDate() + 1);
  }

  const [rows] = await pool.query(
    `SELECT nombre_completo, fecha_nacimiento
     FROM empleados
     WHERE activo = 1 AND DATE_FORMAT(fecha_nacimiento, '%m-%d') IN (?)`,
    [dias]
  );
  return rows;
}

async function proximoFeriado() {
  const [rows] = await pool.query(
    `SELECT nombre, fecha, DATEDIFF(fecha, CURDATE()) AS dias_faltan
     FROM feriados
     WHERE fecha >= CURDATE()
     ORDER BY fecha ASC
     LIMIT 1`
  );
  return rows[0] || null;
}

async function obtenerResumen(empleadoId, departamentoId) {
  const [saldo, pendientes, anuncios, cumpleanos, feriado] = await Promise.all([
    saldoVacaciones(empleadoId),
    totalMisPendientes(empleadoId),
    ultimosAnuncios(departamentoId),
    cumpleanosDeLaSemana(),
    proximoFeriado()
  ]);

  return {
    saldoVacaciones: saldo,
    totalPendientes: pendientes,
    ultimosAnuncios: anuncios,
    cumpleanosSemana: cumpleanos,
    proximoFeriado: feriado
  };
}

module.exports = { obtenerResumen };