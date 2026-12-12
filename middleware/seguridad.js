// Seguridad de la API sin dependencias externas:
//  1) headers de seguridad en todas las respuestas;
//  2) bloqueo temporal del inicio de sesión tras varios intentos fallidos (fuerza bruta).

// La API solo responde JSON y archivos descargables: no necesita cargar nada ni mostrarse dentro de otro sitio.
function headersSeguridad(req, res, next) {
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

// Cuenta los intentos fallidos por IP y correo. Al llegar a `maxIntentos` dentro de `ventanaMs`,
// bloquea ese par durante `bloqueoMs`. Un inicio de sesión correcto limpia el contador.
function crearLimitadorLogin({ maxIntentos = 5, ventanaMs = 15 * 60 * 1000, bloqueoMs = 15 * 60 * 1000, ahora = () => Date.now() } = {}) {
  const intentos = new Map(); // clave -> { fallos, desde, bloqueadoHasta }

  const clave = (req) => `${req.ip || ''}|${String((req.body && req.body.email) || '').trim().toLowerCase()}`;

  function limpiarVencidos() {
    const t = ahora();
    for (const [k, v] of intentos) {
      if (v.bloqueadoHasta <= t && t - v.desde > ventanaMs) intentos.delete(k);
    }
  }

  // Devuelve los segundos que faltan si está bloqueado; 0 si puede intentar.
  function segundosBloqueado(req) {
    const v = intentos.get(clave(req));
    if (!v) return 0;
    const falta = v.bloqueadoHasta - ahora();
    return falta > 0 ? Math.ceil(falta / 1000) : 0;
  }

  function registrarFallo(req) {
    const k = clave(req);
    const t = ahora();
    let v = intentos.get(k);
    if (!v || t - v.desde > ventanaMs) v = { fallos: 0, desde: t, bloqueadoHasta: 0 };
    v.fallos += 1;
    if (v.fallos >= maxIntentos) v.bloqueadoHasta = t + bloqueoMs;
    intentos.set(k, v);
    if (intentos.size > 5000) limpiarVencidos();
  }

  function limpiar(req) {
    intentos.delete(clave(req));
  }

  // Middleware: responde 429 mientras dure el bloqueo.
  function verificar(req, res, next) {
    const s = segundosBloqueado(req);
    if (s > 0) {
      res.setHeader('Retry-After', String(s));
      return res.status(429).json({ mensaje: `Demasiados intentos fallidos. Intenta de nuevo en ${Math.ceil(s / 60)} minuto(s).` });
    }
    next();
  }

  return { verificar, registrarFallo, limpiar, segundosBloqueado };
}

module.exports = { headersSeguridad, crearLimitadorLogin };
