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
//
// SALDO NEGATIVO (vacaciones asignadas de más): quien tiene el permiso de asignar puede darle al empleado más días de los que
// tiene disponibles. El saldo queda en negativo (por ejemplo, 6 disponibles y se asignan 7: queda en -1) y esos días PENDIENTES
// se descuentan al iniciar el siguiente período (el nuevo aniversario): si por derecho le corresponden 15, le quedan 14. Si aun así
// sigue debiendo días al terminar ese período, la deuda pasa también al siguiente, hasta quedar saldada.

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

// ---- Días pendientes que pasan de un período al siguiente (saldo negativo) ----

// Días base de un período YA CERRADO `k` (k = número de aniversario con el que empezó; el período 0 va del ingreso al 1.er aniversario).
// En servicio, el primer año se cierra con el tramo más alto (12 días); en planilla el primer año no genera derecho.
function diasBasePeriodoCerrado(k, tipoEmpleado) {
  const fijos = diasFijosDeTipo(tipoEmpleado);
  if (fijos != null) return k === 0 ? diasServicioPrimerAnio(11) : fijos;
  return diasPorAniversario(k);
}

// Primer período que cuenta en el saldo del período `k`: el mismo (servicio, o planilla en sus primeros años) o, en planilla con
// 2 o más aniversarios, el anterior también (las vacaciones se acumulan por 2 períodos).
function periodoInicioVentana(k, tipoEmpleado) {
  return acumulaVacaciones(tipoEmpleado) && k >= PERIODOS_ACUMULABLES ? k - (PERIODOS_ACUMULABLES - 1) : k;
}

// Días pendientes que ENTRAN a cada período: deuda[k] = lo que quedó en negativo al cerrar el período k-1 y que todavía no está
// reflejado en el saldo del período k. `uso[k]` = días tomados + rebajados del período k. Se calculan los períodos 0..hasta.
// En planilla, el saldo del período k incluye también al anterior (ya refleja sus días tomados), por eso allí solo se arrastra lo
// que no entra en esa ventana.
function deudasDeEntrada(tipoEmpleado, uso, hasta) {
  const deuda = [0];
  for (let j = 0; j < hasta; j++) {
    const inicio = periodoInicioVentana(j, tipoEmpleado);
    let saldoAlCierre = -(deuda[inicio] || 0);
    for (let i = inicio; i <= j; i++) saldoAlCierre += diasBasePeriodoCerrado(i, tipoEmpleado) - (uso[i] || 0);
    deuda[j + 1] = Math.max(0, -saldoAlCierre);
  }
  return deuda;
}

// Explica por qué un período cerró en negativo: cuántos días tenía por derecho (en la ventana del saldo de ese período), cuántos usó,
// cuántos pendientes traía de antes y cuántos quedaron debiendo. Se usa para mostrarle a la persona de dónde sale un descuento.
function resumenCierrePeriodo(tipoEmpleado, uso, periodo) {
  const deuda = deudasDeEntrada(tipoEmpleado, uso, periodo + 1);
  const inicio = periodoInicioVentana(periodo, tipoEmpleado);
  let derecho = 0; let usados = 0;
  for (let i = inicio; i <= periodo; i++) { derecho += diasBasePeriodoCerrado(i, tipoEmpleado); usados += (uso[i] || 0); }
  return { periodo, periodoInicioVentana: inicio, derecho, usados, deudaPrevia: deuda[inicio] || 0, pendiente: deuda[periodo + 1] || 0 };
}

