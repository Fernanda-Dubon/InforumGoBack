const cron = require('node-cron'); //librería node-cron (Ejecuta una función automáticamente cada cierto tiempo)
const anuncioModel = require('../models/anuncio.model');
const { enviarCorreo } = require('./mailer');

async function revisarAnunciosProgramados() { //Función asíncrona
  const pendientes = await anuncioModel.listarPendientesDeNotificar();

  for (const anuncio of pendientes) { //arreglo de correos pendientes 
    const correos = await anuncioModel.obtenerCorreosDestinatarios(anuncio.departamento_ids); 

    if (correos.length > 0) {
      await enviarCorreo(
        correos,
        `📢 ${anuncio.titulo}`,
        `<p><strong>${anuncio.titulo}</strong></p>
         <p>${anuncio.contenido.replace(/\n/g, '<br>')}</p>
         ${anuncio.total_archivos > 0 ? `<p>📎 Este anuncio incluye ${anuncio.total_archivos} archivo(s) adjunto(s). Ingresa a InforumGo para verlos.</p>` : ''}
         <p style="color:#888; font-size:12px;">Ingresa a InforumGo para ver el anuncio completo.</p>`
      );
    }

    await anuncioModel.marcarNotificado(anuncio.id); //Evita duplicados, ya que marca como notificado un correo enviado
  }
}

function iniciarSchedulerAnuncios() { //Función que arma el reloj
  cron.schedule('*/5 * * * *', async () => { //5min, hrs, dmd, es decir, corre cada 5min
    try {
      await revisarAnunciosProgramados();
    } catch (err) { //imprime el log y permite que scheduler siga vivo para el proximo ciclo de 5min
      console.error('Error en el scheduler de anuncios:', err);
    }
  });

  console.log('Scheduler de anuncios iniciado (revisa cada 5 minutos).'); //Solo se muestra al iniciar el servidor
}

module.exports = { 
  iniciarSchedulerAnuncios, 
  revisarAnunciosProgramados 
};