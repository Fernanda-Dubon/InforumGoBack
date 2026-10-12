//1. VerificarToken, llena el req.usuario para usar en el requierePermiso
const jwt = require('jsonwebtoken'); //Importa librería jsonwebtoken

function verificarToken(req, res, next) {
  const authHeader = req.headers['authorization']; //En el autorization se guarda el token en cada petición del front al back y este se guarda en authHeader
  const token = authHeader && authHeader.split(' ')[1]; // Da el formato: "Bearer <token>"

  if (!token) { //Sino se encuentra el token o está vacío
    return res.status(401).json({ mensaje: 'Token no proporcionado' }); //retorna y no permite continuar
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => { //verifica que el token no esté vencido 
    if (err) { //Callback para detener el proceso si el token no es valido
      return res.status(403).json({ mensaje: 'Token inválido o expirado' });
    }
    req.usuario = decoded; // decoded es el mismo paquete del token desempacado (id, email, rolId, permisos, departamentosLiderados)
    next();
  });
}

module.exports = verificarToken;