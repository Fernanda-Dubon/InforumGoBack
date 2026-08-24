const express = require('express');
const path = require('path');
const fs = require('fs');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const uploadIncapacidad = require('../middleware/uploadIncapacidad');
const incapacidadModel = require('../models/incapacidad.model');
const departamentoModel = require('../models/departamento.model');
const empleadoModel = require('../models/empleado.model');
const { obtenerEmpleadoDeUsuario } = require('../models/usuario.model');
const { enviarCorreo } = require('../utils/mailer');
const { fechaEsHoyOFutura } = require('../utils/validarFechas');

const router = express.Router();

const ROLES_VEN_TODO = ['Admin', 'RRHH'];
const TIPOS_VALIDOS = ['Enfermedad', 'Accidente laboral', 'Accidente externo'];

async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

// El usuario logueado puede ver este registro si: ve todo (Admin/RRHH),
// es jefe del departamento del empleado, o es el dueño de la incapacidad.
async function puedeVerRegistro(req, incapacidad) {
  if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) return true;

  const idsLiderados = await departamentosLideradosPor(req.usuario.id);
  if (idsLiderados.includes(incapacidad.departamento_id)) return true;

  const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
  return !!empleado && empleado.id === incapacidad.empleado_id;
}

// GET /api/incapacidades/mi-perfil-empleado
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

// GET /api/incapacidades
router.get('/', verificarToken, requierePermiso('incapacidades.ver'), async (req, res) => {
  try {
    if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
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

// GET /api/incapacidades/empleado/:empleadoId -> historial de UN empleado
// (se usa en la ficha del empleado). Debe ir ANTES de GET /:id.
router.get('/empleado/:empleadoId', verificarToken, requierePermiso('incapacidades.ver'), async (req, res) => {
  try {
    const empleadoId = Number(req.params.empleadoId);

    if (ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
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

// GET /api/incapacidades/:id
router.get('/:id', verificarToken, requierePermiso('incapacidades.ver'), async (req, res) => {
  try {
    const incapacidad = await incapacidadModel.buscarPorId(req.params.id);
    if (!incapacidad) return res.status(404).json({ mensaje: 'Incapacidad no encontrada' });

    if (!(await puedeVerRegistro(req, incapacidad))) {
      return res.status(403).json({ mensaje: 'No tienes permiso para ver esta incapacidad' });
    }

    res.json(incapacidad);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener la incapacidad' });
  }
});

// GET /api/incapacidades/:id/archivo -> descarga la evidencia (mismas reglas de visibilidad que el detalle)
router.get('/:id/archivo', verificarToken, requierePermiso('incapacidades.ver'), async (req, res) => {
  try {
    const incapacidad = await incapacidadModel.buscarPorId(req.params.id);
    if (!incapacidad) return res.status(404).json({ mensaje: 'Incapacidad no encontrada' });

    if (!(await puedeVerRegistro(req, incapacidad))) {
      return res.status(403).json({ mensaje: 'No tienes permiso para ver este archivo' });
    }

    const rutaCompleta = path.join(__dirname, '..', 'uploads', 'incapacidades', incapacidad.archivo_ruta);
    if (!fs.existsSync(rutaCompleta)) {
      return res.status(404).json({ mensaje: 'El archivo ya no existe en el servidor' });
    }

    res.setHeader('Content-Type', incapacidad.archivo_mime);
    res.setHeader('Content-Disposition', `inline; filename="${incapacidad.archivo_nombre}"`);
    res.sendFile(rutaCompleta);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el archivo' });
  }
});

// POST /api/incapacidades -> crear (multipart/form-data, campo de archivo: "evidencia")
router.post('/', verificarToken, requierePermiso('incapacidades.crear'), (req, res) => {
  uploadIncapacidad.single('evidencia')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ mensaje: err.message || 'Error al subir el archivo' });
    }

    try {
      const { tipoIncapacidad, numeroIncapacidad, fechaInicio, fechaFin, diagnostico } = req.body;

      if (!tipoIncapacidad || !numeroIncapacidad || !fechaInicio || !fechaFin || !diagnostico) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({ mensaje: 'Todos los campos son obligatorios' });
      }

      if (!TIPOS_VALIDOS.includes(tipoIncapacidad)) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({ mensaje: 'Tipo de incapacidad inválido' });
      }

      if (!fechaEsHoyOFutura(fechaInicio)) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({ mensaje: 'La fecha de inicio no puede ser anterior a hoy' });
      }

      if (fechaFin < fechaInicio) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
      }

      if (!req.file) {
        return res.status(400).json({ mensaje: 'Debes adjuntar la evidencia de la incapacidad (PDF o imagen)' });
      }

      const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
      if (!empleado) {
        fs.unlink(req.file.path, () => {});
        return res.status(403).json({ mensaje: 'Tu usuario no tiene un empleado vinculado' });
      }

      const id = await incapacidadModel.crear({
        empleadoId: empleado.id,
        tipoIncapacidad,
        numeroIncapacidad: numeroIncapacidad.trim(),
        fechaInicio,
        fechaFin,
        diagnostico: diagnostico.trim(),
        archivoNombre: req.file.originalname,
        archivoRuta: req.file.filename,
        archivoMime: req.file.mimetype,
        creadoPorUsuarioId: req.usuario.id
      });

      // ---- Notificar por correo al jefe del departamento y a RRHH ----
      const correoJefe = await incapacidadModel.obtenerCorreoJefeDeEmpleado(empleado.id);
      const correosRRHH = await incapacidadModel.obtenerCorreosRRHH();
      const destinatarios = [...new Set([correoJefe, ...correosRRHH].filter(Boolean))];

      await enviarCorreo(
        destinatarios,
        `Nueva incapacidad registrada — ${empleado.nombre_completo}`,
        `<p><strong>${empleado.nombre_completo}</strong> (${empleado.departamento_nombre} / ${empleado.puesto_nombre}) registró una incapacidad.</p>
         <p><strong>Tipo:</strong> ${tipoIncapacidad}</p>
         <p><strong>N.º de incapacidad:</strong> ${numeroIncapacidad}</p>
         <p><strong>Del:</strong> ${fechaInicio} <strong>al:</strong> ${fechaFin}</p>
         <p><strong>Diagnóstico:</strong> ${diagnostico}</p>
         <p>Ingresa a InforumGo para revisar la evidencia adjunta.</p>`
      );

      res.status(201).json({ id, mensaje: 'Incapacidad registrada correctamente' });
    } catch (err) {
      if (req.file) fs.unlink(req.file.path, () => {});
      console.error(err);
      res.status(500).json({ mensaje: 'Error al registrar la incapacidad' });
    }
  });
});

