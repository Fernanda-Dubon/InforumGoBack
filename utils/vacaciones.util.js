// Cálculo de vacaciones según el Artículo 346 del Código del Trabajo de Honduras.
//
// Regla clave (confirmada): NO es proporcional dentro del año. Al completar
// cada año laboral, el empleado gana de golpe el bloque COMPLETO de
// días que le corresponda según el nivel de antigüedad vigente en ESE
// año. Los bloques se van acumulando año tras año
// (no se recalculan retroactivamente).
//
//    1 año -> 10 días
//    2 año -> 12 días
//    3 año -> 15 días
//    4 año en adelante -> 20 días cada uno

function diasPorAniversario(numeroAniversario) {
  if (numeroAniversario >= 4) return 20;
  if (numeroAniversario === 3) return 15;
  if (numeroAniversario === 2) return 12;
  if (numeroAniversario === 1) return 10;
  return 0; // menos de 1 año cumplido: aún no genera derecho
}

// Cuántos aniversarios laborales completos tiene el empleado a la fecha dada.
function aniversariosCompletos(fechaIngreso, fechaReferencia = new Date()) {
  const ingreso = new Date(fechaIngreso);
  let anios = fechaReferencia.getFullYear() - ingreso.getFullYear();

  const aniversarioEsteAnio = new Date(fechaReferencia);
  aniversarioEsteAnio.setFullYear(ingreso.getFullYear() + anios);
  // Si el aniversario de este año calendario todavía no ha llegado, resta uno.
  if (
    fechaReferencia.getMonth() < ingreso.getMonth() ||
    (fechaReferencia.getMonth() === ingreso.getMonth() && fechaReferencia.getDate() < ingreso.getDate())
  ) {
    anios -= 1;
  }

  return Math.max(0, anios);
}

// Total de días acumulados históricamente según antigüedad (sin restar lo ya tomado).
function diasCorrespondientesAcumulados(fechaIngreso, fechaReferencia = new Date()) {
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  let total = 0;
  for (let i = 1; i <= aniversarios; i++) {
    total += diasPorAniversario(i);
  }
  return total;
}

// Fecha exacta del próximo aniversario laboral (el que todavía no se ha cumplido).
function proximoAniversario(fechaIngreso, fechaReferencia = new Date()) {
  const ingreso = new Date(fechaIngreso);
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  const proximo = new Date(ingreso);
  proximo.setFullYear(ingreso.getFullYear() + aniversarios + 1);
  return proximo;
}

// Resumen completo del saldo de vacaciones de un empleado.
// diasTomados = suma de dias_solicitados de sus solicitudes en estado Aprobado.
function calcularSaldo(fechaIngreso, diasTomados, fechaReferencia = new Date()) {
  const aniversarios = aniversariosCompletos(fechaIngreso, fechaReferencia);
  const diasCorrespondientes = diasCorrespondientesAcumulados(fechaIngreso, fechaReferencia);
  const diasDisponibles = Math.max(0, diasCorrespondientes - diasTomados);
  const fechaProximoAniversario = proximoAniversario(fechaIngreso, fechaReferencia);
  const diasQueGanaraProximoAniversario = diasPorAniversario(aniversarios + 1);

  return {
    aniversariosCumplidos: aniversarios,
    diasCorrespondientes,   // acumulado histórico total según antigüedad
    diasTomados,
    diasDisponibles,        // lo que puede solicitar HOY
    fechaProximoAniversario: fechaProximoAniversario.toISOString().substring(0, 10),
    diasQueGanaraProximoAniversario,
    // Proyección: lo que tendría disponible el día que cumpla el próximo aniversario,
    // si no toma ningún día más entre hoy y esa fecha.
    proyeccionDisponiblesProximoAniversario: diasDisponibles + diasQueGanaraProximoAniversario
  };
}

module.exports = {
  diasPorAniversario,
  aniversariosCompletos,
  diasCorrespondientesAcumulados,
  proximoAniversario,
  calcularSaldo
};