const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const vacacionModel = require('../models/vacaciones.model');
const departamentoModel = require('../models/departamento.model');
const empleadoModel = require('../models/empleado.model');
const feriadoModel = require('../models/feriado.model');
const disponibilidadModel = require('../models/disponibilidad.model');
const { obtenerEmpleadoDeUsuario } = require('../models/usuario.model');
const { enviarCorreo } = require('../utils/mailer');
const { fechaEsHoyOFutura } = require('../utils/validarFechas');

const router = express.Router();

const ROLES_VEN_TODO = ['Admin', 'RRHH'];

async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

function formatearFecha(fecha) {
  return new Date(fecha).toISOString().substring(0, 10);
}

// GET /api/vacaciones/mi-perfil-empleado
router.get('/mi-perfil-empleado', verificarToken, async (req, res) => {
  try {
    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado) {
      return res.status(404).json({ mensaje: 'Tu usuario no tiene un empleado vinculado. Contacta a RRHH.' });
    }
    res.json(empleado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el perfil del empleado' });
  }
});

// GET /api/vacaciones/mi-saldo -> mi propio saldo de vacaciones
router.get('/mi-saldo', verificarToken, async (req, res) => {
  try {
    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado) return res.status(404).json({ mensaje: 'Tu usuario no tiene un empleado vinculado' });

    const empleadoCompleto = await empleadoModel.buscarPorId(empleado.id);
    const saldo = await vacacionModel.obtenerSaldoEmpleado(empleado.id, empleadoCompleto.fecha_ingreso, empleadoCompleto.dias_vacaciones_fijos);
    res.json(saldo);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al calcular el saldo de vacaciones' });
  }
});

// GET /api/vacaciones/saldo/:empleadoId -> saldo de OTRO empleado (ficha, jefes, RRHH)
router.get('/saldo/:empleadoId', verificarToken, requierePermiso('vacaciones.ver'), async (req, res) => {
  try {
    const empleadoId = Number(req.params.empleadoId);
    const empleado = await empleadoModel.buscarPorId(empleadoId);
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado' });

    if (!ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
      const esPropio = miEmpleado && miEmpleado.id === empleadoId;
      const esDeSuEquipo = idsLiderados.includes(empleado.departamento_id);
      if (!esPropio && !esDeSuEquipo) {
        return res.status(403).json({ mensaje: 'No tienes permiso para ver el saldo de este empleado' });
      }
    }

    const saldo = await vacacionModel.obtenerSaldoEmpleado(empleadoId, empleado.fecha_ingreso, empleado.dias_vacaciones_fijos);
    res.json(saldo);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al calcular el saldo de vacaciones' });
  }
});

// GET /api/vacaciones
router.get('/', verificarToken, requierePermiso('vacaciones.ver'), async (req, res) => {
  try {
    if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
      return res.json(await vacacionModel.listarTodas());
    }

    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    if (idsLiderados.length > 0) {
      return res.json(await vacacionModel.listarPorDepartamentos(idsLiderados));
    }

    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado) return res.json([]);
    return res.json(await vacacionModel.listarPorEmpleado(empleado.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener las solicitudes de vacaciones' });
  }
});

// GET /api/vacaciones/empleado/:empleadoId -> historial de UN empleado (ficha)
router.get('/empleado/:empleadoId', verificarToken, requierePermiso('vacaciones.ver'), async (req, res) => {
  try {
    const empleadoId = Number(req.params.empleadoId);

    if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
      return res.json(await vacacionModel.listarPorEmpleado(empleadoId));
    }

    const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (miEmpleado && miEmpleado.id === empleadoId) {
      return res.json(await vacacionModel.listarPorEmpleado(empleadoId));
    }

    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    const empleado = await empleadoModel.buscarPorId(empleadoId);
    if (empleado && idsLiderados.includes(empleado.departamento_id)) {
      return res.json(await vacacionModel.listarPorEmpleado(empleadoId));
    }

    return res.status(403).json({ mensaje: 'No tienes permiso para ver el historial de este empleado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el historial de vacaciones' });
  }
});

