// Cálculo de vacaciones según el Artículo 346 del Código del Trabajo de Honduras.
//
//   1 año -> 10 días
//   2 años -> 12 días
//   3 años -> 15 días
//   4 años en adelante -> 20 días cada uno
//
// Empleados de tipo "planilla": usan la tabla anterior y las vacaciones se pueden
// ACUMULAR por 2 períodos (años) consecutivos: el saldo es lo que corresponde al
// período vigente más lo que corresponde al período inmediato anterior, menos lo
// tomado y lo rebajado en esos dos períodos. Ejemplo: con 2 años de antigüedad y
// sin haber tomado vacaciones, tiene 10 + 12 = 22 días. Lo de un período más
// antiguo (que ya pasó de los 2 años) se pierde.
//
// Empleados de tipo "servicio": 15 días fijos en vez de la tabla por antigüedad
// y SIN acumular (cada aniversario reinicia el saldo). Durante su PRIMER año
// (antes de cumplir 12 meses) los días disponibles dependen de los meses cumplidos:
//
//   menos de 2 meses -> 0 días
//   de 2 a 5 meses   -> 5 días
//   de 6 a 8 meses   -> 10 días
//   de 9 a 11 meses  -> 12 días
//   12 meses (1.er aniversario) en adelante -> 15 días
//
// Las vacaciones tomadas y las rebajas de la cuenta de vacaciones del primer año
// restan de esos días, como en cualquier otro período.

const TIPOS_EMPLEADO = ['planilla', 'servicio'];
const DIAS_VACACIONES_SERVICIO = 15;
const PERIODOS_ACUMULABLES = 2; // cuántos períodos consecutivos se pueden acumular (planilla)

// Servicio, primer año: desde cuántos meses cumplidos corresponden cuántos días (de mayor a menor)
const TRAMOS_PRIMER_ANIO_SERVICIO = [
  { desdeMeses: 9, dias: 12 },
  { desdeMeses: 6, dias: 10 },
  { desdeMeses: 2, dias: 5 }
];

// Meses completos que lleva laborando el empleado a la fecha dada (un mes se cuenta al llegar al mismo día del mes de ingreso).
function mesesCompletos(fechaIngreso, fechaReferencia = new Date()) {
  const ingreso = new Date(fechaIngreso);
  let meses = (fechaReferencia.getFullYear() - ingreso.getFullYear()) * 12 + (fechaReferencia.getMonth() - ingreso.getMonth());
  if (fechaReferencia.getDate() < ingreso.getDate()) meses -= 1;
  return Math.max(0, meses);
}

// Días disponibles de un empleado de servicio que aún no cumple su primer año, según sus meses cumplidos.
function diasServicioPrimerAnio(meses) {
  const tramo = TRAMOS_PRIMER_ANIO_SERVICIO.find(t => meses >= t.desdeMeses);
  return tramo ? tramo.dias : 0;
}

// ---- Medio día de vacaciones ----
// Una solicitud de UN solo día puede ser de medio día: 'AM' (mañana) o 'PM' (tarde); cuenta 0.5 día.
// Los días se manejan en múltiplos de 0.5 (1, 1.5, 2, ...).
const MEDIOS_DIA = ['AM', 'PM'];

// 'AM' / 'PM' (acepta minúsculas). Sin valor -> undefined (día completo); valor que no es AM ni PM -> null (inválido).
function normalizarMedioDia(valor) {
  if (valor === undefined || valor === null || String(valor).trim() === '') return undefined;
  const v = String(valor).trim().toUpperCase();
  return MEDIOS_DIA.includes(v) ? v : null;
}

function textoMedioDia(medioDia) {
  return medioDia === 'AM' ? 'mañana' : medioDia === 'PM' ? 'tarde' : '';
}

// Cómo se escriben los días en los correos: "3 días" o "medio día (mañana)".
function textoDiasSolicitados(dias, medioDia) {
  return medioDia ? `medio día (${textoMedioDia(medioDia)})` : `${dias} días`;
}

// ¿Es una cantidad de días válida para rebajar? Mayor o igual a 0.5 y en pasos de 0.5 (1, 1.5, 2...).
function esCantidadDeDiasValida(n) {
  return Number.isFinite(n) && n >= 0.5 && Number.isInteger(n * 2);
}

// Días fijos según el tipo de empleado (null = usa la tabla por antigüedad)
function diasFijosDeTipo(tipoEmpleado) {
  return tipoEmpleado === 'servicio' ? DIAS_VACACIONES_SERVICIO : null;
}

