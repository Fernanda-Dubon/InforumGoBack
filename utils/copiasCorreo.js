// Correos para las personas copiadas en una solicitud (permiso, incapacidad o vacaciones).
const { enlaceFront, botonEnlaceHtml } = require('./enlaces');
const { fechaCorta } = require('./formatoFecha');

function escaparHtml(texto) {
  return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// usuarios: [{ nombre, email }]. Sin copiados no agrega nada.
function notaCopiaHtml(usuarios) {
  if (!usuarios || usuarios.length === 0) return '';
  const nombres = usuarios.map(u => escaparHtml(u.nombre)).join(', ');
  return `<p style="color:#6b7280;font-size:13px"><strong>Con copia a:</strong> ${nombres} (solo pueden ver la solicitud, no gestionarla).</p>`;
}

// Avisa a los copiados el resultado (Aprobado / Rechazado) de la solicitud en la que están copiados.
// Nunca lanza error: avisar a los copiados no debe impedir que la revisión quede guardada.
// datos: { tipo, solicitudId, ruta, titulo, nombre, fechaInicio, fechaFin, estado, comentario, detalleHtml }
async function avisarResultadoACopiados({ enviarCorreo, copiaModel }, datos) {
  try {
    const copiados = await copiaModel.listarConCorreo(datos.tipo, datos.solicitudId);
    if (copiados.length === 0) return;

    const colorEstado = datos.estado === 'Aprobado' ? '#2FAE6E' : '#E15B5B';
    await enviarCorreo(
      copiados.map(c => c.email),
      `${datos.titulo} de ${datos.nombre} fue ${datos.estado}`,
      `<p>Estás en copia de esta solicitud.</p>
       <p>${datos.titulo} de <strong>${escaparHtml(datos.nombre)}</strong> del <strong>${fechaCorta(datos.fechaInicio)}</strong> al <strong>${fechaCorta(datos.fechaFin)}</strong>
       fue <strong style="color:${colorEstado}">${datos.estado}</strong>.</p>
       ${datos.detalleHtml || ''}
       ${datos.comentario ? `<p><strong>Comentario:</strong> ${escaparHtml(datos.comentario)}</p>` : ''}
       ${botonEnlaceHtml(enlaceFront(datos.ruta), 'Ver solicitud')}`
    );
  } catch (err) {
    console.error('No se pudo avisar el resultado a los copiados:', err.message);
  }
}

module.exports = { notaCopiaHtml, avisarResultadoACopiados };
