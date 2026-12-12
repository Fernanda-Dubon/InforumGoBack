// Pruebas de "asignar vacaciones" (permiso vacaciones.asignar). NO toca la base de datos real ni envía correos.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { mock } = require('node:test');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

const d = (iso) => new Date(iso + 'T12:00:00');
const insertados = [];
stub('db.js', {
  query: async (sql, params) => {
    if (/INSERT INTO solicitudes_vacaciones/.test(sql)) { insertados.push({ sql, params }); return [{ insertId: 88 }]; }
    if (/SELECT fecha_inicio, dias_solicitados FROM solicitudes_vacaciones/.test(sql) || /SELECT periodo_inicio, dias FROM vacaciones_ajustes/.test(sql)) return [[]];   // detalle por período (saldo negativo): sin datos
    if (/SUM\(dias_solicitados\)/.test(sql) || /SUM\(dias\)/.test(sql)) return [[{ total: 0 }]];
    if (/SELECT email FROM usuarios WHERE empleado_id/.test(sql)) return [[{ email: 'empleado@prueba.test' }]];
    if (/SELECT uj\.email/.test(sql)) return [[{ email: 'jefe@prueba.test' }]];
    if (/SELECT DISTINCT u\.email/.test(sql)) return [[{ email: 'rrhh@prueba.test' }]];
    throw new Error('Consulta no prevista en la prueba: ' + sql.slice(0, 70));
  }
});
const correos = [];
stub('utils/mailer.js', { enviarCorreo: async (para, asunto, html) => { correos.push({ para, asunto, html }); } });
stub('middleware/verificarToken.js', (req, res, next) => { req.usuario = JSON.parse(req.headers['x-usuario']); next(); });
let traslape = null;
stub('models/feriado.model.js', { listarFechasEnRango: async () => new Set(), buscarEnFechas: async () => [{ fecha: '2026-12-25', nombre: 'Navidad' }].filter(() => false) });
stub('models/disponibilidad.model.js', { existeTraslape: async () => traslape });
const LIDERA = { 20: [10], 21: [99], 22: [] };
stub('models/departamento.model.js', { listarPorJefe: async (u) => (LIDERA[u] || []).map(id => ({ id })) });
const EMPLEADO_DEL_USUARIO = { 20: { id: 100 }, 30: { id: 101 } };       // el usuario 20 es el empleado 100 (jefe); el 30 es el empleado 101 (RRHH)
stub('models/usuario.model.js', { obtenerEmpleadoDeUsuario: async (u) => EMPLEADO_DEL_USUARIO[u] || null });
stub('models/copiaSolicitud.model.js', { listarConCorreo: async () => [], esCopiado: async () => false, listar: async () => [], validarCopiados: async () => ({ ids: [], usuarios: [] }), guardar: async () => {} });
stub('utils/copiasCorreo.js', { notaCopiaHtml: () => '', avisarResultadoACopiados: async () => {} });
const TODOS = [
  { id: 100, codigo: 'EMP-100', nombre_completo: 'Jefa Consultoría', fecha_ingreso: d('2020-01-10'), tipo_empleado: 'planilla', departamento_id: 10, departamento_nombre: 'Consultoría', puesto_nombre: 'Jefa' },
  { id: 1, codigo: 'EMP-001', nombre_completo: 'Ana Planilla', fecha_ingreso: d('2024-03-10'), tipo_empleado: 'planilla', departamento_id: 10, departamento_nombre: 'Consultoría', puesto_nombre: 'Consultora' },
  { id: 2, codigo: 'EMP-002', nombre_completo: 'Carla Nueva', fecha_ingreso: d('2026-07-20'), tipo_empleado: 'servicio', departamento_id: 10, departamento_nombre: 'Consultoría', puesto_nombre: 'Consultora' },
  { id: 3, codigo: 'EMP-003', nombre_completo: 'Dan Comercial', fecha_ingreso: d('2024-03-10'), tipo_empleado: 'planilla', departamento_id: 20, departamento_nombre: 'Comercial', puesto_nombre: 'Vendedor' },
  { id: 101, codigo: 'EMP-101', nombre_completo: 'RRHH Persona', fecha_ingreso: d('2020-01-10'), tipo_empleado: 'planilla', departamento_id: 30, departamento_nombre: 'RRHH', puesto_nombre: 'Analista' }
];
const llamadas = [];
stub('models/empleado.model.js', {
  buscarPorId: async () => ({}), listarTodos: async () => [],
  listarActivosPorDepartamentos: async (ids) => { llamadas.push(ids); return ids === null ? TODOS : TODOS.filter(e => ids.includes(e.departamento_id)); }
});

