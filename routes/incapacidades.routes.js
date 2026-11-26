const express = require('express');
const { v2: cloudinary } = require('cloudinary');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const { validarFechasLaborables, validarHorarioPermiso } = require('../utils/horarioLaboral');
const uploadIncapacidad = require('../middleware/uploadIncapacidad');
const incapacidadModel = require('../models/incapacidad.model');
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

const TIPOS_VALIDOS = ['Enfermedad', 'Accidente laboral', 'Accidente externo', 'Maternidad', 'Otro'];
const OTRO_MAX = 100;

// Con tipo "Otro" hay que especificar cuál (texto libre); con cualquier otro tipo no se guarda texto.
// Devuelve { error } o { otro } (el texto a guardar, o null).
function validarTipo(tipoIncapacidad, tipoOtro) {
  if (!TIPOS_VALIDOS.includes(tipoIncapacidad)) return { error: 'Tipo de incapacidad inválido' };
  if (tipoIncapacidad !== 'Otro') return { otro: null };

  const texto = (tipoOtro || '').trim();
  if (!texto) return { error: 'Especifica el tipo de incapacidad' };
  if (texto.length > OTRO_MAX) return { error: `El tipo no puede superar los ${OTRO_MAX} caracteres` };
  return { otro: texto };
}

function escaparHtml(texto) {
  return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function veTodaLaEmpresa(req) {
  return (req.usuario.permisos || []).includes('general.ver_toda_empresa');
}

// Permiso propio para eliminar incapacidades ajenas fuera del departamento
// que se lidera (antes esto se colaba a través de "general.ver_toda_empresa",
// que en realidad es solo para VER, no para eliminar).
function puedeEliminarAjenas(req) {
  return (req.usuario.permisos || []).includes('incapacidades.eliminar_ajenas');
}

function formatearFecha(fecha) {
  return fechaCorta(fecha); // DD/MM/AAAA
}

async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

async function puedeVerRegistro(req, incapacidad) {
  if (veTodaLaEmpresa(req)) return true;

  const idsLiderados = await departamentosLideradosPor(req.usuario.id);
  if (idsLiderados.includes(incapacidad.departamento_id)) return true;

  const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
  return !!empleado && empleado.id === incapacidad.empleado_id;
}

async function eliminarEvidencia(publicId) {
  if (!publicId) return;
  await cloudinary.uploader.destroy(publicId, { resource_type: 'image', type: 'authenticated' }).catch(() => {});
}

function urlFirmada(publicId) {
  return cloudinary.url(publicId, {
    resource_type: 'image',
    type: 'authenticated',
    sign_url: true,
    secure: true
  });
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

router.get('/', verificarToken, requierePermiso('incapacidades.ver'), async (req, res) => {
  try {
    if (veTodaLaEmpresa(req)) {
      return res.json(await incapacidadModel.listarTodas());
    }

    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    if (idsLiderados.length > 0) {
      return res.json(await incapacidadModel.listarPorDepartamentos(idsLiderados));
    }

    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado) return res.json([]);
    return res.json(await incapacidadModel.listarPorEmpleado(empleado.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener las incapacidades' });
  }
});

// ---------- Asignar incapacidades (permiso "incapacidades.asignar") ----------
// Quien lidera departamentos asigna a los empleados activos de esos departamentos; quien ve toda la empresa, a cualquiera.
// Nadie se asigna a sí mismo. La incapacidad se crea ya APROBADA (sin pasar por aprobación), queda registrado quién la asignó y no
// afecta ningún saldo. Se pueden asignar desde hoy en adelante. La evidencia (PDF o imagen) es opcional al asignar.

// GET /api/incapacidades/asignables -> empleados a los que puede asignar
// IMPORTANTE: va ANTES de GET /:id, o Express confunde "asignables" con un ID.
router.get('/asignables', verificarToken, requierePermiso('incapacidades.asignar'), async (req, res) => {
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

// POST /api/incapacidades/asignar  (multipart) { empleadoId, tipoIncapacidad, tipoOtro?, numeroIncapacidad?, fechaInicio, fechaFin, diagnostico, evidencia? }
router.post('/asignar', verificarToken, requierePermiso('incapacidades.asignar'), (req, res) => {
  uploadIncapacidad.single('evidencia')(req, res, async (err) => {
    if (err) return res.status(400).json({ mensaje: err.message || 'Error al subir el archivo' });

    // Si algo falla después de subir la evidencia, se borra el archivo para no dejarlo huérfano
    const rechazar = async (status, mensaje) => {
      if (req.file) await eliminarEvidencia(req.file.filename);
      return res.status(status).json({ mensaje });
    };

    try {
      const { empleadoId, tipoIncapacidad, tipoOtro, numeroIncapacidad, fechaInicio, fechaFin, diagnostico } = req.body;
      if (!empleadoId || !tipoIncapacidad || !fechaInicio || !fechaFin || !String(diagnostico || '').trim()) {
        return rechazar(400, 'Selecciona al empleado y completa el tipo, las fechas y el diagnóstico');
      }
      const numero = (numeroIncapacidad || '').trim();

      const { miEmpleadoId, lista } = await empleadosAsignables(req);
      if (miEmpleadoId !== null && Number(empleadoId) === miEmpleadoId) {
        return rechazar(403, 'No puedes asignarte una incapacidad a ti mismo. Debe hacerlo otro usuario con ese permiso.');
      }
      const empleado = lista.find(e => e.id === Number(empleadoId));
      if (!empleado) return rechazar(403, 'Solo puedes asignar incapacidades a empleados activos de tu equipo');

      const validacionTipo = validarTipo(tipoIncapacidad, tipoOtro);
      if (validacionTipo.error) return rechazar(400, validacionTipo.error);

      if (!fechaEsHoyOFutura(fechaInicio)) return rechazar(400, 'La fecha de inicio no puede ser anterior a hoy');
      if (fechaFin < fechaInicio) return rechazar(400, 'La fecha fin no puede ser anterior a la fecha inicio');
      const errorFechas = validarFechasLaborables(fechaInicio, fechaFin);
      if (errorFechas) return rechazar(400, errorFechas);
      const errorFeriado = await validarFechasNoFeriado(fechaInicio, fechaFin);
      if (errorFeriado) return rechazar(400, errorFeriado);

      const duplicado = numero ? await incapacidadModel.buscarPorNumeroYEmpleado(empleado.id, numero) : null;
      if (duplicado) return rechazar(409, `${empleado.nombre_completo} ya tiene una incapacidad registrada con este número`);

      const conflicto = await disponibilidadModel.existeTraslape(empleado.id, fechaInicio, fechaFin);
      if (conflicto) {
        return rechazar(409, `${empleado.nombre_completo} ya tiene un(a) ${conflicto.tipo} registrado(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa con estas fechas.`);
      }

      const id = await incapacidadModel.crearAsignada({
        empleadoId: empleado.id, tipoIncapacidad, tipoOtro: validacionTipo.otro, numeroIncapacidad: numero,
        fechaInicio, fechaFin, diagnostico: String(diagnostico).trim(),
        archivoNombre: req.file ? req.file.originalname : '', archivoRuta: req.file ? req.file.filename : '', archivoMime: req.file ? req.file.mimetype : '',
        asignadoPorUsuarioId: req.usuario.id
      });

      // Aviso (nunca impide que la asignación quede guardada)
      try {
        const correoEmpleado = await incapacidadModel.obtenerCorreoUsuarioDelEmpleado(empleado.id);
        const correoJefe = await incapacidadModel.obtenerCorreoJefeDeEmpleado(empleado.id);
        const correosRRHH = await incapacidadModel.obtenerCorreosRRHH();
        const destinatarios = [...new Set([correoEmpleado, correoJefe, ...correosRRHH].filter(Boolean))];
        if (destinatarios.length > 0) {
          await enviarCorreo(
            destinatarios,
            `Incapacidad asignada — ${empleado.nombre_completo}`,
            `<p>Se le asignó una incapacidad a <strong>${escaparHtml(empleado.nombre_completo)}</strong> (${escaparHtml(empleado.departamento_nombre)}).</p>
             <p><strong>Tipo:</strong> ${validacionTipo.otro ? 'Otro: ' + escaparHtml(validacionTipo.otro) : tipoIncapacidad}</p>
             ${numero ? `<p><strong>N.º de incapacidad:</strong> ${escaparHtml(numero)}</p>` : ''}
             <p><strong>Del:</strong> ${fechaCorta(fechaInicio)} <strong>al:</strong> ${fechaCorta(fechaFin)}</p>
             <p><strong>Diagnóstico:</strong> ${escaparHtml(String(diagnostico).trim())}</p>
             <p>Ya está aprobada. No afecta el saldo de vacaciones.${req.file ? '' : ' No se adjuntó evidencia.'}</p>
             ${botonEnlaceHtml(enlaceFront('/rrhh/incapacidades/' + id), 'Ver incapacidad')}`
          );
        }
      } catch (errCorreo) {
        console.error('No se pudo avisar la asignación de la incapacidad:', errCorreo.message);
      }

      res.status(201).json({ id, mensaje: `Incapacidad asignada a ${empleado.nombre_completo}: queda aprobada y registrada` });
    } catch (errGeneral) {
      console.error(errGeneral);
      if (req.file) await eliminarEvidencia(req.file.filename);
      res.status(500).json({ mensaje: 'Error al asignar la incapacidad' });
    }
  });
});

router.get('/empleado/:empleadoId', verificarToken, requierePermiso('incapacidades.ver'), async (req, res) => {
  try {
    const empleadoId = Number(req.params.empleadoId);

    if (veTodaLaEmpresa(req)) {
      return res.json(await incapacidadModel.listarPorEmpleado(empleadoId));
    }

    const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (miEmpleado && miEmpleado.id === empleadoId) {
      return res.json(await incapacidadModel.listarPorEmpleado(empleadoId));
    }

    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    const empleado = await empleadoModel.buscarPorId(empleadoId);
    if (empleado && idsLiderados.includes(empleado.departamento_id)) {
      return res.json(await incapacidadModel.listarPorEmpleado(empleadoId));
    }

    return res.status(403).json({ mensaje: 'No tienes permiso para ver el historial de este empleado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el historial de incapacidades' });
  }
});

router.get('/:id', verificarToken, async (req, res) => {
  try {
    // Los destinatarios fijos de solicitudes pueden abrirla (solo lectura) aunque su rol no tenga el permiso de ver.
    const copiado = await destinatarioModel.esDestinatario(req.usuario.id);
    if (!copiado && !(req.usuario.permisos || []).includes('incapacidades.ver')) {
      return res.status(403).json({ mensaje: 'No tienes permiso para realizar esta acción' });
    }

    const incapacidad = await incapacidadModel.buscarPorId(req.params.id);
    if (!incapacidad) return res.status(404).json({ mensaje: 'Incapacidad no encontrada' });

    if (!copiado && !(await puedeVerRegistro(req, incapacidad))) {
      return res.status(403).json({ mensaje: 'No tienes permiso para ver esta incapacidad' });
    }

    res.json(incapacidad);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener la incapacidad' });
  }
});

router.get('/:id/archivo', verificarToken, async (req, res) => {
  try {
    const copiado = await destinatarioModel.esDestinatario(req.usuario.id);
    if (!copiado && !(req.usuario.permisos || []).includes('incapacidades.ver')) {
      return res.status(403).json({ mensaje: 'No tienes permiso para realizar esta acción' });
    }

    const incapacidad = await incapacidadModel.buscarPorId(req.params.id);
    if (!incapacidad) return res.status(404).json({ mensaje: 'Incapacidad no encontrada' });

    if (!copiado && !(await puedeVerRegistro(req, incapacidad))) {
      return res.status(403).json({ mensaje: 'No tienes permiso para ver este archivo' });
    }

    if (!incapacidad.archivo_ruta) {
      return res.status(404).json({ mensaje: 'Esta incapacidad no tiene un archivo adjunto' });
    }

    res.redirect(urlFirmada(incapacidad.archivo_ruta));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el archivo' });
  }
});

router.post('/', verificarToken, requierePermiso('incapacidades.crear'), (req, res) => {
  uploadIncapacidad.single('evidencia')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ mensaje: err.message || 'Error al subir el archivo' });
    }

    try {
      const { tipoIncapacidad, tipoOtro, numeroIncapacidad, fechaInicio, fechaFin, diagnostico } = req.body;

      if (!tipoIncapacidad || !fechaInicio || !fechaFin || !diagnostico) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: 'Todos los campos son obligatorios, excepto el N.º de incapacidad' });
      }

      // El N.º de incapacidad es opcional. Sin número se guarda vacío ('') porque la columna no admite NULL.
      const numero = (numeroIncapacidad || '').trim();

      const validacionTipo = validarTipo(tipoIncapacidad, tipoOtro);
      if (validacionTipo.error) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: validacionTipo.error });
      }

      if (!fechaEsHoyOFutura(fechaInicio)) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: 'La fecha de inicio no puede ser anterior a hoy' });
      }

      if (fechaFin < fechaInicio) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
      }

      const errorFechas = validarFechasLaborables(fechaInicio, fechaFin);
      if (errorFechas) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: errorFechas });
      }
      const errorFeriado = await validarFechasNoFeriado(fechaInicio, fechaFin);
      if (errorFeriado) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: errorFeriado });
      }

      if (!req.file) {
        return res.status(400).json({ mensaje: 'Debes adjuntar la evidencia de la incapacidad (PDF o imagen)' });
      }

      const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
      if (!empleado) {
        await eliminarEvidencia(req.file.filename);
        return res.status(403).json({ mensaje: 'Tu usuario no tiene un empleado vinculado' });
      }

      const duplicado = numero ? await incapacidadModel.buscarPorNumeroYEmpleado(empleado.id, numero) : null;
      if (duplicado) {
        await eliminarEvidencia(req.file.filename);
        return res.status(409).json({ mensaje: 'Ya tienes una incapacidad registrada con este número' });
      }

      const conflicto = await disponibilidadModel.existeTraslape(empleado.id, fechaInicio, fechaFin);
      if (conflicto) {
        await eliminarEvidencia(req.file.filename);
        return res.status(409).json({
          mensaje: `Ya tienes un(a) ${conflicto.tipo} registrado(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa con estas fechas.`
        });
      }

      const id = await incapacidadModel.crear({
        empleadoId: empleado.id,
        tipoIncapacidad,
        tipoOtro: validacionTipo.otro,
        numeroIncapacidad: numero,
        fechaInicio,
        fechaFin,
        diagnostico: diagnostico.trim(),
        archivoNombre: req.file.originalname,
        archivoRuta: req.file.filename,
        archivoMime: req.file.mimetype,
        creadoPorUsuarioId: req.usuario.id
      });

      const correoJefe = await incapacidadModel.obtenerCorreoJefeDeEmpleado(empleado.id);
      const correosRRHH = await incapacidadModel.obtenerCorreosRRHH();
      const destinatarios = [...new Set([correoJefe, ...correosRRHH].filter(Boolean))];

      await enviarCorreo(
        destinatarios,
        `Nueva incapacidad registrada — ${empleado.nombre_completo}`,
        `<p><strong>${empleado.nombre_completo}</strong> (${empleado.departamento_nombre} / ${empleado.puesto_nombre}) registró una incapacidad.</p>
         <p><strong>Tipo:</strong> ${validacionTipo.otro ? 'Otro: ' + escaparHtml(validacionTipo.otro) : tipoIncapacidad}</p>
         ${numero ? `<p><strong>N.º de incapacidad:</strong> ${numero}</p>` : ''}
         <p><strong>Del:</strong> ${fechaCorta(fechaInicio)} <strong>al:</strong> ${fechaCorta(fechaFin)}</p>
         <p><strong>Diagnóstico:</strong> ${diagnostico}</p>
         <p>Ingresa a InforumGo para revisar la evidencia adjunta.</p>
         ${botonEnlaceHtml(enlaceFront('/rrhh/incapacidades/' + id), 'Revisar incapacidad')}`
      );

      res.status(201).json({ id, mensaje: 'Incapacidad registrada correctamente' });
    } catch (err) {
      console.error(err);
      if (req.file) await eliminarEvidencia(req.file.filename);
      res.status(500).json({ mensaje: 'Error al registrar la incapacidad' });
    }
  });
});

