const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const feriadoModel = require('../models/feriado.model');

const router = express.Router();

// GET /api/feriados -> cualquier usuario autenticado (se usa para calcular días laborables)
router.get('/', verificarToken, async (req, res) => {
  try {
    res.json(await feriadoModel.listarTodos());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los feriados' });
  }
});

// POST /api/feriados
router.post('/', verificarToken, requierePermiso('feriados.crear'), async (req, res) => {
  try {
    const { fecha, nombre } = req.body;
    if (!fecha || !nombre || !nombre.trim()) {
      return res.status(400).json({ mensaje: 'La fecha y el nombre son obligatorios' });
    }

    const id = await feriadoModel.crear(fecha, nombre.trim());
    res.status(201).json({ id, mensaje: 'Feriado agregado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: 'Ya existe un feriado registrado en esa fecha' });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al agregar el feriado' });
  }
});

// DELETE /api/feriados/:id
router.delete('/:id', verificarToken, requierePermiso('feriados.eliminar'), async (req, res) => {
  try {
    const eliminado = await feriadoModel.eliminar(req.params.id);
    if (!eliminado) return res.status(404).json({ mensaje: 'Feriado no encontrado' });
    res.json({ mensaje: 'Feriado eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el feriado' });
  }
});

module.exports = router;