const express = require(B + 'node_modules/express');
const router = require(B + 'routes/vacaciones.routes.js');
const app = express(); app.use(express.json()); app.use('/api/vacaciones', router);
let server, base;
test.before(async () => { await new Promise(r => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}/api/vacaciones`; });
test.after(() => { mock.timers.reset(); server.close(); });
// "Hoy" fijo: miércoles 9/12/2026
test.beforeEach(() => { insertados.length = 0; correos.length = 0; llamadas.length = 0; traslape = null; mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-09T12:00:00') }); });

const JEFE = { id: 20, permisos: ['vacaciones.asignar'] };                                   // lidera el departamento 10 (es el empleado 100)
const RRHH = { id: 30, permisos: ['vacaciones.asignar', 'general.ver_toda_empresa'] };       // ve toda la empresa (es el empleado 101)
const enviar = async (metodo, url, body, usuario = JEFE) => {
  const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', 'x-usuario': JSON.stringify(usuario) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() };
};
const asignar = (extra = {}, usuario) => enviar('POST', '/asignar', { empleadoId: 1, fechaInicio: '2026-12-14', fechaFin: '2026-12-16', ...extra }, usuario);

test('un jefe asigna vacaciones a alguien de su equipo: se crea YA APROBADA, con el registro de quién la asignó, y avisa por correo', async () => {
  const r = await asignar();
  assert.equal(r.status, 201, JSON.stringify(r.json)); assert.equal(r.json.diasSolicitados, 3);
  assert.match(insertados[0].sql, /'Aprobado'/);
  assert.match(insertados[0].sql, /asignado_por_usuario_id, asignado_en/);
  const p = insertados[0].params;      // [empleado, inicio, fin, dias, medio_dia, motivo, creado_por, revisado_por, asignado_por]
  assert.deepEqual([p[0], p[1], p[2], p[3], p[4]], [1, '2026-12-14', '2026-12-16', 3, null]);
  assert.deepEqual(p.slice(6), [20, 20, 20]);                                            // quién la asignó
  assert.deepEqual(correos[0].para.sort(), ['empleado@prueba.test', 'jefe@prueba.test', 'rrhh@prueba.test']);
  assert.match(correos[0].asunto, /Vacaciones asignadas/); assert.match(correos[0].html, /Saldo después de la asignación:<\/strong> 19 días/);
});

test('el jefe solo asigna a SU equipo: a alguien de otro departamento, o inexistente, se rechaza', async () => {
  assert.equal((await asignar({ empleadoId: 3 })).status, 403);        // Dan es de Comercial
  assert.equal((await asignar({ empleadoId: 999 })).status, 403);      // no existe / no está activo
  assert.equal(insertados.length, 0);
  assert.deepEqual(llamadas.slice(-1)[0], [10]);                       // consultó solo su departamento
});

test('nadie se asigna vacaciones a sí mismo (ni el jefe ni quien ve toda la empresa)', async () => {
  const jefe = await asignar({ empleadoId: 100 });                     // el jefe es el empleado 100
  assert.equal(jefe.status, 403); assert.match(jefe.json.mensaje, /a ti mismo/);
  const rrhh = await asignar({ empleadoId: 101 }, RRHH);
  assert.equal(rrhh.status, 403); assert.match(rrhh.json.mensaje, /a ti mismo/);
  assert.equal(insertados.length, 0);
});

test('quien ve toda la empresa puede asignar a cualquier empleado activo', async () => {
  for (const empleadoId of [1, 3]) assert.equal((await asignar({ empleadoId }, RRHH)).status, 201);
  assert.deepEqual(llamadas.slice(-1)[0], null);
  assert.equal(insertados.length, 2);
});

test('sin el permiso vacaciones.asignar no se puede (ni listar), aunque lidere o vea toda la empresa', async () => {
  for (const usuario of [{ id: 20, permisos: ['vacaciones.crear', 'general.ver_toda_empresa'] }, { id: 20, permisos: [] }]) {
    assert.equal((await asignar({}, usuario)).status, 403);
    assert.equal((await enviar('GET', '/asignables', null, usuario)).status, 403);
  }
  assert.equal(insertados.length, 0);
});

test('sin la antelación de 2 días: se puede asignar desde hoy; no fechas pasadas', async () => {
  assert.equal((await asignar({ fechaInicio: '2026-12-09', fechaFin: '2026-12-09' })).status, 201);   // hoy mismo
  assert.equal((await asignar({ fechaInicio: '2026-12-10', fechaFin: '2026-12-10' })).status, 201);   // mañana (la solicitud normal exige 2 días)
  const pasada = await asignar({ fechaInicio: '2026-12-08', fechaFin: '2026-12-08' });
  assert.equal(pasada.status, 400); assert.match(pasada.json.mensaje, /anterior a hoy/);
  assert.equal(insertados.length, 2);
});

test('YA NO se bloquea si no alcanza: se asigna de más y el saldo queda en negativo (ver prueba_saldo_negativo)', async () => {
  // Carla (servicio, 4 meses) tiene 5 días: lunes 14 al lunes 21 = 6 días laborables
  const mucho = await asignar({ empleadoId: 2, fechaInicio: '2026-12-14', fechaFin: '2026-12-21' });
  assert.equal(mucho.status, 201, JSON.stringify(mucho.json)); assert.equal(mucho.json.saldoDespues, -1); assert.equal(mucho.json.diasPendientes, 1);
  assert.match(mucho.json.mensaje, /quedó en -1.*se descontarán al iniciar su siguiente período/);
  assert.equal(insertados.length, 1);
  assert.match(correos[0].html, /Saldo después de la asignación:<\/strong> -1 días/); assert.match(correos[0].html, /Quedó en negativo.*1 día\(s\) más.*siguiente período/);
  insertados.length = 0;
  const justo = await asignar({ empleadoId: 2, fechaInicio: '2026-12-14', fechaFin: '2026-12-18' });   // lunes a viernes = 5
  assert.equal(justo.status, 201); assert.equal(justo.json.diasSolicitados, 5);
});

test('medio día: solo para un día, cuenta 0.5 y se guarda la mitad; en un rango se rechaza', async () => {
  const r = await asignar({ fechaInicio: '2026-12-14', fechaFin: '2026-12-14', medioDia: 'PM' });
  assert.equal(r.status, 201); assert.deepEqual([insertados[0].params[3], insertados[0].params[4]], [0.5, 'PM']);
  assert.match(correos[0].html, /medio día \(tarde\)/);
  assert.equal((await asignar({ medioDia: 'AM' })).status, 400);                 // 14 al 16 con medio día
});

test('sigue sin permitir fines de semana y valida traslapes con otras ausencias', async () => {
  const finde = await asignar({ fechaInicio: '2026-12-12', fechaFin: '2026-12-14' });    // sábado
  assert.equal(finde.status, 400); assert.match(finde.json.mensaje, /sábado ni domingo/);
  traslape = { tipo: 'Permiso', fecha_inicio: d('2026-12-15'), fecha_fin: d('2026-12-15') };
  const choque = await asignar();
  assert.equal(choque.status, 409); assert.match(choque.json.mensaje, /Ana Planilla ya tiene un\(a\) Permiso/);
  assert.equal(insertados.length, 0);
});

test('faltan datos o fecha fin antes del inicio: 400', async () => {
  assert.equal((await enviar('POST', '/asignar', { fechaInicio: '2026-12-14', fechaFin: '2026-12-16' })).status, 400);       // sin empleado
  assert.equal((await enviar('POST', '/asignar', { empleadoId: 1, fechaInicio: '2026-12-14' })).status, 400);                // sin fecha fin
  assert.equal((await asignar({ fechaInicio: '2026-12-16', fechaFin: '2026-12-14' })).status, 400);
});

test('GET /asignables: solo su equipo, sin él mismo, con los días disponibles de cada uno', async () => {
  const r = await enviar('GET', '/asignables');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.map(e => e.nombre_completo).sort(), ['Ana Planilla', 'Carla Nueva']);       // no aparece la jefa (él mismo) ni Comercial
  assert.deepEqual(Object.fromEntries(r.json.map(e => [e.nombre_completo, e.diasDisponibles])), { 'Ana Planilla': 22, 'Carla Nueva': 5 });
  const todos = await enviar('GET', '/asignables', null, RRHH);
  assert.deepEqual(todos.json.map(e => e.nombre_completo).sort(), ['Ana Planilla', 'Carla Nueva', 'Dan Comercial', 'Jefa Consultoría']);   // todos menos él mismo (RRHH Persona)
});

// ---------------- Cancelar una asignada: la corrige quien la asignó, no el empleado ----------------
test('una asignada la puede cancelar quien la asignó (no es lo suyo) pero no el propio empleado', async () => {
  stub('models/vacaciones.model.js', require(B + 'models/vacaciones.model.js'));
  const modelo = require(B + 'models/vacaciones.model.js');
  const original = modelo.buscarPorId;
  const fila = (extra) => ({ id: 5, empleado_id: 1, estado: 'Aprobado', fecha_inicio: d('2026-12-14'), fecha_fin: d('2026-12-16'), dias_solicitados: 3,
    creado_por_usuario_id: 20, asignado_por_usuario_id: 20, nombre_completo: 'Ana', departamento_id: 10, ...extra });
  modelo.buscarPorId = async () => fila();
  modelo.cancelar = async () => true;
  try {
    // quien la asignó (usuario 20) la corrige: permitido
    const asigno = await enviar('PUT', '/5/cancelar', { motivo: 'Se asignó por error' }, { id: 20, permisos: ['vacaciones.cancelar'] });
    assert.equal(asigno.status, 200, JSON.stringify(asigno.json));
    // el propio empleado (usuario 40 = empleado 1) no puede cancelar las suyas
    EMPLEADO_DEL_USUARIO[40] = { id: 1 };
    const propio = await enviar('PUT', '/5/cancelar', { motivo: 'x' }, { id: 40, permisos: ['vacaciones.cancelar', 'general.ver_toda_empresa'] });
    assert.equal(propio.status, 403); assert.match(propio.json.mensaje, /propias vacaciones/);
    // una pedida por el empleado sigue con la regla de siempre: no la cancela quien la creó
    modelo.buscarPorId = async () => fila({ asignado_por_usuario_id: null, creado_por_usuario_id: 40 });
    const suya = await enviar('PUT', '/5/cancelar', { motivo: 'x' }, { id: 40, permisos: ['vacaciones.cancelar', 'general.ver_toda_empresa'] });
    assert.equal(suya.status, 403);
  } finally { modelo.buscarPorId = original; }
});
