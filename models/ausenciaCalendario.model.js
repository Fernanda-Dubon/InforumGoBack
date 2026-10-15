const pool = require('../db');

// Combina las 4 fuentes de ausencia en una sola consulta, sino se le comparte un id depto, muestra todo.
async function listarEnRango(fechaInicio, fechaFin, departamentoIds = null) {
  let filtroDepto = '';
  const params = [fechaFin, fechaInicio, fechaFin, fechaInicio, fechaFin, fechaInicio, fechaFin, fechaInicio]; //array con los valores que irán en los ? 

  if (departamentoIds && departamentoIds.length > 0) {
    filtroDepto = 'WHERE departamento_id IN (?)'; //Ya no está vacío, tiene un query sql que indica "el departamento está dentro de esta lista"
    params.push(departamentoIds); //agrega un elemento al final del array
  }

  const [rows] = await pool.query(
    //Una consulta que contiene subconsultas, se define por el parentensis
    `SELECT * FROM ( 
        SELECT s.empleado_id, e.nombre_completo, e.departamento_id, d.nombre AS departamento_nombre,
               s.fecha_inicio, s.fecha_fin, 'Permiso' AS tipo, s.id AS origen_id
        FROM solicitudes_permiso s
        JOIN empleados e ON e.id = s.empleado_id
        JOIN departamentos d ON d.id = e.departamento_id
        WHERE s.estado = 'Aprobado' AND s.fecha_inicio <= ? AND s.fecha_fin >= ?

        UNION ALL

        SELECT i.empleado_id, e.nombre_completo, e.departamento_id, d.nombre AS departamento_nombre,
               i.fecha_inicio, i.fecha_fin, 'Incapacidad' AS tipo, i.id AS origen_id
        FROM incapacidades i
        JOIN empleados e ON e.id = i.empleado_id
        JOIN departamentos d ON d.id = e.departamento_id
        WHERE i.estado = 'Aprobado' AND i.fecha_inicio <= ? AND i.fecha_fin >= ?

        UNION ALL

        SELECT v.empleado_id, e.nombre_completo, e.departamento_id, d.nombre AS departamento_nombre,
               v.fecha_inicio, v.fecha_fin, 'Vacaciones' AS tipo, v.id AS origen_id
        FROM solicitudes_vacaciones v
        JOIN empleados e ON e.id = v.empleado_id
        JOIN departamentos d ON d.id = e.departamento_id
        WHERE v.estado = 'Aprobado' AND v.fecha_inicio <= ? AND v.fecha_fin >= ?

        UNION ALL

        SELECT a.empleado_id, e.nombre_completo, e.departamento_id, d.nombre AS departamento_nombre,
               a.fecha_inicio, a.fecha_fin, 'Sin Justificación' AS tipo, a.id AS origen_id
        FROM ausencias_injustificadas a
        JOIN empleados e ON e.id = a.empleado_id
        JOIN departamentos d ON d.id = e.departamento_id
        WHERE a.fecha_inicio <= ? AND a.fecha_fin >= ?
     ) AS ausencias 
     ${filtroDepto}
     ORDER BY fecha_inicio ASC`, //De la más antigua a la más reciente
    params
  );
  return rows;
}

async function crearInjustificada(datos) { //objeto datos: información de la ausencia
  const [result] = await pool.query(
    `INSERT INTO ausencias_injustificadas (empleado_id, fecha_inicio, fecha_fin, nota, creado_por_usuario_id)
     VALUES (?, ?, ?, ?, ?)`,
    [datos.empleadoId, datos.fechaInicio, datos.fechaFin, datos.nota || null, datos.creadoPorUsuarioId]
  );
  return result.insertId;
}

async function listarCumpleanosEnRango(fechaReferencia, departamentoIds = null) {
  let filtroDepto = '';
  const params = [fechaReferencia];

  if (departamentoIds && departamentoIds.length > 0) {
    filtroDepto = 'AND e.departamento_id IN (?)';
    params.push(departamentoIds);
  }

  const [rows] = await pool.query(
    `SELECT e.id, e.nombre_completo, e.fecha_nacimiento, e.departamento_id, d.nombre AS departamento_nombre
     FROM empleados e
     JOIN departamentos d ON d.id = e.departamento_id
     WHERE e.activo = 1 AND e.fecha_nacimiento IS NOT NULL
       AND MONTH(e.fecha_nacimiento) = MONTH(?)
       ${filtroDepto}`,
    params
  );
  return rows;
}

module.exports = { 
  listarEnRango, 
  crearInjustificada, 
  listarCumpleanosEnRango 
};