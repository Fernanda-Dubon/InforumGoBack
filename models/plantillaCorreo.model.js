const pool = require('../db');

async function listarTodas() {
  const [rows] = await pool.query(
    `SELECT p.*, u.nombre AS creado_por_nombre
     FROM plantillas_correo p
     LEFT JOIN usuarios u ON u.id = p.creado_por_usuario_id
     ORDER BY p.creado_en DESC`
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query('SELECT * FROM plantillas_correo WHERE id = ?', [id]);
  return rows[0];
}

// excluirId se usa al editar, para que no choque contra sí misma.
async function buscarPorNombre(nombre, excluirId = null) {
  const [rows] = await pool.query(
    'SELECT id FROM plantillas_correo WHERE nombre = ? AND (? IS NULL OR id != ?)',
    [nombre, excluirId, excluirId]
  );
  return rows[0];
}

async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO plantillas_correo (nombre, asunto, cuerpo, creado_por_usuario_id)
     VALUES (?, ?, ?, ?)`,
    [datos.nombre, datos.asunto, datos.cuerpo, datos.creadoPorUsuarioId]
  );
  return result.insertId;
}

async function actualizar(id, datos) {
  await pool.query(
    'UPDATE plantillas_correo SET nombre = ?, asunto = ?, cuerpo = ? WHERE id = ?',
    [datos.nombre, datos.asunto, datos.cuerpo, id]
  );
}

async function actualizarEstado(id, activa) {
  await pool.query('UPDATE plantillas_correo SET activa = ? WHERE id = ?', [activa, id]);
}

async function eliminar(id) {
  await pool.query('DELETE FROM plantillas_correo WHERE id = ?', [id]);
}

module.exports = {
    listarTodas,
    buscarPorId,
    buscarPorNombre,
    crear,
    actualizar,
    actualizarEstado,
    eliminar
};