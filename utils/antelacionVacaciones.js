// Antelación mínima para solicitar vacaciones: la fecha de inicio debe ser al menos 2 días DESPUÉS de hoy
// (días calendario; ej. si hoy es el 19, la fecha de inicio mínima es el 21).
// "Hoy" se calcula en hora de Honduras, sin depender de la zona horaria del servidor.

const DIAS_ANTELACION_VACACIONES = 2;
const ZONA_HORARIA = 'America/Tegucigalpa';

const formatoFecha = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_HORARIA }); // AAAA-MM-DD

// Fecha de hoy en Honduras (AAAA-MM-DD).
function fechaHoyHonduras(ahora = new Date()) {
  return formatoFecha.format(ahora);
}

function sumarDias(fechaISO, dias) {
  const d = new Date(`${fechaISO}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().substring(0, 10);
}

// Primera fecha de inicio permitida para vacaciones (AAAA-MM-DD).
function fechaMinimaInicioVacaciones(ahora = new Date()) {
  return sumarDias(fechaHoyHonduras(ahora), DIAS_ANTELACION_VACACIONES);
}

const aDiaMesAnio = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// Devuelve un mensaje de error si la fecha de inicio no cumple la antelación; null si está bien.
function validarAntelacionVacaciones(fechaInicio, ahora = new Date()) {
  const minima = fechaMinimaInicioVacaciones(ahora);
  if (String(fechaInicio).substring(0, 10) >= minima) return null;
  return `Las vacaciones se deben solicitar con al menos ${DIAS_ANTELACION_VACACIONES} días de anticipación. `
    + `La fecha de inicio debe ser el ${aDiaMesAnio(minima)} o posterior.`;
}

module.exports = { DIAS_ANTELACION_VACACIONES, fechaHoyHonduras, fechaMinimaInicioVacaciones, validarAntelacionVacaciones };
