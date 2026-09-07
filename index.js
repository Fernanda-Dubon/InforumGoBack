require('dotenv').config();

const express = require('express');
const path = require('path');
const cors = require('cors');

// ==== Rutas ====
const authRoutes = require('./routes/auth.routes');
const rolesRoutes = require('./routes/roles.routes');
const permisosRoutes = require('./routes/permisos.routes');
const usuariosRoutes = require('./routes/usuarios.routes');
const departamentosRoutes = require('./routes/departamentos.routes');
const puestosRoutes = require('./routes/puestos.routes');
const empleadosRoutes = require('./routes/empleado.routes');
const solicitudesPermisoRoutes = require('./routes/solicitudesPermiso.routes');
const incapacidadesRoutes = require('./routes/incapacidades.routes');
const perfilRoutes = require('./routes/perfil.routes');
const vacacionesRoutes = require('./routes/vacaciones.routes');
const { iniciarSchedulerVacaciones } = require('./utils/vacacionesScheduler');
const feriadosRoutes = require('./routes/feriados.routes');
const calendarioAusenciasRoutes = require('./routes/calendarioAusencias.routes');
const anunciosRoutes = require('./routes/anuncios.routes');
const { iniciarSchedulerAnuncios } = require('./utils/anunciosScheduler');
const clientesRoutes = require('./routes/clientes.routes');
const diasCompensatoriosRoutes = require('./routes/diasCompensatorios.routes');
const sectoresRoutes = require('./routes/sectores.routes');
const interaccionesRoutes = require('./routes/interacciones.routes');
const seguimientosRoutes = require('./routes/seguimientos.routes');const plantillasRoutes = require('./routes/plantillas.routes');
const enviosRoutes = require('./routes/envios.routes');
const { iniciarSchedulerEnviosCorreo } = require('./utils/enviosCorreoScheduler');
const configuracionComercialRoutes = require('./routes/configuracionComercial.routes');
const dashboardComercialRoutes = require('./routes/dashboardComercial.routes');
const dashboardJefeRoutes = require('./routes/dashboardJefe.routes');
const dashboardEmpleadoRoutes = require('./routes/dashboardEmpleado.routes');

const app = express();
const PORT = process.env.PORT || 3000;

// ==== Middlewares globales ====
const ORIGENES_PERMITIDOS = [
  'https://inforumgo.web.app',
  'https://inforumgo.firebaseapp.com',
  'http://localhost:4200' // para seguir probando en desarrollo local
];

app.use(cors({
  origin: (origin, callback) => {
    // Permite peticiones sin "origin" (como Postman o llamadas servidor a servidor)
    if (!origin || ORIGENES_PERMITIDOS.includes(origin)) {
      return callback(null, true);
    }
    callback(new Error('No permitido por CORS'));
  }
}));
app.use(express.json()); // permite leer JSON en el body de las peticiones

// ==== Ruta de prueba ====
app.get('/api/health', (req, res) => {
  res.json({ estado: 'ok', mensaje: 'API InforumGo funcionando' });
});

// ==== Autenticación ====
app.use('/api/auth', authRoutes);

// ==== Roles y permisos ====
app.use('/api/roles', rolesRoutes);
app.use('/api/permisos', permisosRoutes);

// ==== Usuarios ====
app.use('/api/usuarios', usuariosRoutes);

// ==== Empleados ====
app.use('/api/departamentos', departamentosRoutes);
app.use('/api/puestos', puestosRoutes);
app.use('/api/empleados', empleadosRoutes);

// ==== Solicitud de Permiso ====
app.use('/api/solicitudes-permiso', solicitudesPermisoRoutes);

// ==== Incapacidades ====
app.use('/api/incapacidades', incapacidadesRoutes);

// ==== Mi Perfil ====
app.use('/api/perfil', perfilRoutes);
//app.use('/uploads/avatares', express.static(path.join(__dirname, 'uploads', 'avatares')));

// ==== Vacaciones ====
app.use('/api/vacaciones', vacacionesRoutes);
iniciarSchedulerVacaciones();

// ==== Feriados ====
app.use('/api/feriados', feriadosRoutes);

// ==== Calendario de Ausencias ====
app.use('/api/calendario-ausencias', calendarioAusenciasRoutes);

// ==== Anuncios ====
app.use('/api/anuncios', anunciosRoutes);
iniciarSchedulerAnuncios();

// ==== Clientes ====
app.use('/api/clientes', clientesRoutes);

// ==== Días Compensatorios ====
app.use('/api/dias-compensatorios', diasCompensatoriosRoutes);

// ==== Sectores ====
app.use('/api/sectores', sectoresRoutes);

// === Interacciones de clientes ===
app.use('/api/interacciones', interaccionesRoutes);
app.use('/api/seguimientos', seguimientosRoutes);
app.use('/api/configuracion-comercial', configuracionComercialRoutes);

// ==== Plantillas de envío de correos a clientes ====
app.use('/api/plantillas', plantillasRoutes);
app.use('/api/envios', enviosRoutes);
iniciarSchedulerEnviosCorreo();

// === Dashboards ===
app.use('/api/dashboard-comercial', dashboardComercialRoutes);
app.use('/api/dashboard-jefe', dashboardJefeRoutes);
app.use('/api/dashboard-empleado', dashboardEmpleadoRoutes);


// ==== Inicio del servidor ====
app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});