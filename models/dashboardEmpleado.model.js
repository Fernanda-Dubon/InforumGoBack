const pool = require('../db');
const vacacionModel = require('./vacaciones.model');
const empleadoModel = require('./empleado.model');

//Extrae el saldo de días disponibles de vacaciones
async function saldoVacaciones(empleadoId) {
  const empleado = await empleadoModel.buscarPorId(empleadoId); //trae el empleado con fecha ingreso y días fijos
  if (!empleado) return null;

  const saldo = await vacacionModel.obtenerSaldoEmpleado( //Calculo de días
    empleado.id,
    empleado.fecha_ingreso,
    empleado.dias_vacaciones_fijos
  );
  return saldo.diasDisponibles;
}

//Mis solicitudes pendientes
async function totalMisPendientes(empleadoId) {
  const [rows] = await pool.query(
    `SELECT
      (SELECT COUNT(*) FROM solicitudes_permiso WHERE empleado_id = ? AND estado = 'Pendiente') AS permisos,
      (SELECT COUNT(*) FROM incapacidades WHERE empleado_id = ? AND estado = 'Pendiente') AS incapacidades,
      (SELECT COUNT(*) FROM solicitudes_vacaciones WHERE empleado_id = ? AND estado = 'Pendiente') AS vacaciones`,
    [empleadoId, empleadoId, empleadoId] // una por cada consulta
  );
  const r = rows[0]; //una fila
  return Number(r.permisos) + Number(r.incapacidades) + Number(r.vacaciones); //number convierte el valor a numero
}

//Ultimos 5 anuncios
async function ultimosAnuncios(departamentoId) {
  const [rows] = await pool.query(
    //Anuncios generales (sin departamentos) o dirigidos, entre otros, a su departamento
    `SELECT a.id, a.titulo, a.contenido, a.fecha_publicacion
     FROM anuncios a
     WHERE a.fecha_publicacion <= NOW()
       AND (NOT EXISTS (SELECT 1 FROM anuncios_departamentos x WHERE x.anuncio_id = a.id)
            OR EXISTS (SELECT 1 FROM anuncios_departamentos x WHERE x.anuncio_id = a.id AND x.departamento_id = ?))
     ORDER BY a.fecha_publicacion DESC
     LIMIT 5`,
    [departamentoId]
  );
  return rows;
}

async function cumpleanosDeLaSemana() {
  const dias = []; //lista vacía
  const cursor = new Date(); //Fecha de hoy, se moverá d x d
  for (let i = 0; i < 7; i++) { // se repite hoy + 6 días
    const mm = String(cursor.getMonth() + 1).padStart(2, '0'); 
    const dd = String(cursor.getDate()).padStart(2, '0');
    //Guarda el texto 'MM-DD' y avanza el cursor un día. 12-31, 01-01
    dias.push(`${mm}-${dd}`);
    cursor.setDate(cursor.getDate() + 1);
  }

  const [rows] = await pool.query(
    //Si el empleado está activo, se convierte la fecha en texto y se guarda en el array días
    //Esto para identificar si cumple años esta semana
    `SELECT nombre_completo, fecha_nacimiento
     FROM empleados
     WHERE activo = 1 AND DATE_FORMAT(fecha_nacimiento, '%m-%d') IN (?)`,
    [dias]
  );
  return rows;
}

//cuántos días faltan entre hoy y ese feriado
async function proximoFeriado() {
  const [rows] = await pool.query(
    `SELECT nombre, fecha, DATEDIFF(fecha, CURDATE()) AS dias_faltan
     FROM feriados
     WHERE fecha >= CURDATE() 
     ORDER BY fecha ASC
     LIMIT 1`
  );
  return rows[0] || null;
}

async function obtenerResumen(empleadoId, departamentoId) {
  const [saldo, pendientes, anuncios, cumpleanos, feriado] = await Promise.all([
    saldoVacaciones(empleadoId),
    totalMisPendientes(empleadoId),
    ultimosAnuncios(departamentoId),
    cumpleanosDeLaSemana(),
    proximoFeriado()
  ]);

  return {
    saldoVacaciones: saldo,
    totalPendientes: pendientes,
    ultimosAnuncios: anuncios,
    cumpleanosSemana: cumpleanos,
    proximoFeriado: feriado
  };
}

module.exports = { obtenerResumen };