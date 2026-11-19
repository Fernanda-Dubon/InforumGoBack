// Crea la tabla "solicitudes_copias": a quién se copia (solo lectura) en cada solicitud de permiso, incapacidad o vacaciones.
// Es idempotente: se puede ejecutar varias veces sin problema.
const pool = require('../db');

async function main() {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS solicitudes_copias (
       tipo ENUM('permiso','incapacidad','vacaciones') NOT NULL,
       solicitud_id INT NOT NULL,
       usuario_id INT NOT NULL,
       creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
       PRIMARY KEY (tipo, solicitud_id, usuario_id),
       KEY idx_copias_usuario (usuario_id),
       CONSTRAINT fk_copias_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE CASCADE
     ) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`
  );
  console.log('Tabla solicitudes_copias lista');
  await pool.end();
}

main().catch(err => { console.error(err.message); process.exit(1); });
