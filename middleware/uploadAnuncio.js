const crypto = require('crypto');
const multer = require('multer'); //Librería de Node que recibe archivos
const { v2: cloudinary } = require('cloudinary'); //Librería de Cloudinary
const { CloudinaryStorage } = require('multer-storage-cloudinary'); //Conecta multer con Cloudinary para no guardar los archivos en el servidor

//Misma configuración de credenciales que usa incapacidades (.env y variables de entorno de Render)
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

const MAX_ARCHIVOS = 5; //Máximo de archivos por anuncio o plantilla
const MAX_TAMANO = 10 * 1024 * 1024; // 10 MB por archivo

//Tipos permitidos y la extensión con la que se guarda cada uno
const EXTENSIONES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx'
};

//PDF e imágenes usan las herramientas de imagen de Cloudinary; Word y Excel se guardan como "raw"
function tipoRecurso(mime) {
  return mime === 'application/pdf' || String(mime).startsWith('image/') ? 'image' : 'raw';
}

//Crea el "subidor" de archivos para una carpeta de Cloudinary (anuncios, plantillas...)
function crearUpload(carpeta) {
  const storage = new CloudinaryStorage({
    cloudinary,
    params: (req, file) => {
      const extension = EXTENSIONES[file.mimetype];
      const recurso = tipoRecurso(file.mimetype);
      const nombreUnico = crypto.randomBytes(12).toString('hex');
      return {
        folder: carpeta,
        resource_type: recurso,
        type: 'authenticated', //Solo se puede ver con una URL firmada generada por el backend
        //En "raw" la extensión debe ir dentro del public_id; en imágenes Cloudinary la agrega solo
        public_id: recurso === 'raw' ? `${nombreUnico}.${extension}` : nombreUnico,
        format: file.mimetype === 'application/pdf' ? 'pdf' : undefined
      };
    }
  });

  //Si multer debe descartar archivos ya subidos (ej. falló otro archivo), los borra con el tipo correcto
  storage._removeFile = (req, file, cb) => {
    cloudinary.uploader
      .destroy(file.filename, { resource_type: tipoRecurso(file.mimetype), type: 'authenticated' })
      .then(() => cb(null))
      .catch(cb);
  };

  return multer({
    storage,
    limits: { fileSize: MAX_TAMANO, files: MAX_ARCHIVOS },
    fileFilter: (req, file, cb) => {
      if (!EXTENSIONES[file.mimetype]) {
        return cb(new Error('Solo se permiten archivos PDF, JPG, PNG, Word o Excel'));
      }
      cb(null, true);
    }
  });
}

const uploadAnuncio = crearUpload('inforumgo/anuncios');
const uploadPlantilla = crearUpload('inforumgo/plantillas');

//Traduce los errores de multer a mensajes claros
function mensajeErrorSubida(err) {
  if (err && err.code === 'LIMIT_FILE_SIZE') return 'Cada archivo puede pesar como máximo 10 MB';
  if (err && (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE')) {
    return `Solo puedes adjuntar hasta ${MAX_ARCHIVOS} archivos`;
  }
  return (err && err.message) || 'Error al subir los archivos';
}

module.exports = { uploadAnuncio, uploadPlantilla, MAX_ARCHIVOS, MAX_TAMANO, tipoRecurso, mensajeErrorSubida };
