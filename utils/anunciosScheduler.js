const cron = require('node-cron'); //librería node-cron (Ejecuta una función automáticamente cada cierto tiempo)
const anuncioModel = require('../models/anuncio.model');
const { enviarCorreo } = require('./mailer');
const { correoPublicacion, correoRecordatorio } = require('./anuncioCorreo');
const { ahoraHonduras } = require('./eventoAnuncio');

const PAUSA_ENTRE_CORREOS_MS = 600; // el servicio de correo permite 2 envíos por segundo
const pausa = (ms) => new Promise(r => setTimeout(r, ms));

async function revisarAnunciosProgramados() { //Función asíncrona
  const pendientes = await anuncioModel.listarPendientesDeNotificar();

  for (const anuncio of pendientes) { //arreglo de correos pendientes
    const correos = await anuncioModel.obtenerCorreosDestinatarios(anuncio.departamento_ids);

    if (correos.length > 0) {
      const { asunto, html } = correoPublicacion(anuncio); // si es un evento, incluye cuándo, dónde y el botón de Google Calendar
      await enviarCorreo(correos, asunto, html);
    }

    await anuncioModel.marcarNotificado(anuncio.id); //Evita duplicados, ya que marca como notificado un correo enviado
  }
}

// Recordatorio 24 horas antes del inicio del evento, solo a quienes confirmaron "Sí" desde la plataforma (y lo hicieron antes de
// esas 24 horas). Un correo por persona y una sola vez: solo se marca como enviado si el correo salió.
async function enviarRecordatoriosDeEventos(ahoraHN = ahoraHonduras()) {
  const pendientes = await anuncioModel.listarRecordatoriosPendientes(ahoraHN);
  let enviados = 0;

  for (const p of pendientes) {
    try {
      const { asunto, html } = correoRecordatorio(p.anuncio);
      await enviarCorreo([p.email], asunto, html);
      await anuncioModel.marcarRecordatorioEnviado(p.asistencia_id);
      enviados++;
    } catch (err) { // si uno falla, se reintenta en el próximo ciclo y no se bloquea a los demás
      console.error(`No se pudo enviar el recordatorio del anuncio ${p.anuncio.id} a ${p.email}:`, err.message || err);
    }
    await pausa(PAUSA_ENTRE_CORREOS_MS);
  }
  return enviados;
}

function iniciarSchedulerAnuncios() { //Función que arma el reloj
  cron.schedule('*/5 * * * *', async () => { //5min, hrs, dmd, es decir, corre cada 5min
    try {
      await revisarAnunciosProgramados();
    } catch (err) { //imprime el log y permite que scheduler siga vivo para el proximo ciclo de 5min
      console.error('Error en el scheduler de anuncios:', err);
    }
    try { // los recordatorios de eventos van aparte: si fallan, no afectan a los anuncios programados (ni al revés)
      await enviarRecordatoriosDeEventos();
    } catch (err) {
      console.error('Error en los recordatorios de eventos:', err);
    }
  });

  console.log('Scheduler de anuncios iniciado (revisa cada 5 minutos).'); //Solo se muestra al iniciar el servidor
}

module.exports = {
  iniciarSchedulerAnuncios,
  revisarAnunciosProgramados,
  enviarRecordatoriosDeEventos
};
