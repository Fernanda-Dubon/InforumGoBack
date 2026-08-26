const pool = require('../db');

async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO anuncios (titulo, contenido, departamento_id, fecha_publicacion, notificado, creado_por_usuario_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [datos.titulo, datos.contenido, datos.departamentoId, datos.fechaPublicacion, datos.notificado ? 1 : 0, datos.creadoPorUsuarioId]
  );
  return result.insertId;
}

async function listarTodos() {
  const [rows] = await pool.query(
    `SELECT a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol,
            d.nombre AS departamento_nombre
     FROM anuncios a
     JOIN usuarios u ON u.id = a.creado_por_usuario_id
     LEFT JOIN roles r ON r.id = u.rol_id
     LEFT JOIN departamentos d ON d.id = a.departamento_id
     ORDER BY a.fecha_publicacion DESC`
  );
  return rows;
}

// Anuncios que puede VER un usuario que no gestiona todo:
// - "Todos" (departamento_id NULL) ya publicados
// - Los de sus propios departamentos (publicados, o programados si los lidera —
//   para que un jefe pueda ver/editar los suyos antes de que salgan)
async function listarVisiblesPara(departamentoIds, incluirProgramadosPropios) {
  if (!departamentoIds || departamentoIds.length === 0) {
    const [rows] = await pool.query(
      `SELECT a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol, d.nombre AS departamento_nombre
       FROM anuncios a
       JOIN usuarios u ON u.id = a.creado_por_usuario_id
       LEFT JOIN roles r ON r.id = u.rol_id
       LEFT JOIN departamentos d ON d.id = a.departamento_id
       WHERE a.departamento_id IS NULL AND a.fecha_publicacion <= NOW()
       ORDER BY a.fecha_publicacion DESC`
    );
    return rows;
  }

  const condicionPropios = incluirProgramadosPropios
    ? 'a.departamento_id IN (?)'
    : '(a.departamento_id IN (?) AND a.fecha_publicacion <= NOW())';

  const [rows] = await pool.query(
    `SELECT a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol, d.nombre AS departamento_nombre
     FROM anuncios a
     JOIN usuarios u ON u.id = a.creado_por_usuario_id
     LEFT JOIN roles r ON r.id = u.rol_id
     LEFT JOIN departamentos d ON d.id = a.departamento_id
     WHERE (a.departamento_id IS NULL AND a.fecha_publicacion <= NOW())
        OR ${condicionPropios}
     ORDER BY a.fecha_publicacion DESC`,
    [departamentoIds]
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol, d.nombre AS departamento_nombre
     FROM anuncios a
     JOIN usuarios u ON u.id = a.creado_por_usuario_id
     LEFT JOIN roles r ON r.id = u.rol_id
     LEFT JOIN departamentos d ON d.id = a.departamento_id
     WHERE a.id = ?`,
    [id]
  );
  return rows[0];
}

async function actualizar(id, datos) {
  await pool.query(
    `UPDATE anuncios
     SET titulo = ?, contenido = ?, departamento_id = ?, fecha_publicacion = ?, fecha_edicion = NOW()
     WHERE id = ?`,
    [datos.titulo, datos.contenido, datos.departamentoId, datos.fechaPublicacion, id]
  );
}

async function eliminar(id) {
  await pool.query('DELETE FROM anuncios WHERE id = ?', [id]);
}

async function marcarNotificado(id) {
  await pool.query('UPDATE anuncios SET notificado = 1 WHERE id = ?', [id]);
}

// Anuncios programados cuya fecha de publicación ya llegó y aún no se notificaron (para el cron).
async function listarPendientesDeNotificar() {
  const [rows] = await pool.query(
    `SELECT a.*, d.nombre AS departamento_nombre
     FROM anuncios a
     LEFT JOIN departamentos d ON d.id = a.departamento_id
     WHERE a.notificado = 0 AND a.fecha_publicacion <= NOW()`
  );
  return rows;
}

// Correos de los destinatarios de un anuncio: todos los usuarios activos si es
// para "Todos" (departamentoId null), o solo los del departamento indicado.
async function obtenerCorreosDestinatarios(departamentoId) {
  if (!departamentoId) {
    const [rows] = await pool.query(
      `SELECT email FROM usuarios WHERE activo = 1 AND email IS NOT NULL`
    );
    return rows.map(r => r.email);
  }

  const [rows] = await pool.query(
    `SELECT u.email
     FROM usuarios u
     JOIN empleados e ON e.id = u.empleado_id
     WHERE e.departamento_id = ? AND u.activo = 1 AND u.email IS NOT NULL`,
    [departamentoId]
  );
  return rows.map(r => r.email);
}

module.exports = {
  crear,
  listarTodos,
  listarVisiblesPara,
  buscarPorId,
  actualizar,
  eliminar,
  marcarNotificado,
  listarPendientesDeNotificar,
  obtenerCorreosDestinatarios
};