const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const empleadoModel = require('../models/empleado.model');

const router = express.Router();

const CAMPOS_OBLIGATORIOS = [
  'codigo', 'nombreCompleto', 'identidad', 'genero', 'estadoCivil',
  'departamentoId', 'puestoId', 'fechaIngreso'
];

function validarCamposObligatorios(body) {
  for (const campo of CAMPOS_OBLIGATORIOS) {
    if (!body[campo]) return campo;
  }
  return null;
}

// GET /api/empleados
router.get('/', verificarToken, requierePermiso('empleados.ver'), async (req, res) => {
  try {
    const empleados = await empleadoModel.listarTodos();
    res.json(empleados);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener empleados' });
  }
});

// GET /api/empleados/disponibles?usuarioId=5
// Se usa para armar el formulario de "crear/editar usuario" (asignar empleado a un usuario),
// así que solo requiere estar autenticado, no el permiso de ver el módulo de empleados completo.
router.get('/disponibles', verificarToken, async (req, res) => {
  try {
    const usuarioId = req.query.usuarioId ? Number(req.query.usuarioId) : null;
    const empleados = await empleadoModel.listarDisponibles(usuarioId);
    res.json(empleados);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener empleados disponibles' });
  }
});

// GET /api/empleados/:id
router.get('/:id', verificarToken, requierePermiso('empleados.ver'), async (req, res) => {
  try {
    const empleado = await empleadoModel.buscarPorId(req.params.id);
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado' });
    res.json(empleado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el empleado' });
  }
});

// POST /api/empleados
router.post('/', verificarToken, requierePermiso('empleados.crear'), async (req, res) => {
  try {
    const campoFaltante = validarCamposObligatorios(req.body);
    if (campoFaltante) {
      return res.status(400).json({ mensaje: `El campo "${campoFaltante}" es obligatorio` });
    }

    const codigoExistente = await empleadoModel.buscarPorCodigo(req.body.codigo);
    if (codigoExistente) {
      return res.status(409).json({ mensaje: 'Ya existe un empleado con ese código' });
    }

    const identidadExistente = await empleadoModel.buscarPorIdentidad(req.body.identidad);
    if (identidadExistente) {
      return res.status(409).json({ mensaje: 'Ya existe un empleado con esa identidad' });
    }

    const id = await empleadoModel.crear(req.body);
    res.status(201).json({ id, mensaje: 'Empleado creado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el empleado' });
  }
});

// PUT /api/empleados/:id
router.put('/:id', verificarToken, requierePermiso('empleados.editar'), async (req, res) => {
  try {
    const campoFaltante = validarCamposObligatorios(req.body);
    if (campoFaltante) {
      return res.status(400).json({ mensaje: `El campo "${campoFaltante}" es obligatorio` });
    }

    await empleadoModel.actualizar(req.params.id, req.body);
    res.json({ mensaje: 'Empleado actualizado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: 'El código o la identidad ya están en uso por otro empleado' });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el empleado' });
  }
});

// PUT /api/empleados/:id/estado -> activar/inactivar
router.put('/:id/estado', verificarToken, requierePermiso(req => req.body.activo ? 'empleados.activar' : 'empleados.inactivar'), async (req, res) => {
  try {
    const { activo } = req.body;
    if (typeof activo !== 'boolean') {
      return res.status(400).json({ mensaje: 'El campo "activo" debe ser true o false' });
    }

    await empleadoModel.actualizarEstado(req.params.id, activo ? 1 : 0);
    res.json({ mensaje: activo ? 'Empleado activado' : 'Empleado inactivado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el estado' });
  }
});

// DELETE /api/empleados/:id
router.delete('/:id', verificarToken, requierePermiso('empleados.eliminar'), async (req, res) => {
  try {
    await empleadoModel.eliminar(req.params.id);
    res.json({ mensaje: 'Empleado eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el empleado' });
  }
});

module.exports = router;
