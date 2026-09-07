const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const dashboardModel = require('../models/dashboardComercial.model');

const router = express.Router();

router.get('/', verificarToken, requierePermiso('dashboard_comercial.ver'), async (req, res) => {
  try {
    res.json(await dashboardModel.obtenerResumenCompleto());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el dashboard comercial' });
  }
});

module.exports = router;