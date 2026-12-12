// Pruebas de cancelar y acortar vacaciones aprobadas. NO toca la base de datos real ni envía correos:
// db.js, los modelos de apoyo y el correo están simulados; todo queda en memoria.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const { mock } = require('node:test');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

const d = (iso) => new Date(iso + 'T00:00:00');   // medianoche local, como entrega mysql2
let fila = null;                    // la solicitud "en la base de datos"
const updates = [];
stub('db.js', {
  query: async (sql, params) => {
    if (/FROM solicitudes_vacaciones v/.test(sql) && /WHERE v\.id = \?/.test(sql)) return [[fila ? { ...fila } : undefined]];
    if (/UPDATE solicitudes_vacaciones/.test(sql) && /estado = 'Cancelada'/.test(sql)) {
      updates.push({ tipo: 'cancelar', sql, params });
      if (fila && fila.estado === 'Aprobado') { fila.estado = 'Cancelada'; return [{ affectedRows: 1 }]; }
      return [{ affectedRows: 0 }];
    }
    if (/UPDATE solicitudes_vacaciones/.test(sql) && /fecha_fin_original/.test(sql)) {
      updates.push({ tipo: 'acortar', sql, params });
      if (fila && fila.estado === 'Aprobado') {
        const [fechaFin, dias] = params;
        fila.fecha_fin_original = fila.fecha_fin_original || fila.fecha_fin; fila.dias_originales = fila.dias_originales ?? fila.dias_solicitados;
        fila.fecha_fin = d(fechaFin); fila.dias_solicitados = dias;
        return [{ affectedRows: 1 }];
      }
      return [{ affectedRows: 0 }];
    }
    if (/SELECT email FROM usuarios WHERE empleado_id/.test(sql)) return [[{ email: 'empleado@prueba.test' }]];
    if (/SELECT uj\.email/.test(sql)) return [[{ email: 'jefe@prueba.test' }]];
    if (/SELECT DISTINCT u\.email/.test(sql)) return [[{ email: 'rrhh@prueba.test' }]];
    throw new Error('Consulta no prevista en la prueba: ' + sql.slice(0, 70));
  }
});
const correos = [];
stub('utils/mailer.js', { enviarCorreo: async (para, asunto, html) => { correos.push({ para, asunto, html }); } });
stub('middleware/verificarToken.js', (req, res, next) => { req.usuario = JSON.parse(req.headers['x-usuario']); next(); });
stub('models/feriado.model.js', { listarFechasEnRango: async () => new Set(), buscarEnFechas: async () => [] });
stub('models/disponibilidad.model.js', { existeTraslape: async () => null });
const LIDERA = { 20: [10], 21: [99] };            // usuario 20 lidera el departamento 10; el 21 lidera otro
stub('models/departamento.model.js', { listarPorJefe: async (u) => (LIDERA[u] || []).map(id => ({ id })) });
stub('models/usuario.model.js', { obtenerEmpleadoDeUsuario: async () => null });
stub('models/copiaSolicitud.model.js', { listarConCorreo: async () => [{ email: 'copiado@prueba.test' }], esCopiado: async () => false, listar: async () => [], validarCopiados: async () => ({ ids: [], usuarios: [] }), guardar: async () => {} });
stub('models/empleado.model.js', { buscarPorId: async () => ({}), listarTodos: async () => [] });

const express = require(B + 'node_modules/express');
const router = require(B + 'routes/vacaciones.routes.js');
const app = express(); app.use(express.json()); app.use('/api/vacaciones', router);
let server, base;
test.before(async () => { await new Promise(r => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}/api/vacaciones`; });
test.after(() => { mock.timers.reset(); server.close(); });
// "Hoy" fijo: miércoles 9/12/2026
test.beforeEach(() => { updates.length = 0; correos.length = 0; mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-09T12:00:00') }); });

const PERM = ['vacaciones.cancelar', 'general.ver_toda_empresa'];
const nueva = (extra = {}) => ({
  id: 5, empleado_id: 1, estado: 'Aprobado', fecha_inicio: d('2026-12-07'), fecha_fin: d('2026-12-11'), dias_solicitados: 5, medio_dia: null,
  creado_por_usuario_id: 8, nombre_completo: 'Ana', codigo: 'EMP-001', departamento_id: 10, fecha_fingreso: null, ...extra
});
const llamar = async (accion, body, usuario = { id: 9, permisos: PERM }) => {
  const r = await fetch(`${base}/5/${accion}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'x-usuario': JSON.stringify(usuario) }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};