// PUT /api/incapacidades/:id/estado -> aprobar / rechazar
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

      // Nadie puede aprobar/rechazar su propia incapacidad, sin importar el rol.
      if (incapacidad.creado_por_usuario_id === req.usuario.id) {
        return res.status(403).json({ mensaje: 'No puedes aprobar o rechazar tu propia incapacidad. Debe hacerlo otro usuario de RRHH o Administración.' });
      }

      // Un Jefe de área solo puede aprobar/rechazar incapacidades de SU equipo.
      if (!ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
        const idsLiderados = await departamentosLideradosPor(req.usuario.id);
        if (!idsLiderados.includes(incapacidad.departamento_id)) {
          return res.status(403).json({ mensaje: 'Solo puedes aprobar o rechazar incapacidades de tu propio departamento' });
        }
      }

      await incapacidadModel.actualizarEstado(req.params.id, estado, req.usuario.id, comentario);

      // ---- Notificar por correo al empleado ----
      const correoEmpleado = await incapacidadModel.obtenerCorreoUsuarioDelEmpleado(incapacidad.empleado_id);

      if (correoEmpleado) {
        const colorEstado = estado === 'Aprobado' ? '#2FAE6E' : '#E15B5B';
        await enviarCorreo(
          [correoEmpleado],
          `Tu incapacidad fue ${estado}`,
          `<p>Hola ${incapacidad.nombre_completo},</p>
           <p>Tu incapacidad N.º <strong>${incapacidad.numero_incapacidad}</strong> del <strong>${incapacidad.fecha_inicio}</strong> al <strong>${incapacidad.fecha_fin}</strong>
           fue <strong style="color:${colorEstado}">${estado}</strong>.</p>
           ${comentario ? `<p><strong>Comentario:</strong> ${comentario}</p>` : ''}
           <p>Ingresa a InforumGo para más detalles.</p>`
        );
      }

      res.json({ mensaje: `Incapacidad ${estado.toLowerCase()} correctamente` });
    } catch (err) {
      console.error(err);
      res.status(500).json({ mensaje: 'Error al actualizar la incapacidad' });
    }
  }
);

