const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { buscarPorEmail, obtenerPermisosPorRol } = require('../models/usuario.model');
const verificarToken = require('../middleware/verificarToken');
const departamentoModel = require('../models/departamento.model');
const crypto = require('crypto');
const tokenRecuperacionModel = require('../models/tokenRecuperacion.model');
const { enviarCorreo } = require('../utils/mailer');
const { actualizarPassword, buscarPorId } = require('../models/usuario.model');
const { crearLimitadorLogin } = require('../middleware/seguridad');

function escaparHtml(texto) {
  return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const router = express.Router();

// Arma el token y los datos de sesión de un usuario (los usa el login y el cambio de contraseña inicial).
async function construirSesion(usuario) {
  const permisos = await obtenerPermisosPorRol(usuario.rol_id);
  // Departamentos que este usuario lidera (jefe_usuario_id) — el frontend
  // lo necesita para decidir qué puede gestionar sin depender del nombre
  // del rol (ej. editar un anuncio de un departamento que lidera).
  const departamentosLiderados = (await departamentoModel.listarPorJefe(usuario.id)).map(d => d.id);
  const debeCambiarPassword = !!usuario.debe_cambiar_password;

  // El token siempre dura lo configurado en JWT_EXPIRES_IN ("Recuérdame" solo recuerda datos en el login).
  const payload = {
    id: usuario.id,
    email: usuario.email,
    rolId: usuario.rol_id,
    rolNombre: usuario.rol_nombre,
    permisos,
    departamentosLiderados
  };
  if (debeCambiarPassword) payload.debeCambiarPassword = true;
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN });

  return {
    token,
    usuario: {
      id: usuario.id,
      nombre: usuario.nombre,
      email: usuario.email,
      rolId: usuario.rol_id,
      fotoPerfil: usuario.foto_perfil,
      rolNombre: usuario.rol_nombre,
      permisos,
      departamentosLiderados,
      debeCambiarPassword
    }
  };
}

// Fuerza bruta: 5 intentos fallidos con el mismo correo desde la misma IP bloquean 15 minutos (respuesta 429).
const limitadorLogin = crearLimitadorLogin({ maxIntentos: 5, ventanaMs: 15 * 60 * 1000, bloqueoMs: 15 * 60 * 1000 });

router.post('/login', limitadorLogin.verificar, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ mensaje: 'Email y contraseña son obligatorios' });
    }

    // La consulta usa parámetros (?), así que un correo como  ' OR '1'='1  se busca como texto y no altera el SQL.
    const usuario = await buscarPorEmail(email);
    if (!usuario) {
      limitadorLogin.registrarFallo(req);
      return res.status(401).json({ mensaje: 'Credenciales inválidas' });
    }

    if (!usuario.activo) {
      return res.status(403).json({ mensaje: 'Este usuario está inactivo. Contacta al administrador.' });
    }

    const passwordValido = await bcrypt.compare(password, usuario.password_hash);
    if (!passwordValido) {
      limitadorLogin.registrarFallo(req);
      return res.status(401).json({ mensaje: 'Credenciales inválidas' });
    }

    limitadorLogin.limpiar(req);
    res.json(await construirSesion(usuario));
  } catch (err) {
    console.error('Error en login:', err);
    res.status(500).json({ mensaje: 'Error interno al iniciar sesión' });
  }
});

// URL base del frontend, para armar el enlace del correo.
// Ej: FRONTEND_URL=https://inforumgo.web.app en producción,
//     FRONTEND_URL=http://localhost:4200 en desarrollo.
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:4200';

// POST /api/auth/cambiar-password-inicial
// Primer ingreso con la contraseña temporal que puso un administrador: se elige una contraseña nueva (con confirmación)
// y se devuelve una sesión nueva ya sin la marca de cambio obligatorio.
router.post('/cambiar-password-inicial', verificarToken, async (req, res) => {
  try {
    const { passwordNueva, confirmarPassword } = req.body;

    if (!passwordNueva || !confirmarPassword) {
      return res.status(400).json({ mensaje: 'Debes escribir la contraseña nueva y confirmarla' });
    }
    if (passwordNueva !== confirmarPassword) {
      return res.status(400).json({ mensaje: 'Las contraseñas no coinciden' });
    }
    if (passwordNueva.length < 8) {
      return res.status(400).json({ mensaje: 'La contraseña debe tener al menos 8 caracteres' });
    }

    const usuario = await buscarPorEmail(req.usuario.email);
    if (!usuario || !usuario.activo) {
      return res.status(403).json({ mensaje: 'Este usuario está inactivo. Contacta al administrador.' });
    }
    if (await bcrypt.compare(passwordNueva, usuario.password_hash)) {
      return res.status(400).json({ mensaje: 'La contraseña nueva debe ser diferente a la temporal' });
    }

    await actualizarPassword(usuario.id, await bcrypt.hash(passwordNueva, 10), false);
    usuario.debe_cambiar_password = 0;

    res.json(await construirSesion(usuario));
  } catch (err) {
    console.error('Error en cambiar-password-inicial:', err);
    res.status(500).json({ mensaje: 'Error al cambiar la contraseña' });
  }
});

