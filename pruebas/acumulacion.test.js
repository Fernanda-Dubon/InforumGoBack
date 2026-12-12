// Pruebas de la regla de acumulación de vacaciones (planilla: 2 períodos consecutivos). Sin base de datos real.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

// --- base de datos simulada en memoria
const aprobadas = [];   // { empleadoId, fecha_inicio: 'YYYY-MM-DD', dias }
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
    throw new Error('Consulta no prevista en la prueba: ' + sql.slice(0, 60));
  }
});

const U = require(B + 'utils/vacaciones.util.js');
const modelo = require(B + 'models/vacaciones.model.js');
const { mock } = require('node:test');

const d = (s) => new Date(s + 'T12:00:00');       // mediodía local: evita corrimientos de huso horario
const saldo = (ing, ref, tipo, tom = 0, reb = 0, act) => U.calcularSaldo(d(ing), tom, tipo, d(ref), reb, act);

test('ejemplo de la usuaria: 2 años de antigüedad sin vacaciones = 22 días (10 + 12)', () => {
  const s = saldo('2024-03-10', '2026-03-10', 'planilla');
  assert.equal(s.aniversariosCumplidos, 2);
  assert.equal(s.diasPeriodoActual, 12);
  assert.equal(s.diasAcumulados, 10);
  assert.equal(s.diasCorrespondientes, 22);
  assert.equal(s.diasDisponibles, 22);
  assert.equal(s.acumulable, true);
});

test('planilla: evolución por años sin tomar nada (solo se acumulan 2 períodos)', () => {
  const esperado = { '2024-03-09': 0, '2025-03-10': 10, '2026-03-10': 22, '2027-03-10': 27, '2028-03-10': 35, '2029-03-10': 40, '2030-03-10': 40 };
  for (const [ref, dias] of Object.entries(esperado)) {
    assert.equal(saldo('2024-03-10', ref, 'planilla').diasDisponibles, dias, `en ${ref}`);
  }
});

test('antes del primer año no hay derecho; en el primer aniversario solo 10 (el período 0 no genera días)', () => {
  assert.equal(saldo('2025-06-01', '2025-12-01', 'planilla').diasDisponibles, 0);
  const s = saldo('2025-06-01', '2026-06-01', 'planilla');
  assert.equal(s.diasDisponibles, 10); assert.equal(s.diasAcumulados, 0);
});

test('servicio: siempre 15 y NO se acumula', () => {
  for (const ref of ['2025-03-10', '2026-03-10', '2027-03-10', '2029-03-10']) {
    const s = saldo('2024-03-10', ref, 'servicio');
    assert.equal(s.diasDisponibles, 15, ref); assert.equal(s.diasAcumulados, 0); assert.equal(s.acumulable, false);
  }
});

test('lo tomado y lo rebajado se descuentan del total acumulado; puede quedar en negativo (asignado de más)', () => {
  assert.equal(saldo('2024-03-10', '2026-03-10', 'planilla', 10).diasDisponibles, 12);
  assert.equal(saldo('2024-03-10', '2026-03-10', 'planilla', 10, 5).diasDisponibles, 7);
  assert.equal(saldo('2024-03-10', '2026-03-10', 'planilla', 0, 22).diasDisponibles, 0);
  assert.equal(saldo('2024-03-10', '2026-03-10', 'planilla', 20, 20).diasDisponibles, -18);   // 22 - 40: negativo, ya no se corta en 0
});

test('ventana del saldo: servicio y planilla de menos de 2 años desde el último aniversario; planilla con 2+ años, desde el anterior', () => {
  const iso = (x) => x.toISOString().substring(0, 10);
  const loc = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  assert.equal(loc(U.fechaInicioVentana(d('2024-03-10'), 'planilla', d('2025-08-01'))), '2025-03-10');   // 1 aniversario
  assert.equal(loc(U.fechaInicioVentana(d('2024-03-10'), 'planilla', d('2026-08-01'))), '2025-03-10');   // 2 aniversarios: el anterior al último
  assert.equal(loc(U.fechaInicioVentana(d('2024-03-10'), 'planilla', d('2028-08-01'))), '2027-03-10');   // 4 aniversarios
  assert.equal(loc(U.fechaInicioVentana(d('2024-03-10'), 'servicio', d('2028-08-01'))), '2028-03-10');   // servicio: último aniversario
});

