// Elimina la columna "descripcion" de la tabla puestos (la aplicación ya solo usa "perfil").
// Por seguridad NO borra nada si algún puesto tiene descripción que no esté ya en su perfil. Se puede ejecutar varias veces.
const pool = require('../db');

async function main() {
  const [cols] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'puestos' AND COLUMN_NAME = 'descripcion'`
  );
  if (cols.length === 0) {
    console.log('La columna puestos.descripcion ya no existe');
    return;
  }

  const [pendientes] = await pool.query(
    `SELECT id, nombre FROM puestos
     WHERE descripcion IS NOT NULL AND TRIM(descripcion) <> ''
       AND (perfil IS NULL OR TRIM(perfil) = '' OR perfil <> descripcion)`
  );
  if (pendientes.length > 0) {
    console.error('No se elimina: estos puestos tienen descripción que no está en su perfil. Ejecuta primero scripts/agregar-perfil-a-puestos.js y revisa:');
    console.table(pendientes);
    process.exitCode = 1;
    return;
  }

  await pool.query('ALTER TABLE puestos DROP COLUMN descripcion');
  console.log('Columna puestos.descripcion eliminada');
}

main().catch(err => { console.error(err.message); process.exitCode = 1; }).finally(() => pool.end());
