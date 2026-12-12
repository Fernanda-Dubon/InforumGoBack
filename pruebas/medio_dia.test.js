// Pruebas del medio día de vacaciones (crear, editar, correos) y de rebajar medio día en la cuenta de vacaciones.
// NO toca la base de datos real: db.js, los modelos de apoyo y el correo están simulados (todo queda en memoria).
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

// ---- base de datos simulada
const insertados = [];   // solicitudes_vacaciones creadas
const actualizados = []; // solicitudes_vacaciones editadas
const ajustesCreados = [];
let solicitudExistente = null;
stub('db.js', {
  query: async (sql, params) => {
    if (/INSERT INTO solicitudes_vacaciones/.test(sql)) { insertados.push({ sql, params }); return [{ insertId: 77 }]; }
    if (/UPDATE solicitudes_vacaciones/.test(sql) && /medio_dia/.test(sql)) { actualizados.push({ sql, params }); return [{ affectedRows: 1 }]; }
    if (/SELECT fecha_inicio, dias_solicitados FROM solicitudes_vacaciones/.test(sql) || /SELECT periodo_inicio, dias FROM vacaciones_ajustes/.test(sql)) return [[]];   // detalle por período (saldo negativo): sin datos
    if (/SUM\(dias_solicitados\)/.test(sql) || /SUM\(dias\)/.test(sql)) return [[{ total: 0 }]];
    if (/SELECT uj\.email/.test(sql)) return [[{ email: 'jefe@prueba.test' }]];
    if (/SELECT DISTINCT u\.email/.test(sql)) return [[{ email: 'rrhh@prueba.test' }]];
    if (/FROM solicitudes_vacaciones v/.test(sql) && /WHERE v\.id = \?/.test(sql)) return [[solicitudExistente]];
    throw new Error('Consulta no prevista en la prueba: ' + sql.slice(0, 70));
  }
});
const correos = [];
stub('utils/mailer.js', { enviarCorreo: async (para, asunto, html) => { correos.push({ para, asunto, html }); } });
stub('middleware/verificarToken.js', (req, res, next) => { req.usuario = JSON.parse(req.headers['x-usuario']); next(); });
stub('models/feriado.model.js', { listarFechasEnRango: async () => new Set(), buscarEnFechas: async () => [] });
stub('models/disponibilidad.model.js', { existeTraslape: async () => null });
stub('models/departamento.model.js', { listarPorJefe: async () => [] });
stub('models/usuario.model.js', { obtenerEmpleadoDeUsuario: async () => ({ id: 1, nombre_completo: 'Ana', departamento_nombre: 'D', puesto_nombre: 'P' }) });
stub('models/copiaSolicitud.model.js', { validarCopiados: async () => ({ ids: [], usuarios: [] }), guardar: async () => {}, esCopiado: async () => false, listar: async () => [] });
stub('utils/copiasCorreo.js', { notaCopiaHtml: () => '', avisarResultadoACopiados: async () => {} });
// empleado: planilla con 2 aniversarios (22 días disponibles, sin tomar nada)
stub('models/empleado.model.js', {
  buscarPorId: async () => ({ id: 1, fecha_ingreso: new Date('2024-03-10T12:00:00'), tipo_empleado: 'planilla', activo: 1 }),
  listarTodos: async () => []
});

const express = require(B + 'node_modules/express');
const routerVac = require(B + 'routes/vacaciones.routes.js');
const U = require(B + 'utils/vacaciones.util.js');
const app = express(); app.use(express.json()); app.use('/api/vacaciones', routerVac);

