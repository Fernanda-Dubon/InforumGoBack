const express = require('express');
const crypto = require('crypto');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const empleadoModel = require('../models/empleado.model');
const vacacionModel = require('../models/vacaciones.model');
const ajusteModel = require('../models/vacacionesAjuste.model');
const { fechaUltimoAniversario, esCantidadDeDiasValida } = require('../utils/vacaciones.util');

// "Cuenta de vacaciones": rebajar días de vacaciones disponibles de uno, varios o todos los empleados,
// dejando registro (quién, a quién, cuántos días y por qué). Todo exige el permiso cuenta_vacaciones.gestionar.

const router = express.Router();
const PERMISO = 'cuenta_vacaciones.gestionar';

const MAX_EMPLEADOS = 1000;
const MAX_COMENTARIO = 500;

// GET /api/cuenta-vacaciones/empleados -> empleados activos con su saldo de vacaciones actual
router.get('/empleados', verificarToken, requierePermiso(PERMISO), async (req, res) => {
  try {
    const empleados = (await empleadoModel.listarTodos()).filter(e => e.activo);
    const filas = await Promise.all(empleados.map(async e => {
      const saldo = await vacacionModel.obtenerSaldoEmpleado(e.id, e.fecha_ingreso, e.tipo_empleado);
      return {
        id: e.id,
        codigo: e.codigo,
        nombre_completo: e.nombre_completo,
        departamento_nombre: e.departamento_nombre,
        puesto_nombre: e.puesto_nombre,
        tipo_empleado: e.tipo_empleado,
        diasCorrespondientes: saldo.diasCorrespondientes,
        diasTomados: saldo.diasTomados,
        diasRebajados: saldo.diasRebajados,
        diasDisponibles: saldo.diasDisponibles,
        diasEnNegativo: saldo.diasEnNegativo
      };
    }));
    filas.sort((a, b) => a.nombre_completo.localeCompare(b.nombre_completo, 'es'));
    res.json(filas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los saldos de vacaciones' });
  }
});

// POST /api/cuenta-vacaciones/rebajar  { empleadoIds: [1, 2, ...], dias: 3, comentario: "..." }
// Todo o nada: si algún empleado no tiene saldo suficiente, no se rebaja a nadie y se indica a quiénes les falta.
router.post('/rebajar', verificarToken, requierePermiso(PERMISO), async (req, res) => {
  try {
    const { empleadoIds, dias, comentario } = req.body;

    if (!Array.isArray(empleadoIds) || empleadoIds.length === 0) {
      return res.status(400).json({ mensaje: 'Selecciona al menos un empleado' });
    }
    const ids = [...new Set(empleadoIds.map(Number))];
    if (ids.some(id => !Number.isInteger(id) || id <= 0)) {
      return res.status(400).json({ mensaje: 'La lista de empleados no es válida' });
    }
    if (ids.length > MAX_EMPLEADOS) {
      return res.status(400).json({ mensaje: `Solo se puede rebajar a ${MAX_EMPLEADOS} empleados a la vez` });
    }

    const cantidad = Number(dias);
    // Se puede rebajar medio día: la cantidad debe ser mayor o igual a 0.5 y en pasos de 0.5 (1, 1.5, 2...)
    if (dias === undefined || dias === null || dias === '' || !esCantidadDeDiasValida(cantidad)) {
      return res.status(400).json({ mensaje: 'Los días a rebajar deben ser mayores que 0 y enteros o con medio día (por ejemplo 1 o 1.5)' });
    }

    const texto = String(comentario || '').trim();
    if (!texto) {
      return res.status(400).json({ mensaje: 'El comentario es obligatorio (por ejemplo: "Semana Santa")' });
    }
    if (texto.length > MAX_COMENTARIO) {
      return res.status(400).json({ mensaje: `El comentario no puede pasar de ${MAX_COMENTARIO} caracteres` });
    }

    // Todos los empleados deben existir y estar activos
    const porId = new Map((await empleadoModel.listarTodos()).map(e => [e.id, e]));
    const inexistentes = ids.filter(id => !porId.has(id));
    if (inexistentes.length > 0) {
      return res.status(404).json({ mensaje: 'Alguno de los empleados seleccionados no existe' });
    }
    const inactivos = ids.map(id => porId.get(id)).filter(e => !e.activo);
    if (inactivos.length > 0) {
      return res.status(400).json({ mensaje: `No se puede rebajar a empleados inactivos: ${inactivos.map(e => e.nombre_completo).join(', ')}` });
    }

    // Saldo actual de cada uno: nadie puede quedar con menos de 0 días
    const calculados = await Promise.all(ids.map(async id => {
      const e = porId.get(id);
      const saldo = await vacacionModel.obtenerSaldoEmpleado(e.id, e.fecha_ingreso, e.tipo_empleado);
      return { empleado: e, saldo };
    }));
    const sinSaldo = calculados.filter(c => c.saldo.diasDisponibles < cantidad);
    if (sinSaldo.length > 0) {
      const detalle = sinSaldo.slice(0, 10).map(c => `${c.empleado.nombre_completo} (disponibles: ${c.saldo.diasDisponibles})`).join(', ');
      const mas = sinSaldo.length > 10 ? ` y ${sinSaldo.length - 10} más` : '';
      return res.status(400).json({
        mensaje: `No se rebajó a nadie. Estos empleados no tienen ${cantidad} día(s) disponibles: ${detalle}${mas}.`
      });
    }

    const lote = crypto.randomUUID();
    const filas = calculados.map(c => ({
      lote,
      empleadoId: c.empleado.id,
      dias: cantidad,
      comentario: texto,
      // Período al que aplica la rebaja: desde el último aniversario del empleado (el saldo se reinicia cada aniversario)
      periodoInicio: fechaUltimoAniversario(c.empleado.fecha_ingreso).toISOString().substring(0, 10),
      registradoPorUsuarioId: req.usuario.id
    }));
    const aplicados = await ajusteModel.crearVarias(filas);

    res.status(201).json({
      lote,
      aplicados,
      mensaje: `Se rebajaron ${cantidad} día(s) de vacaciones a ${aplicados} empleado(s).`
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al rebajar los días de vacaciones' });
  }
});

// GET /api/cuenta-vacaciones/historial?empleadoId=  -> registro de rebajas (más recientes primero)
router.get('/historial', verificarToken, requierePermiso(PERMISO), async (req, res) => {
  try {
    const empleadoId = req.query.empleadoId ? Number(req.query.empleadoId) : null;
    if (req.query.empleadoId && (!Number.isInteger(empleadoId) || empleadoId <= 0)) {
      return res.status(400).json({ mensaje: 'El empleado indicado no es válido' });
    }
    res.json(await ajusteModel.listar(empleadoId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el historial de rebajas' });
  }
});

// PUT /api/cuenta-vacaciones/ajustes/:id/anular -> deja sin efecto una rebaja (el registro se conserva)
router.put('/ajustes/:id/anular', verificarToken, requierePermiso(PERMISO), async (req, res) => {
  try {
    const ajuste = await ajusteModel.buscarPorId(req.params.id);
    if (!ajuste) return res.status(404).json({ mensaje: 'Rebaja no encontrada' });
    if (ajuste.anulado) return res.status(409).json({ mensaje: 'Esta rebaja ya estaba anulada' });

    await ajusteModel.anular(ajuste.id, req.usuario.id);
    res.json({ mensaje: 'Rebaja anulada: los días volvieron al saldo del empleado.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al anular la rebaja' });
  }
});

module.exports = router;
