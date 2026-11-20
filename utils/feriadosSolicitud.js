// No se puede hacer una solicitud (vacaciones, permiso o incapacidad) para un feriado registrado en la plataforma:
// ni la fecha de inicio ni la de fin pueden ser un feriado. (Un feriado en medio del rango sí se permite; las vacaciones
// simplemente no lo cuentan como día solicitado.)
const feriadoModel = require('../models/feriado.model');
const { fechaCorta } = require('./formatoFecha');

const aISO = f => (f instanceof Date ? f.toISOString() : String(f)).substring(0, 10);

// Devuelve un mensaje de error si la fecha de inicio o la de fin es un feriado; null si todo está bien.
async function validarFechasNoFeriado(fechaInicio, fechaFin) {
  const inicio = aISO(fechaInicio);
  const fin = aISO(fechaFin);
  const feriados = await feriadoModel.buscarEnFechas([...new Set([inicio, fin])]);
  const nombrePorFecha = new Map(feriados.map(f => [aISO(f.fecha), f.nombre]));

  for (const [fecha, cual] of [[inicio, 'inicio'], [fin, 'fin']]) {
    if (nombrePorFecha.has(fecha)) {
      return `La fecha de ${cual} (${fechaCorta(fecha)}) es un feriado nacional (${nombrePorFecha.get(fecha)}). `
        + 'No se pueden hacer solicitudes para un día feriado.';
    }
  }
  return null;
}

module.exports = { validarFechasNoFeriado };
