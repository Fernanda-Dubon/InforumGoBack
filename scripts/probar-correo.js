// Diagnóstico rápido del envío de correo con Resend, sin pasar por toda la app.
//
// Uso:
//   node scripts/probar-correo.js tu-correo-de-prueba@gmail.com
//
// Si falla, revisa el mensaje que se imprime arriba del resultado:
//   - 401/403 -> la RESEND_API_KEY es incorrecta o no tiene permiso de envío.
//   - 403 "domain is not verified" -> EMAIL_FROM usa un dominio que no está
//     verificado en Resend.
//   - 422 -> alguna dirección o campo tiene un formato inválido.

require('dotenv').config();
const { enviarCorreo } = require('../utils/mailer');

async function main() {
  console.log('--- Variables de entorno ---');
  console.log('RESEND_API_KEY:', process.env.RESEND_API_KEY ? `${process.env.RESEND_API_KEY.length} caracteres` : '(vacío)');
  console.log('EMAIL_FROM:', process.env.EMAIL_FROM || '(vacío)');

  const destino = process.argv[2];
  if (!destino) {
    console.log('\nIndica un correo de destino. Ej: node scripts/probar-correo.js tu@correo.com');
    process.exit(1);
  }

  console.log(`\n--- Enviando correo de prueba a ${destino} ---`);
  const enviado = await enviarCorreo(
    [destino],
    'Prueba de correo — InforumGo',
    '<p>Si ves este correo, el envío desde el backend está funcionando correctamente.</p>'
  );

  console.log(enviado ? '✅ Correo enviado.' : '❌ Falló el envío (ver el error impreso arriba).');
  process.exitCode = enviado ? 0 : 1;
}

main();
