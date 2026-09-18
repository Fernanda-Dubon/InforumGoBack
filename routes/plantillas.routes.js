const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const plantillaModel = require('../models/plantillaCorreo.model');

const router = express.Router();

router.get('/', verificarToken, requierePermiso('plantillas.ver'), async (req, res) => {
  try {
    res.json(await plantillaModel.listarTodas());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener las plantillas' });
  }
});

router.get('/:id', verificarToken, requierePermiso('plantillas.ver'), async (req, res) => {
  try {
    const plantilla = await plantillaModel.buscarPorId(req.params.id);
    if (!plantilla) return res.status(404).json({ mensaje: 'Plantilla no encontrada' });
    res.json(plantilla);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener la plantilla' });
  }
});

router.post('/', verificarToken, requierePermiso('plantillas.crear'), async (req, res) => {
  try {
    const { nombre, asunto, cuerpo } = req.body;
    if (!nombre || !asunto || !cuerpo) {
      return res.status(400).json({ mensaje: 'Nombre, asunto y cuerpo son obligatorios' });
    }

    const existente = await plantillaModel.buscarPorNombre(nombre);
    if (existente) {
      return res.status(409).json({ mensaje: 'Ya existe una plantilla con ese nombre' });
    }

    const id = await plantillaModel.crear({ nombre, asunto, cuerpo, creadoPorUsuarioId: req.usuario.id });
    res.status(201).json({ id, mensaje: 'Plantilla creada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear la plantilla' });
  }
});

router.put('/:id', verificarToken, requierePermiso('plantillas.editar'), async (req, res) => {
  try {
    const { nombre, asunto, cuerpo } = req.body;
    if (!nombre || !asunto || !cuerpo) {
      return res.status(400).json({ mensaje: 'Nombre, asunto y cuerpo son obligatorios' });
    }

    const existente = await plantillaModel.buscarPorNombre(nombre, req.params.id);
    if (existente) {
      return res.status(409).json({ mensaje: 'Ya existe una plantilla con ese nombre' });
    }

    if (!(await plantillaModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Plantilla no encontrada' });
    }

    await plantillaModel.actualizar(req.params.id, { nombre, asunto, cuerpo });
    res.json({ mensaje: 'Plantilla actualizada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar la plantilla' });
  }
});

router.put('/:id/estado', verificarToken, requierePermiso('plantillas.cambiar_estado'), async (req, res) => {
  try {
    const { activa } = req.body;
    if (typeof activa !== 'boolean') {
      return res.status(400).json({ mensaje: 'El campo "activa" debe ser true o false' });
    }

    if (!(await plantillaModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Plantilla no encontrada' });
    }

    await plantillaModel.actualizarEstado(req.params.id, activa ? 1 : 0);
    res.json({ mensaje: activa ? 'Plantilla activada' : 'Plantilla desactivada' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el estado' });
  }
});

router.delete('/:id', verificarToken, requierePermiso('plantillas.eliminar'), async (req, res) => {
  try {
    if (!(await plantillaModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Plantilla no encontrada' });
    }
    await plantillaModel.eliminar(req.params.id);
    res.json({ mensaje: 'Plantilla eliminada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar la plantilla' });
  }
});

module.exports = router;