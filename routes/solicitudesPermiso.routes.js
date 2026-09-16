const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const solicitudModel = require('../models/solicitudPermiso.model');
const departamentoModel = require('../models/departamento.model');
const disponibilidadModel = require('../models/disponibilidad.model');
const empleadoModel = require('../models/empleado.model');
const { obtenerEmpleadoDeUsuario } = require('../models/usuario.model');
const { enviarCorreo } = require('../utils/mailer');
const { fechaEsHoyOFutura } = require('../utils/validarFechas');

const router = express.Router();

const ROLES_VEN_TODO = ['Admin', 'RRHH'];

// Devuelve los IDs de departamento que este usuario lidera como jefe de área.
async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

function formatearFecha(fecha) {
  return new Date(fecha).toISOString().substring(0, 10);
}

// GET /api/solicitudes-permiso/mi-perfil-empleado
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

// GET /api/solicitudes-permiso
// - Admin / RRHH: ven todas las solicitudes.
// - Jefe de área: ven solo las solicitudes de los departamentos que lideran.
// - Empleado / Comercial: ven solo sus propias solicitudes.
router.get('/', verificarToken, requierePermiso('permisos.ver'), async (req, res) => {
  try {
    if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
      return res.json(await solicitudModel.listarTodas());
    }

    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    if (idsLiderados.length > 0) {
      return res.json(await solicitudModel.listarPorDepartamentos(idsLiderados));
    }

    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado) return res.json([]);
    return res.json(await solicitudModel.listarPorEmpleado(empleado.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener las solicitudes' });
  }
});

// GET /api/solicitudes-permiso/empleado/:empleadoId -> historial de UN empleado
// (se usa en la ficha del empleado). Debe ir ANTES de GET /:id.
router.get('/empleado/:empleadoId', verificarToken, requierePermiso('permisos.ver'), async (req, res) => {
  try {
    const empleadoId = Number(req.params.empleadoId);

    if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
      return res.json(await solicitudModel.listarPorEmpleado(empleadoId));
    }

    // El propio empleado viendo su propio historial
    const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (miEmpleado && miEmpleado.id === empleadoId) {
      return res.json(await solicitudModel.listarPorEmpleado(empleadoId));
    }

    // Un Jefe de área solo puede ver el historial de alguien de su equipo
    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    const empleado = await empleadoModel.buscarPorId(empleadoId);
    if (empleado && idsLiderados.includes(empleado.departamento_id)) {
      return res.json(await solicitudModel.listarPorEmpleado(empleadoId));
    }

    return res.status(403).json({ mensaje: 'No tienes permiso para ver el historial de este empleado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el historial de solicitudes' });
  }
});