router.put(
  '/:id/estado',
  verificarToken,
  requierePermiso(req => (req.body.estado === 'Aprobado' ? 'incapacidades.aprobar' : 'incapacidades.rechazar')),
  async (req, res) => {
    try {
      const { estado, comentario } = req.body;

      if (!['Aprobado', 'Rechazado'].includes(estado)) {
        return res.status(400).json({ mensaje: 'Estado inválido' });
      }

      const incapacidad = await incapacidadModel.buscarPorId(req.params.id);
      if (!incapacidad) return res.status(404).json({ mensaje: 'Incapacidad no encontrada' });

      if (incapacidad.creado_por_usuario_id === req.usuario.id) {
        return res.status(403).json({ mensaje: 'No puedes aprobar o rechazar tu propia incapacidad. Debe hacerlo otro usuario de RRHH o Administración.' });
      }

      if (!veTodaLaEmpresa(req)) {
        const idsLiderados = await departamentosLideradosPor(req.usuario.id);
        if (!idsLiderados.includes(incapacidad.departamento_id)) {
          return res.status(403).json({ mensaje: 'Solo puedes aprobar o rechazar incapacidades de tu propio departamento' });
        }
      }

      if (estado === 'Aprobado') {
        const conflicto = await disponibilidadModel.existeTraslape(
          incapacidad.empleado_id, incapacidad.fecha_inicio, incapacidad.fecha_fin, { tabla: 'incapacidad', id: incapacidad.id }
        );
        if (conflicto) {
          return res.status(409).json({
            mensaje: `No se puede aprobar: ya existe un(a) ${conflicto.tipo} activo(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa.`
          });
        }
      }

      await incapacidadModel.actualizarEstado(req.params.id, estado, req.usuario.id, comentario);

      const correoEmpleado = await incapacidadModel.obtenerCorreoUsuarioDelEmpleado(incapacidad.empleado_id);

      if (correoEmpleado) {
        const colorEstado = estado === 'Aprobado' ? '#2FAE6E' : '#E15B5B';
        await enviarCorreo(
          [correoEmpleado],
          `Tu incapacidad fue ${estado}`,
          `<p>Hola ${incapacidad.nombre_completo},</p>
           <p>Tu incapacidad ${incapacidad.numero_incapacidad ? `N.º <strong>${incapacidad.numero_incapacidad}</strong> ` : ''}del <strong>${fechaCorta(incapacidad.fecha_inicio)}</strong> al <strong>${fechaCorta(incapacidad.fecha_fin)}</strong>
           fue <strong style="color:${colorEstado}">${estado}</strong>.</p>
           ${comentario ? `<p><strong>Comentario:</strong> ${comentario}</p>` : ''}
           <p>Ingresa a InforumGo para más detalles.</p>
           ${botonEnlaceHtml(enlaceFront('/rrhh/incapacidades/' + req.params.id), 'Ver mi incapacidad')}`
        );
      }

      // Los destinatarios fijos de solicitudes también se enteran del resultado
      await avisarResultadoADestinatarios({ enviarCorreo, modelo: incapacidadModel }, {
        ruta: '/rrhh/incapacidades/' + req.params.id, correoEmpleado,
        titulo: 'La incapacidad', nombre: incapacidad.nombre_completo,
        fechaInicio: incapacidad.fecha_inicio, fechaFin: incapacidad.fecha_fin, estado, comentario
      });

      res.json({ mensaje: `Incapacidad ${estado.toLowerCase()} correctamente` });
    } catch (err) {
      console.error(err);
      res.status(500).json({ mensaje: 'Error al actualizar la incapacidad' });
    }
  }
);

