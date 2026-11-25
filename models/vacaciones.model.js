const pool = require('../db');
const destinatarioModel = require('./destinatarioSolicitud.model');
const { calcularSaldo, fechaUltimoAniversario, fechaInicioVentana, aniversariosCompletos, fechaAniversarioNumero, periodoInicioVentana } = require('../utils/vacaciones.util');
const ajusteModel = require('./vacacionesAjuste.model');

async function crear(datos) {
  const [result] = await pool.query(
    `INSERT INTO solicitudes_vacaciones
      (empleado_id, fecha_inicio, fecha_fin, dias_solicitados, medio_dia, motivo, creado_por_usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [datos.empleadoId, datos.fechaInicio, datos.fechaFin, datos.diasSolicitados, datos.medioDia || null, datos.motivo || null, datos.creadoPorUsuarioId]
  );
  return result.insertId;
}

// Vacaciones ASIGNADAS por un jefe o por quien tenga el permiso: se crean directamente Aprobadas (sin pasar por aprobación),
// así que se rebajan del saldo del empleado al instante. Queda el registro de quién las asignó y cuándo.
// creado_por y revisado_por son quien asignó (el empleado no las pidió).
async function crearAsignada(datos) {
  const [result] = await pool.query(
    `INSERT INTO solicitudes_vacaciones
      (empleado_id, fecha_inicio, fecha_fin, dias_solicitados, medio_dia, motivo, estado,
       creado_por_usuario_id, revisado_por_usuario_id, fecha_revision, asignado_por_usuario_id, asignado_en)
     VALUES (?, ?, ?, ?, ?, ?, 'Aprobado', ?, ?, NOW(), ?, NOW())`,
    [datos.empleadoId, datos.fechaInicio, datos.fechaFin, datos.diasSolicitados, datos.medioDia || null, datos.motivo || null,
     datos.asignadoPorUsuarioId, datos.asignadoPorUsuarioId, datos.asignadoPorUsuarioId]
  );
  return result.insertId;
}

async function listarTodas() {
  const [rows] = await pool.query(
    `SELECT v.*, e.nombre_completo, e.codigo, e.fecha_ingreso, d.nombre AS departamento_nombre,
            d.id AS departamento_id, e.tipo_empleado, p.nombre AS puesto_nombre, ur.nombre AS revisado_por_nombre
     FROM solicitudes_vacaciones v
     JOIN empleados e ON e.id = v.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = v.revisado_por_usuario_id
     ORDER BY v.creado_en DESC`
  );
  return rows;
}

async function listarPorDepartamentos(departamentoIds) {
  if (!departamentoIds || departamentoIds.length === 0) return [];
  const [rows] = await pool.query(
    `SELECT v.*, e.nombre_completo, e.codigo, e.fecha_ingreso, d.nombre AS departamento_nombre,
            d.id AS departamento_id, e.tipo_empleado, p.nombre AS puesto_nombre, ur.nombre AS revisado_por_nombre
     FROM solicitudes_vacaciones v
     JOIN empleados e ON e.id = v.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = v.revisado_por_usuario_id
     WHERE e.departamento_id IN (?)
     ORDER BY v.creado_en DESC`,
    [departamentoIds]
  );
  return rows;
}

async function listarPorEmpleado(empleadoId) {
  const [rows] = await pool.query(
    `SELECT v.*, e.nombre_completo, e.codigo, e.fecha_ingreso, d.nombre AS departamento_nombre, e.tipo_empleado, p.nombre AS puesto_nombre,
            ur.nombre AS revisado_por_nombre
     FROM solicitudes_vacaciones v
     JOIN empleados e ON e.id = v.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = v.revisado_por_usuario_id
     WHERE v.empleado_id = ?
     ORDER BY v.creado_en DESC`,
    [empleadoId]
  );
  return rows;
}

async function buscarPorId(id) {
  const [rows] = await pool.query(
    `SELECT v.*, e.nombre_completo, e.codigo, e.departamento_id, e.fecha_ingreso,
            d.nombre AS departamento_nombre, e.tipo_empleado, p.nombre AS puesto_nombre, ur.nombre AS revisado_por_nombre,
            uc.nombre AS cancelado_por_nombre, ua.nombre AS acortado_por_nombre, uas.nombre AS asignado_por_nombre
     FROM solicitudes_vacaciones v
     JOIN empleados e ON e.id = v.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN puestos p ON p.id = e.puesto_id
     LEFT JOIN usuarios ur ON ur.id = v.revisado_por_usuario_id
     LEFT JOIN usuarios uc ON uc.id = v.cancelado_por_usuario_id
     LEFT JOIN usuarios ua ON ua.id = v.acortado_por_usuario_id
     LEFT JOIN usuarios uas ON uas.id = v.asignado_por_usuario_id
     WHERE v.id = ?`,
    [id]
  );
  return rows[0];
}

// Suma de días ya APROBADOS para un empleado desde `fechaDesde` (inclusive):
// el último aniversario (período vigente) o, en planilla, el aniversario anterior
// (período anterior + vigente, porque sus vacaciones se acumulan por 2 períodos).
async function diasTomadosPeriodoActual(empleadoId, fechaDesde) {
  const [rows] = await pool.query(
    `SELECT COALESCE(SUM(dias_solicitados), 0) AS total
     FROM solicitudes_vacaciones
     WHERE empleado_id = ? AND estado = 'Aprobado' AND fecha_inicio >= ?`,
    [empleadoId, fechaDesde]
  );
  return Number(rows[0].total);
}

// Arma el saldo completo de un empleado: necesita su fecha_ingreso y el
// tipo de empleado ('planilla' usa la tabla por antigüedad y acumula 2 períodos,
// 'servicio' tiene 15 días fijos sin acumular).
// conDetalle: además explica de dónde salen los días pendientes (qué vacaciones asignadas los causaron). Solo la ficha y "Mi saldo" lo piden.
async function obtenerSaldoEmpleado(empleadoId, fechaIngreso, tipoEmpleado, { conDetalle = false } = {}) {
  const ahora = new Date();
  const inicioPeriodo = fechaUltimoAniversario(fechaIngreso, ahora).toISOString().substring(0, 10);
  const inicioVentana = fechaInicioVentana(fechaIngreso, tipoEmpleado, ahora).toISOString().substring(0, 10);

  // Lo tomado y lo rebajado desde el inicio de la ventana del saldo (período vigente, y el anterior en planilla)
  const diasTomados = await diasTomadosPeriodoActual(empleadoId, inicioVentana);
  const diasRebajados = await ajusteModel.sumaDesde(empleadoId, inicioVentana); // rebajas de la cuenta de vacaciones

  // Solo del período vigente (para la proyección al próximo aniversario); si la ventana es el mismo período, son los mismos valores
  const mismoPeriodo = inicioVentana === inicioPeriodo;
  const periodoActual = {
    diasTomados: mismoPeriodo ? diasTomados : await diasTomadosPeriodoActual(empleadoId, inicioPeriodo),
    diasRebajados: mismoPeriodo ? diasRebajados : await ajusteModel.sumaVigente(empleadoId, inicioPeriodo)
  };
  // Días tomados + rebajados de CADA período, para arrastrar al siguiente los días que hayan quedado en negativo (vacaciones
  // asignadas de más). Con menos de 1 aniversario no hay períodos cerrados y no hace falta.
  const aniversarios = aniversariosCompletos(fechaIngreso, ahora);
  const usoPorPeriodo = aniversarios >= 1 ? await usoPorPeriodoDeEmpleado(empleadoId, fechaIngreso, aniversarios) : null;
  const saldo = calcularSaldo(fechaIngreso, diasTomados, tipoEmpleado, ahora, diasRebajados, periodoActual, usoPorPeriodo);
  if (!conDetalle) { delete saldo.cierreAnterior; return saldo; }
  return agregarDetallePendientes(saldo, empleadoId, fechaIngreso, tipoEmpleado, usoPorPeriodo, aniversarios);
}

// Vacaciones ASIGNADAS por un jefe (aprobadas) que empezaron entre dos fechas: quién las asignó, cuándo y con qué motivo.
async function asignacionesEnRango(empleadoId, desde, hasta) {
  const [rows] = await pool.query(
    `SELECT v.id, v.fecha_inicio, v.fecha_fin, v.dias_solicitados, v.medio_dia, v.motivo, v.asignado_en, u.nombre AS asignado_por_nombre
     FROM solicitudes_vacaciones v
     LEFT JOIN usuarios u ON u.id = v.asignado_por_usuario_id
     WHERE v.empleado_id = ? AND v.estado = 'Aprobado' AND v.asignado_por_usuario_id IS NOT NULL
       AND v.fecha_inicio >= ? AND v.fecha_inicio < ?
     ORDER BY v.fecha_inicio`,
    [empleadoId, desde, hasta]
  );
  return rows.map(r => ({
    id: r.id, fecha_inicio: aTextoFecha(r.fecha_inicio), fecha_fin: aTextoFecha(r.fecha_fin), dias: Number(r.dias_solicitados),
    medio_dia: r.medio_dia || null, motivo: r.motivo || null, asignado_por: r.asignado_por_nombre || null,
    asignado_en: r.asignado_en instanceof Date ? r.asignado_en.toISOString() : (r.asignado_en || null)
  }));
}

// Explica los descuentos por días pendientes (saldo negativo): `aplicado` = lo que se descontó al iniciar el período actual por
// haber cerrado el anterior debiendo días; `porDescontar` = lo que se descontará al iniciar el siguiente por estar hoy en negativo.
async function agregarDetallePendientes(saldo, empleadoId, fechaIngreso, tipoEmpleado, usoPorPeriodo, aniversarios) {
  const inicioDe = (k) => fechaAniversarioNumero(fechaIngreso, k).toISOString().substring(0, 10);
  const finalDe = (k) => (k > aniversarios ? '9999-12-31' : inicioDe(k));   // fin exclusivo del período k-1 = inicio del período k
  const detalle = { aplicado: null, porDescontar: null };

  const cierre = saldo.cierreAnterior;
  if (cierre) {
    detalle.aplicado = {
      dias: saldo.diasPendientesDelPeriodoAnterior,
      periodo_desde: inicioDe(cierre.periodoInicioVentana), periodo_hasta: finalDe(cierre.periodo + 1),
      derecho: cierre.derecho, usados: cierre.usados, pendientes_previos: cierre.deudaPrevia,
      asignaciones: await asignacionesEnRango(empleadoId, inicioDe(cierre.periodoInicioVentana), finalDe(cierre.periodo + 1))
    };
  }
  if (saldo.diasEnNegativo > 0) {
    const inicio = periodoInicioVentana(aniversarios, tipoEmpleado);
    detalle.porDescontar = {
      dias: saldo.diasEnNegativo,
      periodo_desde: inicioDe(inicio), periodo_hasta: null,
      derecho: saldo.diasCorrespondientes, usados: saldo.diasTomados + saldo.diasRebajados, pendientes_previos: saldo.diasPendientesDelPeriodoAnterior,
      asignaciones: await asignacionesEnRango(empleadoId, inicioDe(inicio), '9999-12-31')
    };
  }
  delete saldo.cierreAnterior;
  saldo.detallePendientes = detalle;
  return saldo;
}

// 'AAAA-MM-DD' (con la fecha local, como la entrega la base de datos) a partir de un Date o un texto
function aTextoFecha(valor) {
  if (valor instanceof Date) {
    const dos = (n) => String(n).padStart(2, '0');
    return `${valor.getFullYear()}-${dos(valor.getMonth() + 1)}-${dos(valor.getDate())}`;
  }
  return String(valor).substring(0, 10);
}

// Días tomados (aprobados) + rebajados de cada período del empleado: [período 0, período 1, ... período vigente].
// Un período empieza en cada aniversario; lo posterior al último aniversario cuenta en el vigente (igual que el saldo).
async function usoPorPeriodoDeEmpleado(empleadoId, fechaIngreso, aniversarios) {
  const inicios = [];
  for (let k = 0; k <= aniversarios; k++) inicios.push(fechaAniversarioNumero(fechaIngreso, k).toISOString().substring(0, 10));
  const periodoDe = (fecha) => {
    const f = aTextoFecha(fecha);
    let periodo = 0;
    for (let k = 1; k <= aniversarios; k++) if (f >= inicios[k]) periodo = k;
    return periodo;
  };
  const uso = new Array(aniversarios + 1).fill(0);
  const [tomadas] = await pool.query(
    `SELECT fecha_inicio, dias_solicitados FROM solicitudes_vacaciones WHERE empleado_id = ? AND estado = 'Aprobado'`, [empleadoId]);
  for (const t of tomadas) uso[periodoDe(t.fecha_inicio)] += Number(t.dias_solicitados);
  const [rebajas] = await pool.query(
    `SELECT periodo_inicio, dias FROM vacaciones_ajustes WHERE empleado_id = ? AND anulado = 0`, [empleadoId]);
  for (const r of rebajas) uso[periodoDe(r.periodo_inicio)] += Number(r.dias);
  return uso;
}

async function actualizarEstado(id, estado, revisadoPorUsuarioId, comentario) {
  await pool.query(
    `UPDATE solicitudes_vacaciones
     SET estado = ?, revisado_por_usuario_id = ?, fecha_revision = NOW(), comentario_revision = ?
     WHERE id = ?`,
    [estado, revisadoPorUsuarioId, comentario || null, id]
  );
}

// Cancela una solicitud APROBADA: deja de contar como días tomados (el saldo solo suma las aprobadas), así que los días se devuelven.
// Devuelve true si se canceló; false si ya no estaba Aprobada (por ejemplo, otra persona la cambió antes).
async function cancelar(id, usuarioId, motivo) {
  const [r] = await pool.query(
    `UPDATE solicitudes_vacaciones
     SET estado = 'Cancelada', cancelado_por_usuario_id = ?, cancelado_en = NOW(), motivo_cancelacion = ?
     WHERE id = ? AND estado = 'Aprobado'`,
    [usuarioId, motivo, id]
  );
  return r.affectedRows > 0;
}

// Acorta una solicitud APROBADA: cambia la fecha fin y los días, y devuelve el resto. Guarda la fecha fin y los días
// ORIGINALES (solo la primera vez, aunque se acorte varias veces). Las dos primeras asignaciones leen el valor anterior
// porque MySQL evalúa el SET de izquierda a derecha.
async function acortar(id, { fechaFin, dias, usuarioId, motivo }) {
  const [r] = await pool.query(
    `UPDATE solicitudes_vacaciones
     SET fecha_fin_original = COALESCE(fecha_fin_original, fecha_fin),
         dias_originales = COALESCE(dias_originales, dias_solicitados),
         fecha_fin = ?, dias_solicitados = ?,
         acortado_por_usuario_id = ?, acortado_en = NOW(), motivo_acortamiento = ?
     WHERE id = ? AND estado = 'Aprobado'`,
    [fechaFin, dias, usuarioId, motivo, id]
  );
  return r.affectedRows > 0;
}

async function actualizar(id, datos) {
  await pool.query(
    `UPDATE solicitudes_vacaciones
     SET fecha_inicio = ?, fecha_fin = ?, dias_solicitados = ?, medio_dia = ?, motivo = ?
     WHERE id = ?`,
    [datos.fechaInicio, datos.fechaFin, datos.diasSolicitados, datos.medioDia || null, datos.motivo || null, id]
  );
}

async function eliminar(id) {
  await pool.query('DELETE FROM solicitudes_vacaciones WHERE id = ?', [id]);
}

// ---- Usadas por las notificaciones (mismo patrón que permisos/incapacidades) ----

async function obtenerCorreoUsuarioDelEmpleado(empleadoId) {
  const [rows] = await pool.query('SELECT email FROM usuarios WHERE empleado_id = ?', [empleadoId]);
  return rows[0]?.email || null;
}

async function obtenerCorreoJefeDeEmpleado(empleadoId) {
  const [rows] = await pool.query(
    `SELECT uj.email
     FROM empleados e
     JOIN departamentos d ON d.id = e.departamento_id
     JOIN usuarios uj ON uj.id = d.jefe_usuario_id
     WHERE e.id = ?`,
    [empleadoId]
  );
  return rows[0]?.email || null;
}

// Correos de los destinatarios fijos de solicitudes (Configuración > Destinatarios de solicitudes): reciben siempre los correos
// de solicitudes además del jefe. Antes dependía del permiso general.notificar_rrhh.
async function obtenerCorreosRRHH() {
  return destinatarioModel.correos();
}

// ---- Usadas por el scheduler de notificaciones automáticas (cron) ----

// Todos los empleados activos, con su fecha_ingreso y último aviso de aniversario dado.
async function listarActivosParaAniversario() {
  const [rows] = await pool.query(
    `SELECT e.id, e.nombre_completo, e.fecha_ingreso, e.ultimo_aviso_aniversario,
            e.departamento_id, d.nombre AS departamento_nombre, e.tipo_empleado
     FROM empleados e
     JOIN departamentos d ON d.id = e.departamento_id
     WHERE e.activo = 1`
  );
  return rows;
}

async function marcarAvisoAniversario(empleadoId, fecha) {
  await pool.query('UPDATE empleados SET ultimo_aviso_aniversario = ? WHERE id = ?', [fecha, empleadoId]);
}

// Vacaciones Aprobadas cuyo regreso a laborar es justo dentro de N días, y que aún no se avisaron.
async function listarProximasARegresar(diasAntes) {
  const [rows] = await pool.query(
    `SELECT v.*, e.nombre_completo, e.departamento_id, d.nombre AS departamento_nombre
     FROM solicitudes_vacaciones v
     JOIN empleados e ON e.id = v.empleado_id
     JOIN departamentos d ON d.id = e.departamento_id
     WHERE v.estado = 'Aprobado'
       AND v.notificado_regreso = 0
       AND v.fecha_fin = DATE_ADD(CURDATE(), INTERVAL ? DAY)`,
    [diasAntes]
  );
  return rows;
}

async function marcarNotificadoRegreso(id) {
  await pool.query('UPDATE solicitudes_vacaciones SET notificado_regreso = 1 WHERE id = ?', [id]);
}

module.exports = {
  crear,
  crearAsignada,
  listarTodas,
  listarPorDepartamentos,
  listarPorEmpleado,
  buscarPorId,
  diasTomadosPeriodoActual,
  obtenerSaldoEmpleado,
  actualizarEstado,
  cancelar,
  acortar,
  actualizar,
  eliminar,
  obtenerCorreoUsuarioDelEmpleado,
  obtenerCorreoJefeDeEmpleado,
  obtenerCorreosRRHH,
  listarActivosParaAniversario,
  marcarAvisoAniversario,
  listarProximasARegresar,
  marcarNotificadoRegreso
};