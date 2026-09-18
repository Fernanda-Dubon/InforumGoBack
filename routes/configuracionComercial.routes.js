const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const configuracionModel = require('../models/configuracionComercial.model');

const router = express.Router();

// GET /api/configuracion-comercial
router.get('/', verificarToken, requierePermiso('configuracion_comercial.editar'), async (req, res) => {
  try {
    res.json(await configuracionModel.obtener());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener la configuración' });
  }
});

// PUT /api/configuracion-comercial
router.put('/', verificarToken, requierePermiso('configuracion_comercial.editar'), async (req, res) => {
  try {
    const { diasAlertaSinSeguimiento } = req.body;

    if (!diasAlertaSinSeguimiento || diasAlertaSinSeguimiento < 1) {
      return res.status(400).json({ mensaje: 'El número de días debe ser mayor a 0' });
    }

    await configuracionModel.actualizar(diasAlertaSinSeguimiento);
    res.json({ mensaje: 'Configuración actualizada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar la configuración' });
  }
});

module.exports = router;