// PUT /api/incapacidades/:id/cancelar  { motivo } -> cancela (revierte) la incapacidad ya aprobada, solo para dejar historial.
// No devuelve días ni cambia saldos. Se puede hacer aunque la fecha ya haya pasado (por ejemplo, una equivocación en la fecha):
// al quedar "Cancelada" las fechas se liberan y se puede registrar de nuevo con los datos correctos.
const MAX_MOTIVO_CANCELACION = 500;
router.put('/:id/cancelar', verificarToken, requierePermiso('incapacidades.cancelar'), async (req, res) => {
  try {
    const motivo = String(req.body.motivo || '').trim();
    if (!motivo) return res.status(400).json({ mensaje: 'El motivo es obligatorio' });
    if (motivo.length > MAX_MOTIVO_CANCELACION) {
      return res.status(400).json({ mensaje: `El motivo no puede pasar de ${MAX_MOTIVO_CANCELACION} caracteres` });
    }

    const incapacidad = await incapacidadModel.buscarPorId(req.params.id);
    if (!incapacidad) return res.status(404).json({ mensaje: 'Incapacidad no encontrada' });

    // Lo propio: si la pidió el empleado, quien la creó; si la ASIGNÓ otra persona, la creó quien asignó (que sí puede corregirla)
    // y lo propio es que el empleado sea quien está gestionando.
    let esPropia = incapacidad.creado_por_usuario_id === req.usuario.id;
    if (incapacidad.asignado_por_usuario_id) {
      const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
      esPropia = !!miEmpleado && miEmpleado.id === incapacidad.empleado_id;
    }
    if (esPropia) {
      return res.status(403).json({ mensaje: 'No puedes cancelar tu propia incapacidad. Debe hacerlo otro usuario de RRHH o Administración.' });
    }
    if (!veTodaLaEmpresa(req)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      if (!idsLiderados.includes(incapacidad.departamento_id)) {
        return res.status(403).json({ mensaje: 'Solo puedes cancelar incapacidades de tu propio departamento' });
      }
    }
    if (incapacidad.estado !== 'Aprobado') {
      return res.status(409).json({ mensaje: 'Solo se pueden cancelar incapacidades que están aprobadas' });
    }

    const cancelada = await incapacidadModel.cancelar(incapacidad.id, req.usuario.id, motivo);
    if (!cancelada) {
      return res.status(409).json({ mensaje: 'La solicitud cambió de estado mientras la gestionabas. Recarga la página.' });
    }

    await avisarCancelacion({
      modelo: incapacidadModel, enviarCorreo, ruta: '/rrhh/incapacidades/' + incapacidad.id,
      solicitud: incapacidad, nombreDe: 'La incapacidad', motivo
    });

    res.json({ mensaje: 'Incapacidad cancelada: se conserva en el historial como Cancelada' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al cancelar la incapacidad' });
  }
});

router.put('/:id', verificarToken, requierePermiso('incapacidades.editar'), (req, res) => {
  uploadIncapacidad.single('evidencia')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ mensaje: err.message || 'Error al subir el archivo' });
    }

    try {
      const { tipoIncapacidad, tipoOtro, numeroIncapacidad, fechaInicio, fechaFin, diagnostico } = req.body;

      if (!tipoIncapacidad || !fechaInicio || !fechaFin || !diagnostico) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: 'Todos los campos son obligatorios, excepto el N.º de incapacidad' });
      }

      // El N.º de incapacidad es opcional. Sin número se guarda vacío ('') porque la columna no admite NULL.
      const numero = (numeroIncapacidad || '').trim();

      const validacionTipo = validarTipo(tipoIncapacidad, tipoOtro);
      if (validacionTipo.error) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: validacionTipo.error });
      }

      if (!fechaEsHoyOFutura(fechaInicio)) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: 'La fecha de inicio no puede ser anterior a hoy' });
      }

      if (fechaFin < fechaInicio) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
      }

      const errorFechas = validarFechasLaborables(fechaInicio, fechaFin);
      if (errorFechas) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: errorFechas });
      }
      const errorFeriado = await validarFechasNoFeriado(fechaInicio, fechaFin);
      if (errorFeriado) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(400).json({ mensaje: errorFeriado });
      }

      const incapacidad = await incapacidadModel.buscarPorId(req.params.id);
      if (!incapacidad) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(404).json({ mensaje: 'Incapacidad no encontrada' });
      }

      if (incapacidad.estado !== 'Pendiente') {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(409).json({ mensaje: 'Solo se pueden editar incapacidades en estado Pendiente' });
      }

      const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
      if (!empleado || empleado.id !== incapacidad.empleado_id) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(403).json({ mensaje: 'Solo puedes editar tus propias incapacidades' });
      }

      const duplicado = numero ? await incapacidadModel.buscarPorNumeroYEmpleado(empleado.id, numero, req.params.id) : null;
      if (duplicado) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(409).json({ mensaje: 'Ya tienes una incapacidad registrada con este número' });
      }

      const conflicto = await disponibilidadModel.existeTraslape(
        empleado.id, fechaInicio, fechaFin, { tabla: 'incapacidad', id: req.params.id }
      );
      if (conflicto) {
        if (req.file) await eliminarEvidencia(req.file.filename);
        return res.status(409).json({
          mensaje: `Ya tienes un(a) ${conflicto.tipo} registrado(a) del ${formatearFecha(conflicto.fecha_inicio)} al ${formatearFecha(conflicto.fecha_fin)} que se traslapa con estas fechas.`
        });
      }

      const archivoAnterior = incapacidad.archivo_ruta;
      let archivoRuta = archivoAnterior;
      let archivoNombre = incapacidad.archivo_nombre;
      let archivoMime = incapacidad.archivo_mime;

      if (req.file) {
        archivoRuta = req.file.filename;
        archivoNombre = req.file.originalname;
        archivoMime = req.file.mimetype;
      }

      await incapacidadModel.actualizar(req.params.id, {
        tipoIncapacidad,
        tipoOtro: validacionTipo.otro,
        numeroIncapacidad: numero,
        fechaInicio,
        fechaFin,
        diagnostico: diagnostico.trim(),
        archivoNombre,
        archivoRuta,
        archivoMime
      });

      if (req.file && archivoAnterior) {
        await eliminarEvidencia(archivoAnterior);
      }

      res.json({ mensaje: 'Incapacidad actualizada correctamente' });
    } catch (err) {
      console.error(err);
      if (req.file) await eliminarEvidencia(req.file.filename);
      res.status(500).json({ mensaje: 'Error al actualizar la incapacidad' });
    }
  });
});

