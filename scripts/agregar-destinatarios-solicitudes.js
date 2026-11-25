// Migración: "Destinatarios de solicitudes" (Configuración).
//  1) Crea la tabla destinatarios_solicitudes: las personas (cuentas de usuario) que reciben SIEMPRE los correos de solicitudes
//     (permisos, incapacidades y vacaciones), además del jefe del departamento. Sin límite de cantidad.
//  2) La llena con quienes reciben hoy esos correos (usuarios activos con un rol que tiene el permiso general.notificar_rrhh),
//     para que nadie deje de recibir el día del cambio. Solo si la tabla está vacía (no pisa lo que ya se haya configurado).
//  3) Crea el permiso "destinatarios_solicitudes.editar" y se lo asigna al rol Admin.
//  4) Marca el permiso viejo general.notificar_rrhh como "en desuso" (todavía NO lo borra: se retira con
//     scripts/retirar-permiso-notificar-rrhh.js cuando el sistema nuevo ya esté publicado).
// No cambia ninguna solicitud ni ningún otro dato. Se puede ejecutar más de una vez.
// IMPORTANTE: ejecutarlo ANTES de iniciar el servidor con esta versión del código.
//
//   node scripts/agregar-destinatarios-solicitudes.js

require('dotenv').config();
const pool = require('../db');

const CODIGO = 'destinatarios_solicitudes.editar';
const DESCRIPCION = 'Configurar quiénes reciben siempre los correos de solicitudes (permisos, incapacidades y vacaciones), además del jefe';

(async () => {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS destinatarios_solicitudes (
       id INT AUTO_INCREMENT PRIMARY KEY,
       usuario_id INT NOT NULL,
       agregado_por_usuario_id INT NULL,
       creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
       UNIQUE KEY uq_destinatarios_usuario (usuario_id),
       CONSTRAINT fk_destinatarios_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  console.log('Tabla destinatarios_solicitudes lista.');

  // 2) Lista inicial: quienes reciben hoy
  const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM destinatarios_solicitudes');
  if (total === 0) {
    const [actuales] = await pool.query(
      `SELECT DISTINCT u.id, u.nombre
       FROM usuarios u
       JOIN roles_permisos rp ON rp.rol_id = u.rol_id
       JOIN permisos p ON p.id = rp.permiso_id
       WHERE p.codigo = 'general.notificar_rrhh' AND u.activo = 1 AND u.email IS NOT NULL AND u.email <> ''
       ORDER BY u.nombre`
    );
    for (const u of actuales) {
      await pool.query('INSERT INTO destinatarios_solicitudes (usuario_id, agregado_por_usuario_id) VALUES (?, NULL)', [u.id]);
      console.log(`  Destinatario inicial: ${u.nombre}`);
    }
    console.log(`Lista inicial: ${actuales.length} persona(s) (las que reciben hoy).`);
  } else {
    console.log(`La lista ya tenía ${total} persona(s): no se tocó.`);
  }

  // 3) Permiso nuevo
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let [p] = await conn.query('SELECT id FROM permisos WHERE codigo = ?', [CODIGO]);
    let permisoId;
    if (p.length === 0) {
      const [r] = await conn.query('INSERT INTO permisos (codigo, modulo, descripcion) VALUES (?, ?, ?)', [CODIGO, 'destinatarios_solicitudes', DESCRIPCION]);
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
    // 4) El permiso viejo queda marcado como en desuso (no se borra todavía)
    await conn.query(
      "UPDATE permisos SET descripcion = ? WHERE codigo = 'general.notificar_rrhh'",
      ['[En desuso] Reemplazado por Configuración > Destinatarios de solicitudes. Ya no se usa para enviar correos']
    );
    await conn.commit();
  } catch (err) {
    try { await conn.rollback(); } catch {}
    throw err;
  } finally {
    conn.release();
  }

  const [lista] = await pool.query(
    `SELECT u.nombre, u.email FROM destinatarios_solicitudes d JOIN usuarios u ON u.id = d.usuario_id ORDER BY u.nombre`);
  console.log('Destinatarios de solicitudes ahora:'); console.table(lista);
  console.log('Listo. Desde Roles y Permisos, el administrador puede dar "destinatarios_solicitudes.editar" a quien deba editar la lista.');
  process.exit(0);
})().catch(err => { console.error('Error:', err.message); process.exit(1); });
