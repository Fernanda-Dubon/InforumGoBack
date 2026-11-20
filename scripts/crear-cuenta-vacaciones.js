// Migración: "Cuenta de vacaciones" — rebajar días de vacaciones disponibles de uno, varios o todos los empleados.
//  1) Crea la tabla vacaciones_ajustes (registro de cada rebaja: quién, a quién, cuántos días y por qué).
//  2) Crea el permiso "cuenta_vacaciones.gestionar" y se lo asigna al rol Admin
//     (a los demás roles se les asigna desde Roles y Permisos).
// Se puede ejecutar más de una vez: lo que ya existe no se vuelve a crear.
//
//   node scripts/crear-cuenta-vacaciones.js

require('dotenv').config();
const pool = require('../db');

const CODIGO = 'cuenta_vacaciones.gestionar';

async function main() {
  const conn = await pool.getConnection();
  try {
    await conn.query(
      `CREATE TABLE IF NOT EXISTS vacaciones_ajustes (
         id INT AUTO_INCREMENT PRIMARY KEY,
         lote VARCHAR(36) NOT NULL,                      -- agrupa a los empleados rebajados en una misma operación
         empleado_id INT NOT NULL,
         dias INT NOT NULL,                              -- días que se rebajan del saldo disponible
         comentario VARCHAR(500) NOT NULL,
         periodo_inicio DATE NOT NULL,                   -- inicio del período de vacaciones al que aplica (último aniversario)
         registrado_por_usuario_id INT NOT NULL,
         anulado TINYINT(1) NOT NULL DEFAULT 0,          -- 1 = se anuló (el registro se conserva, pero ya no resta)
         anulado_por_usuario_id INT NULL,
         anulado_en DATETIME NULL,
         creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         KEY idx_ajustes_empleado_periodo (empleado_id, periodo_inicio),
         KEY idx_ajustes_lote (lote),
         CONSTRAINT fk_ajustes_empleado FOREIGN KEY (empleado_id) REFERENCES empleados(id) ON DELETE CASCADE,
         CONSTRAINT fk_ajustes_registrado_por FOREIGN KEY (registrado_por_usuario_id) REFERENCES usuarios(id),
         CONSTRAINT fk_ajustes_anulado_por FOREIGN KEY (anulado_por_usuario_id) REFERENCES usuarios(id)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );
    console.log('Tabla vacaciones_ajustes lista.');

    await conn.beginTransaction();
    let [p] = await conn.query('SELECT id FROM permisos WHERE codigo = ?', [CODIGO]);
    let permisoId;
    if (p.length === 0) {
      const [r] = await conn.query(
        'INSERT INTO permisos (codigo, modulo, descripcion) VALUES (?, ?, ?)',
        [CODIGO, 'cuenta_vacaciones', 'Gestionar la cuenta de vacaciones: rebajar días disponibles de los empleados, ver el historial y anular rebajas']
      );
      permisoId = r.insertId;
      console.log(`Permiso "${CODIGO}" creado (id ${permisoId}).`);
    } else {
      permisoId = p[0].id;
      console.log(`El permiso "${CODIGO}" ya existía (id ${permisoId}).`);
    }

    const [admin] = await conn.query("SELECT id FROM roles WHERE nombre = 'Admin'");
    for (const { id: rolId } of admin) {
      const [ya] = await conn.query('SELECT 1 FROM roles_permisos WHERE rol_id = ? AND permiso_id = ?', [rolId, permisoId]);
      if (ya.length === 0) {
        await conn.query('INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (?, ?)', [rolId, permisoId]);
        console.log(`Permiso asignado al rol Admin (id ${rolId}).`);
      } else {
        console.log(`El rol Admin (id ${rolId}) ya tenía el permiso.`);
      }
    }
    await conn.commit();
    console.log('Listo.');
  } catch (err) {
    try { await conn.rollback(); } catch {}
    console.error('Error:', err.message);
    process.exitCode = 1;
  } finally {
    conn.release();
    process.exit(process.exitCode || 0);
  }
}

main();
