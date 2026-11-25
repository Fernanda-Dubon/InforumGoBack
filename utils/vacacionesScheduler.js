const cron = require('node-cron'); 
const vacacionModel = require('../models/vacaciones.model');
const { enviarCorreo } = require('./mailer');
const { fechaCorta } = require('./formatoFecha');
const { aniversariosCompletos, diasCorrespondientesPeriodoActual } = require('./vacaciones.util');

const DIAS_ANTES_DE_REGRESAR = 3; // avisa 3 días antes del regreso

//Convierte la fecha de hoy de formato date a string de 10 caracteres
function hoyISO() {
  return new Date().toISOString().substring(0, 10);
}
//Lista todos los empleados activos para aniversario
async function revisarAniversarios() {
  const empleados = await vacacionModel.listarActivosParaAniversario();
  const hoy = hoyISO(); //Guarda la fecha de hoy en hoy

  //Arreglo para recorrer cada empleado y ver cuantos aniversarios completo tiene, de no haber, no tiene derecho
  for (const empleado of empleados) {
    const aniversarios = aniversariosCompletos(empleado.fecha_ingreso, new Date());
    if (aniversarios < 1) continue;

    //Calcula si el día de hoy es la fecha del aniversario
    const ingreso = new Date(empleado.fecha_ingreso);
    const hoyDate = new Date();
    const esHoyElAniversario =
      hoyDate.getMonth() === ingreso.getMonth() && hoyDate.getDate() === ingreso.getDate();

    if (!esHoyElAniversario) continue;
    if (empleado.ultimo_aviso_aniversario === hoy) continue; //Evita aviso duplicado

    const diasGanados = diasCorrespondientesPeriodoActual(empleado.fecha_ingreso, empleado.tipo_empleado); //Cuantos días ganó (según su tipo de empleado)
    // Saldo completo (incluye lo tomado, las rebajas de la cuenta de vacaciones y, en planilla, lo acumulado del período anterior)
    const saldo = await vacacionModel.obtenerSaldoEmpleado(empleado.id, empleado.fecha_ingreso, empleado.tipo_empleado);

    const correoEmpleado = await vacacionModel.obtenerCorreoUsuarioDelEmpleado(empleado.id); 
    const correoJefe = await vacacionModel.obtenerCorreoJefeDeEmpleado(empleado.id);
    const correosRRHH = await vacacionModel.obtenerCorreosRRHH();
    const destinatarios = [...new Set([correoEmpleado, correoJefe, ...correosRRHH].filter(Boolean))]; //new set elimina correos duplicados

    //Envía correo solo si tiene un destinatario cada aniversario
    if (destinatarios.length > 0) {
      await enviarCorreo(
        destinatarios,
        `${empleado.nombre_completo} cumplió un nuevo año de vacaciones`,
        `<p><strong>${empleado.nombre_completo}</strong> (${empleado.departamento_nombre}) cumplió hoy su aniversario N.º ${aniversarios} en la empresa.</p>
         <p>Ganó <strong>${diasGanados} días</strong> nuevos de vacaciones.</p>
         <p>Saldo total disponible ahora: <strong>${saldo.diasDisponibles} días</strong>${saldo.diasAcumulados > 0 ? ` (incluye ${saldo.diasAcumulados} días acumulados del período anterior, que ya no se podrán acumular más allá del próximo aniversario)` : ''}.</p>
         ${saldo.diasPendientesDelPeriodoAnterior > 0 ? `<p>De esos días se descontaron <strong>${saldo.diasPendientesDelPeriodoAnterior} día(s) pendientes</strong> del período anterior (vacaciones que se le habían asignado de más).</p>` : ''}
         <p>Ingresa a InforumGo para gestionar su solicitud cuando corresponda.</p>`
      );
    }

    await vacacionModel.marcarAvisoAniversario(empleado.id, hoy); //Guarda en la base de datos que a este empleado ya se le avisó
  }
}

//Correo para informar que debe regresar a laborar
async function revisarRegresosProximos() {
  const proximos = await vacacionModel.listarProximasARegresar(DIAS_ANTES_DE_REGRESAR);

  for (const solicitud of proximos) {
    const correoEmpleado = await vacacionModel.obtenerCorreoUsuarioDelEmpleado(solicitud.empleado_id);
    const correoJefe = await vacacionModel.obtenerCorreoJefeDeEmpleado(solicitud.empleado_id);
    const correosRRHH = await vacacionModel.obtenerCorreosRRHH();
    const destinatarios = [...new Set([correoEmpleado, correoJefe, ...correosRRHH].filter(Boolean))]; // set evita correos duplicados

    //Manda el recordatorio
    if (destinatarios.length > 0) {
      await enviarCorreo(
        destinatarios,
        `${solicitud.nombre_completo} regresa de vacaciones el ${fechaCorta(solicitud.fecha_fin)}`,
        `<p><strong>${solicitud.nombre_completo}</strong> (${solicitud.departamento_nombre}) debe regresar a laborar el <strong>${fechaCorta(solicitud.fecha_fin)}</strong> (en ${DIAS_ANTES_DE_REGRESAR} días).</p>
         <p>Este es un recordatorio automático de InforumGo.</p>`
      );
    }

    await vacacionModel.marcarNotificadoRegreso(solicitud.id); //marca como notificado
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

module.exports = { 
  iniciarSchedulerVacaciones, 
  revisarAniversarios, 
  revisarRegresosProximos 
};