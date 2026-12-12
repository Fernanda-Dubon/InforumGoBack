// Pruebas del saldo NEGATIVO: vacaciones asignadas de más; los días pendientes se descuentan al iniciar el siguiente período.
// Sin base de datos real.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { mock } = require('node:test');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

const aprobadas = [];   // { empleadoId, fecha_inicio: 'YYYY-MM-DD', dias }
const ajustes = [];     // { empleadoId, periodo_inicio, dias, anulado }
const asignadas = [];   // vacaciones asignadas por un jefe: { id, empleadoId, fecha_inicio, fecha_fin, dias, motivo, por }
stub('db.js', {
  query: async (sql, params) => {
    if (/asignado_por_usuario_id IS NOT NULL/.test(sql)) {
      const [id, desde, hasta] = params;
      return [asignadas.filter(a => a.empleadoId === id && a.fecha_inicio >= desde && a.fecha_inicio < hasta).sort((x, y) => (x.fecha_inicio < y.fecha_inicio ? -1 : 1))
        .map(a => ({ id: a.id, fecha_inicio: new Date(a.fecha_inicio + 'T00:00:00'), fecha_fin: new Date(a.fecha_fin + 'T00:00:00'), dias_solicitados: a.dias, medio_dia: null, motivo: a.motivo || null, asignado_en: new Date('2026-06-10T15:00:00Z'), asignado_por_nombre: a.por }))];
    }
    if (/SELECT fecha_inicio, dias_solicitados FROM solicitudes_vacaciones/.test(sql)) return [aprobadas.filter(a => a.empleadoId === params[0]).map(a => ({ fecha_inicio: new Date(a.fecha_inicio + 'T00:00:00'), dias_solicitados: a.dias }))];
    if (/SELECT periodo_inicio, dias FROM vacaciones_ajustes/.test(sql)) return [ajustes.filter(a => a.empleadoId === params[0] && !a.anulado).map(a => ({ periodo_inicio: new Date(a.periodo_inicio + 'T00:00:00'), dias: a.dias }))];
    if (/SUM\(dias_solicitados\)/.test(sql)) { const [id, desde] = params; return [[{ total: aprobadas.filter(a => a.empleadoId === id && a.fecha_inicio >= desde).reduce((s, a) => s + a.dias, 0) }]]; }
    if (/FROM vacaciones_ajustes/.test(sql) && /periodo_inicio >= \?/.test(sql)) { const [id, desde] = params; return [[{ total: ajustes.filter(a => a.empleadoId === id && !a.anulado && a.periodo_inicio >= desde).reduce((s, a) => s + a.dias, 0) }]]; }
    if (/FROM vacaciones_ajustes/.test(sql) && /periodo_inicio = \?/.test(sql)) { const [id, p] = params; return [[{ total: ajustes.filter(a => a.empleadoId === id && !a.anulado && a.periodo_inicio === p).reduce((s, a) => s + a.dias, 0) }]]; }
    throw new Error('Consulta no prevista en la prueba: ' + sql.slice(0, 70));
  }
});
const U = require(B + 'utils/vacaciones.util.js');
const modelo = require(B + 'models/vacaciones.model.js');

const d = (s) => new Date(s + 'T12:00:00');
const E = 1;
test.beforeEach(() => { aprobadas.length = 0; ajustes.length = 0; asignadas.length = 0; });
test.afterEach(() => mock.timers.reset());
const hoy = (iso) => { mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date(iso + 'T12:00:00') }); };
const saldoModelo = async (ingreso, tipo) => modelo.obtenerSaldoEmpleado(E, d(ingreso), tipo);

// ---------------------------------------------------------------- ejemplo de la usuaria
test('EJEMPLO: servicio con 6 disponibles y se le asignan 7 -> queda en -1; al empezar el siguiente período, 15 - 1 = 14', async () => {
  // Ingresó 10/03/2025; hoy 1/06/2026: período vigente desde el 10/03/2026 (15 días). Ya tomó 9 -> 6 disponibles.
  hoy('2026-06-01');
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 9 });
  assert.equal((await saldoModelo('2025-03-10', 'servicio')).diasDisponibles, 6);
  // Un jefe le asigna 7 días más (no se bloquea): quedan 16 tomados de 15
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-06-15', dias: 7 });
  const antes = await saldoModelo('2025-03-10', 'servicio');
  assert.equal(antes.diasDisponibles, -1);
  assert.equal(antes.diasEnNegativo, 1);
  assert.equal(antes.diasPorVencer, 0);                                   // nunca "por vencer" negativo
  assert.equal(antes.proyeccionDisponiblesProximoAniversario, 14);        // lo que tendrá al empezar el próximo período
  // Llega el aniversario (10/03/2027): empieza el nuevo período con 15 por derecho, menos el día pendiente
  hoy('2027-03-10');
  const nuevo = await saldoModelo('2025-03-10', 'servicio');
  assert.equal(nuevo.diasCorrespondientes, 15);
  assert.equal(nuevo.diasPendientesDelPeriodoAnterior, 1);
  assert.equal(nuevo.diasDisponibles, 14);
  assert.equal(nuevo.diasEnNegativo, 0);
});

