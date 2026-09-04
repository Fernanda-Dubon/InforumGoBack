const pool = require('../db');

async function listarPorCliente(clienteId) {
  const [rows] = await pool.query(
    `SELECT i.*, u.nombre AS registrado_por_nombre
     FROM interacciones_cliente i
     LEFT JOIN usuarios u ON u.id = i.registrado_por_usuario_id
     WHERE i.cliente_id = ?
     ORDER BY i.fecha DESC`,
    [clienteId]
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query('SELECT * FROM interacciones_cliente WHERE id = ?', [id]);
  return rows[0];
}

async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO interacciones_cliente
      (cliente_id, tipo, nota, estado_resultante, seguimiento_id, registrado_por_usuario_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      datos.clienteId, datos.tipo, datos.nota || null,
      datos.estadoResultante || null, datos.seguimientoId || null,
      datos.registradoPorUsuarioId
    ]
  );
  return result.insertId;
}

async function eliminar(id) {
  await pool.query('DELETE FROM interacciones_cliente WHERE id = ?', [id]);
}

// Fecha de la última interacción de cada cliente — la usa el dashboard (Fase 5)
// y la agenda de seguimientos (Fase 3) para calcular las alertas de "sin
// seguimiento hace X días".
async function ultimaInteraccionPorCliente(clienteId) {
  const [rows] = await pool.query(
    'SELECT MAX(fecha) AS ultima FROM interacciones_cliente WHERE cliente_id = ?',
    [clienteId]
  );
  return rows[0].ultima;
}

module.exports = { listarPorCliente, buscarPorId, crear, eliminar, ultimaInteraccionPorCliente };