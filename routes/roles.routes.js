const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const rolModel = require('../models/rol.model');

const router = express.Router();

// GET /api/roles -> listado (tabla principal, imagen 2)
router.get('/', verificarToken, requierePermiso('roles.ver'), async (req, res) => {
  try {
    const roles = await rolModel.listarTodos();
    res.json(roles);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener roles' });
  }
});

// GET /api/roles/:id -> detalle con permisos (vista "Ver rol", imagen 3)
router.get('/:id', verificarToken, requierePermiso('roles.ver'), async (req, res) => {
  try {
    const rol = await rolModel.buscarPorId(req.params.id);
    if (!rol) return res.status(404).json({ mensaje: 'Rol no encontrado' });
    res.json(rol);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el rol' });
  }
});

// POST /api/roles -> crear (imagen 1)
router.post('/', verificarToken, requierePermiso('roles.crear'), async (req, res) => {
  try {
    const { nombre, descripcion, permisoIds } = req.body;

    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ mensaje: 'El nombre del rol es obligatorio' });
    }

    const id = await rolModel.crear(nombre.trim(), descripcion, permisoIds || []);
    res.status(201).json({ id, mensaje: 'Rol creado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: 'Ya existe un rol con ese nombre' });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el rol' });
  }
});

// PUT /api/roles/:id -> editar (imagen 4)
router.put('/:id', verificarToken, requierePermiso('roles.editar'), async (req, res) => {
  try {
    const { nombre, descripcion, permisoIds } = req.body;

    if (!nombre || !nombre.trim()) {
      return res.status(400).json({ mensaje: 'El nombre del rol es obligatorio' });
    }

    if (!(await rolModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Rol no encontrado' });
    }

    await rolModel.actualizar(req.params.id, nombre.trim(), descripcion, permisoIds || []);
    res.json({ mensaje: 'Rol actualizado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: 'Ya existe un rol con ese nombre' });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el rol' });
  }
});

// DELETE /api/roles/:id
router.delete('/:id', verificarToken, requierePermiso('roles.eliminar'), async (req, res) => {
  try {
    if (!(await rolModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Rol no encontrado' });
    }

    // usuarios.rol_id no tiene FK en la base de datos, así que MySQL no
    // bloquea el borrado por sí solo — hay que verificarlo a mano primero.
    const usuariosConEsteRol = await rolModel.contarUsuariosConRol(req.params.id);
    if (usuariosConEsteRol > 0) {
      return res.status(409).json({
        mensaje: `No se puede eliminar: este rol tiene ${usuariosConEsteRol} usuario(s) asignado(s). Reasígnalos a otro rol primero.`
      });
    }

    await rolModel.eliminar(req.params.id);
    res.json({ mensaje: 'Rol eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el rol' });
  }
});

module.exports = router;
