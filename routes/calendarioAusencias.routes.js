const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const ausenciaModel = require('../models/ausenciaCalendario.model');
const departamentoModel = require('../models/departamento.model');
const empleadoModel = require('../models/empleado.model');

const router = express.Router();

const ROLES_VEN_TODO = ['Admin', 'RRHH'];

async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

// GET /api/calendario-ausencias/cumpleanos?desde=YYYY-MM-DD&departamentoId=5
// Empleados cuyo cumpleaños cae en el mes de "desde" (mismo mes, cualquier año
// de nacimiento). Se usa para mostrar el ícono de cumpleaños en el calendario.
router.get('/cumpleanos', verificarToken, requierePermiso('calendario.ver'), async (req, res) => {
  try {
    const { desde, departamentoId } = req.query;
    if (!desde) return res.status(400).json({ mensaje: 'Debes indicar "desde"' });

    let departamentoIds = null;

    if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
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

// GET /api/calendario-ausencias/empleados-disponibles
// Lista de empleados a los que el usuario logueado puede registrarles una
// ausencia sin justificación: todos los activos para Admin/RRHH, o solo los
// de su propio equipo si es Jefe de área.
router.get('/empleados-disponibles', verificarToken, requierePermiso('calendario.registrar'), async (req, res) => {
  try {
    const todos = await empleadoModel.listarTodos();
    const activos = todos.filter(e => e.activo === 1 || e.activo === true);

    if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
      return res.json(activos);
    }

    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    res.json(activos.filter(e => idsLiderados.includes(e.departamento_id)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los empleados disponibles' });
  }
});

// GET /api/calendario-ausencias/departamentos-visibles
// Departamentos que el usuario puede usar en el filtro del calendario.
router.get('/departamentos-visibles', verificarToken, requierePermiso('calendario.ver'), async (req, res) => {
  try {
    if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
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

// GET /api/calendario-ausencias?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&departamentoId=5
// - Admin/RRHH: ven todo, o filtran por un departamentoId específico si lo mandan.
// - Jefe de área: solo ven los departamentos que lideran (se ignora cualquier
//   departamentoId que manden, para que no puedan espiar otras áreas).
router.get('/', verificarToken, requierePermiso('calendario.ver'), async (req, res) => {
  try {
    const { desde, hasta, departamentoId } = req.query;
    if (!desde || !hasta) {
      return res.status(400).json({ mensaje: 'Debes indicar "desde" y "hasta"' });
    }

    let departamentoIds = null;

    if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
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

// POST /api/calendario-ausencias -> registrar una ausencia SIN JUSTIFICACIÓN
// (las otras 3 se generan solas al aprobar permisos/incapacidades/vacaciones)
router.post('/', verificarToken, requierePermiso('calendario.registrar'), async (req, res) => {
  try {
    const { empleadoId, fechaInicio, fechaFin, nota } = req.body;

    if (!empleadoId || !fechaInicio || !fechaFin) {
      return res.status(400).json({ mensaje: 'Empleado y fechas son obligatorios' });
    }
    if (fechaFin < fechaInicio) {
      return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
    }
    // A diferencia de permisos/vacaciones, aquí SÍ se permite registrar fechas pasadas
    // (es justamente para dejar constancia de que alguien ya faltó sin avisar).

    const empleado = await empleadoModel.buscarPorId(empleadoId);
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado' });

    if (!ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      if (!idsLiderados.includes(empleado.departamento_id)) {
        return res.status(403).json({ mensaje: 'Solo puedes registrar ausencias de tu propio departamento' });
      }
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