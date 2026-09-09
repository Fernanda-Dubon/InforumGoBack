const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { buscarPorEmail, obtenerPermisosPorRol } = require('../models/usuario.model');

const router = express.Router();

router.post('/login', async (req, res) => {
  try {
    const { email, password, recuerdame } = req.body;

    if (!email || !password) {
      return res.status(400).json({ mensaje: 'Email y contraseña son obligatorios' });
    }

    const usuario = await buscarPorEmail(email);
    if (!usuario) {
      return res.status(401).json({ mensaje: 'Credenciales inválidas' });
    }

    if (!usuario.activo) {
      return res.status(403).json({ mensaje: 'Este usuario está inactivo. Contacta al administrador.' });
    }

    const passwordValido = await bcrypt.compare(password, usuario.password_hash);
    if (!passwordValido) {
      return res.status(401).json({ mensaje: 'Credenciales inválidas' });
    }

    const permisos = await obtenerPermisosPorRol(usuario.rol_id);

    // Si marcó "Recuérdame", el token dura 30 días en vez de la duración
    // normal (la que ya tenías configurada en JWT_EXPIRES_IN).
    const duracionToken = recuerdame ? '30d' : process.env.JWT_EXPIRES_IN;
    const token = jwt.sign(
      {
        id: usuario.id,
        email: usuario.email,
        rolId: usuario.rol_id,
        rolNombre: usuario.rol_nombre,
        permisos
      },
      process.env.JWT_SECRET,
      { expiresIn: duracionToken }
    );

    res.json({
      token,
      usuario: {
        id: usuario.id,
        nombre: usuario.nombre,
        email: usuario.email,
        rolId: usuario.rol_id,
        fotoPerfil: usuario.foto_perfil,
        rolNombre: usuario.rol_nombre,
        permisos
      }
    });
  } catch (err) {
    console.error('Error en login:', err);
    res.status(500).json({ mensaje: 'Error interno al iniciar sesión' });
  }
});

module.exports = router;