const pool = require('../db'); //importar para tener conexión con la base de datos

// ---------- Departamentos destino ----------
// Un anuncio puede ir a varios departamentos (tabla anuncios_departamentos).
// Sin ninguna fila = "Todos los departamentos" (incluye a los que se creen después).

const SQL_DEPARTAMENTO_NOMBRES = `(SELECT GROUP_CONCAT(d.nombre ORDER BY d.nombre SEPARATOR ', ')
          FROM anuncios_departamentos ad JOIN departamentos d ON d.id = ad.departamento_id
          WHERE ad.anuncio_id = a.id) AS departamento_nombre`;
const SQL_DEPARTAMENTO_IDS = `(SELECT GROUP_CONCAT(ad.departamento_id)
          FROM anuncios_departamentos ad WHERE ad.anuncio_id = a.id) AS departamento_ids_txt`;
const SQL_TOTAL_ARCHIVOS = `(SELECT COUNT(*) FROM anuncios_archivos aa WHERE aa.anuncio_id = a.id) AS total_archivos`;

// Condiciones reutilizables sobre el alias "a"
const SQL_ES_GENERAL = `NOT EXISTS (SELECT 1 FROM anuncios_departamentos x WHERE x.anuncio_id = a.id)`;
const SQL_ES_DE_ALGUN_DEPTO = `EXISTS (SELECT 1 FROM anuncios_departamentos x WHERE x.anuncio_id = a.id AND x.departamento_id IN (?))`;

// Convierte el texto "1,3" en un arreglo [1, 3] y deja solo los campos que usa el frontend.
function conDepartamentos(row) {
  if (!row) return row;
  const { departamento_ids_txt, departamento_id, ...resto } = row;
  return {
    ...resto,
    departamento_ids: departamento_ids_txt ? departamento_ids_txt.split(',').map(Number) : []
  };
}

async function establecerDepartamentos(anuncioId, departamentoIds) {
  await pool.query('DELETE FROM anuncios_departamentos WHERE anuncio_id = ?', [anuncioId]);
  for (const departamentoId of departamentoIds || []) {
    await pool.query(
      'INSERT INTO anuncios_departamentos (anuncio_id, departamento_id) VALUES (?, ?)',
      [anuncioId, departamentoId]
    );
  }
}

async function crear(datos) { //Recibe un objeto "datos"
  const [result] = await pool.query(
    `INSERT INTO anuncios (titulo, contenido, fecha_publicacion, notificado, creado_por_usuario_id)
     VALUES (?, ?, ?, ?, ?)`, //De esta forma no se pegan datos //snake_case
     //En este array se insertan los datos ordenadamente
    [datos.titulo, datos.contenido, datos.fechaPublicacion, datos.notificado ? 1 : 0, datos.creadoPorUsuarioId] //Si se notifica 1 sino 0, camelCase
  );
  await establecerDepartamentos(result.insertId, datos.departamentoIds);
  return result.insertId;
}

async function listarTodos() {
  const [rows] = await pool.query(
    `SELECT a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol,
            ${SQL_DEPARTAMENTO_NOMBRES}, ${SQL_DEPARTAMENTO_IDS},
            ${SQL_TOTAL_ARCHIVOS}
     FROM anuncios a
     JOIN usuarios u ON u.id = a.creado_por_usuario_id
     LEFT JOIN roles r ON r.id = u.rol_id
     ORDER BY a.fecha_publicacion DESC`
  );
  return rows.map(conDepartamentos);
}

