// Pruebas de seguridad: headers, bloqueo por fuerza bruta e intento de inyección SQL en el login.
// Sin base de datos real ni servicios externos: los modelos se reemplazan por datos en memoria
// y el servidor de prueba escucha solo en localhost, en un puerto libre.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const bcrypt = require('bcrypt');

const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

process.env.JWT_SECRET = 'solo-para-pruebas';
process.env.JWT_EXPIRES_IN = '1h';

const HASH = bcrypt.hashSync('Correcta123', 4);
const consultas = []; // correos con los que se buscó al usuario (para la prueba de inyección)
const USUARIO = { id: 7, email: 'sofia@demo.test', nombre: 'Sofía', rol_id: 3, rol_nombre: 'Empleado', activo: 1, password_hash: HASH, foto_perfil: null, debe_cambiar_password: 0 };

stub('db.js', { query: async () => { throw new Error('La prueba no debe tocar la base de datos'); } });
stub('models/usuario.model.js', {
  buscarPorEmail: async (email) => { consultas.push(email); return email === USUARIO.email ? USUARIO : null; },
  obtenerPermisosPorRol: async () => ['vacaciones.solicitar'],
  actualizarPassword: async () => {},
  buscarPorId: async () => USUARIO,
});
stub('models/departamento.model.js', { listarPorJefe: async () => [] });
stub('models/tokenRecuperacion.model.js', {});
stub('utils/mailer.js', { enviarCorreo: async () => {} });

const express = require('express');
const { headersSeguridad, crearLimitadorLogin } = require(B + 'middleware/seguridad.js');
const authRoutes = require(B + 'routes/auth.routes.js');

function levantar() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(headersSeguridad);
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  return new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
}
const login = (base, body, ip) => fetch(`${base}/api/auth/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify(body),
});

let servidor, base;
test.before(async () => { servidor = await levantar(); base = `http://127.0.0.1:${servidor.address().port}`; });
test.after(() => servidor.close());

// ---------------------------------------------------------------- headers
test('headers: toda respuesta lleva CSP, X-Frame-Options, nosniff, Referrer-Policy y HSTS', async () => {
  const r = await login(base, { email: 'nadie@demo.test', password: 'x' }, '10.0.0.1');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.strictEqual(r.headers.get('x-frame-options'), 'DENY');
  assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(r.headers.get('referrer-policy'), 'no-referrer');
  assert.match(r.headers.get('strict-transport-security'), /max-age=\d+/);
});

// ---------------------------------------------------------------- fuerza bruta
test('fuerza bruta: 5 contraseñas incorrectas bloquean el 6.º intento con 429, aunque la contraseña sea correcta', async () => {
  const ip = '10.0.0.2';
  for (let i = 1; i <= 5; i++) {
    const r = await login(base, { email: USUARIO.email, password: 'Incorrecta' + i }, ip);
    assert.strictEqual(r.status, 401, `intento ${i}`);
  }
  const bloqueado = await login(base, { email: USUARIO.email, password: 'Correcta123' }, ip);
  assert.strictEqual(bloqueado.status, 429);
  assert.ok(Number(bloqueado.headers.get('retry-after')) > 0);
  assert.match((await bloqueado.json()).mensaje, /Demasiados intentos/);
});

test('fuerza bruta: el bloqueo es por IP y correo; otra IP sigue pudiendo entrar', async () => {
  const r = await login(base, { email: USUARIO.email, password: 'Correcta123' }, '10.0.0.3');
  assert.strictEqual(r.status, 200);
  assert.ok((await r.json()).token);
});

test('fuerza bruta: un inicio de sesión correcto reinicia el contador', async () => {
  const ip = '10.0.0.4';
  for (let i = 0; i < 4; i++) await login(base, { email: USUARIO.email, password: 'mal' }, ip);
  assert.strictEqual((await login(base, { email: USUARIO.email, password: 'Correcta123' }, ip)).status, 200);
  for (let i = 0; i < 4; i++) assert.strictEqual((await login(base, { email: USUARIO.email, password: 'mal' }, ip)).status, 401);
});

test('limitador: el bloqueo vence después del tiempo configurado', () => {
  let t = 0;
  const lim = crearLimitadorLogin({ maxIntentos: 3, ventanaMs: 1000, bloqueoMs: 5000, ahora: () => t });
  const req = { ip: '1.1.1.1', body: { email: 'A@demo.test' } };
  for (let i = 0; i < 3; i++) lim.registrarFallo(req);
  assert.strictEqual(lim.segundosBloqueado(req), 5);
  t = 4999; assert.strictEqual(lim.segundosBloqueado(req), 1);
  t = 5000; assert.strictEqual(lim.segundosBloqueado(req), 0);
  assert.strictEqual(lim.segundosBloqueado({ ip: '1.1.1.1', body: { email: ' a@DEMO.test ' } }), 0, 'mismo correo normalizado, ya vencido');
});

// ---------------------------------------------------------------- inyección SQL
test("inyección SQL: un correo como ' OR '1'='1 no entra; se busca como texto literal", async () => {
  const ataque = "' OR '1'='1' -- ";
  const r = await login(base, { email: ataque, password: "' OR '1'='1" }, '10.0.0.5');
  assert.strictEqual(r.status, 401);
  assert.strictEqual(consultas.at(-1), ataque, 'el valor llega intacto como parámetro, no se pega al SQL');
  assert.strictEqual((await r.json()).token, undefined);
});

test('validación: sin correo o contraseña responde 400', async () => {
  const r = await login(base, { email: '' }, '10.0.0.6');
  assert.strictEqual(r.status, 400);
});
