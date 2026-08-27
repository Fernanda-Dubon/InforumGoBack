const pool = require('../db');

async function listarTodos() {
  const [rows] = await pool.query(
    `SELECT id, nombre_empresa, rubro, direccion, nombre_contacto, cargo_contacto,
            telefono, correo, producto_ofrecido, activo, creado_en
     FROM clientes
     ORDER BY creado_en DESC`
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT id, nombre_empresa, rubro, direccion, nombre_contacto, cargo_contacto,
            telefono, correo, producto_ofrecido, activo, creado_en
     FROM clientes
     WHERE id = ?`,
    [id]
  );
  return rows[0];
}

async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO clientes
      (nombre_empresa, rubro, direccion, nombre_contacto, cargo_contacto, telefono, correo, producto_ofrecido, activo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      datos.nombreEmpresa, datos.rubro || null, datos.direccion || null,
      datos.nombreContacto, datos.cargoContacto || null, datos.telefono || null,
      datos.correo || null, datos.productoOfrecido || null
    ]
  );
  return result.insertId;
}

async function actualizar(id, datos) {
  await pool.query(
    `UPDATE clientes SET
      nombre_empresa = ?, rubro = ?, direccion = ?, nombre_contacto = ?,
      cargo_contacto = ?, telefono = ?, correo = ?, producto_ofrecido = ?
     WHERE id = ?`,
    [
      datos.nombreEmpresa, datos.rubro || null, datos.direccion || null,
      datos.nombreContacto, datos.cargoContacto || null, datos.telefono || null,
      datos.correo || null, datos.productoOfrecido || null,
      id
    ]
  );
}

async function actualizarEstado(id, activo) {
  await pool.query('UPDATE clientes SET activo = ? WHERE id = ?', [activo, id]);
}

async function eliminar(id) {
  await pool.query('DELETE FROM clientes WHERE id = ?', [id]);
}

module.exports = {
  listarTodos,
  buscarPorId,
  crear,
  actualizar,
  actualizarEstado,
  eliminar
};