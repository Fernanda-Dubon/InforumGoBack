// Migración: anuncios que son EVENTOS.
//  1) Agrega a "anuncios" las columnas: es_evento, evento_inicio, evento_fin, evento_lugar, evento_enlace_virtual.
//     Los anuncios que ya existen quedan igual (es_evento = 0 y el resto vacío).
//  2) Crea la tabla anuncios_asistencias: la respuesta de cada persona ("Si" o "No") y cuándo respondió, y
//     cuándo se le envió el recordatorio de 24 horas.
// No cambia ni borra ningún dato. Se puede ejecutar más de una vez.
// IMPORTANTE: ejecutarlo ANTES de iniciar el servidor con esta versión del código.
//
//   node scripts/agregar-eventos-anuncios.js

require('dotenv').config();
const pool = require('../db');

const COLUMNAS = [
  ['es_evento', 'TINYINT(1) NOT NULL DEFAULT 0'],
  ['evento_inicio', 'DATETIME NULL'],
  ['evento_fin', 'DATETIME NULL'],
  ['evento_lugar', 'VARCHAR(200) NULL'],
  ['evento_enlace_virtual', 'VARCHAR(500) NULL']
];

(async () => {
  const [[{ antes }]] = await pool.query('SELECT COUNT(*) AS antes FROM anuncios');

  for (const [nombre, definicion] of COLUMNAS) {
    const [existe] = await pool.query(
      `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'anuncios' AND COLUMN_NAME = ?`, [nombre]);
    if (existe.length === 0) {
      await pool.query(`ALTER TABLE anuncios ADD COLUMN ${nombre} ${definicion}`);
      console.log(`Columna anuncios.${nombre} agregada.`);
    } else {
      console.log(`La columna anuncios.${nombre} ya existía.`);
    }
  }

  await pool.query(
    `CREATE TABLE IF NOT EXISTS anuncios_asistencias (
       id INT AUTO_INCREMENT PRIMARY KEY,
       anuncio_id INT NOT NULL,
       usuario_id INT NOT NULL,
       respuesta ENUM('Si','No') NOT NULL,
       respondido_en DATETIME NOT NULL,
       recordatorio_enviado_en DATETIME NULL,
       UNIQUE KEY uq_asistencia_anuncio_usuario (anuncio_id, usuario_id),
       CONSTRAINT fk_asistencia_anuncio FOREIGN KEY (anuncio_id) REFERENCES anuncios(id) ON DELETE CASCADE,
       CONSTRAINT fk_asistencia_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  console.log('Tabla anuncios_asistencias lista.');

  const [[{ despues, eventos }]] = await pool.query('SELECT COUNT(*) AS despues, COALESCE(SUM(es_evento),0) AS eventos FROM anuncios');
  console.log(`Anuncios antes: ${antes}, después: ${despues} (eventos: ${eventos}; los existentes siguen siendo anuncios normales).`);
  process.exit(0);
})().catch(err => { console.error('Error:', err.message); process.exit(1); });
