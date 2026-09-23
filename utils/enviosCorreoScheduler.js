const cron = require('node-cron');
const envioModel = require('../models/envioCorreo.model');
const { enviarCorreo } = require('./mailer');

function personalizar(texto, cliente) {
  return texto
    .replace(/\{\{\s*nombre_empresa\s*\}\}/g, cliente.nombre_empresa || '')
    .replace(/\{\{\s*nombre_contacto\s*\}\}/g, cliente.nombre_contacto || '');
}

// Envía a todos los destinatarios Pendientes de un envío, uno por uno, y deja
// el registro de quién sí y quién no lo recibió (por si algún correo falla,
// el resto sigue su curso normal).
async function procesarEnvio(envio) {
  await envioModel.actualizarEstadoEnvio(envio.id, 'Enviando');

  const destinatarios = await envioModel.destinatariosPendientes(envio.id);

  for (const d of destinatarios) {
    if (!d.correo) {
      await envioModel.marcarDestinatarioFallido(d.id, 'El cliente no tiene correo registrado');
      continue;
    }

    // enviarCorreo nunca lanza el error (lo registra internamente), así que
    // hay que revisar su valor de retorno para saber si de verdad se envió.
    const enviado = await enviarCorreo(
      [d.correo],
      personalizar(envio.asunto, d),
      personalizar(envio.cuerpo, d).replace(/\n/g, '<br>')
    );

    if (enviado) {
      await envioModel.marcarDestinatarioEnviado(d.id);
    } else {
      await envioModel.marcarDestinatarioFallido(d.id, 'No se pudo conectar con el servidor de correo. Revisa los logs del servidor.');
    }
  }

  await envioModel.actualizarEstadoEnvio(envio.id, 'Completado');
}

async function revisarEnviosProgramados() {
  const pendientes = await envioModel.listarProgramadosParaEnviar();
  for (const envio of pendientes) {
    const completo = await envioModel.buscarPorId(envio.id);
    if (completo) await procesarEnvio(completo);
  }
}

// Corre cada 5 minutos (mismo patrón que el scheduler de anuncios).
function iniciarSchedulerEnviosCorreo() {
  cron.schedule('*/5 * * * *', async () => {
    try {
      await revisarEnviosProgramados();
    } catch (err) {
      console.error('Error en el scheduler de envíos de correo:', err);
    }
  });

  console.log('Scheduler de envíos de correo iniciado (revisa cada 5 minutos).');
}

module.exports = { iniciarSchedulerEnviosCorreo, revisarEnviosProgramados, procesarEnvio };