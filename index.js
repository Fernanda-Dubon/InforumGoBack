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

// Aquí se irán registrando las rutas reales, por ejemplo:
// const authRoutes = require('./routes/auth.routes');
// app.use('/api/auth', authRoutes);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});