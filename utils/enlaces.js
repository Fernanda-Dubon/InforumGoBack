// Enlaces hacia el frontend para usar dentro de los correos.
// FRONTEND_URL, por ejemplo: https://inforumgo.web.app en producción, http://localhost:4200 en desarrollo.
const FRONTEND_URL = (process.env.FRONTEND_URL || 'http://localhost:4200').replace(/\/+$/, '');

// URL completa de una ruta de la aplicación. Ej.: enlaceFront('/rrhh/permisos/5')
function enlaceFront(ruta) {
  return `${FRONTEND_URL}${ruta.startsWith('/') ? ruta : '/' + ruta}`;
}

// Botón "Ver solicitud" para el cuerpo HTML de un correo (con el enlace en texto por si el botón no se ve).
// Quien lo abre debe iniciar sesión; al hacerlo, la aplicación lo lleva a esta misma pantalla.
function botonEnlaceHtml(url, texto = 'Ver solicitud', queVer = 'verla') {
  return `<p style="margin: 20px 0 12px;">
    <a href="${url}" style="background:#F59F11; color:#061C2D; padding:11px 20px; border-radius:6px; text-decoration:none; font-weight:bold; display:inline-block;">${texto}</a>
  </p>
  <p style="color:#888; font-size:12px; margin:0;">
    Deberás iniciar sesión en InforumGo para ${queVer}. Si el botón no funciona, copia este enlace en tu navegador:<br>
    <a href="${url}" style="color:#2563EB;">${url}</a>
  </p>`;
}

module.exports = { FRONTEND_URL, enlaceFront, botonEnlaceHtml };
