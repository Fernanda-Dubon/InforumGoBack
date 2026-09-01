// Notificaciones automáticas de vacaciones que no dependen de que alguien
// haga clic en algo — corren solas, todos los días, a la hora configurada.
//
// 1) Aniversario cumplido: cuando un empleado cumple años de servicio, se le
//    avisa a él y a su jefe/RRHH que ya tiene días nuevos disponibles.
// 2) Recordatorio de regreso: cuando a un empleado que está de vacaciones le
//    quedan pocos días para regresar, se avisa a él y a su jefe/RRHH la fecha
//    exacta en la que debe reincorporarse.

const cron = require('node-cron');
const vacacionModel = require('../models/vacaciones.model');
const { enviarCorreo } = require('./mailer');
const { aniversariosCompletos, diasPorAniversario, calcularSaldo, fechaUltimoAniversario } = require('./vacaciones.util');

const DIAS_ANTES_DE_REGRESAR = 3; // avisa 3 días antes del regreso

function hoyISO() {
  return new Date().toISOString().substring(0, 10);
}

async function revisarAniversarios() {
  const empleados = await vacacionModel.listarActivosParaAniversario();
  const hoy = hoyISO();

  for (const empleado of empleados) {
    const aniversarios = aniversariosCompletos(empleado.fecha_ingreso, new Date());
    if (aniversarios < 1) continue;

    const ingreso = new Date(empleado.fecha_ingreso);
    const hoyDate = new Date();
    const esHoyElAniversario =
      hoyDate.getMonth() === ingreso.getMonth() && hoyDate.getDate() === ingreso.getDate();

    if (!esHoyElAniversario) continue;
    if (empleado.ultimo_aviso_aniversario === hoy) continue;

    const diasGanados = empleado.dias_vacaciones_fijos != null ? empleado.dias_vacaciones_fijos : diasPorAniversario(aniversarios);
    const ultimoAniv = fechaUltimoAniversario(empleado.fecha_ingreso).toISOString().substring(0, 10);
    const diasTomados = await vacacionModel.diasTomadosPeriodoActual(empleado.id, ultimoAniv);
    const saldo = calcularSaldo(empleado.fecha_ingreso, diasTomados, empleado.dias_vacaciones_fijos);

    const correoEmpleado = await vacacionModel.obtenerCorreoUsuarioDelEmpleado(empleado.id);
    const correoJefe = await vacacionModel.obtenerCorreoJefeDeEmpleado(empleado.id);
    const correosRRHH = await vacacionModel.obtenerCorreosRRHH();
    const destinatarios = [...new Set([correoEmpleado, correoJefe, ...correosRRHH].filter(Boolean))];

    if (destinatarios.length > 0) {
      await enviarCorreo(
        destinatarios,
        `${empleado.nombre_completo} cumplió un nuevo año de vacaciones`,
        `<p><strong>${empleado.nombre_completo}</strong> (${empleado.departamento_nombre}) cumplió hoy su aniversario N.º ${aniversarios} en la empresa.</p>
         <p>Ganó <strong>${diasGanados} días</strong> nuevos de vacaciones.</p>
         <p>Saldo total disponible ahora: <strong>${saldo.diasDisponibles} días</strong>.</p>
         <p>Ingresa a InforumGo para gestionar su solicitud cuando corresponda.</p>`
      );
    }

    await vacacionModel.marcarAvisoAniversario(empleado.id, hoy);
  }
}

async function revisarRegresosProximos() {
  const proximos = await vacacionModel.listarProximasARegresar(DIAS_ANTES_DE_REGRESAR);

  for (const solicitud of proximos) {
    const correoEmpleado = await vacacionModel.obtenerCorreoUsuarioDelEmpleado(solicitud.empleado_id);
    const correoJefe = await vacacionModel.obtenerCorreoJefeDeEmpleado(solicitud.empleado_id);
    const correosRRHH = await vacacionModel.obtenerCorreosRRHH();
    const destinatarios = [...new Set([correoEmpleado, correoJefe, ...correosRRHH].filter(Boolean))];

    if (destinatarios.length > 0) {
      await enviarCorreo(
        destinatarios,
        `${solicitud.nombre_completo} regresa de vacaciones el ${solicitud.fecha_fin}`,
        `<p><strong>${solicitud.nombre_completo}</strong> (${solicitud.departamento_nombre}) debe regresar a laborar el <strong>${solicitud.fecha_fin}</strong> (en ${DIAS_ANTES_DE_REGRESAR} días).</p>
         <p>Este es un recordatorio automático de InforumGo.</p>`
      );
    }

    await vacacionModel.marcarNotificadoRegreso(solicitud.id);
  }
}

// Corre todos los días a las 7:00 AM (hora del servidor).
function iniciarSchedulerVacaciones() {
  cron.schedule('0 7 * * *', async () => {
    try {
      await revisarAniversarios();
      await revisarRegresosProximos();
    } catch (err) {
      console.error('Error en el scheduler de vacaciones:', err);
    }
  });

  console.log('Scheduler de vacaciones iniciado (corre todos los días a las 7:00 AM).');
}

module.exports = { iniciarSchedulerVacaciones, revisarAniversarios, revisarRegresosProximos };