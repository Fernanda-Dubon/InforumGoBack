const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const feriadoModel = require('../models/feriado.model');

const router = express.Router();

const ROLES_ADMINISTRAN = ['Admin', 'RRHH'];

function esAdminORRHH(req) {
  return ROLES_ADMINISTRAN.includes(req.usuario.rolNombre);
}

// GET /api/feriados -> cualquier usuario autenticado (se usa para calcular días laborables)
router.get('/', verificarToken, async (req, res) => {
  try {
    res.json(await feriadoModel.listarTodos());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los feriados' });
  }
});

// POST /api/feriados -> solo Admin/RRHH
router.post('/', verificarToken, async (req, res) => {
  if (!esAdminORRHH(req)) {
    return res.status(403).json({ mensaje: 'Solo Admin o RRHH pueden administrar los feriados' });
  }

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

// DELETE /api/feriados/:id -> solo Admin/RRHH
router.delete('/:id', verificarToken, async (req, res) => {
  if (!esAdminORRHH(req)) {
    return res.status(403).json({ mensaje: 'Solo Admin o RRHH pueden administrar los feriados' });
  }

  try {
    await feriadoModel.eliminar(req.params.id);
    res.json({ mensaje: 'Feriado eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el feriado' });
  }
});

module.exports = router;