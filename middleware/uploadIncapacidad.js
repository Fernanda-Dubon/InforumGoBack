const multer = require('multer');
const path = require('path');
const fs = require('fs');

const CARPETA_DESTINO = path.join(__dirname, '..', 'uploads', 'incapacidades');

// Crea la carpeta si no existe (al arrancar el servidor)
fs.mkdirSync(CARPETA_DESTINO, { recursive: true });

const TIPOS_PERMITIDOS = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, CARPETA_DESTINO),
  filename: (req, file, cb) => {
    const sufijo = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const extension = path.extname(file.originalname);
    cb(null, `incapacidad-${sufijo}${extension}`);
  }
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