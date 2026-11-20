const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const ausenciaModel = require('../models/ausenciaCalendario.model');
const departamentoModel = require('../models/departamento.model');
const empleadoModel = require('../models/empleado.model');
const disponibilidadModel = require('../models/disponibilidad.model');

const { fechaCorta } = require('../utils/formatoFecha');
const router = express.Router();

function veTodaLaEmpresa(req) {
  return (req.usuario.permisos || []).includes('general.ver_toda_empresa');
}

function formatearFecha(fecha) {
  return fechaCorta(fecha); // DD/MM/AAAA
}

async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

router.get('/cumpleanos', verificarToken, requierePermiso('calendario.ver'), async (req, res) => {
  try {
    const { desde, departamentoId } = req.query;
    if (!desde) return res.status(400).json({ mensaje: 'Debes indicar "desde"' });

    let departamentoIds = null;

    if (veTodaLaEmpresa(req)) {
      if (departamentoId) departamentoIds = [Number(departamentoId)];
    } else {
      departamentoIds = await departamentosLideradosPor(req.usuario.id);
      if (departamentoIds.length === 0) return res.json([]);
    }

    res.json(await ausenciaModel.listarCumpleanosEnRango(desde, departamentoIds));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los cumpleaños' });
  }
});

router.get('/empleados-disponibles', verificarToken, requierePermiso('calendario.registrar'), async (req, res) => {
  try {
    const todos = await empleadoModel.listarTodos();
    const activos = todos.filter(e => e.activo === 1 || e.activo === true);

    if (veTodaLaEmpresa(req)) {
      return res.json(activos);
    }

    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    res.json(activos.filter(e => idsLiderados.includes(e.departamento_id)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los empleados disponibles' });
  }
});

router.get('/departamentos-visibles', verificarToken, requierePermiso('calendario.ver'), async (req, res) => {
  try {
    if (veTodaLaEmpresa(req)) {
      return res.json(await departamentoModel.listarTodos());
    }

    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    const todos = await departamentoModel.listarTodos();
    res.json(todos.filter(d => idsLiderados.includes(d.id)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los departamentos' });
  }
});

router.get('/', verificarToken, requierePermiso('calendario.ver'), async (req, res) => {
  try {
    const { desde, hasta, departamentoId } = req.query;
    if (!desde || !hasta) {
      return res.status(400).json({ mensaje: 'Debes indicar "desde" y "hasta"' });
    }

    let departamentoIds = null;

    if (veTodaLaEmpresa(req)) {
      if (departamentoId) departamentoIds = [Number(departamentoId)];
    } else {
      departamentoIds = await departamentosLideradosPor(req.usuario.id);
      if (departamentoIds.length === 0) return res.json([]);
    }

    const ausencias = await ausenciaModel.listarEnRango(desde, hasta, departamentoIds);
    res.json(ausencias);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el calendario de ausencias' });
  }
});

router.post('/', verificarToken, requierePermiso('calendario.registrar'), async (req, res) => {
  try {
    const { empleadoId, fechaInicio, fechaFin, nota } = req.body;

    if (!empleadoId || !fechaInicio || !fechaFin) {
      return res.status(400).json({ mensaje: 'Empleado y fechas son obligatorios' });
    }
    if (fechaFin < fechaInicio) {
      return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
    }

    const empleado = await empleadoModel.buscarPorId(empleadoId);
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado' });

    if (!veTodaLaEmpresa(req)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      if (!idsLiderados.includes(empleado.departamento_id)) {
        return res.status(403).json({ mensaje: 'Solo puedes registrar ausencias de tu propio departamento' });
      }
    }

    const conflicto = await disponibilidadModel.existeTraslape(empleadoId, fechaInicio, fechaFin);
    if (conflicto) {
      return res.status(409).json({
        mensaje: `Ya existe un(a) ${conflicto.tipo} registrado(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa con estas fechas.`
      });
    }

    const id = await ausenciaModel.crearInjustificada({
      empleadoId,
      fechaInicio,
      fechaFin,
      nota,
      creadoPorUsuarioId: req.usuario.id
    });

    res.status(201).json({ id, mensaje: 'Ausencia registrada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al registrar la ausencia' });
  }
});

module.exports = router;