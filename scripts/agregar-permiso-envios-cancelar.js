// Migración puntual: agrega un permiso propio para cancelar envíos de
// correo, en vez de reutilizar "envios.crear" (que es para armar/programar
// envíos, no para cancelar los de otras personas).
//
// Se corre una sola vez: node scripts/agregar-permiso-envios-cancelar.js
//
// A quién se le asigna (para no cambiar el comportamiento actual de nadie):
// a todos los roles que hoy ya tienen "envios.crear".

require('dotenv').config();
const pool = require('../db');

async function main() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [result] = await conn.query(
      'INSERT INTO permisos (codigo, modulo, descripcion) VALUES (?, ?, ?)',
      ['envios.cancelar', 'envios', 'Cancelar un envío de correo programado']
    );
    const permisoId = result.insertId;
    console.log(`Creado permiso "envios.cancelar" (id ${permisoId})`);

    const [rolesConCrear] = await conn.query(
      `SELECT rp.rol_id FROM roles_permisos rp
       JOIN permisos p ON p.id = rp.permiso_id
       WHERE p.codigo = 'envios.crear'`
    );

    for (const { rol_id } of rolesConCrear) {
      await conn.query('INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (?, ?)', [rol_id, permisoId]);
      console.log(`Rol ${rol_id}: agregado envios.cancelar`);
    }

    await conn.commit();
    console.log('Listo.');
  } catch (err) {
    await conn.rollback();
    console.error('Error, se revirtió todo:', err);
    process.exitCode = 1;
  } finally {
    conn.release();
    process.exit();
  }
}

main();