//Tabla de antiguedad
function diasPorAniversario(numeroAniversario) {
  if (numeroAniversario >= 4) return 20;
  if (numeroAniversario === 3) return 15;
  if (numeroAniversario === 2) return 12;
  if (numeroAniversario === 1) return 10;
  return 0; // menos de 1 año cumplido: aún no genera derecho
}

// Cuántos aniversarios laborales completos tiene el empleado a la fecha dada.
function aniversariosCompletos(fechaIngreso, fechaReferencia = new Date()) {
  const ingreso = new Date(fechaIngreso); //convierte la fecha de string a date
  let anios = fechaReferencia.getFullYear() - ingreso.getFullYear(); //Resta los años

  //si el mes es anterior al mes de ingresó, O si es el mismo mes pero el día de hoy es anterior al día de ingreso
  //entonces todavía no ha cumplido aniversario, se resta 1 a la cuenta de años.
  if (
    fechaReferencia.getMonth() < ingreso.getMonth() ||
    (fechaReferencia.getMonth() === ingreso.getMonth() && fechaReferencia.getDate() < ingreso.getDate())
  ) {
    anios -= 1;
  }

  return Math.max(0, anios); //Evita # neg, siempre devuelve el # mayor
}

// Fecha exacta del ÚLTIMO aniversario ya cumplido (donde arrancó el período vigente). 
function fechaUltimoAniversario(fechaIngreso, fechaReferencia = new Date()) {
  const ingreso = new Date(fechaIngreso);
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  const ultimo = new Date(ingreso);
  ultimo.setFullYear(ingreso.getFullYear() + aniversarios); //Suma fecha ingreso + num de aniversarios
  return ultimo;
}

// Fecha exacta del próximo aniversario laboral (el que todavía no se ha cumplido).
function proximoAniversario(fechaIngreso, fechaReferencia = new Date()) {
  const ingreso = new Date(fechaIngreso);
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  const proximo = new Date(ingreso);
  proximo.setFullYear(ingreso.getFullYear() + aniversarios + 1); //Solo se suma 1 para obtener la fecha
  return proximo;
}

// Fecha exacta del aniversario laboral número `n` (ingreso + n años).
function fechaAniversarioNumero(fechaIngreso, n) {
  const ingreso = new Date(fechaIngreso);
  const fecha = new Date(ingreso);
  fecha.setFullYear(ingreso.getFullYear() + n);
  return fecha;
}

// ¿Este tipo de empleado puede acumular vacaciones? Planilla sí (hasta 2 períodos); servicio no.
function acumulaVacaciones(tipoEmpleado) {
  return diasFijosDeTipo(tipoEmpleado) == null;
}

// Fecha desde la que cuentan las vacaciones tomadas y las rebajas para el saldo de hoy:
//  - servicio (o planilla con menos de 2 aniversarios): el último aniversario (período vigente).
//  - planilla con 2 o más aniversarios: el aniversario anterior al último (período anterior + vigente).
function fechaInicioVentana(fechaIngreso, tipoEmpleado, fechaReferencia = new Date()) {
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  if (!acumulaVacaciones(tipoEmpleado) || aniversarios < PERIODOS_ACUMULABLES) {
    return fechaUltimoAniversario(fechaIngreso, fechaReferencia);
  }
  return fechaAniversarioNumero(fechaIngreso, aniversarios - (PERIODOS_ACUMULABLES - 1));
}

// Días que corresponden en el período VIGENTE (el que empezó en el último aniversario).
function diasCorrespondientesPeriodoActual(fechaIngreso, tipoEmpleado, fechaReferencia = new Date()) {
  const diasFijos = diasFijosDeTipo(tipoEmpleado);
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  if (aniversarios < 1) {
    // Primer año: planilla aún sin derecho; servicio según los meses cumplidos (5, 10 o 12 días)
    return diasFijos != null ? diasServicioPrimerAnio(mesesCompletos(fechaIngreso, fechaReferencia)) : 0;
  }
  if (diasFijos != null) return diasFijos; //Servicio: 15 fijos
  return diasPorAniversario(aniversarios);
}

// Días del período inmediato anterior que se acumulan al saldo (solo planilla).
function diasAcumuladosPeriodoAnterior(fechaIngreso, tipoEmpleado, fechaReferencia = new Date()) {
  if (!acumulaVacaciones(tipoEmpleado)) return 0;
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  if (aniversarios < 2) return 0; // el período anterior sería el de antes del primer año: sin derecho
  return diasPorAniversario(aniversarios - 1);
}

