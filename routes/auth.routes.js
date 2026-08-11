const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { buscarPorEmail } = require('../models/usuario.model');

const router = express.Router();

router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ mensaje: 'Email y contraseña son obligatorios' });
  }

  const usuario = await buscarPorEmail(email);
  if (!usuario) {
    return res.status(401).json({ mensaje: 'Credenciales inválidas' });
  }

  //Bloquea login si el usuario está inactivo
  if (!usuario.activo) {
    return res.status(403).json({ mensaje: 'Este usuario está inactivo. Contacta al administrador.' });
  }

  const passwordValido = await bcrypt.compare(password, usuario.password_hash);
  if (!passwordValido) {
    return res.status(401).json({ mensaje: 'Credenciales inválidas' });
  }

  const token = jwt.sign(
    { id: usuario.id, email: usuario.email, rol: usuario.rol },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN }
  );

  res.json({
    token,
    usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email, rol: usuario.rol }
  });
});

module.exports = router;