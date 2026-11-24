const pool = require('../db');

async function listarTodos() {
  const [rows] = await pool.query(
    `SELECT e.id, e.codigo, e.nombre_completo, e.identidad, e.pais, e.correo, e.telefono,
            e.fecha_nacimiento, e.genero, e.estado_civil, e.fecha_ingreso,
            e.direccion, e.activo, e.creado_en,
            e.departamento_id, d.nombre AS departamento_nombre,
            e.puesto_id, p.nombre AS puesto_nombre, e.tipo_empleado
     FROM empleados e
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     ORDER BY e.creado_en DESC`
  );
  return rows;
}

// Empleados ACTIVOS de los departamentos indicados (para la lista de vacaciones del equipo).
// departamentoIds = null -> de toda la empresa; [] -> ninguno.
async function listarActivosPorDepartamentos(departamentoIds) {
  if (Array.isArray(departamentoIds) && departamentoIds.length === 0) return [];
  const filtro = Array.isArray(departamentoIds) ? 'AND e.departamento_id IN (?)' : '';
  const [rows] = await pool.query(
    `SELECT e.id, e.codigo, e.nombre_completo, e.fecha_ingreso, e.tipo_empleado,
            e.departamento_id, d.nombre AS departamento_nombre, p.nombre AS puesto_nombre
     FROM empleados e
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     WHERE e.activo = 1 ${filtro}
     ORDER BY e.nombre_completo`,
    Array.isArray(departamentoIds) ? [departamentoIds] : []
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT e.id, e.codigo, e.nombre_completo, e.identidad, e.pais, e.correo, e.telefono,
            e.fecha_nacimiento, e.genero, e.estado_civil, e.fecha_ingreso,
            e.direccion, e.activo, e.creado_en,
            e.departamento_id, d.nombre AS departamento_nombre,
            e.puesto_id, p.nombre AS puesto_nombre, p.perfil AS puesto_perfil, e.tipo_empleado
     FROM empleados e
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     WHERE e.id = ?`,
    [id]
  );
  return rows[0];
}

async function buscarPorCodigo(codigo) {
  const [rows] = await pool.query('SELECT id FROM empleados WHERE codigo = ?', [codigo]);
  return rows[0];
}

async function buscarPorIdentidad(identidad) {
  const [rows] = await pool.query('SELECT id FROM empleados WHERE identidad = ?', [identidad]);
  return rows[0];
}

// Calcula el siguiente código disponible (EMP-001, EMP-002, EMP-003...)
// buscando el número más alto que ya exista y sumándole 1.
async function siguienteCodigo() {
  const [rows] = await pool.query(
    `SELECT codigo FROM empleados
     WHERE codigo REGEXP '^EMP-[0-9]+$'
     ORDER BY CAST(SUBSTRING(codigo, 5) AS UNSIGNED) DESC
     LIMIT 1`
  );

  if (rows.length === 0) return 'EMP-001';

  const ultimoNumero = parseInt(rows[0].codigo.split('-')[1], 10);
  const siguienteNumero = ultimoNumero + 1;
  return `EMP-${String(siguienteNumero).padStart(3, '0')}`;
}

async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO empleados
      (codigo, nombre_completo, identidad, pais, correo, telefono, fecha_nacimiento,
       genero, estado_civil, departamento_id, puesto_id, tipo_empleado, fecha_ingreso, direccion, activo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      datos.codigo, datos.nombreCompleto, datos.identidad, datos.pais || 'Honduras', datos.correo || null, datos.telefono || null,
      datos.fechaNacimiento || null, datos.genero, datos.estadoCivil,
      datos.departamentoId, datos.puestoId, datos.tipoEmpleado, datos.fechaIngreso, datos.direccion || null
    ]
  );
  return result.insertId;
}

async function actualizar(id, datos) {
  await pool.query(
    `UPDATE empleados SET
      codigo = ?, nombre_completo = ?, identidad = ?, pais = ?, correo = ?, telefono = ?,
      fecha_nacimiento = ?, genero = ?, estado_civil = ?, departamento_id = ?,
      puesto_id = ?, tipo_empleado = ?, fecha_ingreso = ?, direccion = ?
     WHERE id = ?`,
    [
      datos.codigo, datos.nombreCompleto, datos.identidad, datos.pais || 'Honduras', datos.correo || null, datos.telefono || null,
      datos.fechaNacimiento || null, datos.genero, datos.estadoCivil,
      datos.departamentoId, datos.puestoId, datos.tipoEmpleado, datos.fechaIngreso, datos.direccion || null,
      id
    ]
  );
}

async function actualizarEstado(id, activo) {
  await pool.query('UPDATE empleados SET activo = ? WHERE id = ?', [activo, id]);
}

async function eliminar(id) {
  await pool.query('DELETE FROM empleados WHERE id = ?', [id]);
}

//Lista desplegable de empleados disponibles para usuario
async function listarDisponibles(usuarioIdActual) {
  const [rows] = await pool.query(
    `SELECT e.id, e.nombre_completo, e.codigo
     FROM empleados e
     LEFT JOIN usuarios u ON u.empleado_id = e.id
     WHERE u.id IS NULL OR u.id = ?
     ORDER BY e.nombre_completo`,
    [usuarioIdActual || 0]
  );
  return rows;
}

module.exports = {
  listarTodos,
  listarActivosPorDepartamentos,
  buscarPorId,
  buscarPorCodigo,
  buscarPorIdentidad,
  siguienteCodigo,
  crear,
  actualizar,
  actualizarEstado,
  eliminar,
  listarDisponibles
};