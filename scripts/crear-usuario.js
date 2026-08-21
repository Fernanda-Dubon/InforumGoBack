// Crea (o resetea la contraseña de) un usuario Admin desde la terminal.
// Útil para el primer arranque, cuando todavía no hay ningún usuario en el sistema.
//
// Uso: node scripts/crear-usuario.js
// (edita las constantes de abajo antes de correrlo)

require('dotenv').config();
const bcrypt = require('bcrypt');
const pool = require('../db');

const NOMBRE = 'Fernanda Dubón';
const EMAIL = 'fernandandr005@gmail.com';
const PASSWORD_PLANO = 'InforuM2026#';
const ROL_NOMBRE = 'Admin'; // debe existir una fila en la tabla `roles` con este nombre

async function crearUsuario() {
  const [rolRows] = await pool.query('SELECT id FROM roles WHERE nombre = ?', [ROL_NOMBRE]);
  const rol = rolRows[0];

  if (!rol) {
    console.error(`No existe un rol llamado "${ROL_NOMBRE}" en la tabla roles. Créalo primero.`);
    process.exit(1);
  }

  const hash = await bcrypt.hash(PASSWORD_PLANO, 10);

  const [existente] = await pool.query('SELECT id FROM usuarios WHERE email = ?', [EMAIL]);

  if (existente[0]) {
    await pool.query(
      'UPDATE usuarios SET nombre = ?, password_hash = ?, rol_id = ?, activo = 1 WHERE email = ?',
      [NOMBRE, hash, rol.id, EMAIL]
    );
    console.log('Usuario existente actualizado correctamente.');
  } else {
    await pool.query(
      'INSERT INTO usuarios (nombre, email, password_hash, rol_id, activo) VALUES (?, ?, ?, ?, 1)',
      [NOMBRE, EMAIL, hash, rol.id]
    );
    console.log('Usuario creado correctamente.');
  }

  process.exit(0);
}

crearUsuario().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