test('un día antes del aniversario todavía está en -1; el día del aniversario ya queda en 14', async () => {
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 16 });
  hoy('2027-03-09'); assert.equal((await saldoModelo('2025-03-10', 'servicio')).diasDisponibles, -1);
  hoy('2027-03-10'); assert.equal((await saldoModelo('2025-03-10', 'servicio')).diasDisponibles, 14);
});

// ---------------------------------------------------------------- servicio: la deuda pasa de período en período hasta saldarse
test('servicio: si vuelve a gastar todo el nuevo período, la deuda sigue pasando; si no, queda saldada', async () => {
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 16 });          // período 1: -1
  aprobadas.push({ empleadoId: E, fecha_inicio: '2027-04-01', dias: 15 });          // período 2: usa los 15, pero solo tenía 14 -> debe 1
  hoy('2027-06-01'); const p2 = await saldoModelo('2025-03-10', 'servicio');
  assert.equal(p2.diasDisponibles, -1);                                              // 15 - 1 (pendiente) - 15
  hoy('2028-03-10'); const p3 = await saldoModelo('2025-03-10', 'servicio');
  assert.equal(p3.diasPendientesDelPeriodoAnterior, 1); assert.equal(p3.diasDisponibles, 14);
  // Otro caso: en el período 2 usa solo 10 -> sobraron 4: la deuda se pagó y el período 3 empieza limpio
  aprobadas.length = 0;
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 16 });
  aprobadas.push({ empleadoId: E, fecha_inicio: '2027-04-01', dias: 10 });
  hoy('2028-03-10'); const limpio = await saldoModelo('2025-03-10', 'servicio');
  assert.equal(limpio.diasPendientesDelPeriodoAnterior, 0); assert.equal(limpio.diasDisponibles, 15);
});

test('una deuda mayor que el nuevo período lo deja también en negativo (y sigue pasando)', async () => {
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 31 });          // 15 de derecho, 31 tomados: debe 16
  hoy('2027-03-10'); const s = await saldoModelo('2025-03-10', 'servicio');
  assert.equal(s.diasPendientesDelPeriodoAnterior, 16); assert.equal(s.diasDisponibles, -1); assert.equal(s.diasEnNegativo, 1);
  hoy('2028-03-10'); assert.equal((await saldoModelo('2025-03-10', 'servicio')).diasDisponibles, 14);   // 15 - 1
});

test('las rebajas de la cuenta de vacaciones (RRHH) también cuentan para la deuda del período', async () => {
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 12 });
  ajustes.push({ empleadoId: E, periodo_inicio: '2026-03-10', dias: 4, anulado: 0 });         // 16 en total: debe 1
  ajustes.push({ empleadoId: E, periodo_inicio: '2026-03-10', dias: 9, anulado: 1 });         // anulada: no cuenta
  hoy('2027-03-10'); assert.equal((await saldoModelo('2025-03-10', 'servicio')).diasDisponibles, 14);
});

test('qué período cuenta cada vacación: por su fecha de inicio (el último día antes del aniversario es del período anterior)', async () => {
  aprobadas.push({ empleadoId: E, fecha_inicio: '2027-03-09', dias: 16 });          // último día del período 1: debe 1
  hoy('2027-03-10'); assert.equal((await saldoModelo('2025-03-10', 'servicio')).diasDisponibles, 14);
  aprobadas.length = 0;
  aprobadas.push({ empleadoId: E, fecha_inicio: '2027-03-10', dias: 16 });          // primer día del período 2: debe 1 en ese mismo período
  hoy('2027-03-10'); assert.equal((await saldoModelo('2025-03-10', 'servicio')).diasDisponibles, -1);
});

// ---------------------------------------------------------------- servicio, primer año
test('servicio, primer año: el tramo crece con los meses, así que un negativo del mes 3 puede dejar de serlo; si al cumplir el año sigue debiendo, se descuenta', async () => {
  // Ingresó 10/01/2026. En mayo (4 meses) tiene 5 días; se le asignan 7 -> -2
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-05-04', dias: 7 });
  hoy('2026-05-10'); assert.equal((await saldoModelo('2026-01-10', 'servicio')).diasDisponibles, -2);
  hoy('2026-07-15'); assert.equal((await saldoModelo('2026-01-10', 'servicio')).diasDisponibles, 3);       // 6 meses: 10 - 7
  hoy('2027-01-10'); assert.equal((await saldoModelo('2026-01-10', 'servicio')).diasDisponibles, 15);      // el primer año cierra con 12 y usó 7: sin deuda
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-12-01', dias: 6 });                                    // total 13 de 12: debe 1
  hoy('2027-01-10'); const s = await saldoModelo('2026-01-10', 'servicio');
  assert.equal(s.diasPendientesDelPeriodoAnterior, 1); assert.equal(s.diasDisponibles, 14);
});

