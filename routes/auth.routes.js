const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { buscarPorEmail, obtenerPermisosPorRol } = require('../models/usuario.model');
const departamentoModel = require('../models/departamento.model');
const crypto = require('crypto');
const tokenRecuperacionModel = require('../models/tokenRecuperacion.model');
const { enviarCorreo } = require('../utils/mailer');
const { actualizarPassword } = require('../models/usuario.model');

const router = express.Router();

router.post('/login', async (req, res) => {
  try {
    const { email, password, recuerdame } = req.body;

    if (!email || !password) {
      return res.status(400).json({ mensaje: 'Email y contraseña son obligatorios' });
    }

    const usuario = await buscarPorEmail(email);
    if (!usuario) {
      return res.status(401).json({ mensaje: 'Credenciales inválidas' });
    }

    if (!usuario.activo) {
      return res.status(403).json({ mensaje: 'Este usuario está inactivo. Contacta al administrador.' });
    }

    const passwordValido = await bcrypt.compare(password, usuario.password_hash);
    if (!passwordValido) {
      return res.status(401).json({ mensaje: 'Credenciales inválidas' });
    }

    const permisos = await obtenerPermisosPorRol(usuario.rol_id);
    // Departamentos que este usuario lidera (jefe_usuario_id) — el frontend
    // lo necesita para decidir qué puede gestionar sin depender del nombre
    // del rol (ej. editar un anuncio de un departamento que lidera).
    const departamentosLiderados = (await departamentoModel.listarPorJefe(usuario.id)).map(d => d.id);

    // Si marcó "Recuérdame", el token dura 30 días en vez de la duración
    // normal (la que ya tenías configurada en JWT_EXPIRES_IN).
    const duracionToken = recuerdame ? '30d' : process.env.JWT_EXPIRES_IN;
    const token = jwt.sign(
      {
        id: usuario.id,
        email: usuario.email,
        rolId: usuario.rol_id,
        rolNombre: usuario.rol_nombre,
        permisos,
        departamentosLiderados
      },
      process.env.JWT_SECRET,
      { expiresIn: duracionToken }
    );

    res.json({
      token,
      usuario: {
        id: usuario.id,
        nombre: usuario.nombre,
        email: usuario.email,
        rolId: usuario.rol_id,
        fotoPerfil: usuario.foto_perfil,
        rolNombre: usuario.rol_nombre,
        permisos,
        departamentosLiderados
      }
    });
  } catch (err) {
    console.error('Error en login:', err);
    res.status(500).json({ mensaje: 'Error interno al iniciar sesión' });
  }
});

// URL base del frontend, para armar el enlace del correo.
// Ej: FRONTEND_URL=https://inforumgo.web.app en producción,
//     FRONTEND_URL=http://localhost:4200 en desarrollo.
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:4200';

// POST /api/auth/olvide-password
router.post('/olvide-password', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ mensaje: 'El correo es obligatorio' });
    }

    // Respuesta SIEMPRE genérica, exista o no ese correo — evita que alguien
    // use este formulario para adivinar qué correos están registrados.
    const respuestaGenerica = { mensaje: 'Si el correo existe en nuestro sistema, te enviamos instrucciones para recuperar tu contraseña.' };

    const usuario = await buscarPorEmail(email);
    if (!usuario) {
      return res.json(respuestaGenerica);
    }

    await tokenRecuperacionModel.invalidarTokensDeUsuario(usuario.id);

    const token = crypto.randomBytes(32).toString('hex');
    const expiraEn = new Date(Date.now() + 60 * 60 * 1000); // 1 hora

    await tokenRecuperacionModel.crear(usuario.id, token, expiraEn);

    const enlace = `${FRONTEND_URL}/restablecer-password?token=${token}`;

    await enviarCorreo(
      [usuario.email],
      'Recupera tu contraseña — InforumGo',
      `<p>Hola ${usuario.nombre},</p>
       <p>Recibimos una solicitud para restablecer tu contraseña. Si fuiste tú, haz clic en el siguiente enlace (válido por 1 hora):</p>
       <p><a href="${enlace}">${enlace}</a></p>
       <p>Si no fuiste tú, puedes ignorar este correo — tu contraseña actual sigue funcionando normalmente.</p>`
    );

    res.json(respuestaGenerica);
  } catch (err) {
    console.error('Error en olvide-password:', err);
    res.status(500).json({ mensaje: 'Error al procesar la solicitud' });
  }
});

// GET /api/auth/verificar-token-reset/:token
router.get('/verificar-token-reset/:token', async (req, res) => {
  try {
    const registro = await tokenRecuperacionModel.buscarPorToken(req.params.token);

    if (!registro || registro.usado || new Date(registro.expira_en) < new Date()) {
      return res.json({ valido: false });
    }

    res.json({ valido: true });
  } catch (err) {
    console.error('Error al verificar token:', err);
    res.status(500).json({ mensaje: 'Error al verificar el enlace' });
  }
});

// POST /api/auth/restablecer-password
router.post('/restablecer-password', async (req, res) => {
  try {
    const { token, passwordNueva } = req.body;

    if (!token || !passwordNueva) {
      return res.status(400).json({ mensaje: 'Faltan datos obligatorios' });
    }
    if (passwordNueva.length < 6) {
      return res.status(400).json({ mensaje: 'La contraseña debe tener al menos 6 caracteres' });
    }

    const registro = await tokenRecuperacionModel.buscarPorToken(token);

    if (!registro || registro.usado || new Date(registro.expira_en) < new Date()) {
      return res.status(400).json({ mensaje: 'Este enlace no es válido o ya expiró. Solicita uno nuevo.' });
    }

    const passwordHash = await bcrypt.hash(passwordNueva, 10);
    await actualizarPassword(registro.usuario_id, passwordHash);
    await tokenRecuperacionModel.marcarComoUsado(registro.id);

    res.json({ mensaje: 'Tu contraseña se actualizó correctamente. Ya puedes iniciar sesión.' });
  } catch (err) {
    console.error('Error en restablecer-password:', err);
    res.status(500).json({ mensaje: 'Error al restablecer la contraseña' });
  }
});

module.exports = router;