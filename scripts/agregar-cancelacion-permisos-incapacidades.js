// Migración: cancelar (revertir) permisos e incapacidades ya aprobados, solo para dejar historial (no devuelven días).
//  1) El estado de solicitudes_permiso e incapacidades admite un valor nuevo: 'Cancelada'.
//  2) Columnas para el registro de la cancelación (quién, cuándo y por qué) en las dos tablas.
//  3) Permisos "permisos.cancelar" e "incapacidades.cancelar". Se asignan al rol Admin; desde Roles y Permisos el
//     administrador se los puede dar a los roles que quiera.
// Los datos que ya existen NO cambian: todas las solicitudes conservan su estado y quedan sin cancelación.
// Se puede ejecutar más de una vez: lo que ya está hecho no se vuelve a tocar.
// IMPORTANTE: ejecutarlo ANTES de iniciar el servidor con esta versión del código.
//
//   node scripts/agregar-cancelacion-permisos-incapacidades.js

require('dotenv').config();
const pool = require('../db');

const TABLAS = [
  { tabla: 'solicitudes_permiso', permiso: 'permisos.cancelar', modulo: 'permisos',
    descripcion: 'Cancelar (revertir) permisos ya aprobados, por ejemplo si no se tomaron: solo deja historial, no devuelve días' },
  { tabla: 'incapacidades', permiso: 'incapacidades.cancelar', modulo: 'incapacidades',
    descripcion: 'Cancelar (revertir) incapacidades ya aprobadas, por ejemplo por una equivocación en la fecha: solo deja historial' }
];

const COLUMNAS = [
  ['cancelado_por_usuario_id', 'INT NULL'],
  ['cancelado_en', 'DATETIME NULL'],
  ['motivo_cancelacion', 'VARCHAR(500) NULL']
];

async function resumen() {
  const salida = {};
  for (const { tabla } of TABLAS) {
    const [r] = await pool.query(`SELECT estado, COUNT(*) AS filas FROM ${tabla} GROUP BY estado ORDER BY estado`);
    salida[tabla] = r.map(x => `${x.estado}:${x.filas}`).join(', ') || '(vacía)';
  }
  return salida;
}

(async () => {
  const antes = await resumen();
  console.log('ANTES  ', JSON.stringify(antes));

  for (const { tabla, permiso, modulo, descripcion } of TABLAS) {
    const [est] = await pool.query(`SHOW COLUMNS FROM ${tabla} LIKE 'estado'`);
    if (!/'Cancelada'/.test(est[0].Type)) {
      await pool.query(`ALTER TABLE ${tabla} MODIFY estado ENUM('Pendiente','Aprobado','Rechazado','Cancelada') NOT NULL DEFAULT 'Pendiente'`);
      console.log(`${tabla}.estado: se agregó el valor 'Cancelada'.`);
    } else console.log(`${tabla}.estado ya admitía 'Cancelada'.`);

    for (const [nombre, definicion] of COLUMNAS) {
      const [c] = await pool.query(`SHOW COLUMNS FROM ${tabla} LIKE ?`, [nombre]);
      if (c.length === 0) {
        await pool.query(`ALTER TABLE ${tabla} ADD COLUMN ${nombre} ${definicion}`);
        console.log(`${tabla}.${nombre} creada.`);
      } else console.log(`${tabla}.${nombre} ya existía.`);
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      let [p] = await conn.query('SELECT id FROM permisos WHERE codigo = ?', [permiso]);
      let permisoId;
      if (p.length === 0) {
        const [r] = await conn.query('INSERT INTO permisos (codigo, modulo, descripcion) VALUES (?, ?, ?)', [permiso, modulo, descripcion]);
        permisoId = r.insertId;
        console.log(`Permiso "${permiso}" creado (id ${permisoId}).`);
      } else {
        permisoId = p[0].id;
        console.log(`El permiso "${permiso}" ya existía (id ${permisoId}).`);
      }
      const [admin] = await conn.query("SELECT id FROM roles WHERE nombre = 'Admin'");
      for (const { id: rolId } of admin) {
        const [ya] = await conn.query('SELECT 1 FROM roles_permisos WHERE rol_id = ? AND permiso_id = ?', [rolId, permisoId]);
        if (ya.length === 0) {
          await conn.query('INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (?, ?)', [rolId, permisoId]);
          console.log(`  "${permiso}" asignado al rol Admin (id ${rolId}).`);
        } else console.log(`  El rol Admin (id ${rolId}) ya tenía "${permiso}".`);
      }
      await conn.commit();
    } catch (err) {
      try { await conn.rollback(); } catch {}
      throw err;
    } finally {
      conn.release();
    }
  }

  const despues = await resumen();
  console.log('DESPUÉS', JSON.stringify(despues));
  const igual = JSON.stringify(antes) === JSON.stringify(despues);
  console.log(igual ? 'OK: las solicitudes (filas por estado) son exactamente las mismas.' : 'ATENCIÓN: los totales cambiaron, revisar.');
  console.log('Listo. Desde Roles y Permisos, el administrador puede dar los permisos nuevos a los roles que quiera.');
  process.exit(igual ? 0 : 1);
})().catch(err => { console.error('Error:', err.message); process.exit(1); });
