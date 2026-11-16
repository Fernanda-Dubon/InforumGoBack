const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const departamentoModel = require('../models/departamento.model');
const { buscarPorId: buscarUsuarioPorId } = require('../models/usuario.model');

const router = express.Router();

router.get('/', verificarToken, requierePermiso('departamentos.ver'), async (req, res) => {
  try {
    const departamentos = await departamentoModel.listarTodos();
    res.json(departamentos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener departamentos' });
  }
});

// GET /api/departamentos/jefes-disponibles
router.get('/jefes-disponibles', verificarToken, requierePermiso('departamentos.ver'), async (req, res) => {
  try {
    const jefes = await departamentoModel.listarPosiblesJefes();
    res.json(jefes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener jefes disponibles' });
  }
});

router.get('/:id', verificarToken, requierePermiso('departamentos.ver'), async (req, res) => {
  try {
    const departamento = await departamentoModel.buscarPorId(req.params.id);
    if (!departamento) return res.status(404).json({ mensaje: 'Departamento no encontrado' });
    res.json(departamento);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el departamento' });
  }
});

router.post('/', verificarToken, requierePermiso('departamentos.crear'), async (req, res) => {
  try {
    const { nombre, descripcion, jefeUsuarioId } = req.body;
    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ mensaje: 'El nombre del departamento es obligatorio' });
    }
    if (jefeUsuarioId && !(await buscarUsuarioPorId(jefeUsuarioId))) {
      return res.status(404).json({ mensaje: 'El usuario seleccionado como jefe no existe' });
    }
    const id = await departamentoModel.crear(nombre.trim(), descripcion, jefeUsuarioId);
    res.status(201).json({ id, mensaje: 'Departamento creado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ mensaje: 'Ya existe un departamento con ese nombre' });
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el departamento' });
  }
});

router.put('/:id', verificarToken, requierePermiso('departamentos.editar'), async (req, res) => {
  try {
    const { nombre, descripcion, jefeUsuarioId } = req.body;
    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ mensaje: 'El nombre del departamento es obligatorio' });
    }
    if (jefeUsuarioId && !(await buscarUsuarioPorId(jefeUsuarioId))) {
      return res.status(404).json({ mensaje: 'El usuario seleccionado como jefe no existe' });
    }
    if (!(await departamentoModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Departamento no encontrado' });
    }
    await departamentoModel.actualizar(req.params.id, nombre.trim(), descripcion, jefeUsuarioId);
    res.json({ mensaje: 'Departamento actualizado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ mensaje: 'Ya existe un departamento con ese nombre' });
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el departamento' });
  }
});

// Traduce el nombre de la tabla que MySQL menciona en el error a un texto
// claro para la persona — así el aviso dice exactamente cuál es la causa
// real, en vez de listar las 2 posibilidades juntas "por si acaso".
function motivoNoSePuedeEliminar(sqlMessage) {
  const coincidencia = /"[^"]+"\.\s*"([^"]+)"/.exec(sqlMessage || '');
  const tabla = coincidencia ? coincidencia[1] : '';

  switch (tabla) {
    case 'puestos':
      return 'tiene puestos definidos dentro de él';
    case 'empleados':
      return 'tiene empleados asignados';
    case 'anuncios_departamentos':
      return 'tiene anuncios dirigidos a él';
    default:
      return 'tiene información asociada en otro módulo';
  }
}

router.delete('/:id', verificarToken, requierePermiso('departamentos.eliminar'), async (req, res) => {
  try {
    if (!(await departamentoModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Departamento no encontrado' });
    }
    await departamentoModel.eliminar(req.params.id);
    res.json({ mensaje: 'Departamento eliminado correctamente' });
  } catch (err) {
    // ER_ROW_IS_REFERENCED_2 = MySQL bloqueó el borrado por el ON DELETE RESTRICT.
    if (err.code === 'ER_ROW_IS_REFERENCED_2') {
      const motivo = motivoNoSePuedeEliminar(err.sqlMessage);
      return res.status(409).json({
        mensaje: `No se puede eliminar: este departamento ${motivo}. Elimina o reasigna esos registros primero.`
      });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el departamento' });
  }
});

module.exports = router;
