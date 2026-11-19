const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const copiaModel = require('../models/copiaSolicitud.model');

const router = express.Router();

const PERMISOS_CREAR = ['permisos.crear', 'incapacidades.crear', 'vacaciones.crear'];

// Personas que se pueden elegir en "Copiar a". Solo para quien puede crear alguna de estas solicitudes.
router.get('/candidatos', verificarToken, async (req, res) => {
  try {
    const permisos = req.usuario.permisos || [];
    if (!PERMISOS_CREAR.some(p => permisos.includes(p))) {
      return res.status(403).json({ mensaje: 'No tienes permiso para realizar esta acción' });
    }
    res.json(await copiaModel.listarCandidatos(req.usuario.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener la lista de personas' });
  }
});

module.exports = router;