// GET /api/solicitudes-permiso/:id
router.get('/:id', verificarToken, requierePermiso('permisos.ver'), async (req, res) => {
  try {
    const solicitud = await solicitudModel.buscarPorId(req.params.id);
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

// POST /api/solicitudes-permiso -> crear
router.post('/', verificarToken, requierePermiso('permisos.crear'), async (req, res) => {
  try {
    const { fechaInicio, fechaFin, horario, motivo, comentario } = req.body;

    if (!fechaInicio || !fechaFin || !horario || !motivo) {
      return res.status(400).json({ mensaje: 'Todos los campos son obligatorios' });
    }

    const MOTIVOS_VALIDOS = ['Enfermedad', 'Familiar o Personal', 'Home Office', 'Especial', 'Sin Justificación', 'Sin goce de sueldo'];
    if (!MOTIVOS_VALIDOS.includes(motivo)) {
      return res.status(400).json({ mensaje: 'Motivo inválido' });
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

    const conflicto = await disponibilidadModel.existeTraslape(empleado.id, fechaInicio, fechaFin);
    if (conflicto) {
      return res.status(409).json({
        mensaje: `Ya tienes un(a) ${conflicto.tipo} registrado(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa con estas fechas.`
      });
    }

    const id = await solicitudModel.crear({
      empleadoId: empleado.id,
      fechaInicio,
      fechaFin,
      horario,
      motivo,
      comentario,
      creadoPorUsuarioId: req.usuario.id
    });

    // ---- Notificar por correo al jefe del departamento y a RRHH ----
    const correoJefe = await solicitudModel.obtenerCorreoJefeDeEmpleado(empleado.id);
    const correosRRHH = await solicitudModel.obtenerCorreosRRHH();
    const destinatarios = [...new Set([correoJefe, ...correosRRHH].filter(Boolean))];

    await enviarCorreo(
      destinatarios,
      `Nueva solicitud de permiso — ${empleado.nombre_completo}`,
      `<p><strong>${empleado.nombre_completo}</strong> (${empleado.departamento_nombre} / ${empleado.puesto_nombre}) solicitó un permiso.</p>
       <p><strong>Del:</strong> ${fechaInicio} <strong>al:</strong> ${fechaFin}</p>
       <p><strong>Horario:</strong> ${horario}</p>
       <p><strong>Motivo:</strong> ${motivo}</p>
       <p>Ingresa a InforumGo para revisarla.</p>`
    );

    res.status(201).json({ id, mensaje: 'Solicitud enviada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear la solicitud' });
  }
});

// PUT /api/solicitudes-permiso/:id/estado -> aprobar / rechazar
router.put(
  '/:id/estado',
  verificarToken,
  requierePermiso(req => (req.body.estado === 'Aprobado' ? 'permisos.aprobar' : 'permisos.rechazar')),
  async (req, res) => {
    try {
      const { estado, comentario } = req.body;

      if (!['Aprobado', 'Rechazado'].includes(estado)) {
        return res.status(400).json({ mensaje: 'Estado inválido' });
      }

      const solicitud = await solicitudModel.buscarPorId(req.params.id);
      if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

      // Nadie puede aprobar/rechazar su propia solicitud, sin importar el rol.
      if (solicitud.creado_por_usuario_id === req.usuario.id) {
        return res.status(403).json({ mensaje: 'No puedes aprobar o rechazar tu propia solicitud. Debe hacerlo otro usuario de RRHH o Administración.' });
      }

      // Un Jefe de área solo puede aprobar/rechazar solicitudes de SU equipo.
      // Admin y RRHH pueden hacerlo sobre cualquier departamento.
      if (!ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
        const idsLiderados = await departamentosLideradosPor(req.usuario.id);
        if (!idsLiderados.includes(solicitud.departamento_id)) {
          return res.status(403).json({ mensaje: 'Solo puedes aprobar o rechazar solicitudes de tu propio departamento' });
        }
      }

      if (estado === 'Aprobado') {
        const conflicto = await disponibilidadModel.existeTraslape(
          solicitud.empleado_id, solicitud.fecha_inicio, solicitud.fecha_fin, { tabla: 'permiso', id: solicitud.id }
        );
        if (conflicto) {
          return res.status(409).json({
            mensaje: `No se puede aprobar: ya existe un(a) ${conflicto.tipo} activo(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa.`
          });
        }
      }

      await solicitudModel.actualizarEstado(req.params.id, estado, req.usuario.id, comentario);

      // ---- Notificar por correo al empleado ----
      const correoEmpleado = await solicitudModel.obtenerCorreoUsuarioDelEmpleado(solicitud.empleado_id);

      if (correoEmpleado) {
        const colorEstado = estado === 'Aprobado' ? '#2FAE6E' : '#E15B5B';
        await enviarCorreo(
          [correoEmpleado],
          `Tu solicitud de permiso fue ${estado}`,
          `<p>Hola ${solicitud.nombre_completo},</p>
           <p>Tu solicitud de permiso del <strong>${solicitud.fecha_inicio}</strong> al <strong>${solicitud.fecha_fin}</strong>
           fue <strong style="color:${colorEstado}">${estado}</strong>.</p>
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

// PUT /api/solicitudes-permiso/:id -> editar (solo si sigue Pendiente y es propia)
router.put('/:id', verificarToken, requierePermiso('permisos.editar'), async (req, res) => {
  try {
    const { fechaInicio, fechaFin, horario, motivo, comentario } = req.body;

    if (!fechaInicio || !fechaFin || !horario || !motivo) {
      return res.status(400).json({ mensaje: 'Todos los campos son obligatorios' });
    }

    if (!fechaEsHoyOFutura(fechaInicio)) {
      return res.status(400).json({ mensaje: 'La fecha de inicio no puede ser anterior a hoy' });
    }

    if (fechaFin < fechaInicio) {
      return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
    }

    const solicitud = await solicitudModel.buscarPorId(req.params.id);
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

    if (solicitud.estado !== 'Pendiente') {
      return res.status(409).json({ mensaje: 'Solo se pueden editar solicitudes en estado Pendiente' });
    }

    // Solo el dueño de la solicitud puede editar su contenido — ni siquiera
    // Admin o RRHH pueden modificar los datos de la solicitud de otra persona
    // (sí pueden aprobarla/rechazarla o eliminarla, pero no editar su contenido).
    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado || empleado.id !== solicitud.empleado_id) {
      return res.status(403).json({ mensaje: 'Solo puedes editar tus propias solicitudes' });
    }

    const conflicto = await disponibilidadModel.existeTraslape(
      solicitud.empleado_id, fechaInicio, fechaFin, { tabla: 'permiso', id: req.params.id }
    );
    if (conflicto) {
      return res.status(409).json({
        mensaje: `Ya tienes un(a) ${conflicto.tipo} registrado(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa con estas fechas.`
      });
    }

    await solicitudModel.actualizar(req.params.id, { fechaInicio, fechaFin, horario, motivo, comentario });
    res.json({ mensaje: 'Solicitud actualizada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar la solicitud' });
  }
});

// DELETE /api/solicitudes-permiso/:id (solo si sigue Pendiente y es propia, salvo Admin/RRHH)
router.delete('/:id', verificarToken, requierePermiso('permisos.eliminar'), async (req, res) => {
  try {
    const solicitud = await solicitudModel.buscarPorId(req.params.id);
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

    if (solicitud.estado !== 'Pendiente') {
      return res.status(409).json({ mensaje: 'Solo se pueden eliminar solicitudes en estado Pendiente' });
    }

    const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    const esPropia = miEmpleado && miEmpleado.id === solicitud.empleado_id;

    if (!ROLES_VEN_TODO.includes(req.usuario.rolNombre) && !esPropia) {
      return res.status(403).json({ mensaje: 'Solo puedes eliminar tus propias solicitudes' });
    }

    await solicitudModel.eliminar(req.params.id);

    // Si quien elimina NO es el dueño (ej. Admin/RRHH limpiando una solicitud
    // ajena), se le avisa por correo — para que nunca desaparezca en silencio.
    if (!esPropia) {
      const correoEmpleado = await solicitudModel.obtenerCorreoUsuarioDelEmpleado(solicitud.empleado_id);
      if (correoEmpleado) {
        await enviarCorreo(
          [correoEmpleado],
          'Tu solicitud de permiso fue eliminada',
          `<p>Hola ${solicitud.nombre_completo},</p>
           <p>Tu solicitud de permiso del <strong>${solicitud.fecha_inicio}</strong> al <strong>${solicitud.fecha_fin}</strong> fue eliminada por un administrador.</p>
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