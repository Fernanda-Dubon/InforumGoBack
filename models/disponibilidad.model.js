const pool = require('../db');

/**
 * Revisa si un empleado ya tiene otra solicitud activa (Pendiente o
 * Aprobada) de Permiso, Incapacidad, Vacaciones, o una ausencia
 * injustificada ya registrada, que se traslape con el rango de fechas
 * indicado — sin importar el tipo, ya que una persona solo puede tener un
 * motivo real de ausencia por fecha.
 *
 * @param {number} empleadoId
 * @param {string} fechaInicio  'AAAA-MM-DD'
 * @param {string} fechaFin     'AAAA-MM-DD'
 * @param {{tabla: 'permiso'|'incapacidad'|'vacaciones'|'ausencia', id: number}|null} excluir
 *        Se usa al editar o aprobar una solicitud existente, para que no
 *        choque contra sí misma.
 * @returns {Promise<{tipo: string, fecha_inicio: string, fecha_fin: string}|null>}
 *        El primer conflicto encontrado, o null si no hay ninguno.
 */
async function existeTraslape(empleadoId, fechaInicio, fechaFin, excluir = null) {
  const excluirPermiso = excluir?.tabla === 'permiso' ? excluir.id : null;
  const excluirIncapacidad = excluir?.tabla === 'incapacidad' ? excluir.id : null;
  const excluirVacaciones = excluir?.tabla === 'vacaciones' ? excluir.id : null;
  const excluirAusencia = excluir?.tabla === 'ausencia' ? excluir.id : null;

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

     LIMIT 1`,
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