require('dotenv').config();
const express = require('express');
const cors = require('cors');

const app = express();

// Middlewares globales
app.use(cors());
app.use(express.json()); // permite leer JSON en el body de las peticiones

// Ruta de prueba
app.get('/api/health', (req, res) => {
  res.json({ estado: 'ok', mensaje: 'API InforumGo funcionando' });
});

//auth routes
const authRoutes = require('./routes/auth.routes');
app.use('/api/auth', authRoutes);

//roles y permisos
const rolesRoutes = require('./routes/roles.routes');
const permisosRoutes = require('./routes/permisos.routes');
app.use('/api/roles', rolesRoutes);
app.use('/api/permisos', permisosRoutes);

//Usuarios
const usuariosRoutes = require('./routes/usuarios.routes');
app.use('/api/usuarios', usuariosRoutes);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});