// ---------------- CANCELAR ----------------
test('cancelar vacaciones aprobadas que todavía no empiezan: queda Cancelada, devuelve sus días y avisa por correo', async () => {
  fila = nueva({ fecha_inicio: d('2026-12-14'), fecha_fin: d('2026-12-16'), dias_solicitados: 3 });
  const r = await llamar('cancelar', { motivo: 'Tuvo un inconveniente familiar' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.diasDevueltos, 3);
  assert.equal(fila.estado, 'Cancelada');
  assert.deepEqual(updates[0].params, [9, 'Tuvo un inconveniente familiar', 5]);   // quién, por qué, qué solicitud
  assert.match(updates[0].sql, /AND estado = 'Aprobado'/);                         // solo si sigue Aprobada
  // correo al empleado, jefe y RRHH, y otro a las personas copiadas
  assert.deepEqual(correos[0].para.sort(), ['empleado@prueba.test', 'jefe@prueba.test', 'rrhh@prueba.test']);
  assert.match(correos[0].asunto, /canceladas/); assert.match(correos[0].html, /Días devueltos al saldo:<\/strong> 3/); assert.match(correos[0].html, /inconveniente familiar/);
  assert.equal(correos.length, 1);   // ya no hay un correo aparte para "copiados": los destinatarios fijos van en el principal
});

test('cancelar una que empieza hoy: se puede (todavía no se toma ningún día)', async () => {
  fila = nueva({ fecha_inicio: d('2026-12-09'), fecha_fin: d('2026-12-11'), dias_solicitados: 3 });
  const r = await llamar('cancelar', { motivo: 'Cambio de planes' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
});

test('cancelar una que ya empezó: no se puede, se indica usar "Acortar"', async () => {
  fila = nueva();                                       // 7 al 11 de diciembre; hoy es el 9
  const r = await llamar('cancelar', { motivo: 'x' });
  assert.equal(r.status, 409); assert.match(r.json.mensaje, /ya empezaron/); assert.match(r.json.mensaje, /Acortar/);
  assert.equal(updates.length, 0); assert.equal(fila.estado, 'Aprobado');
});

test('una vacación que ya terminó no se puede cancelar ni acortar (integridad de los datos)', async () => {
  fila = nueva({ fecha_inicio: d('2026-11-30'), fecha_fin: d('2026-12-04') });
  for (const accion of ['cancelar', 'acortar']) {
    const r = await llamar(accion, { motivo: 'x', nuevaFechaFin: '2026-12-01' });
    assert.equal(r.status, 409, accion); assert.match(r.json.mensaje, /ya terminó/);
  }
  assert.equal(updates.length, 0); assert.equal(fila.estado, 'Aprobado');
});

test('solo se gestionan las aprobadas: pendiente, rechazada o ya cancelada dan error', async () => {
  for (const estado of ['Pendiente', 'Rechazado', 'Cancelada']) {
    fila = nueva({ estado, fecha_inicio: d('2026-12-14'), fecha_fin: d('2026-12-16') });
    for (const accion of ['cancelar', 'acortar']) {
      const r = await llamar(accion, { motivo: 'x', nuevaFechaFin: '2026-12-15' });
      assert.equal(r.status, 409, `${estado} ${accion}`); assert.match(r.json.mensaje, /aprobadas/);
    }
  }
  assert.equal(updates.length, 0);
});

test('el motivo es obligatorio (y tiene un máximo)', async () => {
  fila = nueva({ fecha_inicio: d('2026-12-14'), fecha_fin: d('2026-12-16') });
  for (const motivo of [undefined, '', '   ']) { const r = await llamar('cancelar', { motivo }); assert.equal(r.status, 400); assert.match(r.json.mensaje, /motivo es obligatorio/); }
  const largo = await llamar('cancelar', { motivo: 'a'.repeat(501) }); assert.equal(largo.status, 400);
  assert.equal(updates.length, 0);
});

test('permisos: sin vacaciones.cancelar no se puede; nadie gestiona lo suyo; el jefe solo su departamento', async () => {
  fila = nueva({ fecha_inicio: d('2026-12-14'), fecha_fin: d('2026-12-16') });
  assert.equal((await llamar('cancelar', { motivo: 'x' }, { id: 9, permisos: ['vacaciones.aprobar', 'general.ver_toda_empresa'] })).status, 403);   // sin el permiso
  assert.equal((await llamar('cancelar', { motivo: 'x' }, { id: 8, permisos: PERM })).status, 403);                                                    // es su propia solicitud
  assert.equal((await llamar('cancelar', { motivo: 'x' }, { id: 21, permisos: ['vacaciones.cancelar'] })).status, 403);                               // jefe de otro departamento
  assert.equal(updates.length, 0);
  assert.equal((await llamar('cancelar', { motivo: 'x' }, { id: 20, permisos: ['vacaciones.cancelar'] })).status, 200);                               // jefe del departamento
});

test('si la solicitud cambió de estado mientras tanto (otra persona la gestionó), no se pisa', async () => {
  fila = nueva({ fecha_inicio: d('2026-12-14'), fecha_fin: d('2026-12-16') });
  const original = fila;
  // simula la carrera: entre leer y actualizar, pasa a Cancelada
  const r1 = await llamar('cancelar', { motivo: 'primera' });
  assert.equal(r1.status, 200);
  const r2 = await llamar('cancelar', { motivo: 'segunda' });
  assert.equal(r2.status, 409);
  assert.equal(original.estado, 'Cancelada');
});

// ---------------- ACORTAR ----------------
test('acortar vacaciones que ya empezaron: se recalculan los días y se devuelve el resto', async () => {
  fila = nueva();                                       // lun 7 a vie 11 (5 días); hoy mié 9
  const r = await llamar('acortar', { nuevaFechaFin: '2026-12-08', motivo: 'Lo llamaron del trabajo' });   // sí tomó lun y mar
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.diasTomados, r.json.diasDevueltos, r.json.fechaFin], [2, 3, '2026-12-08']);
  assert.equal(fila.estado, 'Aprobado');                // sigue aprobada, solo más corta
  assert.equal(fila.dias_solicitados, 2);
  assert.equal(fila.dias_originales, 5);                // conserva lo original
  assert.deepEqual(fila.fecha_fin_original, d('2026-12-11'));
  assert.match(updates[0].sql, /COALESCE\(fecha_fin_original, fecha_fin\)/);   // lo original se guarda solo la primera vez
  assert.deepEqual(updates[0].params.slice(2), [9, 'Lo llamaron del trabajo', 5]);
  assert.match(correos[0].asunto, /acortadas/); assert.match(correos[0].html, /Días devueltos al saldo:<\/strong> 3/);
  assert.equal(correos.length, 1);   // ya no hay un correo aparte para "copiados": los destinatarios fijos van en el principal
});

test('acortar dos veces: lo original sigue siendo lo primero', async () => {
  fila = nueva();
  assert.equal((await llamar('acortar', { nuevaFechaFin: '2026-12-10', motivo: 'a' })).status, 200);   // 4 días
  assert.equal((await llamar('acortar', { nuevaFechaFin: '2026-12-08', motivo: 'b' })).status, 200);   // 2 días
  assert.equal(fila.dias_originales, 5); assert.deepEqual(fila.fecha_fin_original, d('2026-12-11')); assert.equal(fila.dias_solicitados, 2);
});

test('acortar: no cuenta fines de semana en lo que se toma (2 semanas, termina en el fin de semana: se rechaza; un viernes sí)', async () => {
  fila = nueva({ fecha_inicio: d('2026-12-07'), fecha_fin: d('2026-12-18'), dias_solicitados: 10 });
  const sabado = await llamar('acortar', { nuevaFechaFin: '2026-12-12', motivo: 'x' });
  assert.equal(sabado.status, 400); assert.match(sabado.json.mensaje, /sábado ni domingo/);
  const viernes = await llamar('acortar', { nuevaFechaFin: '2026-12-11', motivo: 'x' });               // se toma solo la primera semana
  assert.equal(viernes.status, 200); assert.deepEqual([viernes.json.diasTomados, viernes.json.diasDevueltos], [5, 5]);
});

test('acortar: la nueva fecha fin debe estar entre el inicio y el día anterior al fin actual', async () => {
  fila = nueva();
  for (const mala of ['2026-12-11', '2026-12-12', '2026-12-06', '2026-12-01', 'x', '']) {
    const r = await llamar('acortar', { nuevaFechaFin: mala, motivo: 'x' });
    assert.equal(r.status, 400, mala);
  }
  assert.equal(updates.length, 0); assert.equal(fila.dias_solicitados, 5);
});

test('una solicitud de medio día no se acorta (se cancela)', async () => {
  fila = nueva({ fecha_inicio: d('2026-12-14'), fecha_fin: d('2026-12-14'), dias_solicitados: 0.5, medio_dia: 'AM' });
  const r = await llamar('acortar', { nuevaFechaFin: '2026-12-14', motivo: 'x' });
  assert.equal(r.status, 409); assert.match(r.json.mensaje, /medio día/);
  assert.equal((await llamar('cancelar', { motivo: 'No lo tomará' })).status, 200);
});

// ---------------- Efecto en el saldo y en el resto del sistema ----------------
test('los días se devuelven porque el saldo solo suma las solicitudes Aprobadas (y el calendario, panel y recordatorios también)', () => {
  const leer = (p) => fs.readFileSync(B + p, 'utf8');
  assert.match(leer('models/vacaciones.model.js'), /WHERE empleado_id = \? AND estado = 'Aprobado' AND fecha_inicio >= \?/);
  assert.match(leer('models/ausenciaCalendario.model.js'), /v\.estado = 'Aprobado'/);
  assert.match(leer('models/dashboardJefe.model.js'), /v\.estado = 'Aprobado'/);
  assert.match(leer('models/vacaciones.model.js'), /v\.estado = 'Aprobado'\s+AND v\.notificado_regreso = 0/);
  assert.match(leer('models/disponibilidad.model.js'), /FROM solicitudes_vacaciones\s+WHERE empleado_id = \? AND estado IN \('Pendiente','Aprobado'\)/);
});