// Anuncios que puede VER un usuario que no es admin
async function listarVisiblesPara(departamentoIds, incluirProgramadosPropios) {
  const columnas = `a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol,
            ${SQL_DEPARTAMENTO_NOMBRES}, ${SQL_DEPARTAMENTO_IDS},
            ${SQL_TOTAL_ARCHIVOS}`;
  const desde = `FROM anuncios a
     JOIN usuarios u ON u.id = a.creado_por_usuario_id
     LEFT JOIN roles r ON r.id = u.rol_id`;

  if (!departamentoIds || departamentoIds.length === 0) {
    const [rows] = await pool.query( //Solo generales
      `SELECT ${columnas}
       ${desde}
       WHERE ${SQL_ES_GENERAL} AND a.fecha_publicacion <= NOW()
       ORDER BY a.fecha_publicacion DESC`
    );
    return rows.map(conDepartamentos);
  }

  const condicionPropios = incluirProgramadosPropios //ver los programados (jefe)
    ? SQL_ES_DE_ALGUN_DEPTO
    : `(${SQL_ES_DE_ALGUN_DEPTO} AND a.fecha_publicacion <= NOW())`;

  const [rows] = await pool.query(
    `SELECT ${columnas}
     ${desde}
     WHERE (${SQL_ES_GENERAL} AND a.fecha_publicacion <= NOW())
        OR ${condicionPropios}
     ORDER BY a.fecha_publicacion DESC`,
    [departamentoIds]
  );
  return rows.map(conDepartamentos);
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT a.*, u.nombre AS autor_nombre, r.nombre AS autor_rol,
            ${SQL_DEPARTAMENTO_NOMBRES}, ${SQL_DEPARTAMENTO_IDS},
            ${SQL_TOTAL_ARCHIVOS}
     FROM anuncios a
     JOIN usuarios u ON u.id = a.creado_por_usuario_id
     LEFT JOIN roles r ON r.id = u.rol_id
     WHERE a.id = ?`,
    [id]
  );
  return conDepartamentos(rows[0]);
}

async function actualizar(id, datos) {
  await pool.query(
    `UPDATE anuncios
     SET titulo = ?, contenido = ?, fecha_publicacion = ?, fecha_edicion = NOW()
     WHERE id = ?`,
    [datos.titulo, datos.contenido, datos.fechaPublicacion, id]
  );
  await establecerDepartamentos(id, datos.departamentoIds);
}

async function eliminar(id) {
  await pool.query('DELETE FROM anuncios WHERE id = ?', [id]); // anuncios_departamentos y archivos se borran en cascada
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
    `SELECT a.*, ${SQL_DEPARTAMENTO_NOMBRES}, ${SQL_DEPARTAMENTO_IDS},
            ${SQL_TOTAL_ARCHIVOS}
     FROM anuncios a
     WHERE a.notificado = 0 AND a.fecha_publicacion <= NOW()`
  );
  return rows.map(conDepartamentos);
}

// Correos de los destinatarios de un anuncio: todos los usuarios activos si es
// para "Todos" (sin departamentos), o solo los de los departamentos indicados (sin repetir).
// Solo reciben el aviso quienes tienen usuario, porque el anuncio se ve dentro de la plataforma.
async function obtenerCorreosDestinatarios(departamentoIds) {
  if (!departamentoIds || departamentoIds.length === 0) {
    const [rows] = await pool.query(
      `SELECT DISTINCT email FROM usuarios WHERE activo = 1 AND email IS NOT NULL`
    );
    return rows.map(r => r.email);
  }

  const [rows] = await pool.query(
    `SELECT DISTINCT u.email
     FROM usuarios u
     JOIN empleados e ON e.id = u.empleado_id
     WHERE e.departamento_id IN (?) AND u.activo = 1 AND u.email IS NOT NULL`,
    [departamentoIds]
  );
  return rows.map(r => r.email);
}

// Empleados activos de los departamentos indicados (o de toda la empresa si es "Todos") que NO tienen
// un usuario activo con correo: no podrán ver el anuncio ni recibirán el aviso por correo.
async function empleadosSinUsuario(departamentoIds) {
  const filtroDepartamento = departamentoIds && departamentoIds.length > 0 ? 'AND e.departamento_id IN (?)' : '';
  const [rows] = await pool.query(
    `SELECT e.nombre_completo
     FROM empleados e
     WHERE e.activo = 1 ${filtroDepartamento}
       AND NOT EXISTS (
         SELECT 1 FROM usuarios u
         WHERE u.empleado_id = e.id AND u.activo = 1 AND u.email IS NOT NULL AND u.email <> ''
       )
     ORDER BY e.nombre_completo`,
    filtroDepartamento ? [departamentoIds] : []
  );
  return rows.map(r => r.nombre_completo);
}

module.exports = {
  empleadosSinUsuario,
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