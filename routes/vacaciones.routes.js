const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const { validarFechasLaborables, validarHorarioPermiso } = require('../utils/horarioLaboral');
const vacacionModel = require('../models/vacaciones.model');
const departamentoModel = require('../models/departamento.model');
const empleadoModel = require('../models/empleado.model');
const feriadoModel = require('../models/feriado.model');
const disponibilidadModel = require('../models/disponibilidad.model');
const { obtenerEmpleadoDeUsuario } = require('../models/usuario.model');
const { enviarCorreo } = require('../utils/mailer');
const { fechaEsHoyOFutura } = require('../utils/validarFechas');
const { validarAntelacionVacaciones } = require('../utils/antelacionVacaciones');
const { enlaceFront, botonEnlaceHtml } = require('../utils/enlaces');
const copiaModel = require('../models/copiaSolicitud.model');
const { notaCopiaHtml, avisarResultadoACopiados } = require('../utils/copiasCorreo');

const { fechaCorta } = require('../utils/formatoFecha');
const { validarFechasNoFeriado } = require('../utils/feriadosSolicitud');
const { normalizarMedioDia, textoDiasSolicitados } = require('../utils/vacaciones.util');
const router = express.Router();

function veTodaLaEmpresa(req) {
  return (req.usuario.permisos || []).includes('general.ver_toda_empresa');
}

// Permiso propio para eliminar solicitudes ajenas fuera del departamento que
// se lidera (antes esto se colaba a través de "general.ver_toda_empresa",
// que en realidad es solo para VER, no para eliminar).
function puedeEliminarAjenas(req) {
  return (req.usuario.permisos || []).includes('vacaciones.eliminar_ajenas');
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

router.get('/mi-saldo', verificarToken, async (req, res) => {
  try {
    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado) return res.status(404).json({ mensaje: 'Tu usuario no tiene un empleado vinculado' });

    const empleadoCompleto = await empleadoModel.buscarPorId(empleado.id);
    const saldo = await vacacionModel.obtenerSaldoEmpleado(empleado.id, empleadoCompleto.fecha_ingreso, empleadoCompleto.tipo_empleado);
    res.json(saldo);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al calcular el saldo de vacaciones' });
  }
});

router.get('/saldo/:empleadoId', verificarToken, requierePermiso('vacaciones.ver'), async (req, res) => {
  try {
    const empleadoId = Number(req.params.empleadoId);
    const empleado = await empleadoModel.buscarPorId(empleadoId);
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado' });

    if (!veTodaLaEmpresa(req)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
      const esPropio = miEmpleado && miEmpleado.id === empleadoId;
      const esDeSuEquipo = idsLiderados.includes(empleado.departamento_id);
      if (!esPropio && !esDeSuEquipo) {
        return res.status(403).json({ mensaje: 'No tienes permiso para ver el saldo de este empleado' });
      }
    }

    const saldo = await vacacionModel.obtenerSaldoEmpleado(empleadoId, empleado.fecha_ingreso, empleado.tipo_empleado);
    res.json(saldo);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al calcular el saldo de vacaciones' });
  }
});

