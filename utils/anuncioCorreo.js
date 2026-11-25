// Correos de los anuncios (publicación, cambio de un evento y recordatorio). Los usan las rutas y el proceso automático
// de anuncios programados, para que el correo sea siempre el mismo.
//  - Anuncio normal: igual que siempre.
//  - Evento: agrega cuándo y dónde, el botón "Agregar a Google Calendar" y la invitación a confirmar asistencia en InforumGo.
//    El enlace de la reunión virtual NO va en el correo: está solo en la plataforma.
const { enlaceFront, botonEnlaceHtml } = require('./enlaces');
const { textoCuando } = require('./eventoAnuncio');

function escaparHtml(texto) {
  return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const rutaAnuncio = (anuncio) => '/novedades/anuncios/' + anuncio.id;

// Botón que abre Google Calendar con el evento ya lleno (funciona con Gmail personal y corporativo).
function botonGoogleCalendar(url) {
  return `<p style="margin:0 0 4px;color:#555;font-size:13px">Agrega el evento a tu calendario:</p>
  <p style="margin: 8px 0 10px;">
    <a href="${url}" style="background:#1A73E8; color:#ffffff; padding:11px 20px; border-radius:6px; text-decoration:none; font-weight:bold; display:inline-block;">Agregar a Google Calendar</a>
  </p>
  <p style="color:#888; font-size:12px; margin:0;">Se abrirá Google Calendar con el evento ya lleno: solo pulsa "Guardar". Si el botón no funciona, copia este enlace en tu navegador:<br>
    <a href="${url}" style="color:#2563EB; word-break:break-all;">${url}</a>
  </p>`;
}

// Bloque con los datos del evento, el botón de Google Calendar y la invitación a confirmar.
function bloqueEvento(anuncio) {
  const virtual = !!anuncio.evento_enlace_virtual;
  return `<div style="border:1px solid #d9e2ec;border-radius:8px;padding:12px 16px;margin:14px 0;background:#f7fafc">
      <p style="margin:0 0 6px"><strong>📅 Evento</strong></p>
      <p style="margin:0 0 4px"><strong>Cuándo:</strong> ${textoCuando(anuncio.evento_inicio, anuncio.evento_fin)} (hora de Honduras)</p>
      ${anuncio.evento_lugar ? `<p style="margin:0 0 4px"><strong>Dónde:</strong> ${escaparHtml(anuncio.evento_lugar)}</p>` : ''}
      ${virtual ? '<p style="margin:0 0 4px"><strong>Reunión virtual:</strong> el enlace para unirte está en InforumGo.</p>' : ''}
    </div>
    ${anuncio.enlace_google_calendar ? botonGoogleCalendar(anuncio.enlace_google_calendar) : ''}
    <p style="margin:14px 0 4px;color:#555;font-size:13px">Confirma si asistirás desde la plataforma:</p>
    ${botonEnlaceHtml(enlaceFront(rutaAnuncio(anuncio)), 'Confirmar asistencia en InforumGo', 'confirmar tu asistencia')}`;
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
     <p style="color:#888; font-size:12px;">Si ya habías agregado el evento a tu Google Calendar, usa el botón nuevo y elimina el anterior.</p>`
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

module.exports = { correoPublicacion, correoCambioEvento, correoRecordatorio };
