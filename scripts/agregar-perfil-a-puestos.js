// Agrega la columna "perfil" (perfil del puesto) a la tabla puestos. Se puede ejecutar varias veces sin problema.
const pool = require('../db');

async function main() {
  const [cols] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'puestos' AND COLUMN_NAME = 'perfil'`
  );
  if (cols.length === 0) {
    await pool.query('ALTER TABLE puestos ADD COLUMN perfil TEXT NULL AFTER descripcion');
    console.log('Columna puestos.perfil agregada');
  } else {
    console.log('La columna puestos.perfil ya existía');
  }
  await pool.end();
}

main().catch(err => { console.error(err.message); process.exit(1); });
