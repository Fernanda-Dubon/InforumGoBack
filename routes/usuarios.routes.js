const express = require('express');
const bcrypt = require('bcrypt');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const usuarioModel = require('../models/usuario.model');
const rolModel = require('../models/rol.model');
const empleadoModel = require('../models/empleado.model');
const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Traduce el error de MySQL al campo real que chocó — usuarios tiene UNIQUE
// tanto en email como en empleado_id (un empleado solo puede tener una cuenta).
function mensajeDuplicado(sqlMessage) {
  const clave = /for key '(?:[^.']+\.)?([^']+)'/.exec(sqlMessage || '');
  switch (clave && clave[1]) {
    case 'email':
      return 'Ese correo ya está en uso por otro usuario';
    case 'uq_usuario_empleado':
      return 'Ese empleado ya tiene una cuenta de usuario asignada';
    default:
      return 'El correo o el empleado seleccionado ya están en uso por otro usuario';
  }
}

const router = express.Router();

// GET /api/usuarios
router.get('/', verificarToken, requierePermiso('usuarios.ver'), async (req, res) => {
  try {
    const usuarios = await usuarioModel.listarTodos();
    res.json(usuarios);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener usuarios' });
  }
});

// GET /api/usuarios/:id
router.get('/:id', verificarToken, requierePermiso('usuarios.ver'), async (req, res) => {
  try {
    const usuario = await usuarioModel.buscarPorId(req.params.id);
    if (!usuario) return res.status(404).json({ mensaje: 'Usuario no encontrado' });
    res.json(usuario);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el usuario' });
  }
});

// POST /api/usuarios -> crear
router.post('/', verificarToken, requierePermiso('usuarios.crear'), async (req, res) => {
  try {
    const { nombre, email, password, rolId, empleadoId } = req.body;

    if (!nombre || !email || !password || !rolId) {
      return res.status(400).json({ mensaje: 'Nombre, email, contraseña y rol son obligatorios' });
    }

    if (!REGEX_CORREO.test(email.trim())) {
      return res.status(400).json({ mensaje: 'El correo electrónico no es válido' });
    }

    if (password.length < 8) {
      return res.status(400).json({ mensaje: 'La contraseña debe tener al menos 8 caracteres' });
    }

    const existente = await usuarioModel.buscarPorEmail(email);
    if (existente) {
      return res.status(409).json({ mensaje: 'Ya existe un usuario con ese correo' });
    }

    const rol = await rolModel.buscarPorId(rolId);
    if (!rol) {
      return res.status(404).json({ mensaje: 'El rol seleccionado no existe' });
    }

    if (empleadoId) {
      const empleado = await empleadoModel.buscarPorId(empleadoId);
      if (!empleado) {
        return res.status(404).json({ mensaje: 'El empleado seleccionado no existe' });
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const id = await usuarioModel.crear(nombre.trim(), email.trim().toLowerCase(), passwordHash, rolId, empleadoId);
    res.status(201).json({ id, mensaje: 'Usuario creado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: mensajeDuplicado(err.sqlMessage) });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el usuario' });
  }
});

// PUT /api/usuarios/:id -> editar datos (sin contraseña)
router.put('/:id', verificarToken, requierePermiso('usuarios.editar'), async (req, res) => {
  try {
    const { nombre, email, rolId, empleadoId } = req.body;

    if (!nombre || !email || !rolId) {
      return res.status(400).json({ mensaje: 'Nombre, email y rol son obligatorios' });
    }

    if (!REGEX_CORREO.test(email.trim())) {
      return res.status(400).json({ mensaje: 'El correo electrónico no es válido' });
    }

    const rol = await rolModel.buscarPorId(rolId);
    if (!rol) {
      return res.status(404).json({ mensaje: 'El rol seleccionado no existe' });
    }

    if (empleadoId) {
      const empleado = await empleadoModel.buscarPorId(empleadoId);
      if (!empleado) {
        return res.status(404).json({ mensaje: 'El empleado seleccionado no existe' });
      }
    }

    await usuarioModel.actualizar(req.params.id, nombre.trim(), email.trim().toLowerCase(), rolId, empleadoId);
    res.json({ mensaje: 'Usuario actualizado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: mensajeDuplicado(err.sqlMessage) });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el usuario' });
  }
});

// PUT /api/usuarios/:id/password -> cambiar contraseña
// Cualquier usuario autenticado puede cambiar SU PROPIA contraseña (todos los
// roles tienen "Cambiar contraseña" según el documento del proyecto).
// Para cambiar la contraseña de OTRO usuario hace falta el permiso usuarios.editar.
router.put('/:id/password', verificarToken, async (req, res) => {
  try {
    const esPropiaCuenta = Number(req.params.id) === Number(req.usuario.id);
    const tienePermisoEditar = (req.usuario.permisos || []).includes('usuarios.editar');

    if (!esPropiaCuenta && !tienePermisoEditar) {
      return res.status(403).json({ mensaje: 'No tienes permiso para cambiar la contraseña de otro usuario' });
    }

    const { password } = req.body;

    if (!password || password.length < 8) {
      return res.status(400).json({ mensaje: 'La contraseña debe tener al menos 8 caracteres' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    // Si un administrador pone la contraseña de OTRA persona, es temporal: esa persona deberá cambiarla al ingresar.
    await usuarioModel.actualizarPassword(req.params.id, passwordHash, !esPropiaCuenta);
    res.json({ mensaje: 'Contraseña actualizada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar la contraseña' });
  }
});

// PUT /api/usuarios/:id/estado -> activar/inactivar
router.put('/:id/estado', verificarToken, requierePermiso(req => req.body.activo ? 'usuarios.activar' : 'usuarios.inactivar'), async (req, res) => {
  try {
    const { activo } = req.body; // true o false

    if (typeof activo !== 'boolean') {
      return res.status(400).json({ mensaje: 'El campo "activo" debe ser true o false' });
    }

    if (!(await usuarioModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Usuario no encontrado' });
    }

    await usuarioModel.actualizarEstado(req.params.id, activo ? 1 : 0);
    res.json({ mensaje: activo ? 'Usuario activado' : 'Usuario inactivado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el estado' });
  }
});

// Traduce el nombre de la tabla que MySQL menciona en el error a un texto
// claro para la persona — mismo patrón que departamentos/puestos/clientes.
function motivoNoSePuedeEliminar(sqlMessage) {
  const coincidencia = /"[^"]+"\.\s*"([^"]+)"/.exec(sqlMessage || '');
  const tabla = coincidencia ? coincidencia[1] : '';

  switch (tabla) {
    case 'anuncios':
      return 'tiene anuncios publicados';
    case 'incapacidades':
      return 'tiene incapacidades registradas o gestionadas por él';
    case 'solicitudes_permiso':
      return 'tiene solicitudes de permiso registradas o gestionadas por él';
    case 'solicitudes_vacaciones':
      return 'tiene solicitudes de vacaciones registradas o gestionadas por él';
    default:
      return 'tiene información asociada en otro módulo (registros creados o gestionados por este usuario)';
  }
}

// DELETE /api/usuarios/:id
router.delete('/:id', verificarToken, requierePermiso('usuarios.eliminar'), async (req, res) => {
  try {
    if (!(await usuarioModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Usuario no encontrado' });
    }
    await usuarioModel.eliminar(req.params.id);
    res.json({ mensaje: 'Usuario eliminado correctamente' });
  } catch (err) {
    // ER_ROW_IS_REFERENCED_2 = MySQL bloqueó el borrado por el ON DELETE RESTRICT.
    if (err.code === 'ER_ROW_IS_REFERENCED_2') {
      const motivo = motivoNoSePuedeEliminar(err.sqlMessage);
      return res.status(409).json({
        mensaje: `No se puede eliminar: este usuario ${motivo}. Considera inactivarlo en su lugar.`
      });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el usuario' });
  }
});

module.exports = router;
