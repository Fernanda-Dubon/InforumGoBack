const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const permisoModel = require('../models/permiso.model');

const router = express.Router();

// GET /api/permisos -> catálogo completo, agrupado por módulo
// (se usa para pintar los checkboxes al crear/editar un rol)
router.get('/', verificarToken, requierePermiso('roles.ver'), async (req, res) => {
  try {
    const permisos = await permisoModel.listarTodos();

    const agrupados = {};
    for (const p of permisos) {
      if (!agrupados[p.modulo]) agrupados[p.modulo] = [];
      agrupados[p.modulo].push(p);
    }

    res.json(agrupados);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener permisos' });
  }
});

module.exports = router;
