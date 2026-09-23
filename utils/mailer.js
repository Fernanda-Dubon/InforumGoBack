const nodemailer = require('nodemailer');
const dns = require('dns');

const HOST_GMAIL = 'smtp.gmail.com';

// nodemailer resuelve tanto direcciones IPv4 como IPv6 de smtp.gmail.com y
// luego ELIGE UNA AL AZAR para conectarse (así lo hace su resolutor interno,
// sin importar ninguna opción "family" — esa opción no la usa). Por eso el
// envío era intermitente en Render: si la IP elegida al azar era IPv6,
// fallaba con ENETUNREACH porque Render no tiene salida IPv6 funcional.
// Para evitarlo del todo, resolvemos nosotros mismos la IP (con
// dns.lookup, que sí respeta "family") y se la damos a nodemailer como
// host literal — así nodemailer nunca hace su propia resolución dual-stack.
function resolverIPv4Gmail() {
  return new Promise((resolve, reject) => {
    dns.lookup(HOST_GMAIL, { family: 4 }, (err, address) => {
      if (err) return reject(err);
      resolve(address);
    });
  });
}

async function crearTransportador() {
  const host = await resolverIPv4Gmail();
  return nodemailer.createTransport({
    host,
    port: 587,
    secure: false, // STARTTLS — el puerto 465 (SSL directo) lo bloquean algunos hostings gratuitos
    requireTLS: true,
    // El certificado de Gmail se valida contra "smtp.gmail.com", no contra
    // la IP — hay que indicarlo explícitamente para el SNI/TLS.
    tls: { servername: HOST_GMAIL },
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_APP_PASSWORD
    }
  });
}

// Nunca lanza el error (un fallo de correo no debe tumbar la petición
// principal), pero SÍ devuelve si de verdad se envió o no — quien la llama
// y necesite saberlo (ej. el registro de "Envíos de Correo", que le muestra
// al usuario si cada destinatario lo recibió) debe revisar el valor de
// retorno en vez de un try/catch, porque esta función nunca lanza.
async function enviarCorreo(destinatarios, asunto, html) {
  if (!destinatarios || destinatarios.length === 0) return false;

  try {
    const transporter = await crearTransportador();
    await transporter.sendMail({
      from: `"${process.env.EMAIL_FROM_NAME}" <${process.env.EMAIL_USER}>`,
      to: destinatarios.join(', '),
      subject: asunto,
      html
    });
    return true;
  } catch (err) {
    console.error('Error al enviar correo:', {
      mensaje: err.message,
      codigo: err.code,           // ej. EAUTH, ESOCKET, ETIMEDOUT
      respuestaServidor: err.response // texto que devuelve Gmail (muy útil)
    });
    return false;
  }
}

module.exports = { enviarCorreo, crearTransportador };