// GET /api/vacaciones/:id
router.get('/:id', verificarToken, requierePermiso('vacaciones.ver'), async (req, res) => {
  try {
    const solicitud = await vacacionModel.buscarPorId(req.params.id);
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

    if (!ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      const esDeSuEquipo = idsLiderados.includes(solicitud.departamento_id);
      const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
      const esPropia = empleado && empleado.id === solicitud.empleado_id;
      if (!esDeSuEquipo && !esPropia) {
        return res.status(403).json({ mensaje: 'No tienes permiso para ver esta solicitud' });
      }
    }

    res.json(solicitud);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener la solicitud' });
  }
});

// feriadosSet: Set de fechas "YYYY-MM-DD" a excluir, además de sábados y domingos.
// NOTA: el cumpleaños del empleado NO se excluye aquí. Si cae dentro del rango
// de vacaciones que está solicitando, se pierde el beneficio del día libre y
// cuenta como un día de vacaciones normal (el beneficio solo aplica cuando el
// cumpleaños cae en un día que NO está pidiendo como vacaciones).
function contarDiasLaborables(fechaInicio, fechaFin, feriadosSet = new Set()) {
  let total = 0;
  const cursor = new Date(`${fechaInicio}T00:00:00`);
  const fin = new Date(`${fechaFin}T00:00:00`);

  while (cursor <= fin) {
    const diaSemana = cursor.getDay(); // 0=domingo, 6=sábado
    const fechaISO = cursor.toISOString().substring(0, 10);
    if (diaSemana !== 0 && diaSemana !== 6 && !feriadosSet.has(fechaISO)) total++;
    cursor.setDate(cursor.getDate() + 1);
  }
  return total;
}

// POST /api/vacaciones -> crear
router.post('/', verificarToken, requierePermiso('vacaciones.crear'), async (req, res) => {
  try {
    const { fechaInicio, fechaFin, motivo } = req.body;

    if (!fechaInicio || !fechaFin) {
      return res.status(400).json({ mensaje: 'Las fechas de inicio y fin son obligatorias' });
    }
    if (!fechaEsHoyOFutura(fechaInicio)) {
      return res.status(400).json({ mensaje: 'La fecha de inicio no puede ser anterior a hoy' });
    }
    if (fechaFin < fechaInicio) {
      return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
    }

    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado) {
      return res.status(403).json({ mensaje: 'Tu usuario no tiene un empleado vinculado' });
    }

    const empleadoCompleto = await empleadoModel.buscarPorId(empleado.id);
    const feriadosEnRango = await feriadoModel.listarFechasEnRango(fechaInicio, fechaFin);
    const diasSolicitados = contarDiasLaborables(fechaInicio, fechaFin, feriadosEnRango);
    const saldo = await vacacionModel.obtenerSaldoEmpleado(empleado.id, empleadoCompleto.fecha_ingreso, empleadoCompleto.dias_vacaciones_fijos);

    if (diasSolicitados > saldo.diasDisponibles) {
      return res.status(400).json({
        mensaje: `Solo tienes ${saldo.diasDisponibles} días disponibles y estás solicitando ${diasSolicitados}`
      });
    }

    const conflicto = await disponibilidadModel.existeTraslape(empleado.id, fechaInicio, fechaFin);
    if (conflicto) {
      return res.status(409).json({
        mensaje: `Ya tienes un(a) ${conflicto.tipo} registrado(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa con estas fechas.`
      });
    }

    const id = await vacacionModel.crear({
      empleadoId: empleado.id,
      fechaInicio,
      fechaFin,
      diasSolicitados,
      motivo,
      creadoPorUsuarioId: req.usuario.id
    });

    const correoJefe = await vacacionModel.obtenerCorreoJefeDeEmpleado(empleado.id);
    const correosRRHH = await vacacionModel.obtenerCorreosRRHH();
    const destinatarios = [...new Set([correoJefe, ...correosRRHH].filter(Boolean))];

    await enviarCorreo(
      destinatarios,
      `Nueva solicitud de vacaciones — ${empleado.nombre_completo}`,
      `<p><strong>${empleado.nombre_completo}</strong> (${empleado.departamento_nombre} / ${empleado.puesto_nombre}) solicitó vacaciones.</p>
       <p><strong>Del:</strong> ${fechaInicio} <strong>al:</strong> ${fechaFin} (${diasSolicitados} días laborables)</p>
       <p><strong>Saldo disponible antes de esta solicitud:</strong> ${saldo.diasDisponibles} días</p>
       <p>Ingresa a InforumGo para revisarla.</p>`
    );

    res.status(201).json({ id, diasSolicitados, mensaje: 'Solicitud de vacaciones enviada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear la solicitud de vacaciones' });
  }
});

