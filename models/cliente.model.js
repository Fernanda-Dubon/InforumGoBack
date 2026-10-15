const pool = require('../db');

async function listarTodos() {
  const [rows] = await pool.query(
    `SELECT c.id, c.nombre_empresa, c.rubro_id, s.nombre AS rubro_nombre, c.direccion,
            c.nombre_contacto, c.cargo_contacto, c.telefono, c.correo, c.producto_ofrecido,
            c.activo, c.estado, c.creado_en
     FROM clientes c
     LEFT JOIN sectores s ON s.id = c.rubro_id
     ORDER BY c.creado_en DESC`
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT c.id, c.nombre_empresa, c.rubro_id, s.nombre AS rubro_nombre, c.direccion,
            c.nombre_contacto, c.cargo_contacto, c.telefono, c.correo, c.producto_ofrecido,
            c.activo, c.estado, c.creado_en
     FROM clientes c
     LEFT JOIN sectores s ON s.id = c.rubro_id
     WHERE c.id = ?`,
    [id]
  );
  return rows[0];
}

async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO clientes
      (nombre_empresa, rubro_id, direccion, nombre_contacto, cargo_contacto, telefono, correo, producto_ofrecido, activo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      datos.nombreEmpresa, datos.rubroId || null, datos.direccion || null,
      datos.nombreContacto, datos.cargoContacto || null, datos.telefono || null,
      datos.correo || null, datos.productoOfrecido || null
    ]
  );
  return result.insertId;
}

async function actualizar(id, datos) {
  await pool.query(
    `UPDATE clientes SET
      nombre_empresa = ?, rubro_id = ?, direccion = ?, nombre_contacto = ?,
      cargo_contacto = ?, telefono = ?, correo = ?, producto_ofrecido = ?
     WHERE id = ?`,
    [
      datos.nombreEmpresa, datos.rubroId || null, datos.direccion || null,
      datos.nombreContacto, datos.cargoContacto || null, datos.telefono || null,
      datos.correo || null, datos.productoOfrecido || null,
      id
    ]
  );
}

async function actualizarEstado(id, activo) {
  await pool.query('UPDATE clientes SET activo = ? WHERE id = ?', [activo, id]);
}

async function actualizarEstadoComercial(id, estado) { //Nuevo → Contactado → Interesado → Reunión Agendada → Seguimiento Pendiente → No Interesado
  await pool.query('UPDATE clientes SET estado = ? WHERE id = ?', [estado, id]);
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
  actualizarEstadoComercial,
  eliminar
};