// Agrega empleados.pais ('Honduras' | 'Guatemala').
//  - Honduras: teléfono con +504 (como hasta ahora).
//  - Guatemala: teléfono con +502.
// La identidad se maneja igual en ambos países.
// Todos los empleados que ya existen quedan como 'Honduras', que es como están validados hoy.
// Se puede ejecutar más de una vez: si la columna ya existe no toca nada.
// IMPORTANTE: ejecutarlo ANTES de reiniciar el servidor con esta versión del código.
const pool = require('../db');

(async () => {
  const [col] = await pool.query("SHOW COLUMNS FROM empleados LIKE 'pais'");
  if (col.length > 0) {
    console.log('La columna empleados.pais ya existe. No se hizo nada.');
    process.exit(0);
  }

  await pool.query("ALTER TABLE empleados ADD COLUMN pais ENUM('Honduras','Guatemala') NOT NULL DEFAULT 'Honduras' AFTER identidad");
  console.log('Columna empleados.pais creada (los empleados existentes quedaron como Honduras).');

  const [resumen] = await pool.query('SELECT pais, COUNT(*) AS total FROM empleados GROUP BY pais');
  console.table(resumen);
  process.exit(0);
})().catch(err => { console.error('Error:', err.message); process.exit(1); });