// PUT /api/vacaciones/:id/estado -> aprobar / rechazar
router.put(
  '/:id/estado',
  verificarToken,
  requierePermiso(req => (req.body.estado === 'Aprobado' ? 'vacaciones.aprobar' : 'vacaciones.rechazar')),
  async (req, res) => {
    try {
      const { estado, comentario } = req.body;
      if (!['Aprobado', 'Rechazado'].includes(estado)) {
        return res.status(400).json({ mensaje: 'Estado inválido' });
      }

      const solicitud = await vacacionModel.buscarPorId(req.params.id);
      if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

      if (solicitud.creado_por_usuario_id === req.usuario.id) {
        return res.status(403).json({ mensaje: 'No puedes aprobar o rechazar tu propia solicitud. Debe hacerlo otro usuario de RRHH o Administración.' });
      }

      if (!ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
        const idsLiderados = await departamentosLideradosPor(req.usuario.id);
        if (!idsLiderados.includes(solicitud.departamento_id)) {
          return res.status(403).json({ mensaje: 'Solo puedes aprobar o rechazar solicitudes de tu propio departamento' });
        }
      }

      // Al aprobar, se revalida el saldo (por si aprobaron otra solicitud de por medio)
      if (estado === 'Aprobado') {
        const saldo = await vacacionModel.obtenerSaldoEmpleado(solicitud.empleado_id, solicitud.fecha_ingreso, solicitud.dias_vacaciones_fijos);
        if (solicitud.dias_solicitados > saldo.diasDisponibles) {
          return res.status(409).json({
            mensaje: `Ya no hay saldo suficiente: disponible ${saldo.diasDisponibles} días, la solicitud pide ${solicitud.dias_solicitados}`
          });
        }
        const conflicto = await disponibilidadModel.existeTraslape(
          solicitud.empleado_id, solicitud.fecha_inicio, solicitud.fecha_fin, { tabla: 'vacaciones', id: solicitud.id }
        );
        if (conflicto) {
          return res.status(409).json({
            mensaje: `No se puede aprobar: ya existe un(a) ${conflicto.tipo} activo(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa.`
          });
        }
      }      

      await vacacionModel.actualizarEstado(req.params.id, estado, req.usuario.id, comentario);

      const correoEmpleado = await vacacionModel.obtenerCorreoUsuarioDelEmpleado(solicitud.empleado_id);
      if (correoEmpleado) {
        const colorEstado = estado === 'Aprobado' ? '#2FAE6E' : '#E15B5B';
        await enviarCorreo(
          [correoEmpleado],
          `Tu solicitud de vacaciones fue ${estado}`,
          `<p>Hola ${solicitud.nombre_completo},</p>
           <p>Tu solicitud de vacaciones del <strong>${solicitud.fecha_inicio}</strong> al <strong>${solicitud.fecha_fin}</strong>
           (${solicitud.dias_solicitados} días) fue <strong style="color:${colorEstado}">${estado}</strong>.</p>
           ${estado === 'Aprobado' ? `<p>Debes regresar a laborar el <strong>${solicitud.fecha_fin}</strong>.</p>` : ''}
           ${comentario ? `<p><strong>Comentario:</strong> ${comentario}</p>` : ''}
           <p>Ingresa a InforumGo para más detalles.</p>`
        );
      }

      res.json({ mensaje: `Solicitud ${estado.toLowerCase()} correctamente` });
    } catch (err) {
      console.error(err);
      res.status(500).json({ mensaje: 'Error al actualizar la solicitud' });
    }
  }
);