// GET /api/vacaciones/equipo -> lista del equipo con sus días de vacaciones disponibles (solo lectura).
// Quien lidera departamentos ve a los empleados activos de esos departamentos (incluido él mismo si pertenece a uno);
// quien tiene "general.ver_toda_empresa" ve a todos los empleados activos. El filtro lo hace el servidor.
// IMPORTANTE: va ANTES de GET /:id, o Express confunde "equipo" con un ID de solicitud.
router.get('/equipo', verificarToken, requierePermiso('vacaciones.ver_equipo'), async (req, res) => {
  try {
    let empleados;
    if (veTodaLaEmpresa(req)) {
      empleados = await empleadoModel.listarActivosPorDepartamentos(null);
    } else {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      empleados = await empleadoModel.listarActivosPorDepartamentos(idsLiderados);
    }

    const filas = await Promise.all(empleados.map(async e => {
      const saldo = await vacacionModel.obtenerSaldoEmpleado(e.id, e.fecha_ingreso, e.tipo_empleado);
      return {
        id: e.id,
        codigo: e.codigo,
        nombre_completo: e.nombre_completo,
        departamento_id: e.departamento_id,
        departamento_nombre: e.departamento_nombre,
        puesto_nombre: e.puesto_nombre,
        tipo_empleado: e.tipo_empleado,
        fecha_ingreso: e.fecha_ingreso,
        aniversariosCumplidos: saldo.aniversariosCumplidos,
        diasCorrespondientes: saldo.diasCorrespondientes,
        diasAcumulados: saldo.diasAcumulados,
        diasTomados: saldo.diasTomados,
        diasRebajados: saldo.diasRebajados,
        diasDisponibles: saldo.diasDisponibles,
        diasPorVencer: saldo.diasPorVencer,
        fechaVencimiento: saldo.fechaProximoAniversario
      };
    }));
    res.json(filas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los días de vacaciones del equipo' });
  }
});

router.get('/', verificarToken, requierePermiso('vacaciones.ver'), async (req, res) => {
  try {
    if (veTodaLaEmpresa(req)) {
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

router.get('/empleado/:empleadoId', verificarToken, requierePermiso('vacaciones.ver'), async (req, res) => {
  try {
    const empleadoId = Number(req.params.empleadoId);

    if (veTodaLaEmpresa(req)) {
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

router.get('/:id', verificarToken, async (req, res) => {
  try {
    // Quien fue copiado en la solicitud puede abrirla (solo lectura) aunque su rol no tenga el permiso de ver.
    const copiado = await copiaModel.esCopiado('vacaciones', req.params.id, req.usuario.id);
    if (!copiado && !(req.usuario.permisos || []).includes('vacaciones.ver')) {
      return res.status(403).json({ mensaje: 'No tienes permiso para realizar esta acción' });
    }

    const solicitud = await vacacionModel.buscarPorId(req.params.id);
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

    res.json({ ...solicitud, copiados: await copiaModel.listar('vacaciones', solicitud.id) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener la solicitud' });
  }
});

function contarDiasLaborables(fechaInicio, fechaFin, feriadosSet = new Set()) {
  let total = 0;
  const cursor = new Date(`${fechaInicio}T00:00:00`);
  const fin = new Date(`${fechaFin}T00:00:00`);

  while (cursor <= fin) {
    const diaSemana = cursor.getDay();
    const fechaISO = cursor.toISOString().substring(0, 10);
    if (diaSemana !== 0 && diaSemana !== 6 && !feriadosSet.has(fechaISO)) total++;
    cursor.setDate(cursor.getDate() + 1);
  }
  return total;
}

// Medio día: solo para UN día (inicio = fin) y 'AM' (mañana) o 'PM' (tarde). Sin valor = día(s) completo(s).
// Devuelve { error } si no es válido, o { medioDia } ('AM' | 'PM' | undefined).
function validarMedioDia(valor, fechaInicio, fechaFin) {
  const medioDia = normalizarMedioDia(valor);
  if (medioDia === null) return { error: 'El medio día debe ser AM (mañana) o PM (tarde)' };
  if (medioDia && String(fechaInicio).substring(0, 10) !== String(fechaFin).substring(0, 10)) {
    return { error: 'El medio día solo se puede solicitar para un solo día: la fecha de inicio y la de fin deben ser iguales' };
  }
  return { medioDia };
}

router.post('/', verificarToken, requierePermiso('vacaciones.crear'), async (req, res) => {
  try {
    const { fechaInicio, fechaFin, motivo, copiarA } = req.body;

    if (!fechaInicio || !fechaFin) {
      return res.status(400).json({ mensaje: 'Las fechas de inicio y fin son obligatorias' });
    }

    const copiados = await copiaModel.validarCopiados(copiarA, req.usuario.id);
    if (copiados.error) {
      return res.status(400).json({ mensaje: copiados.error });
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
    const errorAntelacion = validarAntelacionVacaciones(fechaInicio);
    if (errorAntelacion) {
      return res.status(400).json({ mensaje: errorAntelacion });
    }
    const verMedioDia = validarMedioDia(req.body.medioDia, fechaInicio, fechaFin);
    if (verMedioDia.error) {
      return res.status(400).json({ mensaje: verMedioDia.error });
    }
    const medioDia = verMedioDia.medioDia;

    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    if (!empleado) {
      return res.status(403).json({ mensaje: 'Tu usuario no tiene un empleado vinculado' });
    }

    const empleadoCompleto = await empleadoModel.buscarPorId(empleado.id);
    const feriadosEnRango = await feriadoModel.listarFechasEnRango(fechaInicio, fechaFin);
    const diasSolicitados = medioDia ? 0.5 : contarDiasLaborables(fechaInicio, fechaFin, feriadosEnRango);
    const saldo = await vacacionModel.obtenerSaldoEmpleado(empleado.id, empleadoCompleto.fecha_ingreso, empleadoCompleto.tipo_empleado);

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
      medioDia,
      motivo,
      creadoPorUsuarioId: req.usuario.id
    });

    await copiaModel.guardar('vacaciones', id, copiados.ids);

    const correoJefe = await vacacionModel.obtenerCorreoJefeDeEmpleado(empleado.id);
    const correosRRHH = await vacacionModel.obtenerCorreosRRHH();
    const destinatarios = [...new Set([correoJefe, ...correosRRHH].filter(Boolean))];

    await enviarCorreo(
      destinatarios,
      `Nueva solicitud de vacaciones — ${empleado.nombre_completo}`,
      `<p><strong>${empleado.nombre_completo}</strong> (${empleado.departamento_nombre} / ${empleado.puesto_nombre}) solicitó vacaciones.</p>
       <p><strong>Del:</strong> ${fechaCorta(fechaInicio)} <strong>al:</strong> ${fechaCorta(fechaFin)} (${medioDia ? textoDiasSolicitados(diasSolicitados, medioDia) : `${diasSolicitados} días laborables`})</p>
       <p><strong>Saldo disponible antes de esta solicitud:</strong> ${saldo.diasDisponibles} días</p>
       <p>Ingresa a InforumGo para revisarla.</p>
       ${notaCopiaHtml(copiados.usuarios)}
       ${botonEnlaceHtml(enlaceFront('/rrhh/vacaciones/' + id), 'Revisar solicitud')}`,
      [],
      copiados.usuarios.map(u => u.email)
    );

    res.status(201).json({ id, diasSolicitados, mensaje: 'Solicitud de vacaciones enviada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear la solicitud de vacaciones' });
  }
});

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

      if (!veTodaLaEmpresa(req)) {
        const idsLiderados = await departamentosLideradosPor(req.usuario.id);
        if (!idsLiderados.includes(solicitud.departamento_id)) {
          return res.status(403).json({ mensaje: 'Solo puedes aprobar o rechazar solicitudes de tu propio departamento' });
        }
      }

      if (estado === 'Aprobado') {
        const saldo = await vacacionModel.obtenerSaldoEmpleado(solicitud.empleado_id, solicitud.fecha_ingreso, solicitud.tipo_empleado);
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
           <p>Tu solicitud de vacaciones del <strong>${fechaCorta(solicitud.fecha_inicio)}</strong> al <strong>${fechaCorta(solicitud.fecha_fin)}</strong>
           (${textoDiasSolicitados(solicitud.dias_solicitados, solicitud.medio_dia)}) fue <strong style="color:${colorEstado}">${estado}</strong>.</p>
           ${estado === 'Aprobado' ? `<p>Debes regresar a laborar el <strong>${fechaCorta(solicitud.fecha_fin)}</strong>.</p>` : ''}
           ${comentario ? `<p><strong>Comentario:</strong> ${comentario}</p>` : ''}
           <p>Ingresa a InforumGo para más detalles.</p>
           ${botonEnlaceHtml(enlaceFront('/rrhh/vacaciones/' + req.params.id), 'Ver mi solicitud')}`
        );
      }

      // Las personas copiadas también se enteran del resultado
      await avisarResultadoACopiados({ enviarCorreo, copiaModel }, {
        tipo: 'vacaciones', solicitudId: req.params.id, ruta: '/rrhh/vacaciones/' + req.params.id,
        titulo: 'La solicitud de vacaciones', nombre: solicitud.nombre_completo,
        fechaInicio: solicitud.fecha_inicio, fechaFin: solicitud.fecha_fin, estado, comentario,
        detalleHtml: `<p><strong>Días laborables:</strong> ${solicitud.medio_dia ? textoDiasSolicitados(solicitud.dias_solicitados, solicitud.medio_dia) : solicitud.dias_solicitados}</p>`
      });

      res.json({ mensaje: `Solicitud ${estado.toLowerCase()} correctamente` });
    } catch (err) {
      console.error(err);
      res.status(500).json({ mensaje: 'Error al actualizar la solicitud' });
    }
  }
);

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
    const errorFechas = validarFechasLaborables(fechaInicio, fechaFin);
    if (errorFechas) {
      return res.status(400).json({ mensaje: errorFechas });
    }
    const errorFeriado = await validarFechasNoFeriado(fechaInicio, fechaFin);
    if (errorFeriado) {
      return res.status(400).json({ mensaje: errorFeriado });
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

    // La antelación mínima aplica si se cambia la fecha de inicio (corregir solo el motivo o la fecha fin no se bloquea)
    const inicioActual = new Date(solicitud.fecha_inicio).toISOString().substring(0, 10);
    if (String(fechaInicio).substring(0, 10) !== inicioActual) {
      const errorAntelacion = validarAntelacionVacaciones(fechaInicio);
      if (errorAntelacion) {
        return res.status(400).json({ mensaje: errorAntelacion });
      }
    }

    // Medio día: si no se envía, la solicitud queda de día(s) completo(s)
    const verMedioDia = validarMedioDia(req.body.medioDia, fechaInicio, fechaFin);
    if (verMedioDia.error) {
      return res.status(400).json({ mensaje: verMedioDia.error });
    }
    const medioDia = verMedioDia.medioDia;

    const feriadosEnRango = await feriadoModel.listarFechasEnRango(fechaInicio, fechaFin);
    const diasSolicitados = medioDia ? 0.5 : contarDiasLaborables(fechaInicio, fechaFin, feriadosEnRango);
    const saldo = await vacacionModel.obtenerSaldoEmpleado(empleado.id, solicitud.fecha_ingreso, solicitud.tipo_empleado);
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

    await vacacionModel.actualizar(req.params.id, { fechaInicio, fechaFin, diasSolicitados, medioDia, motivo });
    res.json({ mensaje: 'Solicitud actualizada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar la solicitud' });
  }
});

router.delete('/:id', verificarToken, requierePermiso('vacaciones.eliminar'), async (req, res) => {
  try {
    const solicitud = await vacacionModel.buscarPorId(req.params.id);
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

    await vacacionModel.eliminar(req.params.id);
    await copiaModel.eliminarDeSolicitud('vacaciones', req.params.id);

    if (!esPropia) {
      const correoEmpleado = await vacacionModel.obtenerCorreoUsuarioDelEmpleado(solicitud.empleado_id);
      if (correoEmpleado) {
        await enviarCorreo(
          [correoEmpleado],
          'Tu solicitud de vacaciones fue eliminada',
          `<p>Hola ${solicitud.nombre_completo},</p>
           <p>Tu solicitud de vacaciones del <strong>${fechaCorta(solicitud.fecha_inicio)}</strong> al <strong>${fechaCorta(solicitud.fecha_fin)}</strong> fue eliminada.</p>
           <p>Si tienes dudas sobre esto, contacta a RRHH.</p>
           ${botonEnlaceHtml(enlaceFront('/rrhh/vacaciones'), 'Ver mis solicitudes', 'verlas')}`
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