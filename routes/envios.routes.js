const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const envioModel = require('../models/envioCorreo.model');
const plantillaModel = require('../models/plantillaCorreo.model');
const clienteModel = require('../models/cliente.model');
const { procesarEnvio } = require('../utils/enviosCorreoScheduler');

const router = express.Router();

// GET /api/envios
router.get('/', verificarToken, requierePermiso('envios.ver'), async (req, res) => {
  try {
    res.json(await envioModel.listarTodos());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los envíos' });
  }
});

// GET /api/envios/clientes-enviados?plantillaId=  -> a quién ya se le envió la plantilla (todas si no se indica).
// Va antes de "/:id" para que Express no la tome como un id.
router.get('/clientes-enviados', verificarToken, requierePermiso('envios.ver'), async (req, res) => {
  try {
    const plantillaId = req.query.plantillaId ? Number(req.query.plantillaId) : null;
    if (req.query.plantillaId && !Number.isInteger(plantillaId)) {
      return res.status(400).json({ mensaje: 'La plantilla indicada no es válida' });
    }
    res.json(await envioModel.listarClientesEnviados(plantillaId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el listado de envíos realizados' });
  }
});

// GET /api/envios/:id
router.get('/:id', verificarToken, requierePermiso('envios.ver'), async (req, res) => {
  try {
    const envio = await envioModel.buscarPorId(req.params.id);
    if (!envio) return res.status(404).json({ mensaje: 'Envío no encontrado' });
    res.json(envio);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el envío' });
  }
});

// GET /api/envios/destinatarios-disponibles/:plantillaId -> lista de clientes
// activos, marcando cuáles ya recibieron esta plantilla antes.
router.get('/destinatarios-disponibles/:plantillaId', verificarToken, requierePermiso('envios.crear'), async (req, res) => {
  try {
    const todosLosClientes = await clienteModel.listarTodos();
    const yaRecibieron = await envioModel.clientesYaRecibieronPlantilla(req.params.plantillaId);
    const yaRecibieronSet = new Set(yaRecibieron);

    const resultado = todosLosClientes
      .filter(c => c.activo)
      .map(c => ({
        id: c.id,
        nombreEmpresa: c.nombre_empresa,
        correo: c.correo,
        yaRecibio: yaRecibieronSet.has(c.id)
      }));

    res.json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los destinatarios disponibles' });
  }
});

// POST /api/envios -> arma el envío (inmediato o programado)
router.post('/', verificarToken, requierePermiso('envios.crear'), async (req, res) => {
  try {
    const { plantillaId, clienteIds, programadoPara, forzarDuplicados } = req.body;

    if (!plantillaId || !Array.isArray(clienteIds) || clienteIds.length === 0) {
      return res.status(400).json({ mensaje: 'Debes elegir una plantilla y al menos un cliente' });
    }

    const plantilla = await plantillaModel.buscarPorId(plantillaId);
    if (!plantilla) return res.status(404).json({ mensaje: 'Plantilla no encontrada' });

    if (programadoPara && new Date(programadoPara) < new Date()) {
      return res.status(400).json({ mensaje: 'No puedes programar un envío en una fecha que ya pasó' });
    }

    // Filtro de seguridad: aunque el frontend ya evita marcar duplicados, el
    // backend vuelve a revisar por si acaso, salvo que se haya forzado.
    let clienteIdsFinal = clienteIds;
    if (!forzarDuplicados) {
      const yaRecibieron = new Set(await envioModel.clientesYaRecibieronPlantilla(plantillaId));
      clienteIdsFinal = clienteIds.filter(id => !yaRecibieron.has(id));
    }

    if (clienteIdsFinal.length === 0) {
      return res.status(400).json({ mensaje: 'Todos los clientes seleccionados ya recibieron esta plantilla antes' });
    }

    const envioId = await envioModel.crear(plantillaId, programadoPara, req.usuario.id);
    await envioModel.agregarDestinatarios(envioId, clienteIdsFinal);

    const esInmediato = !programadoPara || new Date(programadoPara) <= new Date();

    if (esInmediato) {
      const envioCompleto = await envioModel.buscarPorId(envioId);
      // No se espera (await) para no bloquear la respuesta si son muchos
      // destinatarios — el envío sigue procesándose en segundo plano.
      procesarEnvio(envioCompleto).catch(err => console.error('Error procesando envío:', err));
    }

    res.status(201).json({
      id: envioId,
      mensaje: esInmediato ? 'Envío en proceso' : 'Envío programado correctamente',
      omitidosPorDuplicado: clienteIds.length - clienteIdsFinal.length
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el envío' });
  }
});

// PUT /api/envios/:id/cancelar
router.put('/:id/cancelar', verificarToken, requierePermiso('envios.cancelar'), async (req, res) => {
  try {
    const envio = await envioModel.buscarPorId(req.params.id);
    if (!envio) return res.status(404).json({ mensaje: 'Envío no encontrado' });
    if (envio.estado !== 'Programado') {
      return res.status(409).json({ mensaje: 'Solo se pueden cancelar envíos que sigan Programados' });
    }

    await envioModel.actualizarEstadoEnvio(req.params.id, 'Cancelado');
    res.json({ mensaje: 'Envío cancelado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al cancelar el envío' });
  }
});

module.exports = router;