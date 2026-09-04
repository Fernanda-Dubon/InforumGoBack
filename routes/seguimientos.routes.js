const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const seguimientoModel = require('../models/seguimiento.model');
const interaccionModel = require('../models/interaccion.model');
const clienteModel = require('../models/cliente.model');
const configuracionModel = require('../models/configuracionComercial.model');

const router = express.Router();

const TIPOS_VALIDOS = ['Llamada', 'WhatsApp', 'Correo', 'Reunión'];
const ESTADOS_VALIDOS = ['Nuevo', 'Contactado', 'Interesado', 'Reunión Agendada', 'Seguimiento Pendiente', 'No Interesado'];

// GET /api/seguimientos -> agenda completa (todos los pendientes)
router.get('/', verificarToken, requierePermiso('seguimientos.ver'), async (req, res) => {
  try {
    res.json(await seguimientoModel.listarPendientes());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener la agenda de seguimientos' });
  }
});

// GET /api/seguimientos/alertas -> clientes sin seguimiento hace X días (umbral configurable)
router.get('/alertas', verificarToken, requierePermiso('seguimientos.ver'), async (req, res) => {
  try {
    const config = await configuracionModel.obtener();
    const dias = config?.dias_alerta_sin_seguimiento ?? 15;
    res.json({ diasUmbral: dias, alertas: await seguimientoModel.listarAlertas(dias) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener las alertas' });
  }
});

// GET /api/seguimientos/cliente/:clienteId
router.get('/cliente/:clienteId', verificarToken, requierePermiso('seguimientos.ver'), async (req, res) => {
  try {
    res.json(await seguimientoModel.listarPorCliente(req.params.clienteId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los seguimientos del cliente' });
  }
});

// POST /api/seguimientos -> programar un seguimiento nuevo
router.post('/', verificarToken, requierePermiso('seguimientos.crear'), async (req, res) => {
  try {
    const { clienteId, tipo, fechaProgramada, nota } = req.body;

    if (!clienteId || !tipo || !fechaProgramada) {
      return res.status(400).json({ mensaje: 'Cliente, tipo y fecha son obligatorios' });
    }
    if (!TIPOS_VALIDOS.includes(tipo)) {
      return res.status(400).json({ mensaje: 'Tipo de seguimiento inválido' });
    }
    if (new Date(fechaProgramada) < new Date()) {
      return res.status(400).json({ mensaje: 'No puedes programar un seguimiento en una fecha que ya pasó' });
    }

    const cliente = await clienteModel.buscarPorId(clienteId);
    if (!cliente) return res.status(404).json({ mensaje: 'Cliente no encontrado' });

    const id = await seguimientoModel.crear({
      clienteId, tipo, fechaProgramada, nota,
      creadoPorUsuarioId: req.usuario.id
    });

    res.status(201).json({ id, mensaje: 'Seguimiento programado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al programar el seguimiento' });
  }
});

// PUT /api/seguimientos/:id/completar -> completa el seguimiento Y registra la
// interacción resultante en un solo paso (con el detalle de qué pasó).
router.put('/:id/completar', verificarToken, requierePermiso('seguimientos.completar'), async (req, res) => {
  try {
    const { nota, estadoResultante } = req.body;

    const seguimiento = await seguimientoModel.buscarPorId(req.params.id);
    if (!seguimiento) return res.status(404).json({ mensaje: 'Seguimiento no encontrado' });
    if (seguimiento.estado !== 'Pendiente') {
      return res.status(409).json({ mensaje: 'Este seguimiento ya no está pendiente' });
    }
    if (estadoResultante && !ESTADOS_VALIDOS.includes(estadoResultante)) {
      return res.status(400).json({ mensaje: 'Estado inválido' });
    }

    const interaccionId = await interaccionModel.crear({
      clienteId: seguimiento.cliente_id,
      tipo: seguimiento.tipo,
      nota,
      estadoResultante,
      seguimientoId: seguimiento.id,
      registradoPorUsuarioId: req.usuario.id
    });

    await seguimientoModel.marcarCompletado(seguimiento.id, interaccionId);

    if (estadoResultante) {
      await clienteModel.actualizarEstadoComercial(seguimiento.cliente_id, estadoResultante);
    }

    res.json({ mensaje: 'Seguimiento completado y registrado en el historial' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al completar el seguimiento' });
  }
});

// PUT /api/seguimientos/:id/cancelar
router.put('/:id/cancelar', verificarToken, requierePermiso('seguimientos.cancelar'), async (req, res) => {
  try {
    const seguimiento = await seguimientoModel.buscarPorId(req.params.id);
    if (!seguimiento) return res.status(404).json({ mensaje: 'Seguimiento no encontrado' });
    if (seguimiento.estado !== 'Pendiente') {
      return res.status(409).json({ mensaje: 'Este seguimiento ya no está pendiente' });
    }

    await seguimientoModel.marcarCancelado(seguimiento.id);
    res.json({ mensaje: 'Seguimiento cancelado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al cancelar el seguimiento' });
  }
});

module.exports = router;