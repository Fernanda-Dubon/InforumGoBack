// Diagnóstico rápido del envío de correo con Gmail, sin pasar por toda la app.
//
// Uso:
//   node scripts/probar-correo.js tu-correo-de-prueba@gmail.com
//
// Qué hace:
//   1. Verifica que las variables de entorno estén cargadas.
//   2. Verifica la conexión/autenticación SMTP contra Gmail (transporter.verify()).
//   3. Si lo anterior funciona, envía un correo de prueba.
//
// Si falla en el paso 2, el problema es de credenciales/cuenta de Gmail, no del
// código de la app. Los errores más comunes:
//   - code: 'EAUTH' -> usuario/contraseña de aplicación incorrectos, o la
//     verificación en 2 pasos está desactivada en la cuenta de Gmail
//     (sin 2FA, las contraseñas de aplicación no funcionan).
//   - "Please log in via your web browser" -> Gmail bloqueó el inicio de
//     sesión por actividad sospechosa. Entra a myaccount.google.com/security
//     con esa cuenta y aprueba/desbloquea el acceso.
//   - code: 'ETIMEDOUT' / 'ESOCKET' -> el servidor donde corre el backend
//     tiene bloqueado el puerto saliente 465/587 (típico en hostings
//     compartidos/gratuitos). Hay que pedir que lo habiliten o usar un
//     proveedor de correo transaccional (Resend, SendGrid, etc.) en su lugar.

require('dotenv').config();
const { crearTransportador } = require('../utils/mailer');

async function main() {
  const transporter = await crearTransportador();
  console.log('--- Variables de entorno ---');
  console.log('EMAIL_USER:', process.env.EMAIL_USER || '(vacío)');
  console.log('EMAIL_APP_PASSWORD:', process.env.EMAIL_APP_PASSWORD ? `${process.env.EMAIL_APP_PASSWORD.length} caracteres` : '(vacío)');
  console.log('EMAIL_FROM_NAME:', process.env.EMAIL_FROM_NAME || '(vacío)');

  if (!process.env.EMAIL_USER || !process.env.EMAIL_APP_PASSWORD) {
    console.error('\n❌ Faltan EMAIL_USER o EMAIL_APP_PASSWORD en el .env');
    process.exit(1);
  }

  console.log('\n--- Verificando conexión SMTP con Gmail ---');
  try {
    await transporter.verify();
    console.log('✅ Conexión y autenticación con Gmail OK.');
  } catch (err) {
    console.error('❌ Falló la verificación SMTP:');
    console.error({ mensaje: err.message, codigo: err.code, respuestaServidor: err.response });
    process.exit(1);
  }

  const destino = process.argv[2];
  if (!destino) {
    console.log('\n(No se indicó un correo de destino, solo se probó la conexión. Ej: node scripts/probar-correo.js tu@correo.com)');
    process.exit(0);
  }

  console.log(`\n--- Enviando correo de prueba a ${destino} ---`);
  try {
    const info = await transporter.sendMail({
      from: `"${process.env.EMAIL_FROM_NAME}" <${process.env.EMAIL_USER}>`,
      to: destino,
      subject: 'Prueba de correo — InforumGo',
      html: '<p>Si ves este correo, el envío desde el backend está funcionando correctamente.</p>'
    });
    console.log('✅ Correo enviado. messageId:', info.messageId);
  } catch (err) {
    console.error('❌ Falló el envío:');
    console.error({ mensaje: err.message, codigo: err.code, respuestaServidor: err.response });
    process.exit(1);
  }
}

main();