// PUT /api/incapacidades/:id -> editar (solo si sigue Pendiente y es propia). Archivo nuevo opcional.
router.put('/:id', verificarToken, requierePermiso('incapacidades.editar'), (req, res) => {
  uploadIncapacidad.single('evidencia')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ mensaje: err.message || 'Error al subir el archivo' });
    }

    try {
      const { tipoIncapacidad, numeroIncapacidad, fechaInicio, fechaFin, diagnostico } = req.body;

      if (!tipoIncapacidad || !numeroIncapacidad || !fechaInicio || !fechaFin || !diagnostico) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({ mensaje: 'Todos los campos son obligatorios' });
      }

      if (!TIPOS_VALIDOS.includes(tipoIncapacidad)) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({ mensaje: 'Tipo de incapacidad inválido' });
      }

      if (!fechaEsHoyOFutura(fechaInicio)) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({ mensaje: 'La fecha de inicio no puede ser anterior a hoy' });
      }

      if (fechaFin < fechaInicio) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({ mensaje: 'La fecha fin no puede ser anterior a la fecha inicio' });
      }

      const incapacidad = await incapacidadModel.buscarPorId(req.params.id);
      if (!incapacidad) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(404).json({ mensaje: 'Incapacidad no encontrada' });
      }

      if (incapacidad.estado !== 'Pendiente') {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(409).json({ mensaje: 'Solo se pueden editar incapacidades en estado Pendiente' });
      }

      // Solo el dueño de la incapacidad puede editar su contenido — ni
      // siquiera Admin o RRHH pueden modificar los datos de la incapacidad
      // de otra persona (sí pueden aprobarla/rechazarla o eliminarla).
      const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
      if (!empleado || empleado.id !== incapacidad.empleado_id) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(403).json({ mensaje: 'Solo puedes editar tus propias incapacidades' });
      }

      const archivoAnterior = incapacidad.archivo_ruta;

      await incapacidadModel.actualizar(req.params.id, {
        tipoIncapacidad,
        numeroIncapacidad: numeroIncapacidad.trim(),
        fechaInicio,
        fechaFin,
        diagnostico: diagnostico.trim(),
        archivoNombre: req.file?.originalname,
        archivoRuta: req.file?.filename,
        archivoMime: req.file?.mimetype
      });

      // Si se subió un archivo nuevo, borra el anterior del disco
      if (req.file && archivoAnterior) {
        const rutaAnterior = path.join(__dirname, '..', 'uploads', 'incapacidades', archivoAnterior);
        fs.unlink(rutaAnterior, () => {});
      }

      res.json({ mensaje: 'Incapacidad actualizada correctamente' });
    } catch (err) {
      if (req.file) fs.unlink(req.file.path, () => {});
      console.error(err);
      res.status(500).json({ mensaje: 'Error al actualizar la incapacidad' });
    }
  });
});

// DELETE /api/incapacidades/:id (solo si sigue Pendiente y es propia, salvo Admin/RRHH)
router.delete('/:id', verificarToken, requierePermiso('incapacidades.eliminar'), async (req, res) => {
  try {
    const incapacidad = await incapacidadModel.buscarPorId(req.params.id);
    if (!incapacidad) return res.status(404).json({ mensaje: 'Incapacidad no encontrada' });

    if (incapacidad.estado !== 'Pendiente') {
      return res.status(409).json({ mensaje: 'Solo se pueden eliminar incapacidades en estado Pendiente' });
    }

    if (!ROLES_VEN_TODO.includes(req.usuario.rolNombre)) {
      const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
      if (!empleado || empleado.id !== incapacidad.empleado_id) {
        return res.status(403).json({ mensaje: 'Solo puedes eliminar tus propias incapacidades' });
      }
    }

    await incapacidadModel.eliminar(req.params.id);

    if (incapacidad.archivo_ruta) {
      const rutaCompleta = path.join(__dirname, '..', 'uploads', 'incapacidades', incapacidad.archivo_ruta);
      fs.unlink(rutaCompleta, () => {});
    }

    res.json({ mensaje: 'Incapacidad eliminada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar la incapacidad' });
  }
});

module.exports = router;