router.delete('/:id', verificarToken, requierePermiso('incapacidades.eliminar'), async (req, res) => {
  try {
    const incapacidad = await incapacidadModel.buscarPorId(req.params.id);
    if (!incapacidad) return res.status(404).json({ mensaje: 'Incapacidad no encontrada' });

    if (incapacidad.estado !== 'Pendiente') {
      return res.status(409).json({ mensaje: 'Solo se pueden eliminar incapacidades en estado Pendiente' });
    }

    const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    const esPropia = miEmpleado && miEmpleado.id === incapacidad.empleado_id;

    if (!puedeEliminarAjenas(req) && !esPropia) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      if (!idsLiderados.includes(incapacidad.departamento_id)) {
        return res.status(403).json({ mensaje: 'Solo puedes eliminar tus propias incapacidades, o las de tu propio departamento' });
      }
    }

    await incapacidadModel.eliminar(req.params.id);

    if (incapacidad.archivo_ruta) {
      await eliminarEvidencia(incapacidad.archivo_ruta);
    }

    if (!esPropia) {
      const correoEmpleado = await incapacidadModel.obtenerCorreoUsuarioDelEmpleado(incapacidad.empleado_id);
      if (correoEmpleado) {
        await enviarCorreo(
          [correoEmpleado],
          'Tu incapacidad fue eliminada',
          `<p>Hola ${incapacidad.nombre_completo},</p>
           <p>Tu incapacidad ${incapacidad.numero_incapacidad ? `N.º <strong>${incapacidad.numero_incapacidad}</strong> ` : ''}del <strong>${fechaCorta(incapacidad.fecha_inicio)}</strong> al <strong>${fechaCorta(incapacidad.fecha_fin)}</strong> fue eliminada.</p>
           <p>Si tienes dudas sobre esto, contacta a RRHH.</p>
           ${botonEnlaceHtml(enlaceFront('/rrhh/incapacidades'), 'Ver mis incapacidades', 'verlas')}`
        );
      }
    }

    res.json({ mensaje: 'Incapacidad eliminada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar la incapacidad' });
  }
});

module.exports = router;