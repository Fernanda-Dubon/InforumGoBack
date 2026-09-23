// Envío de correos por la API HTTPS de Resend (puerto 443).
// No se usa SMTP porque Render bloquea la salida a los puertos 25/465/587
// en el plan gratuito.
//
// Variables de entorno necesarias:
//   RESEND_API_KEY -> API key de Resend
//   EMAIL_FROM     -> remitente, ej: InforumGo <notificaciones@inforumgo.com>
//                     (debe ser una dirección del dominio verificado en Resend)

const RESEND_URL = 'https://api.resend.com/emails';
const TIMEOUT_MS = 15000;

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

// Nunca lanza el error (un fallo de correo no debe tumbar la petición
// principal), pero SÍ devuelve si de verdad se envió o no — quien la llama
// y necesite saberlo (ej. el registro de "Envíos de Correo", que le muestra
// al usuario si cada destinatario lo recibió) debe revisar el valor de
// retorno en vez de un try/catch, porque esta función nunca lanza.
async function enviarCorreo(destinatarios, asunto, html) {
  if (!destinatarios || destinatarios.length === 0) return false;

  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    console.error('Error al enviar correo: faltan RESEND_API_KEY o EMAIL_FROM en las variables de entorno');
    return false;
  }

  const cuerpo = { from: process.env.EMAIL_FROM, to: destinatarios, subject: asunto, html };

  try {
    let respuesta = await llamarResend(cuerpo);

    // Resend limita a 2 peticiones por segundo; si se pasa, reintenta una vez.
    if (respuesta.status === 429) {
      await esperar(1000);
      respuesta = await llamarResend(cuerpo);
    }

    if (!respuesta.ok) {
      const detalle = await respuesta.text();
      console.error('Error al enviar correo:', { estado: respuesta.status, respuestaServidor: detalle });
      return false;
    }

    return true;
  } catch (err) {
    console.error('Error al enviar correo:', { mensaje: err.message, codigo: err.name });
    return false;
  }
}

module.exports = { enviarCorreo };
