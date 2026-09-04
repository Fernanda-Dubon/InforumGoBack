const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const interaccionModel = require('../models/interaccion.model');
const clienteModel = require('../models/cliente.model');

const router = express.Router();

const TIPOS_VALIDOS = ['Llamada', 'WhatsApp', 'Correo', 'Reunión'];
const ESTADOS_VALIDOS = ['Nuevo', 'Contactado', 'Interesado', 'Reunión Agendada', 'Seguimiento Pendiente', 'No Interesado'];

// GET /api/interacciones/cliente/:clienteId -> historial de un cliente
router.get('/cliente/:clienteId', verificarToken, requierePermiso('interacciones.ver'), async (req, res) => {
  try {
    res.json(await interaccionModel.listarPorCliente(req.params.clienteId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el historial del cliente' });
  }
});

// POST /api/interacciones -> registrar una interacción (llamada, WhatsApp, correo, reunión)
router.post('/', verificarToken, requierePermiso('interacciones.crear'), async (req, res) => {
  try {
    const { clienteId, tipo, nota, estadoResultante, seguimientoId } = req.body;

    if (!clienteId || !tipo) {
      return res.status(400).json({ mensaje: 'El cliente y el tipo de interacción son obligatorios' });
    }
    if (!TIPOS_VALIDOS.includes(tipo)) {
      return res.status(400).json({ mensaje: 'Tipo de interacción inválido' });
    }
    if (estadoResultante && !ESTADOS_VALIDOS.includes(estadoResultante)) {
      return res.status(400).json({ mensaje: 'Estado inválido' });
    }

    const cliente = await clienteModel.buscarPorId(clienteId);
    if (!cliente) return res.status(404).json({ mensaje: 'Cliente no encontrado' });

    const id = await interaccionModel.crear({
      clienteId,
      tipo,
      nota,
      estadoResultante,
      seguimientoId,
      registradoPorUsuarioId: req.usuario.id
    });

    // Si esta interacción trae un nuevo estado, se refleja en el cliente.
    if (estadoResultante) {
      await clienteModel.actualizarEstadoComercial(clienteId, estadoResultante);
    }

    res.status(201).json({ id, mensaje: 'Interacción registrada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al registrar la interacción' });
  }
});

// DELETE /api/interacciones/:id (solo para corregir errores de registro)
router.delete('/:id', verificarToken, requierePermiso('interacciones.eliminar'), async (req, res) => {
  try {
    const interaccion = await interaccionModel.buscarPorId(req.params.id);
    if (!interaccion) return res.status(404).json({ mensaje: 'Interacción no encontrada' });

    await interaccionModel.eliminar(req.params.id);
    res.json({ mensaje: 'Interacción eliminada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar la interacción' });
  }
});

module.exports = router;