// ---------------------------------------------------------------- planilla
test('planilla, primer año (sin derecho): lo asignado antes del 1.er aniversario se descuenta de los 10 días del primer período', async () => {
  aprobadas.push({ empleadoId: E, fecha_inicio: '2025-09-01', dias: 3 });        // ingresó 10/03/2025
  hoy('2025-10-01'); const a = await saldoModelo('2025-03-10', 'planilla');
  assert.equal(a.diasDisponibles, -3); assert.equal(a.proyeccionDisponiblesProximoAniversario, 7);
  hoy('2026-03-10'); assert.equal((await saldoModelo('2025-03-10', 'planilla')).diasDisponibles, 7);
  hoy('2027-03-10'); assert.equal((await saldoModelo('2025-03-10', 'planilla')).diasDisponibles, 19);       // 10 + 12 acumulados - 3
  hoy('2028-03-10'); assert.equal((await saldoModelo('2025-03-10', 'planilla')).diasDisponibles, 27);       // ya saldada: 12 + 15
});

test('planilla con 2 períodos: el negativo sigue dentro de la ventana de acumulación y, si no se salda, pasa al siguiente período', async () => {
  // Ingresó 10/03/2024. En el período 2 (desde 10/03/2026) tiene 10 + 12 = 22 y toma 23 -> -1
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-06-01', dias: 23 });
  hoy('2026-08-01'); assert.equal((await saldoModelo('2024-03-10', 'planilla')).diasDisponibles, -1);
  hoy('2027-03-10'); const p3 = await saldoModelo('2024-03-10', 'planilla');                                  // ventana: períodos 2 y 3
  assert.equal(p3.diasCorrespondientes, 27); assert.equal(p3.diasDisponibles, 4);                             // 12 + 15 - 23
  hoy('2028-03-10'); const p4 = await saldoModelo('2024-03-10', 'planilla');                                  // ventana: 3 y 4; el día pendiente no se pierde
  assert.equal(p4.diasPendientesDelPeriodoAnterior, 1); assert.equal(p4.diasDisponibles, 34);                 // 15 + 20 - 1
});

// ---------------------------------------------------------------- lo que no debe cambiar
test('sin asignaciones de más NADA cambia: mismos resultados que antes (planilla y servicio)', async () => {
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 6 });
  hoy('2026-08-01');
  const plan = await saldoModelo('2024-03-10', 'planilla');
  assert.equal(plan.diasDisponibles, 16); assert.equal(plan.diasPendientesDelPeriodoAnterior, 0); assert.equal(plan.diasEnNegativo, 0);
  assert.equal(plan.proyeccionDisponiblesProximoAniversario, 12 + 15 - 6);
  const serv = await saldoModelo('2024-03-10', 'servicio');
  assert.equal(serv.diasDisponibles, 9); assert.equal(serv.proyeccionDisponiblesProximoAniversario, 15);
});

test('con el detalle por período en cero o sin él, calcularSaldo da lo mismo que antes', () => {
  const a = U.calcularSaldo(d('2024-03-10'), 5, 'planilla', d('2026-08-01'), 2, { diasTomados: 3, diasRebajados: 1 });
  const b = U.calcularSaldo(d('2024-03-10'), 5, 'planilla', d('2026-08-01'), 2, { diasTomados: 3, diasRebajados: 1 }, [0, 3, 4]);
  assert.equal(a.diasDisponibles, 15); assert.equal(b.diasDisponibles, 15);
  assert.equal(a.diasPendientesDelPeriodoAnterior, 0); assert.equal(b.diasPendientesDelPeriodoAnterior, 0);
});

test('cálculo puro: deudasDeEntrada', () => {
  // servicio: período 1 con 16 usados (derecho 15) -> entra 1 al período 2; período 2 con 10 usados (15 - 1 = 14) -> sobra, sale 0
  assert.deepEqual(U.deudasDeEntrada('servicio', [0, 16, 10], 3), [0, 0, 1, 0]);
  // servicio: ingresó hace poco: primer año cerrado con 12 días
  assert.deepEqual(U.deudasDeEntrada('servicio', [14], 1), [0, 2]);
  // planilla: primer año no genera derecho
  assert.deepEqual(U.deudasDeEntrada('planilla', [3], 1), [0, 3]);
  assert.equal(U.diasBasePeriodoCerrado(0, 'servicio'), 12); assert.equal(U.diasBasePeriodoCerrado(5, 'servicio'), 15);
  assert.equal(U.diasBasePeriodoCerrado(0, 'planilla'), 0); assert.equal(U.diasBasePeriodoCerrado(3, 'planilla'), 15);
});

