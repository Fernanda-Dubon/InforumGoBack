// Envío de correos por la API HTTPS de Resend (puerto 443).
// No se usa SMTP porque Render bloquea la salida a los puertos 25/465/587

const RESEND_URL = 'https://api.resend.com/emails'; //Petición
const TIMEOUT_MS = 15000; //15 seg para que Resend responda 

function esperar(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function llamarResend(cuerpo) {
  return fetch(RESEND_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
}

// adjuntos (opcional): [{ nombre, url }] — Resend descarga cada archivo desde su URL y lo adjunta al correo.
// copia (opcional): correos que reciben el mensaje en CC.
async function enviarCorreo(destinatarios, asunto, html, adjuntos = [], copia = []) { //array de correos, asunto, html del cuerpo y adjuntos
  // Si no hay destinatarios principales pero sí copias, las copias pasan a ser los destinatarios.
  if ((!destinatarios || destinatarios.length === 0) && copia.length > 0) { destinatarios = copia; copia = []; }
  if (!destinatarios || destinatarios.length === 0) return false; //1er validación

  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) { //2da validación
    console.error('Error al enviar correo: faltan RESEND_API_KEY o EMAIL_FROM en las variables de entorno');
    return false;
  }

  const cuerpo = { from: process.env.EMAIL_FROM, to: destinatarios, subject: asunto, html }; //Objeto que espera recibir resend
  const copiaSinRepetir = copia.filter(c => !destinatarios.includes(c));
  if (copiaSinRepetir.length > 0) cuerpo.cc = copiaSinRepetir;
  if (adjuntos.length > 0) cuerpo.attachments = adjuntos.map(a => ({ filename: a.nombre, path: a.url }));

  try {
    let respuesta = await llamarResend(cuerpo);

    // Resend limita a 2 peticiones por segundo; si se pasa, reintenta una vez.
    if (respuesta.status === 429) {
      await esperar(1000); //1s
      respuesta = await llamarResend(cuerpo);
    }

    //Si la respuesta no fue exitosa, respuesta.text lee el log de resend y lo imprime en consola
    if (!respuesta.ok) {
      const detalle = await respuesta.text();
      console.error('Error al enviar correo:', { estado: respuesta.status, respuestaServidor: detalle });
      return false;
    }

    return true;
  } catch (err) { //Distingue errores no comunes de la app, como tiempo de espera agotado y conexión
    console.error('Error al enviar correo:', { mensaje: err.message, codigo: err.name });
    return false;
  }
}

module.exports = { 
  enviarCorreo 
};
