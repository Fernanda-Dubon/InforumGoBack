const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const destinatarioModel = require('../models/destinatarioSolicitud.model');

// Configuración > Destinatarios de solicitudes: personas que reciben siempre los correos de solicitudes (permisos,
// incapacidades y vacaciones), además del jefe del departamento. Todo exige el permiso destinatarios_solicitudes.editar.
const router = express.Router();
const PERMISO = 'destinatarios_solicitudes.editar';

// GET /api/destinatarios-solicitudes -> lista actual (con aviso si queda vacía o con personas sin poder recibir)
router.get('/', verificarToken, requierePermiso(PERMISO), async (req, res) => {
  try {
    res.json(await destinatarioModel.listar());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los destinatarios' });
  }
});

// GET /api/destinatarios-solicitudes/candidatos -> usuarios activos con correo que todavía no están en la lista
router.get('/candidatos', verificarToken, requierePermiso(PERMISO), async (req, res) => {
  try {
    res.json(await destinatarioModel.candidatos());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los usuarios' });
  }
});

// POST /api/destinatarios-solicitudes  { usuarioId }
router.post('/', verificarToken, requierePermiso(PERMISO), async (req, res) => {
  try {
    const usuarioId = Number(req.body.usuarioId);
    if (!Number.isInteger(usuarioId) || usuarioId <= 0) {
      return res.status(400).json({ mensaje: 'Selecciona a la persona que se va a agregar' });
    }
    const usuario = await destinatarioModel.buscarUsuario(usuarioId);
    if (!usuario) return res.status(404).json({ mensaje: 'El usuario seleccionado no existe' });
    if (!usuario.activo) return res.status(400).json({ mensaje: 'No se puede agregar a un usuario inactivo' });
    if (!usuario.email) return res.status(400).json({ mensaje: 'Ese usuario no tiene correo electrónico' });

    try {
      await destinatarioModel.agregar(usuarioId, req.usuario.id);
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ mensaje: 'Esa persona ya está en la lista' });
      throw err;
    }
    res.status(201).json({ mensaje: `${usuario.nombre} ahora recibe los correos de solicitudes` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al agregar al destinatario' });
  }
});

// DELETE /api/destinatarios-solicitudes/:usuarioId
router.delete('/:usuarioId', verificarToken, requierePermiso(PERMISO), async (req, res) => {
  try {
    const usuarioId = Number(req.params.usuarioId);
    if (!Number.isInteger(usuarioId) || usuarioId <= 0) {
      return res.status(400).json({ mensaje: 'La persona indicada no es válida' });
    }
    const quitado = await destinatarioModel.quitar(usuarioId);
    if (!quitado) return res.status(404).json({ mensaje: 'Esa persona no estaba en la lista' });

    const quedan = await destinatarioModel.correos();
    res.json({
      mensaje: 'Esa persona ya no recibe los correos de solicitudes',
      advertencia: quedan.length === 0 ? 'Ya no queda nadie en la lista: los correos de solicitudes solo llegarán al jefe del departamento.' : null
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al quitar al destinatario' });
  }
});

module.exports = router;