// Resumen completo del saldo de vacaciones de un empleado.
//  diasTomados / diasRebajados: lo tomado (aprobado) y lo que RRHH rebajó (cuenta de vacaciones) en la ventana
//    del saldo: el período vigente y, en planilla, también el anterior (ver fechaInicioVentana).
//  periodoActual: { diasTomados, diasRebajados } solo del período vigente; se usa para la proyección al próximo
//    aniversario. Si no se envía, se asume que es lo mismo que la ventana completa.
//  usoPorPeriodo (opcional): días tomados + rebajados de cada período, por número de aniversario [período 0, período 1, ... vigente].
//    Con eso se calculan los días pendientes (saldo negativo) que pasan al período siguiente. Sin él, no se arrastran días pendientes.
function calcularSaldo(fechaIngreso, diasTomados, tipoEmpleado, fechaReferencia = new Date(), diasRebajados = 0, periodoActual = {}, usoPorPeriodo = null) {
  const diasFijos = diasFijosDeTipo(tipoEmpleado);
  const acumulable = acumulaVacaciones(tipoEmpleado);
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  const diasPeriodoActual = diasCorrespondientesPeriodoActual(fechaIngreso, tipoEmpleado, fechaReferencia);
  const diasAcumulados = diasAcumuladosPeriodoAnterior(fechaIngreso, tipoEmpleado, fechaReferencia);
  const diasCorrespondientes = diasPeriodoActual + diasAcumulados;
  const fechaProximoAniv = proximoAniversario(fechaIngreso, fechaReferencia);
  const diasQueGanaraProximoAniversario = diasFijos != null ? diasFijos : diasPorAniversario(aniversarios + 1); //proximo aniversario

  // Días tomados + rebajados por período (índice = número de aniversario). Sin el detalle se reparte con lo que se sabe:
  // el período vigente y, si la ventana incluye al anterior, el resto en el anterior.
  const tomadosActual = periodoActual.diasTomados ?? diasTomados;
  const rebajadosActual = periodoActual.diasRebajados ?? diasRebajados;
  let uso = usoPorPeriodo;
  if (!uso) {
    uso = [];
    uso[aniversarios] = tomadosActual + rebajadosActual;
    if (aniversarios >= 1) uso[aniversarios - 1] = diasTomados + diasRebajados - uso[aniversarios];
  }
  // deudas[k] = días pendientes que entran al período k; deudas[aniversarios + 1] = con los que cerraría el período vigente.
  const deudas = deudasDeEntrada(tipoEmpleado, uso, aniversarios + 1);
  // Días pendientes que ya traía el período donde empieza la ventana del saldo: se descuentan de lo disponible.
  const diasPendientesDelPeriodoAnterior = usoPorPeriodo ? (deudas[periodoInicioVentana(aniversarios, tipoEmpleado)] || 0) : 0;
  // Para explicar el descuento: el cierre del período anterior (si trajo días pendientes) y el período vigente (si ya está en negativo).
  // (los días pendientes que entran a la ventana vienen del cierre del período justo antes de donde empieza esa ventana)
  const periodoDeLaDeuda = periodoInicioVentana(aniversarios, tipoEmpleado) - 1;
  const cierreAnterior = diasPendientesDelPeriodoAnterior > 0 && periodoDeLaDeuda >= 0 && usoPorPeriodo
    ? resumenCierrePeriodo(tipoEmpleado, uso, periodoDeLaDeuda) : null;
  // Puede quedar NEGATIVO: vacaciones asignadas de más (ver el comentario de arriba).
  const diasDisponibles = diasCorrespondientes - diasTomados - diasRebajados - diasPendientesDelPeriodoAnterior;

  // Proyección al próximo aniversario (sin contar solicitudes nuevas):
  //  - servicio: el saldo se reinicia, queda el monto fresco del nuevo período.
  //  - planilla: lo que no se use del período vigente se acumula al nuevo período
  //    (el período anterior ya no cuenta, pasó de los 2 años).
  let proyeccion = diasQueGanaraProximoAniversario;
  // Días que se pierden en el próximo aniversario si no se toman antes (sin contar solicitudes nuevas):
  //  - servicio: todo lo que le quede, porque cada aniversario reinicia el saldo.
  //  - planilla: lo que no sea del período vigente (los días del período anterior ya no se acumulan más).
  let diasPorVencer = Math.max(0, diasDisponibles);
  if (acumulable) {
    const seQuedaDelPeriodoActual = Math.max(0, diasPeriodoActual - tomadosActual - rebajadosActual);
    diasPorVencer = Math.max(0, diasDisponibles - seQuedaDelPeriodoActual);
  }
  // Proyección: cómo queda el saldo apenas empiece el próximo período (sin contar solicitudes nuevas), con los días pendientes
  // con los que cierre este período ya descontados. Sin días pendientes es el monto del nuevo período (más lo que se acumule, en planilla).
  {
    const proximo = aniversarios + 1;
    const inicioProyeccion = periodoInicioVentana(proximo, tipoEmpleado);
    proyeccion = -(deudas[inicioProyeccion] || 0);
    for (let i = inicioProyeccion; i <= proximo; i++) proyeccion += diasBasePeriodoCerrado(i, tipoEmpleado) - (uso[i] || 0);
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
    diasDisponibles,        // lo que puede solicitar HOY (negativo si se le asignaron más días de los que tenía)
    diasPendientesDelPeriodoAnterior, // días que quedaron en negativo al cerrar el período anterior y ya se descontaron de este
    diasEnNegativo: Math.max(0, -diasDisponibles), // cuántos días debe: se descontarán del próximo período
    cierreAnterior,         // por qué el período anterior cerró debiendo días (null si no aplica); el modelo agrega las vacaciones asignadas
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
  periodoInicioVentana,
  diasBasePeriodoCerrado,
  deudasDeEntrada,
  resumenCierrePeriodo,
  calcularSaldo
};