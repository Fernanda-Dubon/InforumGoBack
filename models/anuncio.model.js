const pool = require('../db'); //importar para tener conexión con la base de datos

async function crear(datos) { //Recibe un objeto "datos"
  const [result] = await pool.query(
    `INSERT INTO anuncios (titulo, contenido, departamento_id, fecha_publicacion, notificado, creado_por_usuario_id) 
     VALUES (?, ?, ?, ?, ?, ?)`, //De esta forma no se pegan datos //snake_case
     //En este array se insertan los datos ordenadamente
    [datos.titulo, datos.contenido, datos.departamentoId, datos.fechaPublicacion, datos.notificado ? 1 : 0, datos.creadoPorUsuarioId] //Si se notifica 1 sino 0, camelCase 
  );
  return result.insertId; 
}

async function listarTodos() {
  const [rows] = await pool.query(
    `SELECT a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol,
            d.nombre AS departamento_nombre,
            (SELECT COUNT(*) FROM anuncios_archivos aa WHERE aa.anuncio_id = a.id) AS total_archivos
     FROM anuncios a
     JOIN usuarios u ON u.id = a.creado_por_usuario_id
     LEFT JOIN roles r ON r.id = u.rol_id
     LEFT JOIN departamentos d ON d.id = a.departamento_id
     ORDER BY a.fecha_publicacion DESC`
  );
  return rows;
}

// Anuncios que puede VER un usuario que no es admin
async function listarVisiblesPara(departamentoIds, incluirProgramadosPropios) {
  if (!departamentoIds || departamentoIds.length === 0) {
    const [rows] = await pool.query( //Solo generales
      `SELECT a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol, d.nombre AS departamento_nombre,
              (SELECT COUNT(*) FROM anuncios_archivos aa WHERE aa.anuncio_id = a.id) AS total_archivos
       FROM anuncios a
       JOIN usuarios u ON u.id = a.creado_por_usuario_id
       LEFT JOIN roles r ON r.id = u.rol_id
       LEFT JOIN departamentos d ON d.id = a.departamento_id
       WHERE a.departamento_id IS NULL AND a.fecha_publicacion <= NOW()
       ORDER BY a.fecha_publicacion DESC`
    );
    return rows;
  }

  const condicionPropios = incluirProgramadosPropios //ver los programados (jefe)
    ? 'a.departamento_id IN (?)'
    : '(a.departamento_id IN (?) AND a.fecha_publicacion <= NOW())';

  const [rows] = await pool.query(
    `SELECT a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol, d.nombre AS departamento_nombre,
              (SELECT COUNT(*) FROM anuncios_archivos aa WHERE aa.anuncio_id = a.id) AS total_archivos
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
    `SELECT a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol, d.nombre AS departamento_nombre,
              (SELECT COUNT(*) FROM anuncios_archivos aa WHERE aa.anuncio_id = a.id) AS total_archivos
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

// ---------- Archivos adjuntos (hasta 5 por anuncio; tabla anuncios_archivos) ----------

async function listarArchivos(anuncioId) {
  const [rows] = await pool.query(
    `SELECT id, anuncio_id, archivo_nombre, archivo_ruta, archivo_mime
     FROM anuncios_archivos
     WHERE anuncio_id = ?
     ORDER BY id`,
    [anuncioId]
  );
  return rows;
}

async function buscarArchivo(anuncioId, archivoId) {
  const [rows] = await pool.query(
    `SELECT id, anuncio_id, archivo_nombre, archivo_ruta, archivo_mime
     FROM anuncios_archivos
     WHERE id = ? AND anuncio_id = ?`,
    [archivoId, anuncioId]
  );
  return rows[0];
}

// archivos: [{ nombre, ruta, mime }]
async function agregarArchivos(anuncioId, archivos) {
  for (const a of archivos) {
    await pool.query(
      `INSERT INTO anuncios_archivos (anuncio_id, archivo_nombre, archivo_ruta, archivo_mime)
       VALUES (?, ?, ?, ?)`,
      [anuncioId, a.nombre, a.ruta, a.mime]
    );
  }
}

async function eliminarArchivo(archivoId) {
  await pool.query('DELETE FROM anuncios_archivos WHERE id = ?', [archivoId]);
}

async function marcarNotificado(id) {
  await pool.query('UPDATE anuncios SET notificado = 1 WHERE id = ?', [id]);
}

// Anuncios programados cuya fecha de publicación ya llegó y aún no se notificaron (para el cron).
async function listarPendientesDeNotificar() {
  const [rows] = await pool.query(
    `SELECT a.*, d.nombre AS departamento_nombre,
            (SELECT COUNT(*) FROM anuncios_archivos aa WHERE aa.anuncio_id = a.id) AS total_archivos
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
  listarArchivos,
  buscarArchivo,
  agregarArchivos,
  eliminarArchivo,
  marcarNotificado,
  listarPendientesDeNotificar,
  obtenerCorreosDestinatarios
};