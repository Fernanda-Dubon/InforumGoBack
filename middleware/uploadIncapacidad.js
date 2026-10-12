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
const TIPOS_PERMITIDOS = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];

//Donde se guarda el archivo y como
const storage = new CloudinaryStorage({
  cloudinary,
  params: (req, file) => ({
    folder: 'inforumgo/incapacidades',
    resource_type: 'image', //Aunque sea un PDF usará las herramientas de cloudinary de img para verlos
    type: 'authenticated', //Revisa si tiene los permisos para ver el archivo
    format: file.mimetype === 'application/pdf' ? 'pdf' : undefined //Si es pdf se guarda como pdf, sino Cloudinary detecta el tipo para guardarlo
  })
});

const uploadIncapacidad = multer({
  storage, //Para que se use la configuración de arriba
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB sino Cloudinary lo rechaza
  fileFilter: (req, file, cb) => { //Función para aceptar
    if (!TIPOS_PERMITIDOS.includes(file.mimetype)) {
      return cb(new Error('Solo se permiten archivos PDF, JPG o PNG')); //Callback para rechazar el archivo sino es el archivo permitido
    }
    cb(null, true); //callback para saber si hubo un error
  }
});

module.exports = uploadIncapacidad;