# API de InforumGo

API REST en Node.js + Express. Todas las respuestas son JSON (salvo las exportaciones a Excel).

- **Producción:** `https://inforumgoback.onrender.com/api`
- **Local:** `http://localhost:3000/api`

## Autenticación

1. `POST /api/auth/login` devuelve un **token JWT** que vence en 8 horas (`JWT_EXPIRES_IN`).
2. Cada petición protegida lo envía en el header `Authorization: Bearer <token>`.
3. Además del token, cada ruta exige un **permiso** del rol del usuario (por ejemplo `vacaciones.aprobar`).

| Código | Cuándo |
|---|---|
| `400` | Faltan datos o no son válidos (fechas, feriados, anticipación). |
| `401` | Credenciales inválidas o token no enviado. |
| `403` | Token inválido o vencido, o el rol **no tiene el permiso** de la acción. |
| `429` | Demasiados intentos fallidos de inicio de sesión (5 en 15 minutos con el mismo correo e IP). |
| `500` | Error interno. |

## Ejemplos

### Iniciar sesión

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "sofia@empresa.com", "password": "••••••••" }
```

```json
200 OK
{
  "token": "eyJhbGciOi...",
  "usuario": { "id": 7, "nombre": "Sofía Rivera", "rolNombre": "Empleado", "permisos": ["vacaciones.crear", "..."] }
}
```

### Solicitar vacaciones

```http
POST /api/vacaciones
Authorization: Bearer <token>
Content-Type: application/json

{ "fechaInicio": "2027-01-07", "fechaFin": "2027-01-11", "motivo": "Viaje familiar" }
```

El sistema cuenta solo días hábiles, rechaza feriados y exige dos días de anticipación (`400` con el motivo).

### Aprobar o rechazar una solicitud

```http
PUT /api/vacaciones/25/estado
Authorization: Bearer <token>
Content-Type: application/json

{ "estado": "Aprobado", "comentario": "Aprobado" }
```

Requiere `vacaciones.aprobar` (o `vacaciones.rechazar`). Sin ese permiso responde:

```json
403 Forbidden
{ "mensaje": "No tienes permiso para realizar esta acción" }
```

## Rutas por módulo

| Módulo | Ruta base | Principales operaciones |
|---|---|---|
| Salud del servicio | `GET /api/health` | Comprueba que la API responde (sin token). |
| Autenticación | `/api/auth` | `POST /login`, `POST /cambiar-password-inicial`, `POST /olvide-password`, `POST /restablecer-password` |
| Roles y permisos | `/api/roles`, `/api/permisos` | Crear y editar roles; asignar permisos por módulo. |
| Usuarios | `/api/usuarios` | Alta, edición y activación de usuarios. |
| Empleados | `/api/empleados`, `/api/departamentos`, `/api/puestos` | Catálogos y fichas de empleados; exportación a Excel. |
| Vacaciones | `/api/vacaciones` | `GET /mi-saldo`, `POST /`, `PUT /:id/estado`, `POST /asignar`, `GET /equipo`, `PUT /:id/cancelar` |
| Cuenta de vacaciones | `/api/cuenta-vacaciones` | Rebajas de días con historial (quién y cuándo). |
| Permisos | `/api/solicitudes-permiso` | Solicitar, aprobar y cancelar permisos. |
| Incapacidades | `/api/incapacidades` | Registro con comprobante (PDF o imagen, máx. 5 MB, privado en Cloudinary). |
| Días compensatorios | `/api/dias-compensatorios` | Feriados trabajados y su canje. |
| Calendario | `/api/calendario-ausencias`, `/api/feriados` | Ausencias del equipo y feriados. |
| Anuncios | `/api/anuncios` | Anuncios y eventos con confirmación de asistencia. |
| Comercial | `/api/clientes`, `/api/interacciones`, `/api/seguimientos`, `/api/sectores` | Cartera, contactos y agenda de seguimientos. |
| Correos | `/api/plantillas`, `/api/envios` | Plantillas y envíos masivos (sin reenviar la misma plantilla al mismo cliente). |
| Tableros | `/api/dashboard-comercial`, `/api/dashboard-jefe`, `/api/dashboard-empleado` | Indicadores por rol. |

## Seguridad de la API

- Contraseñas cifradas con **bcrypt**; sesión con **JWT** de 8 horas.
- **Permisos por rol** en cada ruta (`requierePermiso`).
- **CORS**: solo los dominios del frontend pueden llamar a la API desde el navegador.
- **Headers de seguridad** en todas las respuestas: `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Strict-Transport-Security`.
- **Fuerza bruta**: 5 intentos fallidos bloquean el inicio de sesión 15 minutos (`429`).
- **Inyección SQL**: todas las consultas usan parámetros (`?`), nunca texto concatenado.
- **Secretos fuera del código**: claves y contraseñas solo en variables de entorno (ver `.env.example`).
