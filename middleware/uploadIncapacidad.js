const multer = require('multer');
const { v2: cloudinary } = require('cloudinary');
const { CloudinaryStorage } = require('multer-storage-cloudinary');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

const TIPOS_PERMITIDOS = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];

// type: 'authenticated' -> NO es un archivo público. Nadie puede verlo con
// el link directo; solo se puede acceder generando una URL firmada y
// temporal desde el backend (ver GET /:id/archivo en las rutas), después de
// confirmar que el usuario tiene sesión y permiso para verlo.
//
// resource_type: 'image' -> así es como Cloudinary trata también los PDF
// (permite manejarlos igual que una imagen para efectos de entrega).
const storage = new CloudinaryStorage({
  cloudinary,
  params: (req, file) => ({
    folder: 'inforumgo/incapacidades',
    resource_type: 'image',
    type: 'authenticated',
    format: file.mimetype === 'application/pdf' ? 'pdf' : undefined
  })
});

const uploadIncapacidad = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    if (!TIPOS_PERMITIDOS.includes(file.mimetype)) {
      return cb(new Error('Solo se permiten archivos PDF, JPG o PNG'));
    }
    cb(null, true);
  }
});

module.exports = uploadIncapacidad;