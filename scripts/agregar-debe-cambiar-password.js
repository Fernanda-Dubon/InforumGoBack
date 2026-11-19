// Agrega usuarios.debe_cambiar_password: 1 = en su próximo ingreso debe elegir una contraseña nueva.
// Los usuarios que ya existen quedan en 0 (no se les pide nada). Se puede ejecutar varias veces.
const pool = require('../db');

async function main() {
  const [cols] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'debe_cambiar_password'`
  );
  if (cols.length === 0) {
    await pool.query('ALTER TABLE usuarios ADD COLUMN debe_cambiar_password TINYINT(1) NOT NULL DEFAULT 0');
    console.log('Columna usuarios.debe_cambiar_password agregada');
  } else {
    console.log('La columna usuarios.debe_cambiar_password ya existía');
  }
  await pool.end();
}

main().catch(err => { console.error(err.message); process.exit(1); });
