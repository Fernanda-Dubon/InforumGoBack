// Pruebas de los días de vacaciones de servicio durante su primer año (por meses cumplidos). Sin base de datos real.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

const aprobadas = [];   // { empleadoId, fecha_inicio, dias }
const ajustes = [];     // { empleadoId, periodo_inicio, dias, anulado }
stub('db.js', {
  query: async (sql, params) => {
    // detalle por período (saldo negativo): se responde con los mismos datos simulados
    if (/SELECT fecha_inicio, dias_solicitados FROM solicitudes_vacaciones/.test(sql)) return [aprobadas.filter(a => a.empleadoId === params[0]).map(a => ({ fecha_inicio: a.fecha_inicio, dias_solicitados: a.dias }))];
    if (/SELECT periodo_inicio, dias FROM vacaciones_ajustes/.test(sql)) return [ajustes.filter(a => a.empleadoId === params[0] && !a.anulado).map(a => ({ periodo_inicio: a.periodo_inicio, dias: a.dias }))];
    if (/SUM\(dias_solicitados\)/.test(sql)) {
      const [id, desde] = params;
      return [[{ total: aprobadas.filter(a => a.empleadoId === id && a.fecha_inicio >= desde).reduce((s, a) => s + a.dias, 0) }]];
    }
    if (/FROM vacaciones_ajustes/.test(sql) && /periodo_inicio >= \?/.test(sql)) {
      const [id, desde] = params;
      return [[{ total: ajustes.filter(a => a.empleadoId === id && !a.anulado && a.periodo_inicio >= desde).reduce((s, a) => s + a.dias, 0) }]];
    }
    if (/FROM vacaciones_ajustes/.test(sql) && /periodo_inicio = \?/.test(sql)) {
      const [id, p] = params;
      return [[{ total: ajustes.filter(a => a.empleadoId === id && !a.anulado && a.periodo_inicio === p).reduce((s, a) => s + a.dias, 0) }]];
    }
    throw new Error('Consulta no prevista: ' + sql.slice(0, 60));
  }
});
const U = require(B + 'utils/vacaciones.util.js');
const modelo = require(B + 'models/vacaciones.model.js');
const { mock } = require('node:test');

const d = (s) => new Date(s + 'T12:00:00');
const dias = (ing, ref, tipo = 'servicio', tom = 0, reb = 0) => U.calcularSaldo(d(ing), tom, tipo, d(ref), reb).diasDisponibles;

test('meses completos: se cuenta al llegar al mismo día del mes de ingreso', () => {
  const m = (ing, ref) => U.mesesCompletos(d(ing), d(ref));
  assert.equal(m('2026-03-16', '2026-03-16'), 0);
  assert.equal(m('2026-03-16', '2026-04-15'), 0);
  assert.equal(m('2026-03-16', '2026-04-16'), 1);
  assert.equal(m('2026-03-16', '2026-11-24'), 8);
  assert.equal(m('2025-11-24', '2026-11-23'), 11);
  assert.equal(m('2025-11-24', '2026-11-24'), 12);
});

test('servicio, primer año: tramos exactos 2/6/9/12 meses', () => {
  const ing = '2026-01-10';
  const esperado = [
    ['2026-01-10', 0], ['2026-02-10', 0], ['2026-03-09', 0],      // menos de 2 meses
    ['2026-03-10', 5], ['2026-04-10', 5], ['2026-06-09', 5],      // 2 a 5 meses
    ['2026-07-09', 5], ['2026-07-10', 10],                        // 6 meses cumplidos = 10
    ['2026-09-09', 10], ['2026-10-09', 10],                       // 8 meses y algo
    ['2026-10-10', 12], ['2026-12-10', 12], ['2027-01-09', 12],   // 9 a 11 meses
    ['2027-01-10', 15]                                            // 12 meses = 1.er aniversario: 15
  ];
  for (const [ref, dd] of esperado) assert.equal(dias(ing, ref), dd, `en ${ref}`);
});

test('servicio: después del primer año sigue igual que antes (15 fijos, sin acumular)', () => {
  for (const ref of ['2027-01-10', '2027-06-01', '2028-01-10', '2030-01-10']) assert.equal(dias('2026-01-10', ref), 15, ref);
  assert.equal(U.calcularSaldo(d('2026-01-10'), 0, 'servicio', d('2028-06-01'), 0).diasAcumulados, 0);
});

test('planilla no cambia: sin derecho antes del primer año', () => {
  for (const ref of ['2026-03-10', '2026-07-10', '2026-12-10']) assert.equal(dias('2026-01-10', ref, 'planilla'), 0, ref);
  assert.equal(dias('2026-01-10', '2027-01-10', 'planilla'), 10);
});

test('lo tomado y lo rebajado restan de los días del primer año; puede quedar en negativo (asignado de más)', () => {
  assert.equal(dias('2026-01-10', '2026-08-01', 'servicio', 3), 7);        // 10 - 3
  assert.equal(dias('2026-01-10', '2026-08-01', 'servicio', 3, 2), 5);
  assert.equal(dias('2026-01-10', '2026-08-01', 'servicio', 8, 5), -3);   // 10 - 13: negativo
  assert.equal(dias('2026-01-10', '2026-04-01', 'servicio', 0, 5), 0);      // 5 - 5
});

// ---------------- Con el modelo (consultas simuladas) ----------------
const E = 1;
test.beforeEach(() => { aprobadas.length = 0; ajustes.length = 0; });
test.afterEach(() => mock.timers.reset());
const hoy = (iso) => { mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date(iso + 'T12:00:00') }); };

test('modelo: servicio con 4 meses = 5 días; las vacaciones aprobadas y las rebajas desde el ingreso restan', async () => {
  hoy('2026-11-24');
  assert.equal((await modelo.obtenerSaldoEmpleado(E, d('2026-07-20'), 'servicio')).diasDisponibles, 5);
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-10-05', dias: 2 });
  ajustes.push({ empleadoId: E, periodo_inicio: '2026-07-20', dias: 1, anulado: 0 });   // cuenta de vacaciones: período = fecha de ingreso
  ajustes.push({ empleadoId: E, periodo_inicio: '2026-07-20', dias: 9, anulado: 1 });   // anulada: no resta
  const s = await modelo.obtenerSaldoEmpleado(E, d('2026-07-20'), 'servicio');
  assert.equal(s.diasTomados, 2); assert.equal(s.diasRebajados, 1); assert.equal(s.diasDisponibles, 2);
});

test('modelo: servicio con 1 aniversario o más no cambia (ventana = último aniversario, 15 días)', async () => {
  hoy('2026-11-24');
  aprobadas.push({ empleadoId: E, fecha_inicio: '2025-09-01', dias: 4 });   // primer año: ya no cuenta, como antes
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-10-01', dias: 3 });
  ajustes.push({ empleadoId: E, periodo_inicio: '2026-08-01', dias: 1, anulado: 0 });
  const s = await modelo.obtenerSaldoEmpleado(E, d('2025-08-01'), 'servicio');
  assert.equal(s.aniversariosCumplidos, 1); assert.equal(s.diasTomados, 3); assert.equal(s.diasRebajados, 1); assert.equal(s.diasDisponibles, 11);
});
