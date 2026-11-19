const pool = require('../db');

// Todas las funciones reciben departamentoIds: si es null, ven TODA la
// empresa (Admin/RRHH); si es un arreglo, se filtra solo a esos
// departamentos (Jefe de área viendo únicamente su propio equipo).

async function ausentesHoy(departamentoIds) {
  const filtrar = !!(departamentoIds && departamentoIds.length > 0);
  const clausula = filtrar ? 'AND e.departamento_id IN (?)' : '';
  const params = filtrar ? [departamentoIds, departamentoIds, departamentoIds] : [];

  //Lista de quién está ausente hoy, el tipo de ausencia y hasta cuándo.
  const [rows] = await pool.query(
    `SELECT e.nombre_completo, 'Permiso' AS tipo, p.fecha_fin AS hasta
     FROM solicitudes_permiso p JOIN empleados e ON e.id = p.empleado_id
     WHERE p.estado = 'Aprobado' AND CURDATE() BETWEEN p.fecha_inicio AND p.fecha_fin ${clausula}

     UNION ALL

     SELECT e.nombre_completo, 'Incapacidad' AS tipo, i.fecha_fin AS hasta
     FROM incapacidades i JOIN empleados e ON e.id = i.empleado_id
     WHERE i.estado = 'Aprobado' AND CURDATE() BETWEEN i.fecha_inicio AND i.fecha_fin ${clausula}

     UNION ALL

     SELECT e.nombre_completo, 'Vacaciones' AS tipo, v.fecha_fin AS hasta
     FROM solicitudes_vacaciones v JOIN empleados e ON e.id = v.empleado_id
     WHERE v.estado = 'Aprobado' AND CURDATE() BETWEEN v.fecha_inicio AND v.fecha_fin ${clausula}

     ORDER BY hasta ASC`,
    params
  );
  return rows;
}

async function totalPendientes(departamentoIds) {
  const filtrar = !!(departamentoIds && departamentoIds.length > 0);
  const clausula = filtrar ? 'AND e.departamento_id IN (?)' : '';
  const params = filtrar ? [departamentoIds, departamentoIds, departamentoIds] : [];

  //Solicitudes pendientes por aprobar
  const [rows] = await pool.query(
    `SELECT
      (SELECT COUNT(*) FROM solicitudes_permiso p JOIN empleados e ON e.id = p.empleado_id WHERE p.estado = 'Pendiente' ${clausula}) AS permisos,
      (SELECT COUNT(*) FROM incapacidades i JOIN empleados e ON e.id = i.empleado_id WHERE i.estado = 'Pendiente' ${clausula}) AS incapacidades,
      (SELECT COUNT(*) FROM solicitudes_vacaciones v JOIN empleados e ON e.id = v.empleado_id WHERE v.estado = 'Pendiente' ${clausula}) AS vacaciones`,
    params
  );
  const r = rows[0];
  const porTipo = { permisos: Number(r.permisos), incapacidades: Number(r.incapacidades), vacaciones: Number(r.vacaciones) };
  return { ...porTipo, total: porTipo.permisos + porTipo.incapacidades + porTipo.vacaciones };
}

//Agrupar incapacidades x tipo
async function incapacidadesPorTipo(departamentoIds) {
  const filtrar = !!(departamentoIds && departamentoIds.length > 0);
  const clausula = filtrar ? 'AND e.departamento_id IN (?)' : '';
  const params = filtrar ? [departamentoIds] : [];

  const [rows] = await pool.query(
    `SELECT i.tipo_incapacidad AS tipo, COUNT(*) AS total
     FROM incapacidades i
     JOIN empleados e ON e.id = i.empleado_id
     WHERE 1 = 1 ${clausula}
     GROUP BY i.tipo_incapacidad`,
    params
  );
  return rows;
}

//¿Quién regresa?
async function proximosRegresos(departamentoIds) {
  const filtrar = !!(departamentoIds && departamentoIds.length > 0);
  const clausula = filtrar ? 'AND e.departamento_id IN (?)' : '';
  const params = filtrar ? [departamentoIds] : [];

  const [rows] = await pool.query(
    `SELECT e.nombre_completo, v.fecha_fin
     FROM solicitudes_vacaciones v
     JOIN empleados e ON e.id = v.empleado_id
     WHERE v.estado = 'Aprobado' AND v.fecha_fin >= CURDATE() ${clausula}
     ORDER BY v.fecha_fin ASC
     LIMIT 5`,
    params
  );
  return rows;
}


async function permisosPorMes(departamentoIds) {
  const filtrar = !!(departamentoIds && departamentoIds.length > 0);
  const clausula = filtrar ? 'AND e.departamento_id IN (?)' : '';
  const params = filtrar ? [departamentoIds] : [];

  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(p.fecha_inicio, '%Y-%m') AS mes, COUNT(*) AS total
     FROM solicitudes_permiso p
     JOIN empleados e ON e.id = p.empleado_id
     WHERE p.fecha_inicio >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH) ${clausula}
     GROUP BY mes
     ORDER BY mes ASC`,
    params
  );
  return rows;
}

async function obtenerResumenExtra(departamentoIds) {
  const [ausentes, pendientes, porTipo, regresos, permisosMes] = await Promise.all([
    ausentesHoy(departamentoIds),
    totalPendientes(departamentoIds),
    incapacidadesPorTipo(departamentoIds),
    proximosRegresos(departamentoIds),
    permisosPorMes(departamentoIds)
  ]);

  return {
    ausentesHoy: ausentes,
    totalPendientes: pendientes.total,
    // Pendientes por aprobar, separados por tipo de solicitud (una tarjeta por tipo en el dashboard)
    pendientesPorTipo: { permisos: pendientes.permisos, incapacidades: pendientes.incapacidades, vacaciones: pendientes.vacaciones },
    incapacidadesPorTipo: porTipo,
    proximosRegresos: regresos,
    permisosPorMes: permisosMes
  };
}

module.exports = { obtenerResumenExtra };