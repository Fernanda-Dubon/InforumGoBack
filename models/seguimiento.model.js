const pool = require('../db');

async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO seguimientos (cliente_id, tipo, fecha_programada, nota, creado_por_usuario_id)
     VALUES (?, ?, ?, ?, ?)`,
    [datos.clienteId, datos.tipo, new Date (datos.fechaProgramada), datos.nota || null, datos.creadoPorUsuarioId]
  );
  return result.insertId;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT s.*, c.nombre_empresa
     FROM seguimientos s
     JOIN clientes c ON c.id = s.cliente_id
     WHERE s.id = ?`,
    [id]
  );
  return rows[0];
}

// La agenda: todos los seguimientos Pendientes, ordenados por fecha más próxima primero.
async function listarPendientes() {
  const [rows] = await pool.query(
    `SELECT s.*, c.nombre_empresa, c.telefono, c.correo,
      (SELECT MAX(i.fecha) FROM interacciones_cliente i WHERE i.cliente_id = c.id) AS ultimo_contacto
     FROM seguimientos s
     JOIN clientes c ON c.id = s.cliente_id
     WHERE s.estado = 'Pendiente'
     ORDER BY s.fecha_programada ASC`
  );
  return rows;
}

async function listarPorCliente(clienteId) {
  const [rows] = await pool.query(
    `SELECT s.*, u.nombre AS creado_por_nombre
     FROM seguimientos s
     LEFT JOIN usuarios u ON u.id = s.creado_por_usuario_id
     WHERE s.cliente_id = ?
     ORDER BY s.fecha_programada DESC`,
    [clienteId]
  );
  return rows;
}

async function marcarCompletado(id, interaccionGeneradaId) {
  await pool.query(
    `UPDATE seguimientos SET estado = 'Completado', interaccion_generada_id = ? WHERE id = ?`,
    [interaccionGeneradaId, id]
  );
}

async function marcarCancelado(id) {
  await pool.query(`UPDATE seguimientos SET estado = 'Cancelado' WHERE id = ?`, [id]);
}

// Clientes que llevan X días o más sin ninguna interacción, y que además no
// tienen ya un seguimiento pendiente agendado (si ya tiene uno agendado, no
// está realmente "abandonado" — solo está esperando esa fecha).
async function listarAlertas(diasUmbral) {
  const [rows] = await pool.query(
    `SELECT c.id, c.nombre_empresa, c.estado,
            COALESCE(MAX(i.fecha), c.creado_en) AS ultima_actividad,
            DATEDIFF(NOW(), COALESCE(MAX(i.fecha), c.creado_en)) AS dias_sin_seguimiento
     FROM clientes c
     LEFT JOIN interacciones_cliente i ON i.cliente_id = c.id
     WHERE c.activo = 1 AND c.estado != 'No Interesado'
       AND NOT EXISTS (
         SELECT 1 FROM seguimientos s WHERE s.cliente_id = c.id AND s.estado = 'Pendiente'
       )
     GROUP BY c.id
     HAVING dias_sin_seguimiento >= ?
     ORDER BY dias_sin_seguimiento DESC`,
    [diasUmbral]
  );
  return rows;
}

module.exports = {
  crear,
  buscarPorId,
  listarPendientes,
  listarPorCliente,
  marcarCompletado,
  marcarCancelado,
  listarAlertas
};