const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const { validarFechasLaborables, validarHorarioPermiso } = require('../utils/horarioLaboral');
const solicitudModel = require('../models/solicitudPermiso.model');
const departamentoModel = require('../models/departamento.model');
const empleadoModel = require('../models/empleado.model');
const disponibilidadModel = require('../models/disponibilidad.model');
const { obtenerEmpleadoDeUsuario } = require('../models/usuario.model');
const { enviarCorreo } = require('../utils/mailer');
const { fechaEsHoyOFutura } = require('../utils/validarFechas');
const { enlaceFront, botonEnlaceHtml } = require('../utils/enlaces');
const destinatarioModel = require('../models/destinatarioSolicitud.model');
const { avisarResultadoADestinatarios } = require('../utils/destinatariosCorreo');
const { avisarCancelacion } = require('../utils/avisoCancelacion');
const { empleadosAsignables } = require('../utils/empleadosAsignables');

const { fechaCorta } = require('../utils/formatoFecha');
const { validarFechasNoFeriado } = require('../utils/feriadosSolicitud');
const router = express.Router();

const MOTIVOS_VALIDOS = ['Enfermedad', 'Familiar o Personal', 'Home Office', 'Especial', 'Sin Justificación', 'Sin goce de sueldo', 'Otro'];
const OTRO_MAX = 100;

// Valida el motivo. Con "Otro" hay que especificar cuál (texto libre); con cualquier otro motivo no se guarda texto.
// Devuelve { error } o { otro } (el texto a guardar, o null).
function validarMotivo(motivo, motivoOtro) {
  if (!MOTIVOS_VALIDOS.includes(motivo)) return { error: 'Motivo inválido' };
  if (motivo !== 'Otro') return { otro: null };

  const texto = (motivoOtro || '').trim();
  if (!texto) return { error: 'Especifica el motivo del permiso' };
  if (texto.length > OTRO_MAX) return { error: `El motivo no puede superar los ${OTRO_MAX} caracteres` };
  return { otro: texto };
}

