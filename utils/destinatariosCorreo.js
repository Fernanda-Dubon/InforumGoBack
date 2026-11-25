// Correo del resultado (aprobada, rechazada...) de una solicitud para los destinatarios fijos de solicitudes
// (Configuración > Destinatarios de solicitudes). Reemplaza al antiguo aviso a las personas "copiadas".
// Nunca lanza error: avisar no debe impedir que la revisión quede guardada.
const { enlaceFront, botonEnlaceHtml } = require('./enlaces');
const { fechaCorta } = require('./formatoFecha');

function escaparHtml(texto) {
  return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// datos: { ruta, titulo, nombre, fechaInicio, fechaFin, estado, comentario, detalleHtml, correoEmpleado }
//   correoEmpleado: se excluye de la lista si el empleado también es destinatario (ya recibió su propio correo).
async function avisarResultadoADestinatarios({ enviarCorreo, modelo }, datos) {
  try {
    const destinatarios = (await modelo.obtenerCorreosRRHH()).filter(c => c && c !== datos.correoEmpleado);
    if (destinatarios.length === 0) return;

    const colorEstado = datos.estado === 'Aprobado' ? '#2FAE6E' : '#E15B5B';
    await enviarCorreo(
      destinatarios,
      `${datos.titulo} de ${datos.nombre} fue ${datos.estado}`,
      `<p>${datos.titulo} de <strong>${escaparHtml(datos.nombre)}</strong> del <strong>${fechaCorta(datos.fechaInicio)}</strong> al <strong>${fechaCorta(datos.fechaFin)}</strong>
       fue <strong style="color:${colorEstado}">${datos.estado}</strong>.</p>
       ${datos.detalleHtml || ''}
       ${datos.comentario ? `<p><strong>Comentario:</strong> ${escaparHtml(datos.comentario)}</p>` : ''}
       ${botonEnlaceHtml(enlaceFront(datos.ruta), 'Ver solicitud')}`
    );
  } catch (err) {
    console.error('No se pudo avisar el resultado a los destinatarios de solicitudes:', err.message);
  }
}

module.exports = { avisarResultadoADestinatarios };
