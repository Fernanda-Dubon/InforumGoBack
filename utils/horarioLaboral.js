// Días y horas LABORABLES para lo que se pide en una solicitud:
//  - Las fechas (inicio y fin) no pueden caer en sábado ni domingo.
//  - El horario de un permiso debe estar dentro de 7:00 a.m. y 6:00 p.m.
// (Enviar la solicitud sí se puede a cualquier hora; esto valida lo que se solicita, no cuándo se envía.)

const HORA_INICIO = 7;   // 7:00 a.m.
const HORA_FIN = 18;     // 6:00 p.m.
const TEXTO_HORARIO = 'de 7:00 a. m. a 6:00 p. m.';

const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const REGEX_HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;

// ¿La fecha (AAAA-MM-DD) es sábado o domingo? Se calcula en UTC para que no dependa de la zona del servidor.
function esFinDeSemana(fechaISO) {
  const dia = new Date(`${String(fechaISO).substring(0, 10)}T00:00:00Z`).getUTCDay();
  return dia === 0 || dia === 6;
}

// Devuelve un mensaje de error si la fecha de inicio o la de fin cae en fin de semana; null si todo está bien.
function validarFechasLaborables(fechaInicio, fechaFin) {
  for (const [fecha, nombre] of [[fechaInicio, 'inicio'], [fechaFin, 'fin']]) {
    if (!REGEX_FECHA.test(String(fecha).substring(0, 10))) {
      return `La fecha de ${nombre} no es válida`;
    }
    if (esFinDeSemana(fecha)) {
      return `La fecha de ${nombre} no puede ser sábado ni domingo, porque no son días laborables.`;
    }
  }
  return null;
}

// "14:30" -> "2:30 PM"
function formatear12h(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const sufijo = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${sufijo}`;
}

// Valida el horario del permiso (horas en formato 24 h "HH:MM"). Devuelve { error } o { horario: '8:00 AM - 5:00 PM' }.
function validarHorarioPermiso(horaInicio, horaFin) {
  if (!REGEX_HORA.test(String(horaInicio || '')) || !REGEX_HORA.test(String(horaFin || ''))) {
    return { error: 'El horario debe tener una hora de inicio y una hora de fin válidas' };
  }
  const aMinutos = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  const ini = aMinutos(horaInicio);
  const fin = aMinutos(horaFin);
  if (ini < HORA_INICIO * 60 || fin > HORA_FIN * 60) {
    return { error: `El horario del permiso debe estar dentro del horario laboral (${TEXTO_HORARIO})` };
  }
  if (fin <= ini) {
    return { error: 'La hora de fin debe ser posterior a la hora de inicio' };
  }
  return { horario: `${formatear12h(horaInicio)} - ${formatear12h(horaFin)}` };
}

module.exports = { esFinDeSemana, validarFechasLaborables, validarHorarioPermiso, HORA_INICIO, HORA_FIN };
