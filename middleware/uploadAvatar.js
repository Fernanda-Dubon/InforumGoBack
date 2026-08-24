const multer = require('multer');
const path = require('path');
const fs = require('fs');

const CARPETA_DESTINO = path.join(__dirname, '..', 'uploads', 'avatares');
fs.mkdirSync(CARPETA_DESTINO, { recursive: true });

const TIPOS_PERMITIDOS = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, CARPETA_DESTINO),
  filename: (req, file, cb) => {
    const sufijo = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const extension = path.extname(file.originalname);
    cb(null, `avatar-${sufijo}${extension}`);
  }
});

const uploadAvatar = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB
  fileFilter: (req, file, cb) => {
    if (!TIPOS_PERMITIDOS.includes(file.mimetype)) {
      return cb(new Error('Solo se permiten imágenes JPG, PNG o WEBP'));
    }
    cb(null, true);
  }
});

module.exports = uploadAvatar;