// Correo cuando se cancela (revierte) un permiso o una incapacidad ya aprobados.
// Avisa al empleado, a su jefe, a Recursos Humanos y a las personas copiadas en la solicitud.
// Nunca lanza error: avisar no debe impedir que la cancelación quede guardada.
const { enlaceFront, botonEnlaceHtml } = require('./enlaces');
const { fechaCorta } = require('./formatoFecha');
const { avisarResultadoACopiados } = require('./copiasCorreo');

function escaparHtml(texto) {
  return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// datos: {
//   modelo      -> modelo de la solicitud (con obtenerCorreoUsuarioDelEmpleado, obtenerCorreoJefeDeEmpleado y obtenerCorreosRRHH)
//   enviarCorreo, copiaModel
//   tipoCopia   -> 'permiso' | 'incapacidad' (como se guardan las copias)
//   ruta        -> ruta del frontend, ej. '/rrhh/permisos/5'
//   solicitud   -> la solicitud (con empleado_id, nombre_completo, fecha_inicio, fecha_fin)
//   nombreDe    -> 'El permiso' | 'La incapacidad' (para el texto)
//   motivo      -> motivo de la cancelación
// }
async function avisarCancelacion(datos) {
  const { modelo, enviarCorreo, copiaModel, tipoCopia, ruta, solicitud, nombreDe, motivo } = datos;
  try {
    const correoEmpleado = await modelo.obtenerCorreoUsuarioDelEmpleado(solicitud.empleado_id);
    const correoJefe = await modelo.obtenerCorreoJefeDeEmpleado(solicitud.empleado_id);
    const correosRRHH = await modelo.obtenerCorreosRRHH();
    const destinatarios = [...new Set([correoEmpleado, correoJefe, ...correosRRHH].filter(Boolean))];

    const nombre = escaparHtml(solicitud.nombre_completo);
    const rango = `del <strong>${fechaCorta(solicitud.fecha_inicio)}</strong> al <strong>${fechaCorta(solicitud.fecha_fin)}</strong>`;
    if (destinatarios.length > 0) {
      await enviarCorreo(
        destinatarios,
        `${nombreDe} de ${solicitud.nombre_completo} fue cancelad${nombreDe === 'La incapacidad' ? 'a' : 'o'}`,
        `<p>${nombreDe} de <strong>${nombre}</strong> ${rango} fue <strong style="color:#E15B5B">cancelad${nombreDe === 'La incapacidad' ? 'a' : 'o'}</strong> después de haberse aprobado.</p>
         <p>Se conserva en el historial como "Cancelada".</p>
         <p><strong>Motivo:</strong> ${escaparHtml(motivo)}</p>
         ${botonEnlaceHtml(enlaceFront(ruta), 'Ver detalle')}`
      );
    }

    await avisarResultadoACopiados({ enviarCorreo, copiaModel }, {
      tipo: tipoCopia, solicitudId: solicitud.id, ruta,
      titulo: nombreDe, nombre: solicitud.nombre_completo,
      fechaInicio: solicitud.fecha_inicio, fechaFin: solicitud.fecha_fin, estado: 'Cancelada', comentario: motivo
    });
  } catch (err) {
    console.error('No se pudo avisar la cancelación:', err.message);
  }
}

module.exports = { avisarCancelacion };
