// Migración: asignar PERMISOS e INCAPACIDADES a un empleado (jefes o quien tenga el permiso), igual que las vacaciones.
//  1) solicitudes_permiso e incapacidades: columnas asignado_por_usuario_id y asignado_en (quién lo asignó y cuándo).
//     Los registros que ya existen (los que pidió el propio empleado) quedan con estos campos vacíos (NULL).
//  2) Permisos "permisos.asignar" e "incapacidades.asignar". Se asignan al rol Admin; desde Roles y Permisos el
//     administrador se los puede dar a los roles que quiera (por ejemplo, el de los jefes).
// Los datos que ya existen NO cambian. Se puede ejecutar más de una vez.
// IMPORTANTE: ejecutarlo ANTES de iniciar el servidor con esta versión del código.
//
//   node scripts/agregar-asignacion-permisos-incapacidades.js

require('dotenv').config();
const pool = require('../db');

const TABLAS = ['solicitudes_permiso', 'incapacidades'];
const COLUMNAS = [
  ['asignado_por_usuario_id', 'INT NULL'],
  ['asignado_en', 'DATETIME NULL']
];
const PERMISOS = [
  ['permisos.asignar', 'permisos', 'Asignar permisos a un empleado de su equipo (o de toda la empresa): se crean aprobados y queda registro. No afectan el saldo de vacaciones'],
  ['incapacidades.asignar', 'incapacidades', 'Asignar incapacidades a un empleado de su equipo (o de toda la empresa): se crean aprobadas y queda registro. No afectan el saldo de vacaciones']
];

async function resumen(tabla) {
  const [r] = await pool.query(`SELECT estado, COUNT(*) AS filas FROM ${tabla} GROUP BY estado ORDER BY estado`);
  return r.map(x => ({ estado: x.estado, filas: x.filas }));
}

(async () => {
  for (const tabla of TABLAS) console.log(`ANTES   ${tabla}`, JSON.stringify(await resumen(tabla)));

  for (const tabla of TABLAS) {
    for (const [nombre, definicion] of COLUMNAS) {
      const [c] = await pool.query(`SHOW COLUMNS FROM ${tabla} LIKE ?`, [nombre]);
      if (c.length === 0) {
        await pool.query(`ALTER TABLE ${tabla} ADD COLUMN ${nombre} ${definicion}`);
        console.log(`${tabla}: columna ${nombre} creada.`);
      } else console.log(`${tabla}: la columna ${nombre} ya existía.`);
    }
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [admin] = await conn.query("SELECT id FROM roles WHERE nombre = 'Admin'");
    for (const [codigo, modulo, descripcion] of PERMISOS) {
      const [p] = await conn.query('SELECT id FROM permisos WHERE codigo = ?', [codigo]);
      let permisoId;
      if (p.length === 0) {
        const [r] = await conn.query('INSERT INTO permisos (codigo, modulo, descripcion) VALUES (?, ?, ?)', [codigo, modulo, descripcion]);
        permisoId = r.insertId;
        console.log(`Permiso "${codigo}" creado (id ${permisoId}).`);
      } else {
        permisoId = p[0].id;
        console.log(`El permiso "${codigo}" ya existía (id ${permisoId}).`);
      }
      for (const { id: rolId } of admin) {
        const [ya] = await conn.query('SELECT 1 FROM roles_permisos WHERE rol_id = ? AND permiso_id = ?', [rolId, permisoId]);
        if (ya.length === 0) {
          await conn.query('INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (?, ?)', [rolId, permisoId]);
          console.log(`  asignado al rol Admin (id ${rolId}).`);
        } else console.log(`  el rol Admin (id ${rolId}) ya lo tenía.`);
      }
    }
    await conn.commit();
  } catch (err) {
    try { await conn.rollback(); } catch {}
    throw err;
  } finally {
    conn.release();
  }

  for (const tabla of TABLAS) console.log(`DESPUÉS ${tabla}`, JSON.stringify(await resumen(tabla)));
  console.log('Listo. Desde Roles y Permisos, el administrador puede dar "permisos.asignar" e "incapacidades.asignar" a los roles que deban poder asignarlos (por ejemplo, los jefes). Esas personas deben volver a iniciar sesión.');
  process.exit(0);
})().catch(err => { console.error('Error:', err.message); process.exit(1); });
