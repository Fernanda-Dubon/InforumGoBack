//2. Complemento de verificarToken
// Valida que el usuario autenticado (req.usuario) tenga los permisos.

function requierePermiso(codigoOFuncion) {
  return (req, res, next) => {
    const permisos = req.usuario?.permisos || [];
    const codigo = typeof codigoOFuncion === 'function' ? codigoOFuncion(req) : codigoOFuncion;

    if (!codigo || !permisos.includes(codigo)) {
      return res.status(403).json({ mensaje: 'No tienes permiso para realizar esta acción' });
    }
    next();
  };
}

module.exports = requierePermiso;
