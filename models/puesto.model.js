const pool = require('../db');

async function listarTodos() {
  const [rows] = await pool.query(
    `SELECT p.id, p.nombre, p.descripcion, p.creado_en,
            p.departamento_id, d.nombre AS departamento_nombre
     FROM puestos p
     JOIN departamentos d ON d.id = p.departamento_id
     ORDER BY d.nombre, p.nombre`
  );
  return rows;
}

async function listarPorDepartamento(departamentoId) {
  const [rows] = await pool.query(
    'SELECT id, nombre, descripcion, departamento_id FROM puestos WHERE departamento_id = ? ORDER BY nombre',
    [departamentoId]
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT p.id, p.nombre, p.descripcion, p.perfil, p.creado_en,
            p.departamento_id, d.nombre AS departamento_nombre
     FROM puestos p
     JOIN departamentos d ON d.id = p.departamento_id
     WHERE p.id = ?`,
    [id]
  );
  return rows[0];
}

async function buscarPorNombreYDepartamento(nombre, departamentoId) {
  const [rows] = await pool.query(
    'SELECT id, nombre FROM puestos WHERE nombre = ? AND departamento_id = ?',
    [nombre, departamentoId]
  );
  return rows[0];
}

async function crear(nombre, descripcion, departamentoId, perfil) {
  const [result] = await pool.query(
    'INSERT INTO puestos (nombre, descripcion, perfil, departamento_id) VALUES (?, ?, ?, ?)',
    [nombre, descripcion || null, perfil || null, departamentoId]
  );
  return result.insertId;
}

async function actualizar(id, nombre, descripcion, departamentoId, perfil) {
  await pool.query(
    'UPDATE puestos SET nombre = ?, descripcion = ?, perfil = ?, departamento_id = ? WHERE id = ?',
    [nombre, descripcion || null, perfil || null, departamentoId, id]
  );
}

async function eliminar(id) {
  await pool.query('DELETE FROM puestos WHERE id = ?', [id]);
}

module.exports = {
  listarTodos,
  listarPorDepartamento,
  buscarPorId,
  buscarPorNombreYDepartamento,
  crear,
  actualizar,
  eliminar
};