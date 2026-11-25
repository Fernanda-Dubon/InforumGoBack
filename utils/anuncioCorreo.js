// Correos de los anuncios (publicación, cambio de un evento y recordatorio). Los usan las rutas y el proceso automático
// de anuncios programados, para que el correo sea siempre el mismo.
//  - Anuncio normal: igual que siempre.
//  - Evento: agrega cuándo y dónde y avisa que hay una INVITACIÓN para agregarlo al calendario. El correo NO lleva ningún enlace
//    de Google Calendar ni el de la reunión virtual: los dos están solo dentro del anuncio, en InforumGo (ahí también se confirma).
const { enlaceFront, botonEnlaceHtml } = require('./enlaces');
const { textoCuando } = require('./eventoAnuncio');

function escaparHtml(texto) {
  return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const rutaAnuncio = (anuncio) => '/novedades/anuncios/' + anuncio.id;

// Bloque con los datos del evento y el aviso de la invitación para agregarlo al calendario (el enlace está dentro de InforumGo).
function bloqueEvento(anuncio) {
  const virtual = !!anuncio.evento_enlace_virtual;
  return `<div style="border:1px solid #d9e2ec;border-radius:8px;padding:12px 16px;margin:14px 0;background:#f7fafc">
      <p style="margin:0 0 6px"><strong>📅 Evento</strong></p>
      <p style="margin:0 0 4px"><strong>Cuándo:</strong> ${textoCuando(anuncio.evento_inicio, anuncio.evento_fin)} (hora de Honduras)</p>
      ${anuncio.evento_lugar ? `<p style="margin:0 0 4px"><strong>Dónde:</strong> ${escaparHtml(anuncio.evento_lugar)}</p>` : ''}
      ${virtual ? '<p style="margin:0 0 4px"><strong>Reunión virtual:</strong> el enlace para unirte está en InforumGo.</p>' : ''}
    </div>
    <p style="margin:14px 0 4px"><strong>Tienes una invitación para agregar este evento a tu calendario.</strong></p>
    <p style="margin:0 0 4px;color:#555;font-size:13px">Ingresa a InforumGo: dentro del anuncio encontrarás la invitación para agregarlo a tu Google Calendar y podrás confirmar si asistirás.</p>
    ${botonEnlaceHtml(enlaceFront(rutaAnuncio(anuncio)), 'Abrir el evento en InforumGo', 'ver la invitación y confirmar tu asistencia')}`;
}

// Publicación del anuncio. Si no es evento, el correo queda exactamente como antes.
function correoPublicacion(anuncio) {
  const cuerpo = `<p><strong>${anuncio.titulo}</strong></p>
     <p>${anuncio.contenido.replace(/\n/g, '<br>')}</p>
     ${anuncio.es_evento ? bloqueEvento(anuncio) : ''}
     ${anuncio.total_archivos > 0 ? `<p>📎 Este anuncio incluye ${anuncio.total_archivos} archivo(s) adjunto(s). Ingresa a InforumGo para verlos.</p>` : ''}
     <p style="color:#888; font-size:12px;">Ingresa a InforumGo para ver el anuncio completo.</p>`;
  return { asunto: `${anuncio.es_evento ? '📅' : '📢'} ${anuncio.titulo}`, html: cuerpo };
}

// El evento cambió (fecha, hora, lugar o enlace de la reunión) después de publicarse: las confirmaciones se mantienen.
function correoCambioEvento(anuncio) {
  return {
    asunto: `🔄 Cambió el evento: ${anuncio.titulo}`,
    html: `<p><strong>Cambió el evento "${escaparHtml(anuncio.titulo)}".</strong> Estos son los datos actualizados:</p>
     ${bloqueEvento(anuncio)}
     <p>Tu respuesta de asistencia se mantiene; si necesitas cambiarla, hazlo en la plataforma.</p>
     <p style="color:#888; font-size:12px;">Si ya habías agregado el evento a tu Google Calendar, vuelve a agregarlo desde InforumGo con los datos nuevos y elimina el anterior.</p>`
  };
}

// Aviso para quien CREÓ el evento (si no está entre los invitados, también se le avisa para que lo agregue a su calendario).
function correoCreadorEvento(anuncio) {
  return {
    asunto: `📅 Creaste el evento: ${anuncio.titulo}`,
    html: `<p>Publicaste el evento <strong>${escaparHtml(anuncio.titulo)}</strong>.</p>
     ${bloqueEvento(anuncio).replace('Tienes una invitación para agregar este evento a tu calendario.', 'Agrega también este evento a tu calendario.').replace('dentro del anuncio encontrarás la invitación para agregarlo a tu Google Calendar y podrás confirmar si asistirás.', 'dentro del anuncio encontrarás el enlace para agregarlo a tu Google Calendar y podrás ver quién asistirá.')}`
  };
}

// Recordatorio 24 horas antes del inicio, solo para quienes confirmaron que asistirán.
function correoRecordatorio(anuncio) {
  return {
    asunto: `⏰ Recordatorio: ${anuncio.titulo}`,
    html: `<p>Confirmaste que asistirás a <strong>${escaparHtml(anuncio.titulo)}</strong>, que empieza en menos de 24 horas.</p>
     ${bloqueEvento(anuncio)}
     <p style="color:#888; font-size:12px;">Si ya no podrás asistir, cambia tu respuesta en InforumGo.</p>`
  };
}

module.exports = { correoPublicacion, correoCambioEvento, correoRecordatorio, correoCreadorEvento };
