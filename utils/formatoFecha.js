// Formato de fecha para correos y mensajes: DD/MM/AAAA (el mismo que usa la plataforma).
// Acepta una fecha de la base de datos (Date) o un texto "AAAA-MM-DD" / "AAAA-MM-DDTHH:mm...".
// La fecha se toma igual que en el resto del sistema (parte de fecha del valor ISO).

function fechaCorta(valor) {
  if (!valor) return '';
  let iso;
  if (valor instanceof Date) {
    if (isNaN(valor.getTime())) return '';
    iso = valor.toISOString();
  } else {
    iso = String(valor);
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(valor);
}

module.exports = { fechaCorta };
