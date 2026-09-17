// Migración puntual: crea los permisos que hacían falta para dejar de
// depender del NOMBRE del rol ("Admin", "RRHH") en el código, y en vez de
// eso usar permisos configurables desde Roles y Permisos.
//
// Se corre una sola vez: node scripts/agregar-permisos-basados-en-rol.js
//
// Qué agrega:
// - permisos.eliminar_ajenas / vacaciones.eliminar_ajenas / incapacidades.eliminar_ajenas
//   -> antes esto dependía de "general.ver_toda_empresa"; ahora es un permiso
//      propio y explícito para eliminar solicitudes que no son del usuario
//      ni de un departamento que lidera.
// - general.notificar_rrhh
//   -> antes las notificaciones de nuevas solicitudes de permiso/vacaciones/
//      incapacidades le llegaban a quien tuviera el rol llamado exactamente
//      "RRHH"; ahora depende de este permiso.
//
// A quién se le asignan (para no cambiar el comportamiento actual de nadie):
// - eliminar_ajenas: a todos los roles que hoy ya tienen "general.ver_toda_empresa"
//   (son quienes hoy, en la práctica, pueden eliminar solicitudes ajenas).
// - notificar_rrhh: solo al rol que hoy se llama "RRHH" (es el único que hoy
//   recibe esas notificaciones).

require('dotenv').config();
const pool = require('../db');

const NUEVOS_PERMISOS = [
  { codigo: 'permisos.eliminar_ajenas', modulo: 'permisos', descripcion: 'Eliminar solicitudes de permiso de otras personas o departamentos' },
  { codigo: 'vacaciones.eliminar_ajenas', modulo: 'vacaciones', descripcion: 'Eliminar solicitudes de vacaciones de otras personas o departamentos' },
  { codigo: 'incapacidades.eliminar_ajenas', modulo: 'incapacidades', descripcion: 'Eliminar incapacidades de otras personas o departamentos' },
  { codigo: 'general.notificar_rrhh', modulo: 'general', descripcion: 'Recibir por correo las notificaciones de nuevas solicitudes (permisos, vacaciones, incapacidades)' }
];

async function main() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const idsNuevos = {};
    for (const p of NUEVOS_PERMISOS) {
      const [result] = await conn.query(
        'INSERT INTO permisos (codigo, modulo, descripcion) VALUES (?, ?, ?)',
        [p.codigo, p.modulo, p.descripcion]
      );
      idsNuevos[p.codigo] = result.insertId;
      console.log(`Creado permiso "${p.codigo}" (id ${result.insertId})`);
    }

    // Roles que hoy tienen "general.ver_toda_empresa" -> reciben los 3 permisos de eliminar_ajenas.
    const [rolesVerTodo] = await conn.query(
      `SELECT rp.rol_id FROM roles_permisos rp
       JOIN permisos p ON p.id = rp.permiso_id
       WHERE p.codigo = 'general.ver_toda_empresa'`
    );

    const permisosEliminarAjenas = [
      idsNuevos['permisos.eliminar_ajenas'],
      idsNuevos['vacaciones.eliminar_ajenas'],
      idsNuevos['incapacidades.eliminar_ajenas']
    ];

    for (const { rol_id } of rolesVerTodo) {
      for (const permisoId of permisosEliminarAjenas) {
        await conn.query('INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (?, ?)', [rol_id, permisoId]);
      }
      console.log(`Rol ${rol_id}: agregados los 3 permisos de eliminar_ajenas`);
    }

    // Rol que hoy se llama exactamente "RRHH" -> recibe general.notificar_rrhh.
    const [rolesRRHH] = await conn.query(`SELECT id FROM roles WHERE nombre = 'RRHH'`);
    for (const { id: rolId } of rolesRRHH) {
      await conn.query('INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (?, ?)', [rolId, idsNuevos['general.notificar_rrhh']]);
      console.log(`Rol ${rolId} (RRHH): agregado general.notificar_rrhh`);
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
