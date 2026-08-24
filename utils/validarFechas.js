function fechaEsHoyOFutura(fechaISO) {
  if (!fechaISO) return false;

  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);

  const fecha = new Date(`${fechaISO}T00:00:00`);
  return fecha >= hoy;
}

module.exports = { fechaEsHoyOFutura };