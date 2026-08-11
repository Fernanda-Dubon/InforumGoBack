const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const permisoModel = require('../models/permiso.model');

const router = express.Router();

// GET /api/permisos -> catálogo completo, agrupado por módulo
router.get('/', verificarToken, async (req, res) => {
  try {
    const permisos = await permisoModel.listarTodos();

    // Agrupamos por "modulo" para que el frontend pinte
    // directamente las tarjetas (Pedidos, Combinaciones, etc.)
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