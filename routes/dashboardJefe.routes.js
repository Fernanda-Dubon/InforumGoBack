const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const dashboardExtraModel = require('../models/dashboardJefe.model');
const departamentoModel = require('../models/departamento.model');

const router = express.Router();

async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

const RESUMEN_VACIO = {
  ausentesHoy: [],
  totalPendientes: 0,
  pendientesPorTipo: { permisos: 0, incapacidades: 0, vacaciones: 0 },
  incapacidadesPorTipo: [],
  proximosRegresos: [],
  permisosPorMes: []
};

// GET /api/dashboard-jefe
// Este bloque de "Ausencias y Solicitudes" es exclusivo de
// dashboard.ver_rrhh_jefe — dashboard.ver_rrhh no debe mostrarlo (ese
// permiso controla, aparte, el bloque de plantilla/composición del personal).
router.get('/', verificarToken, async (req, res) => {
  try {
    const misPermisos = req.usuario.permisos || [];
    const veJefe = misPermisos.includes('dashboard.ver_rrhh_jefe');

    if (!veJefe) {
      return res.status(403).json({ mensaje: 'No tienes permiso para ver esta información' });
    }

    const departamentoIds = await departamentosLideradosPor(req.usuario.id);
    const datos = departamentoIds.length > 0
      ? await dashboardExtraModel.obtenerResumenExtra(departamentoIds)
      : RESUMEN_VACIO;

    res.json(datos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el resumen extra de RRHH' });
  }
});

module.exports = router;