const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const sectorModel = require('../models/sector.model');

const router = express.Router();

// GET /api/sectores
router.get('/', verificarToken, requierePermiso('sectores.ver'), async (req, res) => {
  try {
    res.json(await sectorModel.listarTodos());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los sectores' });
  }
});

// GET /api/sectores/:id
router.get('/:id', verificarToken, requierePermiso('sectores.ver'), async (req, res) => {
  try {
    const sector = await sectorModel.buscarPorId(req.params.id);
    if (!sector) return res.status(404).json({ mensaje: 'Sector no encontrado' });
    res.json(sector);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el sector' });
  }
});

// POST /api/sectores
router.post('/', verificarToken, requierePermiso('sectores.crear'), async (req, res) => {
  try {
    const { nombre } = req.body;
    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ mensaje: 'El nombre es obligatorio' });
    }

    const existente = await sectorModel.buscarPorNombre(nombre.trim());
    if (existente) {
      return res.status(409).json({ mensaje: 'Ya existe un sector con ese nombre' });
    }

    const id = await sectorModel.crear(nombre.trim());
    res.status(201).json({ id, mensaje: 'Sector creado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el sector' });
  }
});

// PUT /api/sectores/:id
router.put('/:id', verificarToken, requierePermiso('sectores.editar'), async (req, res) => {
  try {
    const { nombre } = req.body;
    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ mensaje: 'El nombre es obligatorio' });
    }

    await sectorModel.actualizar(req.params.id, nombre.trim());
    res.json({ mensaje: 'Sector actualizado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el sector' });
  }
});

// DELETE /api/sectores/:id (bloqueado si algún cliente ya lo usa)
router.delete('/:id', verificarToken, requierePermiso('sectores.eliminar'), async (req, res) => {
  try {
    const enUso = await sectorModel.estaEnUso(req.params.id);
    if (enUso) {
      return res.status(409).json({ mensaje: 'No se puede eliminar: hay clientes asignados a este sector' });
    }

    await sectorModel.eliminar(req.params.id);
    res.json({ mensaje: 'Sector eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el sector' });
  }
});

module.exports = router;