function escaparHtml(texto) {
  return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// En vez de comparar el nombre del rol, se revisa un permiso — así
// cualquier rol (con el nombre que sea) puede tener acceso a toda la
// empresa, sin necesitar cambios de código.
function veTodaLaEmpresa(req) {
  return (req.usuario.permisos || []).includes('general.ver_toda_empresa');
}

// Permiso propio para eliminar solicitudes ajenas fuera del departamento que
// se lidera (antes esto se colaba a través de "general.ver_toda_empresa",
// que en realidad es solo para VER, no para eliminar).
function puedeEliminarAjenas(req) {
  return (req.usuario.permisos || []).includes('permisos.eliminar_ajenas');
}

function formatearFecha(fecha) {
  return fechaCorta(fecha); // DD/MM/AAAA
}

async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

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

router.get('/', verificarToken, requierePermiso('permisos.ver'), async (req, res) => {
  try {
    if (veTodaLaEmpresa(req)) {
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

// ---------- Asignar permisos (permiso "permisos.asignar") ----------
// Quien lidera departamentos asigna a los empleados activos de esos departamentos; quien ve toda la empresa, a cualquiera.
// Nadie se asigna a sí mismo. El permiso se crea ya APROBADO (sin pasar por aprobación), queda registrado quién lo asignó y no
// afecta ningún saldo. Se pueden asignar desde hoy en adelante (no fechas pasadas).

// GET /api/solicitudes-permiso/asignables -> empleados a los que puede asignar
// IMPORTANTE: va ANTES de GET /:id, o Express confunde "asignables" con un ID de solicitud.
router.get('/asignables', verificarToken, requierePermiso('permisos.asignar'), async (req, res) => {
  try {
    const { lista } = await empleadosAsignables(req);
    res.json(lista.map(e => ({
      id: e.id, codigo: e.codigo, nombre_completo: e.nombre_completo, departamento_id: e.departamento_id,
      departamento_nombre: e.departamento_nombre, puesto_nombre: e.puesto_nombre
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los empleados' });
  }
});

// POST /api/solicitudes-permiso/asignar  { empleadoId, fechaInicio, fechaFin, horaInicio, horaFin, motivo, motivoOtro?, comentario? }
router.post('/asignar', verificarToken, requierePermiso('permisos.asignar'), async (req, res) => {
  try {
    const { empleadoId, fechaInicio, fechaFin, horaInicio, horaFin, motivo, motivoOtro, comentario } = req.body;
    if (!empleadoId || !fechaInicio || !fechaFin || !horaInicio || !horaFin || !motivo) {
      return res.status(400).json({ mensaje: 'Selecciona al empleado y completa las fechas, el horario y el motivo' });
    }

    const { miEmpleadoId, lista } = await empleadosAsignables(req);
    if (miEmpleadoId !== null && Number(empleadoId) === miEmpleadoId) {
      return res.status(403).json({ mensaje: 'No puedes asignarte un permiso a ti mismo. Debe hacerlo otro usuario con ese permiso.' });
    }
    const empleado = lista.find(e => e.id === Number(empleadoId));
    if (!empleado) {
      return res.status(403).json({ mensaje: 'Solo puedes asignar permisos a empleados activos de tu equipo' });
    }

    const validacionMotivo = validarMotivo(motivo, motivoOtro);
    if (validacionMotivo.error) return res.status(400).json({ mensaje: validacionMotivo.error });

    if (!fechaEsHoyOFutura(fechaInicio)) return res.status(400).json({ mensaje: 'La fecha de inicio no puede ser anterior a hoy' });
    if (fechaFin < fechaInicio) return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
    const errorFechas = validarFechasLaborables(fechaInicio, fechaFin);
    if (errorFechas) return res.status(400).json({ mensaje: errorFechas });
    const errorFeriado = await validarFechasNoFeriado(fechaInicio, fechaFin);
    if (errorFeriado) return res.status(400).json({ mensaje: errorFeriado });
    const validacionHorario = validarHorarioPermiso(horaInicio, horaFin);
    if (validacionHorario.error) return res.status(400).json({ mensaje: validacionHorario.error });
    const horario = validacionHorario.horario;

    const conflicto = await disponibilidadModel.existeTraslape(empleado.id, fechaInicio, fechaFin);
    if (conflicto) {
      return res.status(409).json({
        mensaje: `${empleado.nombre_completo} ya tiene un(a) ${conflicto.tipo} registrado(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa con estas fechas.`
      });
    }

    const comentarioTexto = String(comentario || '').trim().slice(0, 255) || null;
    const id = await solicitudModel.crearAsignada({
      empleadoId: empleado.id, fechaInicio, fechaFin, horario, motivo, motivoOtro: validacionMotivo.otro,
      comentario: comentarioTexto, asignadoPorUsuarioId: req.usuario.id
    });

    // Aviso (nunca impide que la asignación quede guardada)
    try {
      const correoEmpleado = await solicitudModel.obtenerCorreoUsuarioDelEmpleado(empleado.id);
      const correoJefe = await solicitudModel.obtenerCorreoJefeDeEmpleado(empleado.id);
      const correosRRHH = await solicitudModel.obtenerCorreosRRHH();
      const destinatarios = [...new Set([correoEmpleado, correoJefe, ...correosRRHH].filter(Boolean))];
      if (destinatarios.length > 0) {
        await enviarCorreo(
          destinatarios,
          `Permiso asignado — ${empleado.nombre_completo}`,
          `<p>Se le asignó un permiso a <strong>${escaparHtml(empleado.nombre_completo)}</strong> (${escaparHtml(empleado.departamento_nombre)}).</p>
           <p><strong>Del:</strong> ${fechaCorta(fechaInicio)} <strong>al:</strong> ${fechaCorta(fechaFin)}</p>
           <p><strong>Horario:</strong> ${horario}</p>
           <p><strong>Motivo:</strong> ${validacionMotivo.otro ? 'Otro: ' + escaparHtml(validacionMotivo.otro) : motivo}</p>
           ${comentarioTexto ? `<p><strong>Comentario:</strong> ${escaparHtml(comentarioTexto)}</p>` : ''}
           <p>Ya está aprobado. No afecta el saldo de vacaciones.</p>
           ${botonEnlaceHtml(enlaceFront('/rrhh/permisos/' + id), 'Ver permiso')}`
        );
      }
    } catch (errCorreo) {
      console.error('No se pudo avisar la asignación del permiso:', errCorreo.message);
    }

    res.status(201).json({ id, mensaje: `Permiso asignado a ${empleado.nombre_completo}: queda aprobado y registrado` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al asignar el permiso' });
  }
});

router.get('/empleado/:empleadoId', verificarToken, requierePermiso('permisos.ver'), async (req, res) => {
  try {
    const empleadoId = Number(req.params.empleadoId);

    if (veTodaLaEmpresa(req)) {
      return res.json(await solicitudModel.listarPorEmpleado(empleadoId));
    }

    const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (miEmpleado && miEmpleado.id === empleadoId) {
      return res.json(await solicitudModel.listarPorEmpleado(empleadoId));
    }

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

router.get('/:id', verificarToken, async (req, res) => {
  try {
    // Los destinatarios fijos de solicitudes pueden abrirla (solo lectura) aunque su rol no tenga el permiso de ver.
    const copiado = await destinatarioModel.esDestinatario(req.usuario.id);
    if (!copiado && !(req.usuario.permisos || []).includes('permisos.ver')) {
      return res.status(403).json({ mensaje: 'No tienes permiso para realizar esta acción' });
    }

    const solicitud = await solicitudModel.buscarPorId(req.params.id);
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

    if (!copiado && !veTodaLaEmpresa(req)) {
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

router.post('/', verificarToken, requierePermiso('permisos.crear'), async (req, res) => {
  try {
    const { fechaInicio, fechaFin, horaInicio, horaFin, motivo, motivoOtro, comentario } = req.body;

    if (!fechaInicio || !fechaFin || !horaInicio || !horaFin || !motivo) {
      return res.status(400).json({ mensaje: 'Todos los campos son obligatorios' });
    }

    const validacionMotivo = validarMotivo(motivo, motivoOtro);
    if (validacionMotivo.error) {
      return res.status(400).json({ mensaje: validacionMotivo.error });
    }

    if (!fechaEsHoyOFutura(fechaInicio)) {
      return res.status(400).json({ mensaje: 'La fecha de inicio no puede ser anterior a hoy' });
    }

    if (fechaFin < fechaInicio) {
      return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
    }

    const errorFechas = validarFechasLaborables(fechaInicio, fechaFin);
    if (errorFechas) {
      return res.status(400).json({ mensaje: errorFechas });
    }
    const errorFeriado = await validarFechasNoFeriado(fechaInicio, fechaFin);
    if (errorFeriado) {
      return res.status(400).json({ mensaje: errorFeriado });
    }
    const validacionHorario = validarHorarioPermiso(horaInicio, horaFin);
    if (validacionHorario.error) {
      return res.status(400).json({ mensaje: validacionHorario.error });
    }
    const horario = validacionHorario.horario; // texto como se guarda y se muestra: "8:00 AM - 5:00 PM"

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
      motivoOtro: validacionMotivo.otro,
      comentario,
      creadoPorUsuarioId: req.usuario.id
    });

    const correoJefe = await solicitudModel.obtenerCorreoJefeDeEmpleado(empleado.id);
    const correosRRHH = await solicitudModel.obtenerCorreosRRHH();
    const destinatarios = [...new Set([correoJefe, ...correosRRHH].filter(Boolean))];

    await enviarCorreo(
      destinatarios,
      `Nueva solicitud de permiso — ${empleado.nombre_completo}`,
      `<p><strong>${empleado.nombre_completo}</strong> (${empleado.departamento_nombre} / ${empleado.puesto_nombre}) solicitó un permiso.</p>
       <p><strong>Del:</strong> ${fechaCorta(fechaInicio)} <strong>al:</strong> ${fechaCorta(fechaFin)}</p>
       <p><strong>Horario:</strong> ${horario}</p>
       <p><strong>Motivo:</strong> ${validacionMotivo.otro ? 'Otro: ' + escaparHtml(validacionMotivo.otro) : motivo}</p>
       <p>Ingresa a InforumGo para revisarla.</p>
       ${botonEnlaceHtml(enlaceFront('/rrhh/permisos/' + id), 'Revisar solicitud')}`
    );

    res.status(201).json({ id, mensaje: 'Solicitud enviada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear la solicitud' });
  }
});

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

      if (solicitud.creado_por_usuario_id === req.usuario.id) {
        return res.status(403).json({ mensaje: 'No puedes aprobar o rechazar tu propia solicitud. Debe hacerlo otro usuario de RRHH o Administración.' });
      }

      if (!veTodaLaEmpresa(req)) {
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

      const correoEmpleado = await solicitudModel.obtenerCorreoUsuarioDelEmpleado(solicitud.empleado_id);

      if (correoEmpleado) {
        const colorEstado = estado === 'Aprobado' ? '#2FAE6E' : '#E15B5B';
        await enviarCorreo(
          [correoEmpleado],
          `Tu solicitud de permiso fue ${estado}`,
          `<p>Hola ${solicitud.nombre_completo},</p>
           <p>Tu solicitud de permiso del <strong>${fechaCorta(solicitud.fecha_inicio)}</strong> al <strong>${fechaCorta(solicitud.fecha_fin)}</strong>
           fue <strong style="color:${colorEstado}">${estado}</strong>.</p>
           ${comentario ? `<p><strong>Comentario:</strong> ${comentario}</p>` : ''}
           <p>Ingresa a InforumGo para más detalles.</p>
           ${botonEnlaceHtml(enlaceFront('/rrhh/permisos/' + req.params.id), 'Ver mi solicitud')}`
        );
      }

      // Los destinatarios fijos de solicitudes también se enteran del resultado
      await avisarResultadoADestinatarios({ enviarCorreo, modelo: solicitudModel }, {
        ruta: '/rrhh/permisos/' + req.params.id, correoEmpleado,
        titulo: 'La solicitud de permiso', nombre: solicitud.nombre_completo,
        fechaInicio: solicitud.fecha_inicio, fechaFin: solicitud.fecha_fin, estado, comentario
      });

      res.json({ mensaje: `Solicitud ${estado.toLowerCase()} correctamente` });
    } catch (err) {
      console.error(err);
      res.status(500).json({ mensaje: 'Error al actualizar la solicitud' });
    }
  }
);

// PUT /api/permisos/:id/cancelar  { motivo } -> cancela (revierte) el permiso ya aprobado, solo para dejar historial.
// No devuelve días ni cambia saldos. Se puede hacer aunque la fecha ya haya pasado (por ejemplo, una equivocación en la fecha):
// al quedar "Cancelada" las fechas se liberan y se puede registrar de nuevo con los datos correctos.
const MAX_MOTIVO_CANCELACION = 500;
router.put('/:id/cancelar', verificarToken, requierePermiso('permisos.cancelar'), async (req, res) => {
  try {
    const motivo = String(req.body.motivo || '').trim();
    if (!motivo) return res.status(400).json({ mensaje: 'El motivo es obligatorio' });
    if (motivo.length > MAX_MOTIVO_CANCELACION) {
      return res.status(400).json({ mensaje: `El motivo no puede pasar de ${MAX_MOTIVO_CANCELACION} caracteres` });
    }

    const solicitud = await solicitudModel.buscarPorId(req.params.id);
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

    // Lo propio: si lo pidió el empleado, quien lo creó; si lo ASIGNÓ otra persona, la creó quien asignó (que sí puede corregirlo)
    // y lo propio es que el empleado sea quien está gestionando.
    let esPropia = solicitud.creado_por_usuario_id === req.usuario.id;
    if (solicitud.asignado_por_usuario_id) {
      const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
      esPropia = !!miEmpleado && miEmpleado.id === solicitud.empleado_id;
    }
    if (esPropia) {
      return res.status(403).json({ mensaje: 'No puedes cancelar tu propia solicitud. Debe hacerlo otro usuario de RRHH o Administración.' });
    }
    if (!veTodaLaEmpresa(req)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      if (!idsLiderados.includes(solicitud.departamento_id)) {
        return res.status(403).json({ mensaje: 'Solo puedes cancelar solicitudes de tu propio departamento' });
      }
    }
    if (solicitud.estado !== 'Aprobado') {
      return res.status(409).json({ mensaje: 'Solo se pueden cancelar solicitudes que están aprobadas' });
    }

    const cancelada = await solicitudModel.cancelar(solicitud.id, req.usuario.id, motivo);
    if (!cancelada) {
      return res.status(409).json({ mensaje: 'La solicitud cambió de estado mientras la gestionabas. Recarga la página.' });
    }

    await avisarCancelacion({
      modelo: solicitudModel, enviarCorreo, ruta: '/rrhh/permisos/' + solicitud.id,
      solicitud: solicitud, nombreDe: 'El permiso', motivo
    });

    res.json({ mensaje: 'Permiso cancelado: se conserva en el historial como Cancelada' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al cancelar el permiso' });
  }
});

router.put('/:id', verificarToken, requierePermiso('permisos.editar'), async (req, res) => {
  try {
    const { fechaInicio, fechaFin, horaInicio, horaFin, motivo, motivoOtro, comentario } = req.body;

    if (!fechaInicio || !fechaFin || !horaInicio || !horaFin || !motivo) {
      return res.status(400).json({ mensaje: 'Todos los campos son obligatorios' });
    }

    const validacionMotivo = validarMotivo(motivo, motivoOtro);
    if (validacionMotivo.error) {
      return res.status(400).json({ mensaje: validacionMotivo.error });
    }

    if (!fechaEsHoyOFutura(fechaInicio)) {
      return res.status(400).json({ mensaje: 'La fecha de inicio no puede ser anterior a hoy' });
    }

    if (fechaFin < fechaInicio) {
      return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
    }

    const errorFechas = validarFechasLaborables(fechaInicio, fechaFin);
    if (errorFechas) {
      return res.status(400).json({ mensaje: errorFechas });
    }
    const errorFeriado = await validarFechasNoFeriado(fechaInicio, fechaFin);
    if (errorFeriado) {
      return res.status(400).json({ mensaje: errorFeriado });
    }
    const validacionHorario = validarHorarioPermiso(horaInicio, horaFin);
    if (validacionHorario.error) {
      return res.status(400).json({ mensaje: validacionHorario.error });
    }
    const horario = validacionHorario.horario; // texto como se guarda y se muestra: "8:00 AM - 5:00 PM"

    const solicitud = await solicitudModel.buscarPorId(req.params.id);
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

    if (solicitud.estado !== 'Pendiente') {
      return res.status(409).json({ mensaje: 'Solo se pueden editar solicitudes en estado Pendiente' });
    }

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

    await solicitudModel.actualizar(req.params.id, { fechaInicio, fechaFin, horario, motivo, motivoOtro: validacionMotivo.otro, comentario });
    res.json({ mensaje: 'Solicitud actualizada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar la solicitud' });
  }
});

router.delete('/:id', verificarToken, requierePermiso('permisos.eliminar'), async (req, res) => {
  try {
    const solicitud = await solicitudModel.buscarPorId(req.params.id);
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada' });

    if (solicitud.estado !== 'Pendiente') {
      return res.status(409).json({ mensaje: 'Solo se pueden eliminar solicitudes en estado Pendiente' });
    }

    const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    const esPropia = miEmpleado && miEmpleado.id === solicitud.empleado_id;

    if (!puedeEliminarAjenas(req) && !esPropia) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      if (!idsLiderados.includes(solicitud.departamento_id)) {
        return res.status(403).json({ mensaje: 'Solo puedes eliminar tus propias solicitudes, o las de tu propio departamento' });
      }
    }

    await solicitudModel.eliminar(req.params.id);

    if (!esPropia) {
      const correoEmpleado = await solicitudModel.obtenerCorreoUsuarioDelEmpleado(solicitud.empleado_id);
      if (correoEmpleado) {
        await enviarCorreo(
          [correoEmpleado],
          'Tu solicitud de permiso fue eliminada',
          `<p>Hola ${solicitud.nombre_completo},</p>
           <p>Tu solicitud de permiso del <strong>${fechaCorta(solicitud.fecha_inicio)}</strong> al <strong>${fechaCorta(solicitud.fecha_fin)}</strong> fue eliminada.</p>
           <p>Si tienes dudas sobre esto, contacta a RRHH.</p>
           ${botonEnlaceHtml(enlaceFront('/rrhh/permisos'), 'Ver mis solicitudes', 'verlas')}`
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