// PUT /api/vacaciones/:id -> editar (solo si sigue Pendiente y es propia)
router.put('/:id', verificarToken, requierePermiso('vacaciones.editar'), async (req, res) => {
  try {
    const { fechaInicio, fechaFin, motivo } = req.body;

    if (!fechaInicio || !fechaFin) {
      return res.status(400).json({ mensaje: 'Las fechas de inicio y fin son obligatorias' });
    }
    if (!fechaEsHoyOFutura(fechaInicio)) {
      return res.status(400).json({ mensaje: 'La fecha de inicio no puede ser anterior a hoy' });
    }
    if (fechaFin < fechaInicio) {
      return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
    }

    const solicitud = await vacacionModel.buscarPorId(req.params.id);
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

    if (solicitud.estado !== 'Pendiente') {
      return res.status(409).json({ mensaje: 'Solo se pueden editar solicitudes en estado Pendiente' });
    }

    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado || empleado.id !== solicitud.empleado_id) {
      return res.status(403).json({ mensaje: 'Solo puedes editar tus propias solicitudes' });
    }

    const feriadosEnRango = await feriadoModel.listarFechasEnRango(fechaInicio, fechaFin);
    const diasSolicitados = contarDiasLaborables(fechaInicio, fechaFin, feriadosEnRango);
    const saldo = await vacacionModel.obtenerSaldoEmpleado(empleado.id, solicitud.fecha_ingreso, solicitud.dias_vacaciones_fijos);
    if (diasSolicitados > saldo.diasDisponibles) {
      return res.status(400).json({
        mensaje: `Solo tienes ${saldo.diasDisponibles} días disponibles y estás solicitando ${diasSolicitados}`
      });
    }

    const conflicto = await disponibilidadModel.existeTraslape(
      empleado.id, fechaInicio, fechaFin, { tabla: 'vacaciones', id: req.params.id }
    );
    if (conflicto) {
      return res.status(409).json({
        mensaje: `Ya tienes un(a) ${conflicto.tipo} registrado(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa con estas fechas.`
      });
    }

    await vacacionModel.actualizar(req.params.id, { fechaInicio, fechaFin, diasSolicitados, motivo });
    res.json({ mensaje: 'Solicitud actualizada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar la solicitud' });
  }
});

// DELETE /api/vacaciones/:id (solo si sigue Pendiente y es propia, salvo Admin/RRHH)
router.delete('/:id', verificarToken, requierePermiso('vacaciones.eliminar'), async (req, res) => {
  try {
    const solicitud = await vacacionModel.buscarPorId(req.params.id);
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

    if (solicitud.estado !== 'Pendiente') {
      return res.status(409).json({ mensaje: 'Solo se pueden eliminar solicitudes en estado Pendiente' });
    }

    const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    const esPropia = miEmpleado && miEmpleado.id === solicitud.empleado_id;

    if (!ROLES_VEN_TODO.includes(req.usuario.rolNombre) && !esPropia) {
      return res.status(403).json({ mensaje: 'Solo puedes eliminar tus propias solicitudes' });
    }

    await vacacionModel.eliminar(req.params.id);

    if (!esPropia) {
      const correoEmpleado = await vacacionModel.obtenerCorreoUsuarioDelEmpleado(solicitud.empleado_id);
      if (correoEmpleado) {
        await enviarCorreo(
          [correoEmpleado],
          'Tu solicitud de vacaciones fue eliminada',
          `<p>Hola ${solicitud.nombre_completo},</p>
           <p>Tu solicitud de vacaciones del <strong>${solicitud.fecha_inicio}</strong> al <strong>${solicitud.fecha_fin}</strong> fue eliminada por un administrador.</p>
           <p>Si tienes dudas sobre esto, contacta a RRHH.</p>`
        );
      }
    }

    res.json({ mensaje: 'Solicitud eliminada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar la solicitud' });
  }
});

module.exports = router;