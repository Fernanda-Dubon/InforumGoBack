const pool = require('../db'); //importar para tener conexión con la base de datos
const { aTextoLocal, ahoraHonduras, enlaceGoogleCalendar } = require('../utils/eventoAnuncio');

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
  const salida = {
    ...resto,
    departamento_ids: departamento_ids_txt ? departamento_ids_txt.split(',').map(Number) : []
  };
  // Eventos: las fechas del evento son hora local de Honduras, sin zona horaria ('AAAA-MM-DDTHH:mm:ss').
  salida.es_evento = !!row.es_evento;
  if (salida.es_evento) {
    salida.evento_inicio = aTextoLocal(row.evento_inicio);
    salida.evento_fin = aTextoLocal(row.evento_fin);
    salida.enlace_google_calendar = enlaceGoogleCalendar({
      titulo: row.titulo, inicio: row.evento_inicio, fin: row.evento_fin,
      lugar: row.evento_lugar, esVirtual: !!row.evento_enlace_virtual, contenido: row.contenido
    });
  } else {
    salida.evento_inicio = null; salida.evento_fin = null; salida.evento_lugar = null; salida.evento_enlace_virtual = null;
    salida.enlace_google_calendar = null;
  }
  return salida;
}

// Campos del evento tal como se guardan (ordenados para el INSERT / UPDATE). Si no es evento, todo queda vacío.
function valoresEvento(datos) {
  const e = datos.evento;
  if (!datos.esEvento || !e) return [0, null, null, null, null];
  return [1, e.inicio, e.fin, e.lugar || null, e.enlaceVirtual || null];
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
    `INSERT INTO anuncios (titulo, contenido, fecha_publicacion, notificado, creado_por_usuario_id,
                           es_evento, evento_inicio, evento_fin, evento_lugar, evento_enlace_virtual)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, //De esta forma no se pegan datos //snake_case
     //En este array se insertan los datos ordenadamente
    [datos.titulo, datos.contenido, datos.fechaPublicacion, datos.notificado ? 1 : 0, datos.creadoPorUsuarioId, //Si se notifica 1 sino 0, camelCase
     ...valoresEvento(datos)]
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
     SET titulo = ?, contenido = ?, fecha_publicacion = ?, fecha_edicion = NOW(),
         es_evento = ?, evento_inicio = ?, evento_fin = ?, evento_lugar = ?, evento_enlace_virtual = ?
     WHERE id = ?`,
    [datos.titulo, datos.contenido, datos.fechaPublicacion, ...valoresEvento(datos), id]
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

// Correo del usuario que creó el anuncio (null si no tiene o está inactivo).
async function correoDelCreador(usuarioId) {
  const [rows] = await pool.query(
    `SELECT email FROM usuarios WHERE id = ? AND activo = 1 AND email IS NOT NULL AND email <> ''`, [usuarioId]);
  return rows.length ? rows[0].email : null;
}

// Usuarios activos destinatarios de un anuncio (mismos criterios que obtenerCorreosDestinatarios), con nombre y correo.
async function obtenerUsuariosDestinatarios(departamentoIds) {
  if (!departamentoIds || departamentoIds.length === 0) {
    const [rows] = await pool.query(
      `SELECT u.id, u.nombre, u.email FROM usuarios u WHERE u.activo = 1 AND u.email IS NOT NULL ORDER BY u.nombre`
    );
    return rows;
  }
  const [rows] = await pool.query(
    `SELECT DISTINCT u.id, u.nombre, u.email
     FROM usuarios u
     JOIN empleados e ON e.id = u.empleado_id
     WHERE e.departamento_id IN (?) AND u.activo = 1 AND u.email IS NOT NULL
     ORDER BY u.nombre`,
    [departamentoIds]
  );
  return rows;
}

// ---------- Eventos: asistencia y recordatorios ----------
// Las respuestas solo se dan desde la plataforma. respondido_en es hora de Honduras (igual que las fechas del evento).

// Guarda (o cambia) la respuesta de una persona. Si cambia de "Sí" a "No" y vuelve a "Sí", cuenta como una respuesta nueva
// (respondido_en se actualiza); el recordatorio ya enviado no se repite.
async function responder(anuncioId, usuarioId, respuesta) {
  await pool.query(
    `INSERT INTO anuncios_asistencias (anuncio_id, usuario_id, respuesta, respondido_en)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE respuesta = VALUES(respuesta), respondido_en = VALUES(respondido_en)`,
    [anuncioId, usuarioId, respuesta, ahoraHonduras()]
  );
}

async function miRespuesta(anuncioId, usuarioId) {
  const [rows] = await pool.query(
    'SELECT respuesta FROM anuncios_asistencias WHERE anuncio_id = ? AND usuario_id = ?', [anuncioId, usuarioId]);
  return rows.length ? rows[0].respuesta : null;
}

// Respuestas de un usuario a varios anuncios: { [anuncioId]: 'Si' | 'No' }
async function respuestasDeUsuario(usuarioId, anuncioIds) {
  if (!anuncioIds || anuncioIds.length === 0) return {};
  const [rows] = await pool.query(
    'SELECT anuncio_id, respuesta FROM anuncios_asistencias WHERE usuario_id = ? AND anuncio_id IN (?)', [usuarioId, anuncioIds]);
  const mapa = {};
  for (const r of rows) mapa[r.anuncio_id] = r.respuesta;
  return mapa;
}

// Listado de respuestas: quiénes asistirán, quiénes no y quiénes no han respondido (entre los destinatarios actuales).
async function listarRespuestas(anuncio) {
  const destinatarios = await obtenerUsuariosDestinatarios(anuncio.departamento_ids);
  const [filas] = await pool.query(
    `SELECT s.usuario_id, s.respuesta, s.respondido_en, u.nombre
     FROM anuncios_asistencias s JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.anuncio_id = ?`, [anuncio.id]);
  const porUsuario = new Map(filas.map(f => [f.usuario_id, f]));
  const salida = { asistiran: [], no_asistiran: [], sin_responder: [] };
  const agregar = (f, nombre) => {
    const persona = { usuario_id: f.usuario_id, nombre, respondido_en: aTextoLocal(f.respondido_en) };
    (f.respuesta === 'Si' ? salida.asistiran : salida.no_asistiran).push(persona);
  };
  for (const u of destinatarios) {
    const f = porUsuario.get(u.id);
    if (!f) salida.sin_responder.push({ usuario_id: u.id, nombre: u.nombre });
    else agregar(f, u.nombre);
  }
  // Quien respondió sin ser destinatario (por ejemplo, un administrador que ve todos los anuncios) también se muestra.
  const idsDestino = new Set(destinatarios.map(u => u.id));
  for (const f of filas) if (!idsDestino.has(f.usuario_id)) agregar(f, f.nombre);
  return {
    resumen: { asistiran: salida.asistiran.length, no_asistiran: salida.no_asistiran.length, sin_responder: salida.sin_responder.length, total: destinatarios.length },
    ...salida
  };
}

// El evento cambió: se mantienen las respuestas pero se vuelven a habilitar los recordatorios (para la nueva hora).
async function reiniciarRecordatorios(anuncioId) {
  await pool.query('UPDATE anuncios_asistencias SET recordatorio_enviado_en = NULL WHERE anuncio_id = ?', [anuncioId]);
}

// Recordatorios que toca enviar ahora (ahoraHN = 'AAAA-MM-DD HH:mm:ss' hora de Honduras): quienes confirmaron "Sí" ANTES de
// las 24 horas previas al inicio, el evento empieza dentro de las próximas 24 horas (y no ha empezado) y aún no se les avisó.
async function listarRecordatoriosPendientes(ahoraHN) {
  const [rows] = await pool.query(
    `SELECT s.id AS asistencia_id, s.usuario_id, u.nombre AS usuario_nombre, u.email AS usuario_email, a.*
     FROM anuncios_asistencias s
     JOIN anuncios a ON a.id = s.anuncio_id
     JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.respuesta = 'Si' AND s.recordatorio_enviado_en IS NULL
       AND a.es_evento = 1 AND a.notificado = 1
       AND a.evento_inicio > ? AND a.evento_inicio <= DATE_ADD(?, INTERVAL 24 HOUR)
       AND s.respondido_en <= DATE_SUB(a.evento_inicio, INTERVAL 24 HOUR)
       AND u.activo = 1 AND u.email IS NOT NULL AND u.email <> ''
     ORDER BY a.evento_inicio, s.id`,
    [ahoraHN, ahoraHN]
  );
  return rows.map(({ asistencia_id, usuario_id, usuario_nombre, usuario_email, ...fila }) => ({
    asistencia_id, usuario_id, nombre: usuario_nombre, email: usuario_email,
    anuncio: conDepartamentos(fila)
  }));
}

async function marcarRecordatorioEnviado(asistenciaId) {
  await pool.query('UPDATE anuncios_asistencias SET recordatorio_enviado_en = ? WHERE id = ?', [ahoraHonduras(), asistenciaId]);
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
  obtenerCorreosDestinatarios,
  obtenerUsuariosDestinatarios,
  correoDelCreador,
  responder,
  miRespuesta,
  respuestasDeUsuario,
  listarRespuestas,
  reiniciarRecordatorios,
  listarRecordatoriosPendientes,
  marcarRecordatorioEnviado
};