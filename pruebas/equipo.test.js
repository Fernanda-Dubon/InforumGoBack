// Pruebas de GET /api/vacaciones/equipo (Vacaciones del Equipo). NO toca la base de datos real:
// db.js está simulado (solo responde las sumas de vacaciones con 0) y el correo ni se carga.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { mock } = require('node:test');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

stub('db.js', {
  query: async (sql) => {
    if (/SELECT fecha_inicio, dias_solicitados FROM solicitudes_vacaciones/.test(sql) || /SELECT periodo_inicio, dias FROM vacaciones_ajustes/.test(sql)) return [[]];   // detalle por período (saldo negativo): sin datos
    if (/SUM\(/.test(sql)) return [[{ total: 0 }]];
    throw new Error('PROHIBIDO usar la base de datos: ' + sql.slice(0, 50));
  }
});
stub('utils/mailer.js', { enviarCorreo: async () => { throw new Error('PROHIBIDO enviar correos'); } });
// verificarToken simulado: el "usuario" llega en un encabezado de la prueba
stub('middleware/verificarToken.js', (req, res, next) => { req.usuario = JSON.parse(req.headers['x-usuario']); next(); });

const D = (s) => new Date(s + 'T12:00:00');
const EMPLEADOS = [
  { id: 1, codigo: 'EMP-001', nombre_completo: 'Ana Planilla', fecha_ingreso: D('2024-03-10'), tipo_empleado: 'planilla', departamento_id: 10, departamento_nombre: 'Consultoría', puesto_nombre: 'Consultora' },
  { id: 2, codigo: 'EMP-002', nombre_completo: 'Beto Servicio', fecha_ingreso: D('2022-05-01'), tipo_empleado: 'servicio', departamento_id: 10, departamento_nombre: 'Consultoría', puesto_nombre: 'Consultor' },
  { id: 3, codigo: 'EMP-003', nombre_completo: 'Carla Jefa', fecha_ingreso: D('2026-07-20'), tipo_empleado: 'servicio', departamento_id: 10, departamento_nombre: 'Consultoría', puesto_nombre: 'Jefa' },
  { id: 4, codigo: 'EMP-004', nombre_completo: 'Dan Comercial', fecha_ingreso: D('2025-01-15'), tipo_empleado: 'planilla', departamento_id: 20, departamento_nombre: 'Comercial', puesto_nombre: 'Vendedor' },
  { id: 5, codigo: 'EMP-005', nombre_completo: 'Eva Soporte', fecha_ingreso: D('2023-02-01'), tipo_empleado: 'servicio', departamento_id: 30, departamento_nombre: 'Soporte', puesto_nombre: 'Técnica' }
];
const llamadas = []; // con qué filtro pidió la ruta a los empleados
stub('models/empleado.model.js', {
  listarActivosPorDepartamentos: async (ids) => { llamadas.push(ids); return ids === null ? EMPLEADOS : EMPLEADOS.filter(e => ids.includes(e.departamento_id)); }
});
const LIDERA = { 100: [10], 200: [10, 20], 300: [], 400: [] };
stub('models/departamento.model.js', { listarPorJefe: async (usuarioId) => (LIDERA[usuarioId] || []).map(id => ({ id })) });
stub('models/feriado.model.js', {}); stub('models/disponibilidad.model.js', {});
stub('models/usuario.model.js', { obtenerEmpleadoDeUsuario: async () => null });
stub('models/copiaSolicitud.model.js', {}); stub('utils/copiasCorreo.js', {});

const express = require(B + 'node_modules/express');
const router = require(B + 'routes/vacaciones.routes.js');
const app = express(); app.use(express.json()); app.use('/api/vacaciones', router);

let server, base;
test.before(async () => { await new Promise(r => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}/api/vacaciones`; });
test.after(() => { mock.timers.reset(); server.close(); });
test.beforeEach(() => { llamadas.length = 0; mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-24T12:00:00') }); });

const PERM = ['vacaciones.ver_equipo'];
const pedir = async (usuario) => {
  const r = await fetch(base + '/equipo', { headers: { 'x-usuario': JSON.stringify(usuario) } });
  return { status: r.status, json: await r.json() };
};
const nombres = (r) => r.json.map(e => e.nombre_completo).sort();

test('un jefe ve solo a los empleados de su departamento (incluida ella misma), con el filtro hecho en el servidor', async () => {
  const r = await pedir({ id: 100, permisos: PERM });
  assert.equal(r.status, 200);
  assert.deepEqual(nombres(r), ['Ana Planilla', 'Beto Servicio', 'Carla Jefa']);
  assert.deepEqual(llamadas, [[10]]);                       // pidió solo su departamento, no a toda la empresa
  assert.ok(!nombres(r).includes('Dan Comercial') && !nombres(r).includes('Eva Soporte'));
});

test('un jefe de dos departamentos ve a los dos', async () => {
  const r = await pedir({ id: 200, permisos: PERM });
  assert.deepEqual(nombres(r), ['Ana Planilla', 'Beto Servicio', 'Carla Jefa', 'Dan Comercial']);
  assert.deepEqual(llamadas, [[10, 20]]);
});

test('con el permiso pero sin departamentos a cargo: lista vacía (no ve a nadie)', async () => {
  const r = await pedir({ id: 300, permisos: PERM });
  assert.equal(r.status, 200); assert.deepEqual(r.json, []);
});

test('con "ver toda la empresa" ve a todos los activos', async () => {
  const r = await pedir({ id: 400, permisos: [...PERM, 'general.ver_toda_empresa'] });
  assert.equal(r.json.length, 5);
  assert.deepEqual(llamadas, [null]);
});

test('sin el permiso vacaciones.ver_equipo: 403, aunque tenga otros permisos de vacaciones o lidere un departamento', async () => {
  for (const permisos of [[], ['vacaciones.ver'], ['vacaciones.ver', 'general.ver_toda_empresa']]) {
    const r = await pedir({ id: 100, permisos });
    assert.equal(r.status, 403, JSON.stringify(permisos));
  }
  assert.deepEqual(llamadas, []);                            // ni siquiera consultó empleados
});

test('cada fila trae el saldo con las reglas actuales y los días por vencer', async () => {
  const r = await pedir({ id: 100, permisos: PERM });
  const f = (n) => r.json.find(e => e.nombre_completo === n);
  // Ana: planilla con 2 aniversarios, sin tomar nada = 22; del período vigente se queda con 12, así que 10 vencen
  assert.equal(f('Ana Planilla').diasDisponibles, 22); assert.equal(f('Ana Planilla').diasAcumulados, 10); assert.equal(f('Ana Planilla').diasPorVencer, 10);
  // Beto: servicio con más de 1 año = 15 y todo vence en su aniversario
  assert.equal(f('Beto Servicio').diasDisponibles, 15); assert.equal(f('Beto Servicio').diasPorVencer, 15);
  // Carla: servicio con 4 meses = 5 días (primer año)
  assert.equal(f('Carla Jefa').diasDisponibles, 5); assert.equal(f('Carla Jefa').diasPorVencer, 5);
  assert.equal(f('Ana Planilla').fechaVencimiento, '2027-03-10');
  for (const e of r.json) for (const campo of ['id', 'codigo', 'departamento_nombre', 'puesto_nombre', 'tipo_empleado', 'diasCorrespondientes', 'diasTomados', 'diasRebajados', 'fechaVencimiento']) assert.ok(campo in e, campo);
});

test('planilla con 1 aniversario no tiene nada por vencer (todo se acumula al siguiente período)', async () => {
  const r = await pedir({ id: 200, permisos: PERM });
  const dan = r.json.find(e => e.nombre_completo === 'Dan Comercial');
  assert.equal(dan.diasDisponibles, 10); assert.equal(dan.diasPorVencer, 0);
});

test('la ruta /equipo no se confunde con /:id y la base de datos real nunca se usó', async () => {
  const r = await pedir({ id: 100, permisos: PERM });
  assert.equal(r.status, 200); assert.ok(Array.isArray(r.json));
});
