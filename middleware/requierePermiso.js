// Valida que el usuario autenticado (req.usuario, seteado por verificarToken)
// tenga el código de permiso indicado. Los permisos del rol se embeben en el
// JWT al hacer login (ver auth.routes.js), así no hay que ir a la BD en cada
// petición.
//
// Uso:
//   router.post('/', verificarToken, requierePermiso('usuarios.crear'), handler)
//
// También soporta pasar una función para permisos condicionales (ej. el
// mismo endpoint aprueba o rechaza según el body):
//   requierePermiso(req => req.body.estado === 'Aprobado' ? 'permisos.aprobar' : 'permisos.rechazar')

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
