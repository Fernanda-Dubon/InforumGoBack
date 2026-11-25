// Anuncios que son EVENTOS: fecha y hora, lugar y/o reunión virtual, enlace para agregarlo a Google Calendar y recordatorios.
// Las fechas del evento se guardan y se manejan como hora local de Honduras ("naive", sin zona horaria): lo que se escribe es
// lo que se ve. Texto con formato 'AAAA-MM-DD HH:mm:ss' (base de datos) o 'AAAA-MM-DDTHH:mm:ss' (hacia el frontend).

const ZONA_HORARIA = 'America/Tegucigalpa';
const MAX_LUGAR = 200;
const MAX_ENLACE = 500;

const dos = (n) => String(n).padStart(2, '0');

// Acepta 'AAAA-MM-DDTHH:mm', 'AAAA-MM-DD HH:mm:ss' o un Date (tal como lo entrega mysql2 para un DATETIME).
// Devuelve 'AAAA-MM-DD HH:mm:ss' o null si no es válido.
function normalizarFechaHora(valor) {
  if (valor instanceof Date) {
    if (isNaN(valor.getTime())) return null;
    return `${valor.getFullYear()}-${dos(valor.getMonth() + 1)}-${dos(valor.getDate())} ${dos(valor.getHours())}:${dos(valor.getMinutes())}:${dos(valor.getSeconds())}`;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(valor || '').trim());
  if (!m) return null;
  const [, a, mes, d, h, min, s] = m;
  const fecha = new Date(Number(a), Number(mes) - 1, Number(d), Number(h), Number(min));
  if (fecha.getFullYear() !== Number(a) || fecha.getMonth() !== Number(mes) - 1 || fecha.getDate() !== Number(d)) return null;
  if (Number(h) > 23 || Number(min) > 59) return null;
  return `${a}-${mes}-${d} ${h}:${min}:${s || '00'}`;
}

// 'AAAA-MM-DD HH:mm:ss' -> 'AAAA-MM-DDTHH:mm:ss' (para el frontend)
function aTextoLocal(valor) {
  const n = normalizarFechaHora(valor);
  return n ? n.replace(' ', 'T') : null;
}

// Hora actual de Honduras como 'AAAA-MM-DD HH:mm:ss', sin depender de la zona horaria del servidor.
function ahoraHonduras(ahora = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: ZONA_HORARIA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).format(ahora).replace('T', ' ');
}

// "2:00 PM"
function hora12(valor) {
  const n = normalizarFechaHora(valor);
  if (!n) return '';
  const h = Number(n.substring(11, 13)); const min = n.substring(14, 16);
  return `${h % 12 === 0 ? 12 : h % 12}:${min} ${h >= 12 ? 'PM' : 'AM'}`;
}

// "15/12/2026"
function fechaDDMMAAAA(valor) {
  const n = normalizarFechaHora(valor);
  return n ? `${n.substring(8, 10)}/${n.substring(5, 7)}/${n.substring(0, 4)}` : '';
}

// "15/12/2026, 2:00 PM a 3:30 PM"  o  "15/12/2026, 2:00 PM al 16/12/2026, 9:00 AM"
function textoCuando(inicio, fin) {
  const i = normalizarFechaHora(inicio); const f = normalizarFechaHora(fin);
  if (!i) return '';
  if (!f) return `${fechaDDMMAAAA(i)}, ${hora12(i)}`;
  if (i.substring(0, 10) === f.substring(0, 10)) return `${fechaDDMMAAAA(i)}, ${hora12(i)} a ${hora12(f)}`;
  return `${fechaDDMMAAAA(i)}, ${hora12(i)} al ${fechaDDMMAAAA(f)}, ${hora12(f)}`;
}

// Enlace que abre Google Calendar con el evento ya lleno (solo falta que la persona pulse "Guardar").
// Funciona con cuentas de Gmail personales y corporativas. NO incluye el enlace de la reunión virtual (ese solo está en la plataforma).
function enlaceGoogleCalendar({ titulo, inicio, fin, lugar, esVirtual, contenido }) {
  const i = normalizarFechaHora(inicio); const f = normalizarFechaHora(fin);
  if (!i || !f) return null;
  const formato = (n) => n.replace(/[-: ]/g, '').replace(/^(\d{8})(\d{6})$/, '$1T$2');   // 20261215T140000
  let detalle = String(contenido || '').replace(/\s+/g, ' ').trim();
  if (detalle.length > 600) detalle = detalle.substring(0, 600) + '…';
  detalle += (detalle ? '\n\n' : '') + 'Anuncio de InforumGo.' + (esVirtual ? ' La reunión es virtual: el enlace para unirte está en InforumGo.' : '');
  const ubicacion = lugar || (esVirtual ? 'Reunión virtual (el enlace está en InforumGo)' : '');
  const params = new URLSearchParams({
    action: 'TEMPLATE', text: titulo, dates: `${formato(i)}/${formato(f)}`, ctz: ZONA_HORARIA, details: detalle
  });
  if (ubicacion) params.set('location', ubicacion);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

// Lee y valida los campos del evento que llegan del formulario (multipart: todo llega como texto).
// Devuelve { esEvento: false } o { esEvento: true, evento: { inicio, fin, lugar, enlaceVirtual } } o { error }.
function leerEvento(body) {
  const es = ['true', '1', 'si', 'sí', 'on'].includes(String(body.esEvento ?? '').trim().toLowerCase());
  if (!es) return { esEvento: false };

  const inicio = normalizarFechaHora(body.eventoInicio);
  const fin = normalizarFechaHora(body.eventoFin);
  if (!inicio || !fin) return { error: 'Indica la fecha y hora de inicio y de fin del evento' };
  if (fin <= inicio) return { error: 'La fecha y hora de fin del evento debe ser posterior a la de inicio' };

  const lugar = String(body.eventoLugar || '').trim();
  if (lugar.length > MAX_LUGAR) return { error: `El lugar no puede pasar de ${MAX_LUGAR} caracteres` };

  const enlace = String(body.eventoEnlaceVirtual || '').trim();
  if (enlace) {
    if (enlace.length > MAX_ENLACE) return { error: `El enlace de la reunión no puede pasar de ${MAX_ENLACE} caracteres` };
    if (!/^https?:\/\/[^\s<>"']+$/i.test(enlace)) return { error: 'El enlace de la reunión virtual debe empezar con http:// o https://' };
  }
  return { esEvento: true, evento: { inicio, fin, lugar: lugar || null, enlaceVirtual: enlace || null } };
}

module.exports = {
  ZONA_HORARIA, normalizarFechaHora, aTextoLocal, ahoraHonduras, hora12, fechaDDMMAAAA, textoCuando, enlaceGoogleCalendar, leerEvento
};
