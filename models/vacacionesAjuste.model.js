const pool = require('../db');

// "Cuenta de vacaciones": registro de las rebajas de días disponibles que RRHH aplica a los empleados.
// Cada fila rebaja `dias` del saldo del período de vacaciones vigente en ese momento (periodo_inicio = último aniversario).
// Como el saldo se reinicia en cada aniversario, una rebaja solo afecta al período al que pertenece.

// Total de días rebajados (sin contar las anuladas) en un período de un empleado.
async function sumaVigente(empleadoId, periodoInicio) {
  const [rows] = await pool.query(
    `SELECT COALESCE(SUM(dias), 0) AS total
     FROM vacaciones_ajustes
     WHERE empleado_id = ? AND periodo_inicio = ? AND anulado = 0`,
    [empleadoId, periodoInicio]
  );
  return Number(rows[0].total);
}

// Total de días rebajados (sin contar las anuladas) en los períodos que empezaron desde `desde` (inclusive).
// Se usa para planilla, cuyo saldo acumula el período anterior y el vigente.
async function sumaDesde(empleadoId, desde) {
  const [rows] = await pool.query(
    `SELECT COALESCE(SUM(dias), 0) AS total
     FROM vacaciones_ajustes
     WHERE empleado_id = ? AND periodo_inicio >= ? AND anulado = 0`,
    [empleadoId, desde]
  );
  return Number(rows[0].total);
}

// Inserta varias rebajas de una sola vez (una sola sentencia: o se guardan todas o ninguna).
// filas: [{ lote, empleadoId, dias, comentario, periodoInicio, registradoPorUsuarioId }]
async function crearVarias(filas) {
  if (!filas || filas.length === 0) return 0;
  const [result] = await pool.query(
    'INSERT INTO vacaciones_ajustes (lote, empleado_id, dias, comentario, periodo_inicio, registrado_por_usuario_id) VALUES ?',
    [filas.map(f => [f.lote, f.empleadoId, f.dias, f.comentario, f.periodoInicio, f.registradoPorUsuarioId])]
  );
  return result.affectedRows;
}

// Historial de rebajas (más recientes primero). Con empleadoId, solo las de ese empleado.
async function listar(empleadoId = null) {
  const filtro = empleadoId ? 'WHERE a.empleado_id = ?' : '';
  const [rows] = await pool.query(
    `SELECT a.id, a.lote, a.empleado_id, e.nombre_completo, e.codigo, d.nombre AS departamento_nombre,
            a.dias, a.comentario, a.periodo_inicio, a.creado_en,
            a.registrado_por_usuario_id, ur.nombre AS registrado_por_nombre,
            a.anulado, a.anulado_en, ua.nombre AS anulado_por_nombre
     FROM vacaciones_ajustes a
     JOIN empleados e ON e.id = a.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN usuarios ur ON ur.id = a.registrado_por_usuario_id
     LEFT JOIN usuarios ua ON ua.id = a.anulado_por_usuario_id
     ${filtro}
     ORDER BY a.creado_en DESC, a.id DESC`,
    empleadoId ? [empleadoId] : []
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query('SELECT * FROM vacaciones_ajustes WHERE id = ?', [id]);
  return rows[0];
}

// Anula una rebaja (el registro se conserva, pero deja de restar del saldo). Devuelve true si se anuló.
async function anular(id, usuarioId) {
  const [result] = await pool.query(
    'UPDATE vacaciones_ajustes SET anulado = 1, anulado_por_usuario_id = ?, anulado_en = NOW() WHERE id = ? AND anulado = 0',
    [usuarioId, id]
  );
  return result.affectedRows > 0;
}

module.exports = { sumaVigente, sumaDesde, crearVarias, listar, buscarPorId, anular };