// ---------------------------------------------------------------- detalle: de dónde sale el descuento
const conDetalle = (ingreso, tipo) => modelo.obtenerSaldoEmpleado(E, d(ingreso), tipo, { conDetalle: true });

test('DETALLE: el día que se descontó explica el período, los días de derecho/usados y la vacación asignada (quién, cuándo, motivo)', async () => {
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 9 });
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-06-15', dias: 7 });
  asignadas.push({ id: 50, empleadoId: E, fecha_inicio: '2026-06-15', fecha_fin: '2026-06-23', dias: 7, motivo: 'Cierre de proyecto', por: 'Delmi Guerra' });
  hoy('2027-03-10');
  const s = await conDetalle('2025-03-10', 'servicio');
  assert.equal(s.diasDisponibles, 14);
  assert.equal(s.detallePendientes.porDescontar, null);
  const ap = s.detallePendientes.aplicado;
  assert.equal(ap.dias, 1); assert.equal(ap.derecho, 15); assert.equal(ap.usados, 16); assert.equal(ap.pendientes_previos, 0);
  assert.equal(ap.periodo_desde, '2026-03-10'); assert.equal(ap.periodo_hasta, '2027-03-10');
  assert.equal(ap.asignaciones.length, 1);
  assert.deepEqual([ap.asignaciones[0].fecha_inicio, ap.asignaciones[0].fecha_fin, ap.asignaciones[0].dias, ap.asignaciones[0].asignado_por, ap.asignaciones[0].motivo],
    ['2026-06-15', '2026-06-23', 7, 'Delmi Guerra', 'Cierre de proyecto']);
  assert.ok(ap.asignaciones[0].asignado_en);
  assert.equal(s.cierreAnterior, undefined);                       // dato interno: no se expone
});

test('DETALLE: mientras sigue en negativo, explica lo que se descontará al iniciar el siguiente período', async () => {
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 9 });
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-06-15', dias: 7 });
  asignadas.push({ id: 50, empleadoId: E, fecha_inicio: '2026-06-15', fecha_fin: '2026-06-23', dias: 7, motivo: null, por: 'Delmi Guerra' });
  hoy('2026-08-01');
  const s = await conDetalle('2025-03-10', 'servicio');
  assert.equal(s.diasDisponibles, -1);
  assert.equal(s.detallePendientes.aplicado, null);
  const pd = s.detallePendientes.porDescontar;
  assert.equal(pd.dias, 1); assert.equal(pd.derecho, 15); assert.equal(pd.usados, 16); assert.equal(pd.periodo_hasta, null);
  assert.equal(pd.asignaciones.length, 1); assert.equal(pd.asignaciones[0].asignado_por, 'Delmi Guerra');
});

test('DETALLE: sin días pendientes no hay detalle, y sin pedirlo (listas) no se hacen consultas extra ni se expone nada', async () => {
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-04-01', dias: 5 });
  hoy('2026-08-01');
  const limpio = await conDetalle('2025-03-10', 'servicio');
  assert.deepEqual(limpio.detallePendientes, { aplicado: null, porDescontar: null });
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-06-15', dias: 12 });
  const sinPedir = await saldoModelo('2025-03-10', 'servicio');
  assert.equal(sinPedir.diasDisponibles, -2); assert.equal(sinPedir.detallePendientes, undefined); assert.equal(sinPedir.cierreAnterior, undefined);
});

test('DETALLE planilla: el período explicado es la ventana del saldo que cerró en negativo', async () => {
  // Ingresó 10/03/2024; en el período 2 (desde 10/03/2026: 10 + 12 = 22) tomó 23 -> debe 1; hoy ya es el período 4 (ventana 3 y 4)
  aprobadas.push({ empleadoId: E, fecha_inicio: '2026-06-01', dias: 23 });
  asignadas.push({ id: 60, empleadoId: E, fecha_inicio: '2026-06-01', fecha_fin: '2026-07-06', dias: 23, motivo: 'Cierre', por: 'Karen Torres' });
  hoy('2028-03-10');
  const s = await conDetalle('2024-03-10', 'planilla');
  const ap = s.detallePendientes.aplicado;
  assert.equal(s.diasPendientesDelPeriodoAnterior, 1);
  assert.equal(ap.dias, 1); assert.equal(ap.derecho, 10 + 12); assert.equal(ap.usados, 23);
  assert.equal(ap.periodo_desde, '2025-03-10'); assert.equal(ap.periodo_hasta, '2027-03-10');
  assert.equal(ap.asignaciones.length, 1); assert.equal(ap.asignaciones[0].asignado_por, 'Karen Torres');
});
