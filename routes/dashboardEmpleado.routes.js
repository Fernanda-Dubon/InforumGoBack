const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const dashboardEmpleadoModel = require('../models/dashboardEmpleado.model');
const { obtenerEmpleadoDeUsuario } = require('../models/usuario.model');

const router = express.Router();

// GET /api/dashboard-empleado
// No requiere ningún permiso especial: cualquier usuario con sesión y un
// empleado vinculado puede ver su propio resumen.
router.get('/', verificarToken, async (req, res) => {
  try {
    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado) {
      return res.json({
        saldoVacaciones: null,
        totalPendientes: 0,
        ultimosAnuncios: [],
        cumpleanosSemana: [],
        proximoFeriado: null
      });
    }

    res.json(await dashboardEmpleadoModel.obtenerResumen(empleado.id, empleado.departamento_id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener tu resumen personal' });
  }
});

module.exports = router;