test('proyección al próximo aniversario: planilla suma lo que sobre del período vigente; servicio, 15 nuevos', () => {
  // 1 aniversario (10 días), no usó nada: el 2.º aniversario tendrá 10 + 12
  assert.equal(saldo('2024-03-10', '2025-08-01', 'planilla').proyeccionDisponiblesProximoAniversario, 22);
  // usó 4 en el período vigente: 10 - 4 + 12 = 18
  assert.equal(saldo('2024-03-10', '2025-08-01', 'planilla', 4).proyeccionDisponiblesProximoAniversario, 18);
  // 2 aniversarios: ventana = 22; en el período vigente (12) tomó 5 y en el anterior 10; al próximo aniversario cuenta 12 + 15 - 5
  assert.equal(saldo('2024-03-10', '2026-08-01', 'planilla', 15, 0, { diasTomados: 5, diasRebajados: 0 }).proyeccionDisponiblesProximoAniversario, 22);
  assert.equal(saldo('2024-03-10', '2026-08-01', 'servicio', 3).proyeccionDisponiblesProximoAniversario, 15);
});

// ---------------- Con el modelo (consultas simuladas): qué cuenta y qué no ----------------
const E = 1;
test.beforeEach(() => { aprobadas.length = 0; ajustes.length = 0; });
test.afterEach(() => mock.timers.reset());
const hoy = (iso) => { mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date(iso + 'T12:00:00') }); };

test('modelo: planilla con 2 años y sin vacaciones = 22; las vacaciones aprobadas del período anterior y del vigente cuentan', async () => {
  hoy('2026-05-01');
  assert.equal((await modelo.obtenerSaldoEmpleado(E, d('2024-03-10'), 'planilla')).diasDisponibles, 22);
  aprobadas.push({ empleadoId: E, fecha_inicio: '2025-07-01', dias: 6 });   // período anterior (10/03/2025 a 09/03/2026)
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 3 });   // período vigente
  aprobadas.push({ empleadoId: E, fecha_inicio: '2025-01-15', dias: 9 });   // antes del aniversario 1: período 0, fuera de la ventana
  const s = await modelo.obtenerSaldoEmpleado(E, d('2024-03-10'), 'planilla');
  // Los 9 días del período 0 no entran en la ventana (diasTomados = 9), PERO en el primer año planilla no tiene derecho (0 días):
  // esos 9 quedaron como días pendientes y se descontaron al empezar el período 1 (regla nueva del saldo negativo): 22 - 9 - 9 = 4
  assert.equal(s.diasTomados, 9); assert.equal(s.diasPendientesDelPeriodoAnterior, 9); assert.equal(s.diasDisponibles, 4);
});

test('modelo: las rebajas de la cuenta de vacaciones del período anterior y del vigente restan; las de períodos más viejos no', async () => {
  hoy('2027-05-01'); // 3 aniversarios: ventana = 2.º aniversario (10/03/2026) en adelante: 12 + 15 = 27
  ajustes.push({ empleadoId: E, periodo_inicio: '2026-03-10', dias: 4, anulado: 0 });  // período anterior (cuenta)
  ajustes.push({ empleadoId: E, periodo_inicio: '2027-03-10', dias: 2, anulado: 0 });  // período vigente (cuenta)
  ajustes.push({ empleadoId: E, periodo_inicio: '2025-03-10', dias: 8, anulado: 0 });  // más viejo: ya no cuenta
  ajustes.push({ empleadoId: E, periodo_inicio: '2027-03-10', dias: 5, anulado: 1 });  // anulada: no resta
  const s = await modelo.obtenerSaldoEmpleado(E, d('2024-03-10'), 'planilla');
  assert.equal(s.diasCorrespondientes, 27); assert.equal(s.diasRebajados, 6); assert.equal(s.diasDisponibles, 21);
  // proyección: solo cuenta lo del período vigente (2 rebajados): 15 + 20 - 0 - 2 = 33
  assert.equal(s.proyeccionDisponiblesProximoAniversario, 33);
});

test('modelo: servicio sigue como antes (solo el período vigente, 15 días)', async () => {
  hoy('2027-05-01');
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-06-01', dias: 10 });  // período anterior: ya no cuenta
  aprobadas.push({ empleadoId: E, fecha_inicio: '2027-04-01', dias: 4 });
  ajustes.push({ empleadoId: E, periodo_inicio: '2026-03-10', dias: 3, anulado: 0 }); // período anterior: no cuenta
  ajustes.push({ empleadoId: E, periodo_inicio: '2027-03-10', dias: 1, anulado: 0 });
  const s = await modelo.obtenerSaldoEmpleado(E, d('2024-03-10'), 'servicio');
  assert.equal(s.diasTomados, 4); assert.equal(s.diasRebajados, 1); assert.equal(s.diasDisponibles, 10); assert.equal(s.diasAcumulados, 0);
});

test('modelo: planilla con 1 aniversario no cambia (ventana = período vigente)', async () => {
  hoy('2025-08-01');
  aprobadas.push({ empleadoId: E, fecha_inicio: '2025-05-01', dias: 4 });
  const s = await modelo.obtenerSaldoEmpleado(E, d('2024-03-10'), 'planilla');
  assert.equal(s.diasDisponibles, 6);
});
