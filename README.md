# InforumGo · Backend

[![Pruebas](https://github.com/Fernanda-Dubon/InforumGoBack/actions/workflows/pruebas.yml/badge.svg)](https://github.com/Fernanda-Dubon/InforumGoBack/actions/workflows/pruebas.yml)

API REST de **InforumGo**, la plataforma de Grupo Inforum para gestionar permisos, incapacidades y vacaciones del personal y los envíos de correo a clientes.

**Token de propiedad:** `LEARN-CAP-B96803C1`

## Tecnologías

Node.js · Express · MySQL (Aiven) · JWT · bcrypt · Resend (correo) · Cloudinary (archivos) · node-cron (tareas programadas).

## Arquitectura

| Pieza | Dónde corre |
|---|---|
| Frontend Angular | Firebase Hosting — `https://inforumgo.web.app` |
| Esta API | Render — `https://inforumgoback.onrender.com/api` |
| Base de datos MySQL | Aiven (conexión con SSL) |
| Archivos (comprobantes, fotos) | Cloudinary, en privado con enlace firmado |
| Correos | Resend |

## Cómo correrlo

```bash
npm install
cp .env.example .env   # y llenar los valores
npm run dev            # http://localhost:3000/api/health
```

## Pruebas automáticas

```bash
npm test
```

Las pruebas (`pruebas/*.test.js`) usan el runner nativo de Node y **no tocan la base de datos real**: la reemplazan por datos en memoria. Cubren el cálculo del saldo de vacaciones, el saldo negativo, cancelaciones, asignaciones, eventos y la seguridad del inicio de sesión.

## Integración continua y entrega continua

- **Integración continua:** GitHub Actions corre `npm test` en cada push y pull request ([`.github/workflows/pruebas.yml`](.github/workflows/pruebas.yml)).
- **Entrega continua:** Render despliega automáticamente cada commit de `main`.

## Seguridad

- Contraseñas con bcrypt; sesión con JWT de 8 horas.
- Permisos por rol en cada ruta: sin el permiso, la API responde `403`.
- Headers de seguridad: `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Strict-Transport-Security`.
- Bloqueo por fuerza bruta: 5 intentos fallidos de inicio de sesión bloquean 15 minutos (`429`).
- Consultas SQL con parámetros (sin inyección SQL).
- Secretos fuera del código: solo en variables de entorno; el `.env` está en `.gitignore`.

## Documentación de la API

Ver [`docs/API.md`](docs/API.md).

## Operación

- **Bitácoras:** los registros de Render muestran las tareas programadas (vacaciones a diario a las 7:00; anuncios y envíos cada 5 minutos) y los errores.
- **Salud:** `GET /api/health` responde `{ "estado": "ok" }`.
