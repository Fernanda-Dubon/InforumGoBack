const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const clienteModel = require('../models/cliente.model');

const router = express.Router();

const CAMPOS_OBLIGATORIOS = ['nombreEmpresa', 'nombreContacto'];

function validarCamposObligatorios(body) {
  for (const campo of CAMPOS_OBLIGATORIOS) {
    if (!body[campo] || !String(body[campo]).trim()) return campo;
  }
  return null;
}

// GET /api/clientes
router.get('/', verificarToken, requierePermiso('clientes.ver'), async (req, res) => {
  try {
    const clientes = await clienteModel.listarTodos();
    res.json(clientes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener clientes' });
  }
});

// GET /api/clientes/:id
router.get('/:id', verificarToken, requierePermiso('clientes.ver'), async (req, res) => {
  try {
    const cliente = await clienteModel.buscarPorId(req.params.id);
    if (!cliente) return res.status(404).json({ mensaje: 'Cliente no encontrado' });
    res.json(cliente);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el cliente' });
  }
});

// POST /api/clientes
router.post('/', verificarToken, requierePermiso('clientes.crear'), async (req, res) => {
  try {
    const campoFaltante = validarCamposObligatorios(req.body);
    if (campoFaltante) {
      return res.status(400).json({ mensaje: `El campo "${campoFaltante}" es obligatorio` });
    }

    const id = await clienteModel.crear(req.body);
    res.status(201).json({ id, mensaje: 'Cliente creado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el cliente' });
  }
});

// PUT /api/clientes/:id
router.put('/:id', verificarToken, requierePermiso('clientes.editar'), async (req, res) => {
  try {
    const campoFaltante = validarCamposObligatorios(req.body);
    if (campoFaltante) {
      return res.status(400).json({ mensaje: `El campo "${campoFaltante}" es obligatorio` });
    }

    await clienteModel.actualizar(req.params.id, req.body);
    res.json({ mensaje: 'Cliente actualizado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el cliente' });
  }
});

// PUT /api/clientes/:id/estado -> activar/inactivar
router.put('/:id/estado', verificarToken, requierePermiso(req => req.body.activo ? 'clientes.activar' : 'clientes.inactivar'), async (req, res) => {
  try {
    const { activo } = req.body;
    if (typeof activo !== 'boolean') {
      return res.status(400).json({ mensaje: 'El campo "activo" debe ser true o false' });
    }

    await clienteModel.actualizarEstado(req.params.id, activo ? 1 : 0);
    res.json({ mensaje: activo ? 'Cliente activado' : 'Cliente inactivado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el estado' });
  }
});

// DELETE /api/clientes/:id
router.delete('/:id', verificarToken, requierePermiso('clientes.eliminar'), async (req, res) => {
  try {
    await clienteModel.eliminar(req.params.id);
    res.json({ mensaje: 'Cliente eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el cliente' });
  }
});

module.exports = router;