let server, base;
test.before(async () => { await new Promise(r => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}/api/vacaciones`; });
test.after(() => server.close());
test.beforeEach(() => { insertados.length = 0; actualizados.length = 0; correos.length = 0; solicitudExistente = null; });

const USUARIO = { id: 5, permisos: ['vacaciones.crear', 'vacaciones.editar'] };
const enviar = async (metodo, url, body) => {
  const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', 'x-usuario': JSON.stringify(USUARIO) }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};
// Un miércoles (laborable) al menos 10 días adelante, y el miércoles siguiente
function miercoles(minDias, semanas = 0) {
  const f = new Date(); f.setDate(f.getDate() + minDias); while (f.getDay() !== 3) f.setDate(f.getDate() + 1); f.setDate(f.getDate() + 7 * semanas);
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
}

test('medio día AM de un solo día: cuenta 0.5 y se guarda la mitad', async () => {
  const dia = miercoles(10);
  const r = await enviar('POST', '/', { fechaInicio: dia, fechaFin: dia, medioDia: 'AM', motivo: 'Cita' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.diasSolicitados, 0.5);
  const p = insertados[0].params;      // [empleado, inicio, fin, dias, medio_dia, motivo, creado_por]
  assert.deepEqual([p[3], p[4]], [0.5, 'AM']);
  assert.match(correos[0].html, /medio día \(mañana\)/);
});

test('medio día PM: se guarda y el correo dice "tarde"; acepta minúsculas', async () => {
  const dia = miercoles(10);
  const r = await enviar('POST', '/', { fechaInicio: dia, fechaFin: dia, medioDia: 'pm' });
  assert.equal(r.status, 201);
  assert.deepEqual([insertados[0].params[3], insertados[0].params[4]], [0.5, 'PM']);
  assert.match(correos[0].html, /medio día \(tarde\)/);
});

test('sin medio día: un día completo cuenta 1 y no guarda mitad (como antes)', async () => {
  const dia = miercoles(10);
  const r = await enviar('POST', '/', { fechaInicio: dia, fechaFin: dia });
  assert.equal(r.status, 201); assert.equal(r.json.diasSolicitados, 1);
  assert.deepEqual([insertados[0].params[3], insertados[0].params[4]], [1, null]);
  assert.match(correos[0].html, /1 días laborables/);
});

test('un rango sin medio día sigue contando días completos (3 días laborables)', async () => {
  const ini = miercoles(10);
  const f = new Date(`${ini}T12:00:00`); f.setDate(f.getDate() + 2);
  const fin = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
  const r = await enviar('POST', '/', { fechaInicio: ini, fechaFin: fin });
  assert.equal(r.status, 201); assert.equal(r.json.diasSolicitados, 3);
});

test('medio día en un rango de varios días: rechazado (solo vale para un día)', async () => {
  const r = await enviar('POST', '/', { fechaInicio: miercoles(10), fechaFin: miercoles(10, 1), medioDia: 'AM' });
  assert.equal(r.status, 400); assert.match(r.json.mensaje, /solo se puede solicitar para un solo día/);
  assert.equal(insertados.length, 0);
});

test('medio día inválido (ni AM ni PM): rechazado', async () => {
  const dia = miercoles(10);
  const r = await enviar('POST', '/', { fechaInicio: dia, fechaFin: dia, medioDia: 'NOCHE' });
  assert.equal(r.status, 400); assert.equal(r.json.mensaje, 'El medio día debe ser AM (mañana) o PM (tarde)');
  assert.equal(insertados.length, 0);
});

test('medio día en fin de semana: sigue rechazado por la validación de días laborables', async () => {
  const f = new Date(); f.setDate(f.getDate() + 10); while (f.getDay() !== 6) f.setDate(f.getDate() + 1);
  const sab = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
  const r = await enviar('POST', '/', { fechaInicio: sab, fechaFin: sab, medioDia: 'AM' });
  assert.equal(r.status, 400); assert.equal(insertados.length, 0);
});

test('la antelación de 2 días también aplica al medio día', async () => {
  const f = new Date(); const hoy = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
  const r = await enviar('POST', '/', { fechaInicio: hoy, fechaFin: hoy, medioDia: 'AM' });
  assert.equal(r.status, 400); assert.equal(insertados.length, 0);
});

test('editar: pasar a medio día, y quitarlo (día completo) si no se envía', async () => {
  const dia = miercoles(10);
  solicitudExistente = { id: 7, empleado_id: 1, estado: 'Pendiente', fecha_inicio: new Date(`${dia}T00:00:00`), fecha_fin: new Date(`${dia}T00:00:00`), dias_solicitados: 1, medio_dia: null,
    fecha_ingreso: new Date('2024-03-10T12:00:00'), tipo_empleado: 'planilla', nombre_completo: 'Ana', creado_por_usuario_id: 5 };
  let r = await enviar('PUT', '/7', { fechaInicio: dia, fechaFin: dia, medioDia: 'PM', motivo: 'x' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  let p = actualizados[0].params;    // [inicio, fin, dias, medio_dia, motivo, id]
  assert.deepEqual([p[2], p[3]], [0.5, 'PM']);
  r = await enviar('PUT', '/7', { fechaInicio: dia, fechaFin: dia, motivo: 'x' });
  p = actualizados[1].params;
  assert.deepEqual([p[2], p[3]], [1, null]);
  r = await enviar('PUT', '/7', { fechaInicio: dia, fechaFin: miercoles(10, 1), medioDia: 'AM' });
  assert.equal(r.status, 400);
});

test('el medio día cuenta contra el saldo: se valida con 0.5 días', async () => {
  // saldo de la planilla simulada = 22; pedir medio día entra de sobra
  const dia = miercoles(10);
  assert.equal((await enviar('POST', '/', { fechaInicio: dia, fechaFin: dia, medioDia: 'AM' })).status, 201);
});

// ---------------- utilidades y rebajar medio día ----------------
test('utilidades: normalizarMedioDia, textos y cantidades válidas (pasos de 0.5)', () => {
  assert.equal(U.normalizarMedioDia('AM'), 'AM'); assert.equal(U.normalizarMedioDia(' pm '), 'PM');
  assert.equal(U.normalizarMedioDia(undefined), undefined); assert.equal(U.normalizarMedioDia(''), undefined); assert.equal(U.normalizarMedioDia(null), undefined);
  assert.equal(U.normalizarMedioDia('X'), null);
  assert.equal(U.textoDiasSolicitados(0.5, 'AM'), 'medio día (mañana)'); assert.equal(U.textoDiasSolicitados(3, null), '3 días');
  for (const ok of [0.5, 1, 1.5, 2, 10.5]) assert.equal(U.esCantidadDeDiasValida(ok), true, String(ok));
  for (const mal of [0, -1, -0.5, 0.3, 1.25, 2.7, NaN, Infinity]) assert.equal(U.esCantidadDeDiasValida(mal), false, String(mal));
});

test('saldo con medio día: 22 - 0.5 = 21.5 y se pueden sumar tomados con .5', () => {
  const s = U.calcularSaldo(new Date('2024-03-10T12:00:00'), 0.5, 'planilla', new Date('2026-11-24T12:00:00'), 1.5);
  assert.equal(s.diasDisponibles, 20); assert.equal(s.diasTomados, 0.5); assert.equal(s.diasRebajados, 1.5);
  assert.equal(U.calcularSaldo(new Date('2024-03-10T12:00:00'), 0.5, 'planilla', new Date('2026-11-24T12:00:00'), 0).diasDisponibles, 21.5);
});

// --- Cuenta de vacaciones (rebajar)
const rebajas = [];
stub('models/vacacionesAjuste.model.js', {
  sumaDesde: async () => 0, sumaVigente: async () => 0,
  crearVarias: async (filas) => { rebajas.push(...filas); return filas.length; }, listar: async () => [], buscarPorId: async () => null, anular: async () => true
});
stub('models/empleado.model.js', {
  buscarPorId: async () => ({ id: 1, fecha_ingreso: new Date('2024-03-10T12:00:00'), tipo_empleado: 'planilla', activo: 1 }),
  listarTodos: async () => [{ id: 1, activo: 1, nombre_completo: 'Ana', codigo: 'EMP-001', fecha_ingreso: new Date('2024-03-10T12:00:00'), tipo_empleado: 'planilla', departamento_nombre: 'D', puesto_nombre: 'P' }]
});
delete require.cache[rutas('routes/cuentaVacaciones.routes.js')];
delete require.cache[rutas('models/vacaciones.model.js')];
const routerCuenta = require(B + 'routes/cuentaVacaciones.routes.js');
const app2 = express(); app2.use(express.json()); app2.use('/api/cuenta-vacaciones', routerCuenta);
let server2, base2;
test.before(async () => { await new Promise(r => { server2 = app2.listen(0, r); }); base2 = `http://127.0.0.1:${server2.address().port}/api/cuenta-vacaciones`; });
test.after(() => server2.close());
const rebajar = async (dias) => {
  const r = await fetch(base2 + '/rebajar', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-usuario': JSON.stringify({ id: 9, permisos: ['cuenta_vacaciones.gestionar'] }) },
    body: JSON.stringify({ empleadoIds: [1], dias, comentario: 'Prueba' }) });
  return { status: r.status, json: await r.json() };
};

test('rebajar medio día (0.5) y 1.5: se aceptan y se guardan con decimales', async () => {
  rebajas.length = 0;
  let r = await rebajar(0.5); assert.equal(r.status, 201, JSON.stringify(r.json));
  r = await rebajar(1.5); assert.equal(r.status, 201);
  assert.deepEqual(rebajas.map(f => f.dias), [0.5, 1.5]);
});

test('rebajar: cantidades que no son múltiplos de 0.5 o menores a 0.5 se rechazan', async () => {
  rebajas.length = 0;
  for (const malo of [0, -1, 0.3, 1.25, 'abc']) { const r = await rebajar(malo); assert.equal(r.status, 400, String(malo)); }
  assert.equal(rebajas.length, 0);
});

test('rebajar: no se puede rebajar más del saldo (22): 22.5 se rechaza y 22 se acepta', async () => {
  rebajas.length = 0;
  let r = await rebajar(22.5); assert.equal(r.status, 400); assert.match(r.json.mensaje, /No se rebajó a nadie/);
  r = await rebajar(22); assert.equal(r.status, 201);
});
