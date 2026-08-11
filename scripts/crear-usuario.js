require('dotenv').config();
const bcrypt = require('bcrypt');
const pool = require('../db');

async function crearUsuario() {
  const nombre = 'Fernanda Dubón';
  const email = 'fernandandr005@gmail.com';
  const passwordPlano = 'InforuM2026#';
  const rol = 'admin';

  const hash = await bcrypt.hash(passwordPlano, 10);

  await pool.query(
    'INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?, ?, ?, ?)',
    [nombre, email, hash, rol]
  );

  console.log('Usuario creado correctamente');
  process.exit(0);
}

crearUsuario();