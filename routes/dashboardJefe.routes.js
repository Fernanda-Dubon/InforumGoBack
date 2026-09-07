const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const dashboardExtraModel = require('../models/dashboardJefe.model');
const departamentoModel = require('../models/departamento.model');

const router = express.Router();

async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

// GET /api/dashboard-rrhh-extra
// dashboard.ver_rrhh -> ve TODA la empresa.
// dashboard.ver_rrhh_jefe (sin el anterior) -> ve solo su(s) propio(s) departamento(s).
router.get('/', verificarToken, async (req, res) => {
  try {
    const misPermisos = req.usuario.permisos || [];
    const veCompleto = misPermisos.includes('dashboard.ver_rrhh');
    const veComoJefe = misPermisos.includes('dashboard.ver_rrhh_jefe');

    if (!veCompleto && !veComoJefe) {
      return res.status(403).json({ mensaje: 'No tienes permiso para ver esta información' });
    }

    let departamentoIds = null; // null = sin filtro, ve todo

    if (!veCompleto) {
      departamentoIds = await departamentosLideradosPor(req.usuario.id);

      if (departamentoIds.length === 0) {
        return res.json({
          ausentesHoy: [],
          totalPendientes: 0,
          incapacidadesPorTipo: [],
          proximosRegresos: [],
          permisosPorMes: []
        });
      }
    }

    res.json(await dashboardExtraModel.obtenerResumenExtra(departamentoIds));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el resumen extra de RRHH' });
  }
});

module.exports = router;