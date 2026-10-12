function fechaEsHoyOFutura(fechaISO) {
  if (!fechaISO) return false; //Es falso cuando la fecha es pasada o está vacía

  const hoy = new Date(); //Fecha de hoy
  hoy.setHours(0, 0, 0, 0); //hr,min,seg,ms

  const fecha = new Date(`${fechaISO}T00:00:00`); //T00:00:00 = medianoche
  return fecha >= hoy; //Devuelve true si la fecha es igual o posterior a hoy a las 00:00.
}

module.exports = { fechaEsHoyOFutura };