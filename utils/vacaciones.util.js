// Cálculo de vacaciones según el Artículo 346 del Código del Trabajo de
// Honduras, aplicando la regla general de NO ACUMULACIÓN: cada aniversario
// laboral reinicia el saldo del empleado. Lo que no se tomó en el período
// anterior no pasa al siguiente.
//
//   1 año -> 10 días
//   2 años -> 12 días
//   3 años -> 15 días
//   4 años en adelante -> 20 días cada uno
//
// Excepción: los empleados de tipo "servicio" (campo tipo_empleado del empleado)
// tienen siempre 15 días fijos en vez de la tabla por antigüedad, también sin
// acumular. Los de tipo "planilla" usan la tabla del Código del Trabajo.

const TIPOS_EMPLEADO = ['planilla', 'servicio'];
const DIAS_VACACIONES_SERVICIO = 15;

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

// Días de vacaciones que corresponden en el período VIGENTE 
function diasCorrespondientesPeriodoActual(fechaIngreso, tipoEmpleado, fechaReferencia = new Date()) {
  const diasFijos = diasFijosDeTipo(tipoEmpleado);
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  if (aniversarios < 1) return 0; //Sin derecho
  if (diasFijos != null) return diasFijos; //Servicio: 15 fijos
  return diasPorAniversario(aniversarios);
}

// Resumen completo del saldo de vacaciones de un empleado.
// diasRebajados: días que RRHH rebajó manualmente del saldo en este período (cuenta de vacaciones).
function calcularSaldo(fechaIngreso, diasTomadosPeriodoActual, tipoEmpleado, fechaReferencia = new Date(), diasRebajados = 0) {
  const diasFijos = diasFijosDeTipo(tipoEmpleado);
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  const diasCorrespondientes = diasCorrespondientesPeriodoActual(fechaIngreso, tipoEmpleado, fechaReferencia); 
  const diasDisponibles = Math.max(0, diasCorrespondientes - diasTomadosPeriodoActual - diasRebajados); //Nunca son menor que 0
  const fechaProximoAniv = proximoAniversario(fechaIngreso, fechaReferencia);
  const diasQueGanaraProximoAniversario = diasFijos != null ? diasFijos : diasPorAniversario(aniversarios + 1); //proximo aniversario

  return {
    aniversariosCumplidos: aniversarios,
    diasCorrespondientes,   // los del período vigente (ya no acumulado)
    diasTomados: diasTomadosPeriodoActual,
    diasRebajados,          // rebajados manualmente por RRHH (cuenta de vacaciones) en este período
    diasDisponibles,        // lo que puede solicitar HOY
    fechaProximoAniversario: fechaProximoAniv.toISOString().substring(0, 10), //convierte un objeto date a un sting con 10 caracteres
    diasQueGanaraProximoAniversario,
    // Como el saldo se reinicia, la proyección al próximo aniversario es
    // simplemente el monto fresco de ese período (lo que sobre del actual
    // no pasa).
    proyeccionDisponiblesProximoAniversario: diasQueGanaraProximoAniversario
  };
}

module.exports = {
  TIPOS_EMPLEADO,
  DIAS_VACACIONES_SERVICIO,
  diasFijosDeTipo,
  diasPorAniversario,
  aniversariosCompletos,
  fechaUltimoAniversario,
  proximoAniversario,
  diasCorrespondientesPeriodoActual,
  calcularSaldo
};