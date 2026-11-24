// Migración: permiso "vacaciones.ver_equipo" — ver la lista del equipo con sus días de vacaciones disponibles.
//  Crea el permiso y se lo asigna al rol Admin (a los demás roles, por ejemplo el de los jefes de área,
//  se les asigna desde Roles y Permisos). No cambia ningún dato existente.
// Se puede ejecutar más de una vez: lo que ya existe no se vuelve a crear.
//
//   node scripts/crear-permiso-vacaciones-equipo.js

require('dotenv').config();
const pool = require('../db');

const CODIGO = 'vacaciones.ver_equipo';

async function main() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let [p] = await conn.query('SELECT id FROM permisos WHERE codigo = ?', [CODIGO]);
    let permisoId;
    if (p.length === 0) {
      const [r] = await conn.query(
        'INSERT INTO permisos (codigo, modulo, descripcion) VALUES (?, ?, ?)',
        [CODIGO, 'vacaciones', 'Ver vacaciones del equipo: lista de los empleados de los departamentos que lidera con sus días de vacaciones disponibles (solo lectura)']
      );
      permisoId = r.insertId;
      console.log(`Permiso "${CODIGO}" creado (id ${permisoId}).`);
    } else {
      permisoId = p[0].id;
      console.log(`El permiso "${CODIGO}" ya existía (id ${permisoId}).`);
    }

    const [admin] = await conn.query("SELECT id FROM roles WHERE nombre = 'Admin'");
    for (const { id: rolId } of admin) {
      const [ya] = await conn.query('SELECT 1 FROM roles_permisos WHERE rol_id = ? AND permiso_id = ?', [rolId, permisoId]);
      if (ya.length === 0) {
        await conn.query('INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (?, ?)', [rolId, permisoId]);
        console.log(`Permiso asignado al rol Admin (id ${rolId}).`);
      } else {
        console.log(`El rol Admin (id ${rolId}) ya tenía el permiso.`);
      }
    }
    await conn.commit();
    console.log('Listo. Asígnalo al rol de los jefes desde Roles y Permisos.');
  } catch (err) {
    try { await conn.rollback(); } catch {}
    console.error('Error:', err.message);
    process.exitCode = 1;
  } finally {
    conn.release();
    process.exit(process.exitCode || 0);
  }
}

main();
