const pool = require('../db');

// MySQL espera 'AAAA-MM-DD HH:MM:SS' — convierte el ISO que manda el
// frontend ('2026-09-18T15:27:00.000Z') a ese formato antes de guardarlo.
function formatearParaMySQL(fechaIso) {
  if (!fechaIso) return null;
  return new Date(fechaIso).toISOString().slice(0, 19).replace('T', ' ');
}

async function crear(plantillaId, programadoPara, creadoPorUsuarioId) {
  const [result] = await pool.query(
    `INSERT INTO envios_correo (plantilla_id, programado_para, creado_por_usuario_id)
     VALUES (?, ?, ?)`,
    [plantillaId, formatearParaMySQL(programadoPara), creadoPorUsuarioId]
  );
  return result.insertId;
}

async function agregarDestinatarios(envioId, clienteIds) {
  const valores = clienteIds.map(clienteId => [envioId, clienteId]);
  await pool.query(
    'INSERT INTO envios_correo_destinatarios (envio_id, cliente_id) VALUES ?',
    [valores]
  );
}

// EL corazón de la deduplicación: todos los cliente_id que YA recibieron
// (estado = 'Enviado') esta plantilla específica, en cualquier envío pasado.
async function clientesYaRecibieronPlantilla(plantillaId) {
  const [rows] = await pool.query(
    `SELECT DISTINCT d.cliente_id
     FROM envios_correo_destinatarios d
     JOIN envios_correo e ON e.id = d.envio_id
     WHERE e.plantilla_id = ? AND d.estado = 'Enviado'`,
    [plantillaId]
  );
  return rows.map(r => r.cliente_id);
}

// Clientes a quienes YA se les envió una plantilla (estado = 'Enviado'), uno por cliente y plantilla:
// con la fecha del último envío y cuántas veces se le envió. Sin plantillaId trae todas las plantillas.
async function listarClientesEnviados(plantillaId) {
  const filtro = plantillaId ? 'AND p.id = ?' : '';
  const [rows] = await pool.query(
    `SELECT p.id AS plantilla_id, p.nombre AS plantilla_nombre,
            c.id AS cliente_id, c.nombre_empresa, c.nombre_contacto, c.correo,
            MAX(d.enviado_en) AS ultimo_envio, COUNT(*) AS veces
     FROM envios_correo_destinatarios d
     JOIN envios_correo e ON e.id = d.envio_id
     JOIN plantillas_correo p ON p.id = e.plantilla_id
     JOIN clientes c ON c.id = d.cliente_id
     WHERE d.estado = 'Enviado' ${filtro}
     GROUP BY p.id, p.nombre, c.id, c.nombre_empresa, c.nombre_contacto, c.correo
     ORDER BY p.nombre, c.nombre_empresa`,
    plantillaId ? [plantillaId] : []
  );
  return rows;
}

async function listarTodos() {
  const [rows] = await pool.query(
    `SELECT e.*, p.nombre AS plantilla_nombre, u.nombre AS creado_por_nombre,
            COUNT(d.id) AS total_destinatarios,
            SUM(d.estado = 'Enviado') AS total_enviados,
            SUM(d.estado = 'Fallido') AS total_fallidos
     FROM envios_correo e
     JOIN plantillas_correo p ON p.id = e.plantilla_id
     LEFT JOIN usuarios u ON u.id = e.creado_por_usuario_id
     LEFT JOIN envios_correo_destinatarios d ON d.envio_id = e.id
     GROUP BY e.id
     ORDER BY e.creado_en DESC`
  );
  return rows;
}

async function buscarPorId(id) {
  const [envios] = await pool.query(
    `SELECT e.*, p.nombre AS plantilla_nombre, p.asunto, p.cuerpo
     FROM envios_correo e
     JOIN plantillas_correo p ON p.id = e.plantilla_id
     WHERE e.id = ?`,
    [id]
  );
  if (!envios[0]) return null;

  const [destinatarios] = await pool.query(
    `SELECT d.*, c.nombre_empresa, c.correo, c.nombre_contacto
     FROM envios_correo_destinatarios d
     JOIN clientes c ON c.id = d.cliente_id
     WHERE d.envio_id = ?`,
    [id]
  );

  // Archivos adjuntos de la plantilla: se envían junto con cada correo
  const [archivos] = await pool.query(
    `SELECT archivo_nombre, archivo_ruta, archivo_mime
     FROM plantillas_archivos
     WHERE plantilla_id = ?
     ORDER BY id`,
    [envios[0].plantilla_id]
  );

  return { ...envios[0], destinatarios, archivos };
}

// Los que el scheduler (cron) debe procesar: ya llegó su fecha (o son inmediatos).
async function listarProgramadosParaEnviar() {
  const [rows] = await pool.query(
    `SELECT * FROM envios_correo
     WHERE estado = 'Programado' AND (programado_para IS NULL OR programado_para <= NOW())`
  );
  return rows;
}

async function destinatariosPendientes(envioId) {
  const [rows] = await pool.query(
    `SELECT d.*, c.nombre_empresa, c.nombre_contacto, c.correo
     FROM envios_correo_destinatarios d
     JOIN clientes c ON c.id = d.cliente_id
     WHERE d.envio_id = ? AND d.estado = 'Pendiente'`,
    [envioId]
  );
  return rows;
}

async function marcarDestinatarioEnviado(id) {
  await pool.query(
    `UPDATE envios_correo_destinatarios SET estado = 'Enviado', enviado_en = NOW() WHERE id = ?`,
    [id]
  );
}

async function marcarDestinatarioFallido(id, errorMensaje) {
  await pool.query(
    `UPDATE envios_correo_destinatarios SET estado = 'Fallido', error_mensaje = ? WHERE id = ?`,
    [errorMensaje?.substring(0, 255) || 'Error desconocido', id]
  );
}

async function actualizarEstadoEnvio(envioId, estado) {
  await pool.query('UPDATE envios_correo SET estado = ? WHERE id = ?', [estado, envioId]);
}

module.exports = {
  crear,
  agregarDestinatarios,
  clientesYaRecibieronPlantilla,
  listarClientesEnviados,
  listarTodos,
  buscarPorId,
  listarProgramadosParaEnviar,
  destinatariosPendientes,
  marcarDestinatarioEnviado,
  marcarDestinatarioFallido,
  actualizarEstadoEnvio
};