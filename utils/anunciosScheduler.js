// Revisa cada 5 minutos si algún anuncio PROGRAMADO ya llegó a su fecha de
// publicación y todavía no se notificó por correo, y lo notifica.
// (Los anuncios publicados de inmediato ya se notifican al crearlos, en
// routes/anuncios.routes.js — este scheduler solo cubre los programados.)

const cron = require('node-cron');
const anuncioModel = require('../models/anuncio.model');
const { enviarCorreo } = require('./mailer');

async function revisarAnunciosProgramados() {
  const pendientes = await anuncioModel.listarPendientesDeNotificar();

  for (const anuncio of pendientes) {
    const correos = await anuncioModel.obtenerCorreosDestinatarios(anuncio.departamento_id);

    if (correos.length > 0) {
      await enviarCorreo(
        correos,
        `📢 ${anuncio.titulo}`,
        `<p><strong>${anuncio.titulo}</strong></p>
         <p>${anuncio.contenido.replace(/\n/g, '<br>')}</p>
         <p style="color:#888; font-size:12px;">Ingresa a InforumGo para ver el anuncio completo.</p>`
      );
    }

    await anuncioModel.marcarNotificado(anuncio.id);
  }
}

function iniciarSchedulerAnuncios() {
  cron.schedule('*/5 * * * *', async () => {
    try {
      await revisarAnunciosProgramados();
    } catch (err) {
      console.error('Error en el scheduler de anuncios:', err);
    }
  });

  console.log('Scheduler de anuncios iniciado (revisa cada 5 minutos).');
}

module.exports = { iniciarSchedulerAnuncios, revisarAnunciosProgramados };