// Retira el permiso viejo general.notificar_rrhh (reemplazado por Configuración > Destinatarios de solicitudes).
// Ejecutarlo SOLO cuando el sistema nuevo ya esté publicado y funcionando: mientras el servidor viejo siga en uso, ese permiso
// todavía decide quién recibe los correos. Quita el permiso de todos los roles y lo borra de la lista de permisos.
// Se puede ejecutar más de una vez.
//
//   node scripts/retirar-permiso-notificar-rrhh.js

require('dotenv').config();
const pool = require('../db');

const CODIGO = 'general.notificar_rrhh';

(async () => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [p] = await conn.query('SELECT id FROM permisos WHERE codigo = ?', [CODIGO]);
    if (p.length === 0) {
      console.log(`El permiso "${CODIGO}" ya no existe. No se hizo nada.`);
      await conn.rollback();
      process.exit(0);
    }
    const [roles] = await conn.query('SELECT rol_id FROM roles_permisos WHERE permiso_id = ?', [p[0].id]);
    await conn.query('DELETE FROM roles_permisos WHERE permiso_id = ?', [p[0].id]);
    await conn.query('DELETE FROM permisos WHERE id = ?', [p[0].id]);
    await conn.commit();
    console.log(`Permiso "${CODIGO}" retirado (estaba en ${roles.length} rol(es)).`);
  } catch (err) {
    try { await conn.rollback(); } catch {}
    console.error('Error:', err.message);
    process.exitCode = 1;
  } finally {
    conn.release();
    process.exit(process.exitCode || 0);
  }
})();
