// Utilidades compartidas para los archivos adjuntos (anuncios y plantillas de correo) guardados en Cloudinary.
const { v2: cloudinary } = require('cloudinary');
const { tipoRecurso } = require('../middleware/uploadAnuncio'); // también configura las credenciales de Cloudinary

// Borra un archivo de Cloudinary (ignora errores: no debe impedir la operación principal)
async function borrarDeCloudinary(ruta, mime) {
  if (!ruta) return;
  await cloudinary.uploader.destroy(ruta, { resource_type: tipoRecurso(mime), type: 'authenticated' }).catch(() => {});
}

// Descarta los archivos que multer ya subió (ej. cuando falla una validación posterior)
async function borrarSubidos(archivos) {
  for (const f of archivos || []) await borrarDeCloudinary(f.filename, f.mimetype);
}

// URL firmada para ver/descargar un archivo privado
function urlFirmada(ruta, mime) {
  return cloudinary.url(ruta, {
    resource_type: tipoRecurso(mime),
    type: 'authenticated',
    sign_url: true,
    secure: true
  });
}

// Multer entrega los nombres en latin1; se restauran los acentos y la ñ.
function nombreOriginal(nombre) {
  const decodificado = Buffer.from(nombre, 'latin1').toString('utf8');
  return decodificado.includes('\ufffd') ? nombre : decodificado;
}

// Convierte los archivos de multer en { nombre, ruta, mime } listos para guardar en la BD
function aArchivosParaGuardar(files) {
  return (files || []).map(f => ({
    nombre: nombreOriginal(f.originalname).slice(0, 255),
    ruta: f.filename,
    mime: f.mimetype
  }));
}

module.exports = { borrarDeCloudinary, borrarSubidos, urlFirmada, nombreOriginal, aArchivosParaGuardar };
