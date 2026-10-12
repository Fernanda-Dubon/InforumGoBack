const multer = require('multer'); //Librería de Node que recibe archivos
const { v2: cloudinary } = require('cloudinary'); //Librería de Cloudinary
const { CloudinaryStorage } = require('multer-storage-cloudinary'); //Este crea la comunicación entre multer y Cloudinary para que se guarde las fotos en Cloudinary y no el servidor

//Configuración de credenciales de Cloudinary usadas en .env y render (Variables de entorno)
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

//Listado de archivos permitidos
const TIPOS_PERMITIDOS = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

// Dónde se guardan las fotos y el formato
const storage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder: 'inforumgo/avatares',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'], //Formatos permitidos para Cloudinary
    transformation: [{ width: 400, height: 400, crop: 'fill', gravity: 'face' }] // Recorte: 400 x 400, cubra todo el espacio, centrar recorte en rostro.
  }
});

const uploadAvatar = multer({
  storage, //Para que se use la configuración de arriba
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB sino Cloudinary la rechaza
  fileFilter: (req, file, cb) => { //Función para aceptar
    if (!TIPOS_PERMITIDOS.includes(file.mimetype)) {
      return cb(new Error('Solo se permiten imágenes JPG, PNG o WEBP')); //Callback para rechazar el archivo sino es el archivo permitido
    }
    cb(null, true); //callback para saber si hubo un error
  }
});

module.exports = uploadAvatar;