// Resumen completo del saldo de vacaciones de un empleado.
//  diasTomados / diasRebajados: lo tomado (aprobado) y lo que RRHH rebajó (cuenta de vacaciones) en la ventana
//    del saldo: el período vigente y, en planilla, también el anterior (ver fechaInicioVentana).
//  periodoActual: { diasTomados, diasRebajados } solo del período vigente; se usa para la proyección al próximo
//    aniversario. Si no se envía, se asume que es lo mismo que la ventana completa.
function calcularSaldo(fechaIngreso, diasTomados, tipoEmpleado, fechaReferencia = new Date(), diasRebajados = 0, periodoActual = {}) {
  const diasFijos = diasFijosDeTipo(tipoEmpleado);
  const acumulable = acumulaVacaciones(tipoEmpleado);
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  const diasPeriodoActual = diasCorrespondientesPeriodoActual(fechaIngreso, tipoEmpleado, fechaReferencia);
  const diasAcumulados = diasAcumuladosPeriodoAnterior(fechaIngreso, tipoEmpleado, fechaReferencia);
  const diasCorrespondientes = diasPeriodoActual + diasAcumulados;
  const diasDisponibles = Math.max(0, diasCorrespondientes - diasTomados - diasRebajados); //Nunca son menor que 0
  const fechaProximoAniv = proximoAniversario(fechaIngreso, fechaReferencia);
  const diasQueGanaraProximoAniversario = diasFijos != null ? diasFijos : diasPorAniversario(aniversarios + 1); //proximo aniversario

  // Proyección al próximo aniversario (sin contar solicitudes nuevas):
  //  - servicio: el saldo se reinicia, queda el monto fresco del nuevo período.
  //  - planilla: lo que no se use del período vigente se acumula al nuevo período
  //    (el período anterior ya no cuenta, pasó de los 2 años).
  let proyeccion = diasQueGanaraProximoAniversario;
  // Días que se pierden en el próximo aniversario si no se toman antes (sin contar solicitudes nuevas):
  //  - servicio: todo lo que le quede, porque cada aniversario reinicia el saldo.
  //  - planilla: lo que no sea del período vigente (los días del período anterior ya no se acumulan más).
  let diasPorVencer = diasDisponibles;
  if (acumulable) {
    const tomadosActual = periodoActual.diasTomados ?? diasTomados;
    const rebajadosActual = periodoActual.diasRebajados ?? diasRebajados;
    proyeccion = Math.max(0, diasPeriodoActual + diasQueGanaraProximoAniversario - tomadosActual - rebajadosActual);
    const seQuedaDelPeriodoActual = Math.max(0, diasPeriodoActual - tomadosActual - rebajadosActual);
    diasPorVencer = Math.max(0, diasDisponibles - seQuedaDelPeriodoActual);
  }

  return {
    aniversariosCumplidos: aniversarios,
    mesesCumplidos: mesesCompletos(fechaIngreso, fechaReferencia),
    acumulable,            // true = planilla: las vacaciones se acumulan por 2 períodos consecutivos
    diasPeriodoActual,      // los que corresponden al período vigente
    diasAcumulados,         // los del período anterior que se acumulan (0 si no aplica)
    diasCorrespondientes,   // período vigente + acumulados del período anterior
    diasTomados,            // aprobados desde el inicio de la ventana
    diasRebajados,          // rebajados manualmente por RRHH (cuenta de vacaciones) desde el inicio de la ventana
    diasDisponibles,        // lo que puede solicitar HOY
    diasPorVencer,          // de los disponibles, los que se pierden en el próximo aniversario si no se toman (fecha: fechaProximoAniversario)
    fechaProximoAniversario: fechaProximoAniv.toISOString().substring(0, 10), //convierte un objeto date a un sting con 10 caracteres
    diasQueGanaraProximoAniversario,
    proyeccionDisponiblesProximoAniversario: proyeccion
  };
}

module.exports = {
  TIPOS_EMPLEADO,
  DIAS_VACACIONES_SERVICIO,
  PERIODOS_ACUMULABLES,
  MEDIOS_DIA,
  normalizarMedioDia,
  textoMedioDia,
  textoDiasSolicitados,
  esCantidadDeDiasValida,
  mesesCompletos,
  diasServicioPrimerAnio,
  diasFijosDeTipo,
  diasPorAniversario,
  aniversariosCompletos,
  fechaUltimoAniversario,
  fechaAniversarioNumero,
  acumulaVacaciones,
  fechaInicioVentana,
  proximoAniversario,
  diasCorrespondientesPeriodoActual,
  diasAcumuladosPeriodoAnterior,
  calcularSaldo
};