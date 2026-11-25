// Migración: asignar vacaciones a un empleado (jefes o quien tenga el permiso).
//  1) solicitudes_vacaciones: columnas asignado_por_usuario_id y asignado_en (quién asignó las vacaciones y cuándo).
//     Las solicitudes que pidieron los propios empleados quedan con estos campos vacíos (NULL).
//  2) Permiso "vacaciones.asignar" (módulo vacaciones). Se asigna al rol Admin; desde Roles y Permisos el
//     administrador se lo puede dar a los roles que quiera (por ejemplo, el de los jefes).
// Los datos que ya existen NO cambian. Se puede ejecutar más de una vez.
// IMPORTANTE: ejecutarlo ANTES de iniciar el servidor con esta versión del código.
//
//   node scripts/agregar-asignacion-vacaciones.js

require('dotenv').config();
const pool = require('../db');

const CODIGO = 'vacaciones.asignar';
const COLUMNAS = [
  ['asignado_por_usuario_id', 'INT NULL'],
  ['asignado_en', 'DATETIME NULL']
];

async function resumen() {
  const [r] = await pool.query('SELECT estado, COUNT(*) AS filas, COALESCE(SUM(dias_solicitados),0) AS dias FROM solicitudes_vacaciones GROUP BY estado ORDER BY estado');
  return r.map(x => ({ estado: x.estado, filas: x.filas, dias: Number(x.dias) }));
}

(async () => {
  const antes = await resumen();
  console.log('ANTES  ', JSON.stringify(antes));

  for (const [nombre, definicion] of COLUMNAS) {
    const [c] = await pool.query('SHOW COLUMNS FROM solicitudes_vacaciones LIKE ?', [nombre]);
    if (c.length === 0) {
      await pool.query(`ALTER TABLE solicitudes_vacaciones ADD COLUMN ${nombre} ${definicion}`);
      console.log(`Columna ${nombre} creada.`);
    } else console.log(`Columna ${nombre} ya existía.`);
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let [p] = await conn.query('SELECT id FROM permisos WHERE codigo = ?', [CODIGO]);
    let permisoId;
    if (p.length === 0) {
      const [r] = await conn.query(
        'INSERT INTO permisos (codigo, modulo, descripcion) VALUES (?, ?, ?)',
        [CODIGO, 'vacaciones', 'Asignar vacaciones a un empleado de su equipo (o de toda la empresa): se crean aprobadas, se rebajan del saldo y queda registro']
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
      } else console.log(`El rol Admin (id ${rolId}) ya tenía el permiso.`);
    }
    await conn.commit();
  } catch (err) {
    try { await conn.rollback(); } catch {}
    throw err;
  } finally {
    conn.release();
  }

  const despues = await resumen();
  console.log('DESPUÉS', JSON.stringify(despues));
  const igual = JSON.stringify(antes) === JSON.stringify(despues);
  console.log(igual ? 'OK: las solicitudes (por estado: filas y días) son exactamente las mismas.' : 'ATENCIÓN: los totales cambiaron, revisar.');
  console.log('Listo. Desde Roles y Permisos, el administrador puede dar "vacaciones.asignar" a los roles que quiera.');
  process.exit(igual ? 0 : 1);
})().catch(err => { console.error('Error:', err.message); process.exit(1); });
