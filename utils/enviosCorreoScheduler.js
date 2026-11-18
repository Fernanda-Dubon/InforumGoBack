const cron = require('node-cron'); //librería node-cron (Ejecuta una función automáticamente cada cierto tiempo)
const envioModel = require('../models/envioCorreo.model');
const { enviarCorreo } = require('./mailer');
const { urlFirmada } = require('./archivosCloudinary');

function personalizar(texto, cliente) { //Esta función cambia un placeholder por un dato real
  return texto
  .replace(/\{\{\s*nombre_empresa\s*\}\}/g, cliente.nombre_empresa || '') //g= reemplaza todas las veces
  .replace(/\{\{\s*nombre_contacto\s*\}\}/g, cliente.nombre_contacto || '');
}

async function procesarEnvio(envio) { //Función que procesa el envío 1 x 1
  await envioModel.actualizarEstadoEnvio(envio.id, 'Enviando'); //cambia el estado durante se envía

  const destinatarios = await envioModel.destinatariosPendientes(envio.id); //Lista de destinatarios con estado "Pendiente"

  // Archivos de la plantilla: se arman una sola vez y se adjuntan a cada correo
  const adjuntos = (envio.archivos || []).map(a => ({ nombre: a.archivo_nombre, url: urlFirmada(a.archivo_ruta, a.archivo_mime) }));

  for (const d of destinatarios) { //Recorre c/u, d es un objeto con los datos
    if (!d.correo) { //salta al siguiente
      await envioModel.marcarDestinatarioFallido(d.id, 'El cliente no tiene correo registrado');
      continue;
    }

    // enviarCorreo nunca lanza el error (lo registra internamente), así que
    // hay que revisar su valor de retorno para saber si de verdad se envió.
    const enviado = await enviarCorreo(
      [d.correo],
      personalizar(envio.asunto, d),
      personalizar(envio.cuerpo, d).replace(/\n/g, '<br>'),
      adjuntos
    );

    if (enviado) { //Log en render
      await envioModel.marcarDestinatarioEnviado(d.id);
    } else {
      await envioModel.marcarDestinatarioFallido(d.id, 'No se pudo conectar con el servidor de correo. Revisa los logs del servidor.');
    }
  }

  await envioModel.actualizarEstadoEnvio(envio.id, 'Completado'); //ya procesó el envío 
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
  cron.schedule('*/5 * * * *', async () => { //5min, hrs, dmd, es decir, corre cada 5min
    try {
      await revisarEnviosProgramados();
    } catch (err) { //imprime el log y permite que scheduler siga vivo para el proximo ciclo de 5min
      console.error('Error en el scheduler de envíos de correo:', err);
    }
  });

  console.log('Scheduler de envíos de correo iniciado (revisa cada 5 minutos).'); //Solo se muestra al iniciar el servidor
}

module.exports = { 
  iniciarSchedulerEnviosCorreo, 
  revisarEnviosProgramados, 
  procesarEnvio 
};