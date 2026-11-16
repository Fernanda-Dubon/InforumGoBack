const pool = require('../db');

//¿La solicitud que debo ignorar es de la tabla de permisos?”. 
// Si lo es, guarda su id en excluirPermiso, y si no, o si no hay nada que excluir, guarda null
async function existeTraslape(empleadoId, fechaInicio, fechaFin, excluir = null) {
  const excluirPermiso = excluir?.tabla === 'permiso' ? excluir.id : null;
  const excluirIncapacidad = excluir?.tabla === 'incapacidad' ? excluir.id : null;
  const excluirVacaciones = excluir?.tabla === 'vacaciones' ? excluir.id : null;
  const excluirAusencia = excluir?.tabla === 'ausencia' ? excluir.id : null;

  //(? IS NULL OR id != ?) = ¿no hay nada que excluir? o ¿esta fila es distinta de la que quiero excluir?
  const [rows] = await pool.query(
    `SELECT 'Permiso' AS tipo, fecha_inicio, fecha_fin
     FROM solicitudes_permiso
     WHERE empleado_id = ? AND estado IN ('Pendiente','Aprobado')
       AND fecha_inicio <= ? AND fecha_fin >= ?
       AND (? IS NULL OR id != ?)

     UNION ALL

     SELECT 'Incapacidad' AS tipo, fecha_inicio, fecha_fin
     FROM incapacidades
     WHERE empleado_id = ? AND estado IN ('Pendiente','Aprobado')
       AND fecha_inicio <= ? AND fecha_fin >= ?
       AND (? IS NULL OR id != ?)

     UNION ALL

     SELECT 'Vacaciones' AS tipo, fecha_inicio, fecha_fin
     FROM solicitudes_vacaciones
     WHERE empleado_id = ? AND estado IN ('Pendiente','Aprobado')
       AND fecha_inicio <= ? AND fecha_fin >= ?
       AND (? IS NULL OR id != ?)

     UNION ALL

     SELECT 'Ausencia sin justificación' AS tipo, fecha_inicio, fecha_fin
     FROM ausencias_injustificadas
     WHERE empleado_id = ?
       AND fecha_inicio <= ? AND fecha_fin >= ?
       AND (? IS NULL OR id != ?)

     LIMIT 1`, //Se detiene en el 1er error
    [
      empleadoId, fechaFin, fechaInicio, excluirPermiso, excluirPermiso,
      empleadoId, fechaFin, fechaInicio, excluirIncapacidad, excluirIncapacidad,
      empleadoId, fechaFin, fechaInicio, excluirVacaciones, excluirVacaciones,
      empleadoId, fechaFin, fechaInicio, excluirAusencia, excluirAusencia
    ]
  );
  return rows[0] || null;
}

module.exports = { existeTraslape };