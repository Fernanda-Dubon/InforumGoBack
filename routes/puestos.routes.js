const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const puestoModel = require('../models/puesto.model');
const departamentoModel = require('../models/departamento.model');

const router = express.Router();

const PERFIL_MAX = 5000;

// El perfil del puesto es opcional (texto libre). Devuelve { error } o { perfil } (texto limpio o null).
function validarPerfil(perfil) {
  if (perfil === undefined || perfil === null) return { perfil: null };
  if (typeof perfil !== 'string') return { error: 'El perfil del puesto no es válido' };
  const texto = perfil.trim();
  if (texto.length > PERFIL_MAX) return { error: `El perfil del puesto no puede superar los ${PERFIL_MAX} caracteres` };
  return { perfil: texto || null };
}

router.get('/', verificarToken, requierePermiso('puestos.ver'), async (req, res) => {
  try {
    const { departamentoId } = req.query;
    const puestos = departamentoId
      ? await puestoModel.listarPorDepartamento(departamentoId)
      : await puestoModel.listarTodos();
    res.json(puestos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener puestos' });
  }
});

router.get('/:id', verificarToken, requierePermiso('puestos.ver'), async (req, res) => {
  try {
    const puesto = await puestoModel.buscarPorId(req.params.id);
    if (!puesto) return res.status(404).json({ mensaje: 'Puesto no encontrado' });
    res.json(puesto);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el puesto' });
  }
});

router.post('/', verificarToken, requierePermiso('puestos.crear'), async (req, res) => {
  try {
    const { nombre, descripcion, departamentoId, perfil } = req.body;
    if (!nombre || !nombre.trim() || !departamentoId) {
      return res.status(400).json({ mensaje: 'Nombre y departamento son obligatorios' });
    }

    const validacionPerfil = validarPerfil(perfil);
    if (validacionPerfil.error) {
      return res.status(400).json({ mensaje: validacionPerfil.error });
    }

    const departamento = await departamentoModel.buscarPorId(departamentoId);
    if (!departamento) {
      return res.status(404).json({ mensaje: 'El departamento seleccionado no existe' });
    }

    const id = await puestoModel.crear(nombre.trim(), descripcion, departamentoId, validacionPerfil.perfil);
    res.status(201).json({ id, mensaje: 'Puesto creado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: 'Ya existe ese puesto en el departamento seleccionado' });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el puesto' });
  }
});

router.put('/:id', verificarToken, requierePermiso('puestos.editar'), async (req, res) => {
  try {
    const { nombre, descripcion, departamentoId, perfil } = req.body;
    if (!nombre || !nombre.trim() || !departamentoId) {
      return res.status(400).json({ mensaje: 'Nombre y departamento son obligatorios' });
    }

    const validacionPerfil = validarPerfil(perfil);
    if (validacionPerfil.error) {
      return res.status(400).json({ mensaje: validacionPerfil.error });
    }

    const departamento = await departamentoModel.buscarPorId(departamentoId);
    if (!departamento) {
      return res.status(404).json({ mensaje: 'El departamento seleccionado no existe' });
    }

    if (!(await puestoModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Puesto no encontrado' });
    }

    await puestoModel.actualizar(req.params.id, nombre.trim(), descripcion, departamentoId, validacionPerfil.perfil);
    res.json({ mensaje: 'Puesto actualizado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: 'Ya existe ese puesto en el departamento seleccionado' });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el puesto' });
  }
});

router.delete('/:id', verificarToken, requierePermiso('puestos.eliminar'), async (req, res) => {
  try {
    if (!(await puestoModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Puesto no encontrado' });
    }
    await puestoModel.eliminar(req.params.id);
    res.json({ mensaje: 'Puesto eliminado correctamente' });
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(409).json({
        mensaje: 'No se puede eliminar: este puesto tiene empleados asociados'
      });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el puesto' });
  }
});

module.exports = router;
