// Agrega empleados.tipo_empleado ('planilla' | 'servicio').
//  - planilla: vacaciones según el Código del Trabajo (10, 12, 15 y 20 días por antigüedad).
//  - servicio: 15 días de vacaciones fijos.
// Para NO cambiar los días que ya tienen hoy los empleados, los que están en un departamento con
// "dias_vacaciones_fijos" (ej. Consultoría) quedan como 'servicio'; el resto como 'planilla'.
// Se puede ejecutar más de una vez: si la columna ya existe no toca nada.
const pool = require('../db');

(async () => {
  const [col] = await pool.query("SHOW COLUMNS FROM empleados LIKE 'tipo_empleado'");
  if (col.length > 0) {
    console.log('La columna empleados.tipo_empleado ya existe. No se hizo nada.');
    process.exit(0);
  }

  await pool.query("ALTER TABLE empleados ADD COLUMN tipo_empleado ENUM('planilla','servicio') NOT NULL DEFAULT 'planilla' AFTER puesto_id");
  console.log('Columna empleados.tipo_empleado creada.');

  const [dep] = await pool.query("SHOW COLUMNS FROM departamentos LIKE 'dias_vacaciones_fijos'");
  if (dep.length > 0) {
    const [r] = await pool.query(
      `UPDATE empleados e
       JOIN departamentos d ON d.id = e.departamento_id
       SET e.tipo_empleado = 'servicio'
       WHERE d.dias_vacaciones_fijos IS NOT NULL`
    );
    console.log(`${r.affectedRows} empleado(s) de departamentos con días fijos quedaron como 'servicio'.`);
  }

  const [resumen] = await pool.query('SELECT tipo_empleado, COUNT(*) AS total FROM empleados GROUP BY tipo_empleado');
  console.table(resumen);
  process.exit(0);
})().catch(err => { console.error('Error:', err.message); process.exit(1); });
