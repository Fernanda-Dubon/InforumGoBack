const pool = require('../db');

async function listarTodos() {
  const [rows] = await pool.query(
    'SELECT id, nombre, descripcion, creado_en FROM roles ORDER BY creado_en DESC'
  );
  return rows;
}

async function buscarPorId(id) {
  const [rolRows] = await pool.query(
    'SELECT id, nombre, descripcion, creado_en FROM roles WHERE id = ?',
    [id]
  );
  const rol = rolRows[0];
  if (!rol) return null;

  const [permisosRows] = await pool.query(
    `SELECT p.id, p.codigo, p.modulo, p.descripcion
     FROM roles_permisos rp
     JOIN permisos p ON p.id = rp.permiso_id
     WHERE rp.rol_id = ?
     ORDER BY p.modulo, p.id`,
    [id]
  );

  return { ...rol, permisos: permisosRows };
}

async function crear(nombre, descripcion, permisoIds) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [result] = await conn.query(
      'INSERT INTO roles (nombre, descripcion) VALUES (?, ?)',
      [nombre, descripcion || null]
    );
    const rolId = result.insertId;

    if (permisoIds && permisoIds.length > 0) {
      const valores = permisoIds.map(pid => [rolId, pid]);
      await conn.query(
        'INSERT INTO roles_permisos (rol_id, permiso_id) VALUES ?',
        [valores]
      );
    }

    await conn.commit();
    return rolId;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function actualizar(id, nombre, descripcion, permisoIds) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      'UPDATE roles SET nombre = ?, descripcion = ? WHERE id = ?',
      [nombre, descripcion || null, id]
    );

    // Estrategia simple: borrar todos los permisos actuales y volver a insertar
    // los nuevos. Es más fácil de razonar que comparar diferencias uno a uno.
    await conn.query('DELETE FROM roles_permisos WHERE rol_id = ?', [id]);

    if (permisoIds && permisoIds.length > 0) {
      const valores = permisoIds.map(pid => [id, pid]);
      await conn.query(
        'INSERT INTO roles_permisos (rol_id, permiso_id) VALUES ?',
        [valores]
      );
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// usuarios.rol_id no tiene una llave foránea real hacia roles.id en la base
// de datos (a diferencia de las FK de usuarios.id, que sí son RESTRICT) —
// por eso hay que contar manualmente antes de borrar: si no, MySQL borra el
// rol sin quejarse y deja a esos usuarios con el rol en blanco.
async function contarUsuariosConRol(id) {
  const [rows] = await pool.query('SELECT COUNT(*) AS total FROM usuarios WHERE rol_id = ?', [id]);
  return rows[0].total;
}

async function eliminar(id) {
  await pool.query('DELETE FROM roles WHERE id = ?', [id]);
  // roles_permisos se limpia solo gracias a "ON DELETE CASCADE"
  // que ya definimos en esa tabla
}

module.exports = { listarTodos, buscarPorId, crear, actualizar, eliminar, contarUsuariosConRol };