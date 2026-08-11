const express = require('express');
const bcrypt = require('bcrypt');
const verificarToken = require('../middleware/verificarToken');
const usuarioModel = require('../models/usuario.model');

const router = express.Router();

// GET /api/usuarios
router.get('/', verificarToken, async (req, res) => {
  try {
    const usuarios = await usuarioModel.listarTodos();
    res.json(usuarios);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener usuarios' });
  }
});

// GET /api/usuarios/:id
router.get('/:id', verificarToken, async (req, res) => {
  try {
    const usuario = await usuarioModel.buscarPorId(req.params.id);
    if (!usuario) return res.status(404).json({ mensaje: 'Usuario no encontrado' });
    res.json(usuario);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el usuario' });
  }
});

// POST /api/usuarios -> crear
router.post('/', verificarToken, async (req, res) => {
  try {
    const { nombre, email, password, rolId } = req.body;

    if (!nombre || !email || !password || !rolId) {
      return res.status(400).json({ mensaje: 'Nombre, email, contraseña y rol son obligatorios' });
    }

    if (password.length < 8) {
      return res.status(400).json({ mensaje: 'La contraseña debe tener al menos 8 caracteres' });
    }

    const existente = await usuarioModel.buscarPorEmail(email);
    if (existente) {
      return res.status(409).json({ mensaje: 'Ya existe un usuario con ese correo' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const id = await usuarioModel.crear(nombre.trim(), email.trim().toLowerCase(), passwordHash, rolId);

    res.status(201).json({ id, mensaje: 'Usuario creado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el usuario' });
  }
});

// PUT /api/usuarios/:id -> editar datos (sin contraseña)
router.put('/:id', verificarToken, async (req, res) => {
  try {
    const { nombre, email, rolId } = req.body;

    if (!nombre || !email || !rolId) {
      return res.status(400).json({ mensaje: 'Nombre, email y rol son obligatorios' });
    }

    await usuarioModel.actualizar(req.params.id, nombre.trim(), email.trim().toLowerCase(), rolId);
    res.json({ mensaje: 'Usuario actualizado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: 'Ese correo ya está en uso por otro usuario' });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el usuario' });
  }
});

// PUT /api/usuarios/:id/password -> cambiar contraseña
router.put('/:id/password', verificarToken, async (req, res) => {
  try {
    const { password } = req.body;

    if (!password || password.length < 8) {
      return res.status(400).json({ mensaje: 'La contraseña debe tener al menos 8 caracteres' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await usuarioModel.actualizarPassword(req.params.id, passwordHash);
    res.json({ mensaje: 'Contraseña actualizada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar la contraseña' });
  }
});

// PUT /api/usuarios/:id/estado -> activar/inactivar
router.put('/:id/estado', verificarToken, async (req, res) => {
  try {
    const { activo } = req.body; // true o false

    if (typeof activo !== 'boolean') {
      return res.status(400).json({ mensaje: 'El campo "activo" debe ser true o false' });
    }

    await usuarioModel.actualizarEstado(req.params.id, activo ? 1 : 0);
    res.json({ mensaje: activo ? 'Usuario activado' : 'Usuario inactivado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el estado' });
  }
});

// DELETE /api/usuarios/:id
router.delete('/:id', verificarToken, async (req, res) => {
  try {
    await usuarioModel.eliminar(req.params.id);
    res.json({ mensaje: 'Usuario eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el usuario' });
  }
});

module.exports = router;