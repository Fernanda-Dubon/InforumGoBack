const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const diaCompensatorioModel = require('../models/diaCompensatorio.model');
const departamentoModel = require('../models/departamento.model');
const empleadoModel = require('../models/empleado.model');
const feriadoModel = require('../models/feriado.model');
const { fechaEsHoyOFutura } = require('../utils/validarFechas');

const router = express.Router();

function veTodaLaEmpresa(req) {
  return (req.usuario.permisos || []).includes('general.ver_toda_empresa');
}

async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

router.get('/', verificarToken, requierePermiso('compensatorios.ver'), async (req, res) => {
  try {
    if (veTodaLaEmpresa(req)) {
      return res.json(await diaCompensatorioModel.listarTodos());
    }
    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    res.json(await diaCompensatorioModel.listarPorDepartamentos(idsLiderados));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los días compensatorios' });
  }
});

router.get('/empleado/:empleadoId', verificarToken, requierePermiso('compensatorios.ver'), async (req, res) => {
  try {
    const empleadoId = Number(req.params.empleadoId);

    if (!veTodaLaEmpresa(req)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      const empleado = await empleadoModel.buscarPorId(empleadoId);
      if (!empleado || !idsLiderados.includes(empleado.departamento_id)) {
        return res.status(403).json({ mensaje: 'No tienes permiso para ver el historial de este empleado' });
      }
    }

    res.json(await diaCompensatorioModel.listarPorEmpleado(empleadoId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el historial' });
  }
});

router.post('/', verificarToken, requierePermiso('compensatorios.crear'), async (req, res) => {
  try {
    const { empleadoId, fechaFeriadoTrabajado, nota } = req.body;

    if (!empleadoId || !fechaFeriadoTrabajado) {
      return res.status(400).json({ mensaje: 'El empleado y la fecha del feriado trabajado son obligatorios' });
    }

    const empleado = await empleadoModel.buscarPorId(empleadoId);
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado' });

    if (!veTodaLaEmpresa(req)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      if (!idsLiderados.includes(empleado.departamento_id)) {
        return res.status(403).json({ mensaje: 'Solo puedes registrar días compensatorios de tu propio departamento' });
      }
    }

    const feriados = await feriadoModel.listarFechasEnRango(fechaFeriadoTrabajado, fechaFeriadoTrabajado);
    if (!feriados.has(fechaFeriadoTrabajado)) {
      return res.status(400).json({ mensaje: 'La fecha indicada no está registrada como feriado nacional' });
    }

    const yaRegistrado = await diaCompensatorioModel.existeRegistro(empleadoId, fechaFeriadoTrabajado);
    if (yaRegistrado) {
      return res.status(409).json({ mensaje: 'Este empleado ya tiene un día compensatorio registrado para ese feriado' });
    }

    const id = await diaCompensatorioModel.crear({
      empleadoId,
      fechaFeriadoTrabajado,
      nota,
      registradoPorUsuarioId: req.usuario.id
    });

    res.status(201).json({ id, mensaje: 'Día compensatorio registrado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al registrar el día compensatorio' });
  }
});

// PUT /api/dias-compensatorios/:id/canjear -> usar el crédito, eligiendo la fecha de descanso
router.put('/:id/canjear', verificarToken, requierePermiso('compensatorios.canjear'), async (req, res) => {
  try {
    const { fechaUso } = req.body;
    if (!fechaUso) 
      return res.status(400).json({ mensaje: 'Debes indicar la fecha en que se usará el día' });

    if (!fechaEsHoyOFutura(fechaUso))
      return res.status(400).json({ mensaje: 'La fecha de canje no puede ser menor a hoy'});

    const registro = await diaCompensatorioModel.buscarPorId(req.params.id);
    if (!registro) 
      return res.status(404).json({ mensaje: 'Registro no encontrado' });

    if (registro.estado !== 'Disponible') {
      return res.status(409).json({ mensaje: 'Este día compensatorio ya fue usado' });
    }

    // No se puede canjear en la misma fecha del feriado que ya se trabajó —
    // ese día se pagó/trabajó, no se puede "descansar" en él a la vez.
    const fechaFeriado = new Date(registro.fecha_feriado_trabajado).toISOString().substring(0, 10);
    const fechaUsoComparar = new Date(fechaUso).toISOString().substring(0, 10);
    if (fechaFeriado === fechaUsoComparar) {
      return res.status(400).json({ mensaje: 'No puedes canjear el día compensatorio en la misma fecha del feriado trabajado' });
    }

    if (!veTodaLaEmpresa(req)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      if (!idsLiderados.includes(registro.departamento_id)) {
        return res.status(403).json({ mensaje: 'Solo puedes canjear días compensatorios de tu propio departamento' });
      }
    }

    await diaCompensatorioModel.canjear(req.params.id, fechaUso, req.usuario.id);
    res.json({ mensaje: 'Día compensatorio canjeado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al canjear el día compensatorio' });
  }
});

// DELETE /api/dias-compensatorios/:id (solo si sigue Disponible, por si fue un error)
router.delete('/:id', verificarToken, requierePermiso('compensatorios.eliminar'), async (req, res) => {
  try {
    const registro = await diaCompensatorioModel.buscarPorId(req.params.id);
    if (!registro) return res.status(404).json({ mensaje: 'Registro no encontrado' });

    if (registro.estado !== 'Disponible') {
      return res.status(409).json({ mensaje: 'No se puede eliminar un día compensatorio que ya fue usado' });
    }

    if (!veTodaLaEmpresa(req)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      if (!idsLiderados.includes(registro.departamento_id)) {
        return res.status(403).json({ mensaje: 'Solo puedes eliminar días compensatorios de tu propio departamento' });
      }
    }

    await diaCompensatorioModel.eliminar(req.params.id);
    res.json({ mensaje: 'Registro eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el registro' });
  }
});

module.exports = router;