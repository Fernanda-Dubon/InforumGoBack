// Agrega la columna "perfil" (perfil del puesto) a la tabla puestos. Se puede ejecutar varias veces sin problema.
const pool = require('../db');

async function main() {
  const [cols] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'puestos' AND COLUMN_NAME = 'perfil'`
  );
  if (cols.length === 0) {
    await pool.query('ALTER TABLE puestos ADD COLUMN perfil TEXT NULL');
    console.log('Columna puestos.perfil agregada');
  } else {
    console.log('La columna puestos.perfil ya existía');
  }

  // La "descripción" del puesto se eliminó de la aplicación: lo que tuviera escrito pasa al perfil (si el perfil está vacío).
  // Solo aplica si la columna descripcion todavía existe (luego se borra con scripts/eliminar-descripcion-de-puestos.js).
  const [desc] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'puestos' AND COLUMN_NAME = 'descripcion'`
  );
  if (desc.length > 0) {
    const [r] = await pool.query(
      `UPDATE puestos SET perfil = descripcion
       WHERE (perfil IS NULL OR TRIM(perfil) = '') AND descripcion IS NOT NULL AND TRIM(descripcion) <> ''`
    );
    console.log(`Descripciones copiadas al perfil: ${r.affectedRows}`);
  }
  await pool.end();
}

main().catch(err => { console.error(err.message); process.exit(1); });
