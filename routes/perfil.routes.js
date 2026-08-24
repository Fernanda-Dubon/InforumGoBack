const express = require('express');
const bcrypt = require('bcrypt');
const path = require('path');
const fs = require('fs');
const verificarToken = require('../middleware/verificarToken');
const uploadAvatar = require('../middleware/uploadAvatar');
const usuarioModel = require('../models/usuario.model');

const router = express.Router();

// GET /api/perfil -> mis datos + mi rol + mi empleado vinculado (si tengo)
router.get('/', verificarToken, async (req, res) => {
  try {
    const perfil = await usuarioModel.obtenerMiPerfil(req.usuario.id);
    if (!perfil) return res.status(404).json({ mensaje: 'Usuario no encontrado' });
    res.json(perfil);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener tu perfil' });
  }
});

// PUT /api/perfil -> editar mi nombre
router.put('/', verificarToken, async (req, res) => {
  try {
    const { nombre } = req.body;

    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ mensaje: 'El nombre es obligatorio' });
    }

    await usuarioModel.actualizarNombre(req.usuario.id, nombre.trim());
    res.json({ mensaje: 'Nombre actualizado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el nombre' });
  }
});

// PUT /api/perfil/password -> cambiar mi propia contraseña (pide la actual, por seguridad)
router.put('/password', verificarToken, async (req, res) => {
  try {
    const { passwordActual, passwordNuevo } = req.body;

    if (!passwordActual || !passwordNuevo) {
      return res.status(400).json({ mensaje: 'Debes indicar tu contraseña actual y la nueva' });
    }

    if (passwordNuevo.length < 8) {
      return res.status(400).json({ mensaje: 'La nueva contraseña debe tener al menos 8 caracteres' });
    }

    const usuario = await usuarioModel.buscarPorEmail(req.usuario.email);
    if (!usuario) return res.status(404).json({ mensaje: 'Usuario no encontrado' });

    const passwordValido = await bcrypt.compare(passwordActual, usuario.password_hash);
    if (!passwordValido) {
      return res.status(401).json({ mensaje: 'La contraseña actual no es correcta' });
    }

    const nuevoHash = await bcrypt.hash(passwordNuevo, 10);
    await usuarioModel.actualizarPassword(req.usuario.id, nuevoHash);

    res.json({ mensaje: 'Contraseña actualizada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar la contraseña' });
  }
});

// POST /api/perfil/foto -> subir/reemplazar mi foto de perfil (campo: "foto")
router.post('/foto', verificarToken, (req, res) => {
  uploadAvatar.single('foto')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ mensaje: err.message || 'Error al subir la imagen' });
    }
    if (!req.file) {
      return res.status(400).json({ mensaje: 'Debes seleccionar una imagen' });
    }

    try {
      const perfilActual = await usuarioModel.obtenerMiPerfil(req.usuario.id);
      const fotoAnterior = perfilActual?.foto_perfil;

      await usuarioModel.actualizarFotoPerfil(req.usuario.id, req.file.filename);

      // Borra la foto anterior del disco, si tenía una
      if (fotoAnterior) {
        const rutaAnterior = path.join(__dirname, '..', 'uploads', 'avatares', fotoAnterior);
        fs.unlink(rutaAnterior, () => {});
      }

      res.json({ mensaje: 'Foto de perfil actualizada correctamente', fotoPerfil: req.file.filename });
    } catch (err2) {
      fs.unlink(req.file.path, () => {});
      console.error(err2);
      res.status(500).json({ mensaje: 'Error al guardar la foto de perfil' });
    }
  });
});

module.exports = router;