// POST /api/auth/olvide-password
router.post('/olvide-password', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ mensaje: 'El correo es obligatorio' });
    }

    const usuario = await buscarPorEmail(String(email).trim());
    if (!usuario) {
      return res.status(404).json({ mensaje: 'Este correo no está registrado en el sistema. Verifica que esté bien escrito o contacta al administrador.' });
    }
    // Un usuario desactivado no puede recuperar su contraseña (no recibe el enlace)
    if (!usuario.activo) {
      return res.status(403).json({ mensaje: 'Este usuario está inactivo. Contacta al administrador.' });
    }

    await tokenRecuperacionModel.invalidarTokensDeUsuario(usuario.id);

    const token = crypto.randomBytes(32).toString('hex');
    await tokenRecuperacionModel.crear(usuario.id, token); // válido 1 hora (calculado por la base de datos)

    const enlace = `${FRONTEND_URL}/restablecer-password?token=${token}`;

    await enviarCorreo(
      [usuario.email],
      'Recupera tu contraseña — InforumGo',
      `<p>Hola ${usuario.nombre},</p>
       <p>Recibimos una solicitud para restablecer tu contraseña. Si fuiste tú, haz clic en el siguiente enlace (válido por 1 hora):</p>
       <p><a href="${enlace}">${enlace}</a></p>
       <p>Si no fuiste tú, puedes ignorar este correo — tu contraseña actual sigue funcionando normalmente.</p>`
    );

    res.json({ mensaje: 'Te enviamos instrucciones para recuperar tu contraseña. Revisa tu correo (también la carpeta de spam).' });
  } catch (err) {
    console.error('Error en olvide-password:', err);
    res.status(500).json({ mensaje: 'Error al procesar la solicitud' });
  }
});

// GET /api/auth/verificar-token-reset/:token
router.get('/verificar-token-reset/:token', async (req, res) => {
  try {
    const valido = await tokenRecuperacionModel.esValido(req.params.token);
    res.json({ valido });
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
    if (passwordNueva.length < 8) {
      return res.status(400).json({ mensaje: 'La contraseña debe tener al menos 8 caracteres' });
    }

    const valido = await tokenRecuperacionModel.esValido(token);
    if (!valido) {
      return res.status(400).json({ mensaje: 'Este enlace no es válido o ya expiró. Solicita uno nuevo.' });
    }

    const registro = await tokenRecuperacionModel.buscarPorToken(token);
    const passwordHash = await bcrypt.hash(passwordNueva, 10);
    await actualizarPassword(registro.usuario_id, passwordHash);
    await tokenRecuperacionModel.marcarComoUsado(registro.id);

    // Aviso de seguridad al dueño de la cuenta (si falla el envío, el cambio ya quedó hecho)
    try {
      const dueno = await buscarPorId(registro.usuario_id);
      if (dueno?.email) {
        await enviarCorreo(
          [dueno.email],
          'Tu contraseña fue cambiada — InforumGo',
          `<p>Hola ${escaparHtml(dueno.nombre)},</p>
           <p>Te avisamos que la contraseña de tu cuenta de InforumGo fue cambiada.</p>
           <p>Si fuiste tú, no tienes que hacer nada. <strong>Si no fuiste tú</strong>, avisa de inmediato a RRHH o al administrador del sistema.</p>`
        );
      }
    } catch (errAviso) {
      console.error('No se pudo enviar el aviso de cambio de contraseña:', errAviso);
    }

    res.json({ mensaje: 'Tu contraseña se actualizó correctamente. Ya puedes iniciar sesión.' });
  } catch (err) {
    console.error('Error en restablecer-password:', err);
    res.status(500).json({ mensaje: 'Error al restablecer la contraseña' });
  }
});

module.exports = router;