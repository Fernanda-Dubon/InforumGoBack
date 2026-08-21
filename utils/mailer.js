const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_APP_PASSWORD
  }
});

async function enviarCorreo(destinatarios, asunto, html) {
  if (!destinatarios || destinatarios.length === 0) return;

  try {
    await transporter.sendMail({
      from: `"${process.env.EMAIL_FROM_NAME}" <${process.env.EMAIL_USER}>`,
      to: destinatarios.join(', '),
      subject: asunto,
      html
    });
  } catch (err) {
    // Un fallo al enviar correo NUNCA debe tumbar la petición principal
    // (crear la solicitud sí debe guardarse aunque el correo falle)
    console.error('Error al enviar correo:', {
      mensaje: err.message,
      codigo: err.code,           // ej. EAUTH, ESOCKET, ETIMEDOUT
      respuestaServidor: err.response // texto que devuelve Gmail (muy útil)
    });
  }
}

module.exports = { enviarCorreo, transporter };