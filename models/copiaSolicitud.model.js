const pool = require('../db');

// "Copiar a": personas a quienes se copia una solicitud (permiso, incapacidad o vacaciones).
// Reciben el correo en copia (CC) y pueden abrir esa solicitud en SOLO LECTURA; no pueden gestionarla.

const TIPOS = ['permiso', 'incapacidad', 'vacaciones'];
const MAX_COPIADOS = 20;

// Usuarios activos que se pueden elegir (sin el propio usuario). Solo datos básicos: nombre, departamento y puesto.
async function listarCandidatos(excluirUsuarioId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.nombre, d.nombre AS departamento_nombre, p.nombre AS puesto_nombre
     FROM usuarios u
     LEFT JOIN empleados e ON e.id = u.empleado_id
     LEFT JOIN departamentos d ON d.id = e.departamento_id
     LEFT JOIN puestos p ON p.id = e.puesto_id
     WHERE u.activo = 1 AND u.id <> ?
     ORDER BY u.nombre`,
    [excluirUsuarioId]
  );
  return rows;
}

// Valida la lista que llega del formulario. Devuelve { error } o { ids, usuarios: [{ id, nombre, email }] }.
async function validarCopiados(copiarA, usuarioCreadorId) {
  // En formularios multipart la lista llega como texto (JSON, p. ej. "[3,5]"); en JSON llega como arreglo.
  if (typeof copiarA === 'string') {
    const texto = copiarA.trim();
    if (!texto) return { ids: [], usuarios: [] };
    try { copiarA = JSON.parse(texto); } catch { return { error: 'La lista de personas a copiar no es válida' }; }
  }
  if (copiarA === undefined || copiarA === null) return { ids: [], usuarios: [] };
  if (!Array.isArray(copiarA)) return { error: 'La lista de personas a copiar no es válida' };

  const ids = [...new Set(copiarA.map(Number))];
  if (ids.some(id => !Number.isInteger(id) || id <= 0)) return { error: 'La lista de personas a copiar no es válida' };
  if (ids.length > MAX_COPIADOS) return { error: `Solo puedes copiar a ${MAX_COPIADOS} personas como máximo` };
  if (ids.length === 0) return { ids: [], usuarios: [] };
  if (ids.includes(usuarioCreadorId)) return { error: 'No puedes copiarte a ti mismo' };

  const [usuarios] = await pool.query(
    'SELECT id, nombre, email FROM usuarios WHERE activo = 1 AND id IN (?)',
    [ids]
  );
  if (usuarios.length !== ids.length) return { error: 'Alguna de las personas a copiar no existe o está inactiva' };
  return { ids, usuarios };
}

async function guardar(tipo, solicitudId, usuarioIds) {
  if (!usuarioIds || usuarioIds.length === 0) return;
  await pool.query(
    'INSERT IGNORE INTO solicitudes_copias (tipo, solicitud_id, usuario_id) VALUES ?',
    [usuarioIds.map(usuarioId => [tipo, solicitudId, usuarioId])]
  );
}

async function listar(tipo, solicitudId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.nombre
     FROM solicitudes_copias c
     JOIN usuarios u ON u.id = c.usuario_id
     WHERE c.tipo = ? AND c.solicitud_id = ?
     ORDER BY u.nombre`,
    [tipo, solicitudId]
  );
  return rows;
}

// Copiados con su correo (solo usuarios activos), para avisarles el resultado de la solicitud.
async function listarConCorreo(tipo, solicitudId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.nombre, u.email
     FROM solicitudes_copias c
     JOIN usuarios u ON u.id = c.usuario_id
     WHERE c.tipo = ? AND c.solicitud_id = ? AND u.activo = 1`,
    [tipo, solicitudId]
  );
  return rows;
}

async function esCopiado(tipo, solicitudId, usuarioId) {
  if (!Number.isInteger(Number(solicitudId))) return false;
  const [rows] = await pool.query(
    'SELECT 1 FROM solicitudes_copias WHERE tipo = ? AND solicitud_id = ? AND usuario_id = ? LIMIT 1',
    [tipo, solicitudId, usuarioId]
  );
  return rows.length > 0;
}

// Se llama al eliminar la solicitud (la tabla no tiene llave foránea hacia ella porque sirve a tres tipos).
async function eliminarDeSolicitud(tipo, solicitudId) {
  await pool.query('DELETE FROM solicitudes_copias WHERE tipo = ? AND solicitud_id = ?', [tipo, solicitudId]);
}

module.exports = { TIPOS, MAX_COPIADOS, listarCandidatos, validarCopiados, guardar, listar, listarConCorreo, esCopiado, eliminarDeSolicitud };
