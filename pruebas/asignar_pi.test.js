// Pruebas de "asignar permisos" e "asignar incapacidades" (permisos permisos.asignar / incapacidades.asignar).
// NO toca la base de datos real ni envía correos: todo está simulado en memoria.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { mock } = require('node:test');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

const d = (iso) => new Date(iso + 'T12:00:00');
const insertados = [];
const filas = { permiso: null, incapacidad: null };
const numerosUsados = [];
let idSiguiente = 500;
stub('db.js', {
  query: async (sql, params) => {
    if (/vacaciones/i.test(sql)) throw new Error('PROHIBIDO: asignar un permiso/incapacidad no debe tocar vacaciones ni saldos: ' + sql.slice(0, 60));
    const ins = /INSERT INTO (solicitudes_permiso|incapacidades)/.exec(sql);
    if (ins) { insertados.push({ tabla: ins[1], sql, params }); return [{ insertId: idSiguiente++ }]; }
    if (/FROM solicitudes_permiso s/.test(sql) && /WHERE s\.id = \?/.test(sql)) return [[filas.permiso ? { ...filas.permiso } : undefined]];
    if (/FROM incapacidades i/.test(sql) && /WHERE i\.id = \?/.test(sql)) return [[filas.incapacidad ? { ...filas.incapacidad } : undefined]];
    if (/SELECT id FROM incapacidades WHERE empleado_id = \? AND numero_incapacidad = \?/.test(sql)) return [numerosUsados.includes(params[1]) ? [{ id: 1 }] : []];
    const upd = /UPDATE (solicitudes_permiso|incapacidades)\s+SET estado = 'Cancelada'/.exec(sql);
    if (upd) {
      const clave = upd[1] === 'solicitudes_permiso' ? 'permiso' : 'incapacidad';
      if (filas[clave] && filas[clave].estado === 'Aprobado') { filas[clave].estado = 'Cancelada'; return [{ affectedRows: 1 }]; }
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
// Subida simulada: con la cabecera x-con-archivo se "sube" una evidencia
const subidos = [];
stub('middleware/uploadIncapacidad.js', {
  single: () => (req, res, next) => { if (req.headers['x-con-archivo']) req.file = { originalname: 'constancia.pdf', filename: 'inforumgo/incapacidades/abc', mimetype: 'application/pdf' }; next(); }
});
stub('models/feriado.model.js', { listarFechasEnRango: async () => new Set(), buscarEnFechas: async () => [] });
let traslape = null;
stub('models/disponibilidad.model.js', { existeTraslape: async () => traslape });
const LIDERA = { 20: [10], 21: [99] };
stub('models/departamento.model.js', { listarPorJefe: async (u) => (LIDERA[u] || []).map(id => ({ id })) });
const EMPLEADO_DEL_USUARIO = { 20: { id: 100 }, 30: { id: 101 }, 1: { id: 1 } };    // usuario 20 = jefa (empleado 100); 30 = RRHH (101); 1 = Ana (empleado 1)
stub('models/usuario.model.js', { obtenerEmpleadoDeUsuario: async (u) => EMPLEADO_DEL_USUARIO[u] || null });
const TODOS = [
  { id: 100, codigo: 'EMP-100', nombre_completo: 'Jefa Consultoría', departamento_id: 10, departamento_nombre: 'Consultoría', puesto_nombre: 'Jefa' },
  { id: 1, codigo: 'EMP-001', nombre_completo: 'Ana Planilla', departamento_id: 10, departamento_nombre: 'Consultoría', puesto_nombre: 'Consultora' },
  { id: 3, codigo: 'EMP-003', nombre_completo: 'Dan Comercial', departamento_id: 20, departamento_nombre: 'Comercial', puesto_nombre: 'Vendedor' },
  { id: 101, codigo: 'EMP-101', nombre_completo: 'RRHH Persona', departamento_id: 30, departamento_nombre: 'RRHH', puesto_nombre: 'Analista' }
];
const llamadas = [];
stub('models/empleado.model.js', {
  buscarPorId: async () => ({}), listarTodos: async () => [],
  listarActivosPorDepartamentos: async (ids) => { llamadas.push(ids); return ids === null ? TODOS : TODOS.filter(e => ids.includes(e.departamento_id)); }
});

const express = require(B + 'node_modules/express');
const app = express(); app.use(express.json());
app.use('/api/solicitudes-permiso', require(B + 'routes/solicitudesPermiso.routes.js'));
app.use('/api/incapacidades', require(B + 'routes/incapacidades.routes.js'));
let server, base;
test.before(async () => { await new Promise(r => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}/api`; });
test.after(() => { mock.timers.reset(); server.close(); });
// "Hoy" fijo: miércoles 9/12/2026
test.beforeEach(() => { insertados.length = 0; correos.length = 0; llamadas.length = 0; numerosUsados.length = 0; traslape = null; filas.permiso = filas.incapacidad = null; mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-09T12:00:00') }); });

const JEFE = (extra = []) => ({ id: 20, permisos: ['permisos.asignar', 'incapacidades.asignar', ...extra] });     // lidera el departamento 10
const RRHH = { id: 30, permisos: ['permisos.asignar', 'incapacidades.asignar', 'general.ver_toda_empresa'] };
const llamar = async (metodo, url, body, usuario = JEFE(), extraCab = {}) => {
  const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', 'x-usuario': JSON.stringify(usuario), ...extraCab }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() };
};
const asignarPermiso = (extra = {}, usuario, cab) => llamar('POST', '/solicitudes-permiso/asignar',
  { empleadoId: 1, fechaInicio: '2026-12-14', fechaFin: '2026-12-16', horaInicio: '08:00', horaFin: '17:00', motivo: 'Familiar o Personal', comentario: 'Trámite', ...extra }, usuario, cab);
const asignarInc = (extra = {}, usuario, cab) => llamar('POST', '/incapacidades/asignar',
  { empleadoId: 1, tipoIncapacidad: 'Enfermedad', numeroIncapacidad: 'INC-1', fechaInicio: '2026-12-14', fechaFin: '2026-12-16', diagnostico: 'Gripe', ...extra }, usuario, cab);

// ===================================================== PERMISOS =====================================================
test('PERMISO: un jefe lo asigna a alguien de su equipo: queda YA APROBADO, con quién lo asignó, y avisa por correo', async () => {
  const r = await asignarPermiso();
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(insertados.length, 1); assert.equal(insertados[0].tabla, 'solicitudes_permiso');
  assert.match(insertados[0].sql, /'Aprobado'/); assert.match(insertados[0].sql, /asignado_por_usuario_id, asignado_en/);
  const p = insertados[0].params;      // [empleado, inicio, fin, horario, motivo, otro, comentario, creado_por, revisado_por, asignado_por]
  assert.deepEqual([p[0], p[1], p[2], p[4], p[6]], [1, '2026-12-14', '2026-12-16', 'Familiar o Personal', 'Trámite']);
  assert.match(p[3], /8:00 AM - 5:00 PM/);
  assert.deepEqual(p.slice(7), [20, 20, 20]);                                           // quién lo asignó
  assert.deepEqual(correos[0].para.sort(), ['empleado@prueba.test', 'jefe@prueba.test', 'rrhh@prueba.test']);
  assert.match(correos[0].asunto, /Permiso asignado — Ana Planilla/); assert.match(correos[0].html, /No afecta el saldo de vacaciones/);
});

test('PERMISO: "Otro" exige especificar el motivo; un motivo inválido se rechaza; el horario debe ser laboral', async () => {
  assert.equal((await asignarPermiso({ motivo: 'Otro' })).status, 400);
  const ok = await asignarPermiso({ motivo: 'Otro', motivoOtro: 'Mudanza' });
  assert.equal(ok.status, 201); assert.equal(insertados[0].params[5], 'Mudanza');
  assert.equal((await asignarPermiso({ motivo: 'Inventado' })).status, 400);
  assert.equal((await asignarPermiso({ horaInicio: '05:00', horaFin: '09:00' })).status, 400);
  assert.equal((await asignarPermiso({ horaInicio: '10:00', horaFin: '09:00' })).status, 400);
  assert.equal(insertados.length, 1);
});

test('PERMISO: solo desde hoy; sin fines de semana; fin no antes del inicio; faltan datos -> 400; traslape -> 409', async () => {
  assert.equal((await asignarPermiso({ fechaInicio: '2026-12-09', fechaFin: '2026-12-09' })).status, 201);                 // hoy mismo
  const pasada = await asignarPermiso({ fechaInicio: '2026-12-08', fechaFin: '2026-12-08' });
  assert.equal(pasada.status, 400); assert.match(pasada.json.mensaje, /anterior a hoy/);
  assert.equal((await asignarPermiso({ fechaInicio: '2026-12-12', fechaFin: '2026-12-14' })).status, 400);                 // sábado
  assert.equal((await asignarPermiso({ fechaInicio: '2026-12-16', fechaFin: '2026-12-14' })).status, 400);
  assert.equal((await llamar('POST', '/solicitudes-permiso/asignar', { fechaInicio: '2026-12-14' })).status, 400);
  traslape = { tipo: 'Vacaciones', fecha_inicio: d('2026-12-15'), fecha_fin: d('2026-12-15') };
  const choque = await asignarPermiso();
  assert.equal(choque.status, 409); assert.match(choque.json.mensaje, /Ana Planilla ya tiene un\(a\) Vacaciones/);
  assert.equal(insertados.length, 1);
});

// ===================================================== INCAPACIDADES =====================================================
test('INCAPACIDAD: un jefe la asigna a alguien de su equipo: queda YA APROBADA, con quién la asignó; la evidencia es opcional', async () => {
  const sin = await asignarInc();
  assert.equal(sin.status, 201, JSON.stringify(sin.json));
  assert.equal(insertados[0].tabla, 'incapacidades'); assert.match(insertados[0].sql, /'Aprobado'/);
  const p = insertados[0].params;      // [empleado, tipo, otro, numero, inicio, fin, diagnostico, nombre, ruta, mime, creado, revisado, asignado]
  assert.deepEqual([p[0], p[1], p[3], p[4], p[5], p[6]], [1, 'Enfermedad', 'INC-1', '2026-12-14', '2026-12-16', 'Gripe']);
  assert.deepEqual([p[7], p[8], p[9]], ['', '', '']);                                    // sin evidencia: columnas vacías
  assert.deepEqual(p.slice(10), [20, 20, 20]);
  assert.match(correos[0].asunto, /Incapacidad asignada — Ana Planilla/); assert.match(correos[0].html, /No se adjuntó evidencia/);
  const con = await asignarInc({ numeroIncapacidad: 'INC-2', fechaInicio: '2026-12-21', fechaFin: '2026-12-22' }, undefined, { 'x-con-archivo': '1' });
  assert.equal(con.status, 201);
  assert.deepEqual([insertados[1].params[7], insertados[1].params[8], insertados[1].params[9]], ['constancia.pdf', 'inforumgo/incapacidades/abc', 'application/pdf']);
});

test('INCAPACIDAD: tipo "Otro" exige especificar; tipo inválido, diagnóstico vacío y número repetido se rechazan; traslape -> 409', async () => {
  assert.equal((await asignarInc({ tipoIncapacidad: 'Otro' })).status, 400);
  assert.equal((await asignarInc({ tipoIncapacidad: 'Otro', tipoOtro: 'Cirugía' })).status, 201);
  assert.equal((await asignarInc({ tipoIncapacidad: 'Inventada' })).status, 400);
  assert.equal((await asignarInc({ diagnostico: '   ' })).status, 400);
  numerosUsados.push('INC-9');
  const dup = await asignarInc({ numeroIncapacidad: 'INC-9' });
  assert.equal(dup.status, 409); assert.match(dup.json.mensaje, /ya tiene una incapacidad registrada con este número/);
  traslape = { tipo: 'Permiso', fecha_inicio: d('2026-12-15'), fecha_fin: d('2026-12-15') };
  assert.equal((await asignarInc()).status, 409);
  const pasada = await asignarInc({ fechaInicio: '2026-12-08', fechaFin: '2026-12-08' });
  assert.equal(pasada.status, 400);
  assert.equal(insertados.length, 1);
});

// ===================================================== REGLAS COMUNES =====================================================
for (const [nombre, ruta, asignar, permiso, otro] of [
  ['PERMISO', 'solicitudes-permiso', asignarPermiso, 'permisos.asignar', 'incapacidades.asignar'],
  ['INCAPACIDAD', 'incapacidades', asignarInc, 'incapacidades.asignar', 'permisos.asignar']
]) {
  test(`${nombre}: el jefe solo asigna a SU equipo; nadie se lo asigna a sí mismo; quien ve toda la empresa asigna a cualquiera`, async () => {
    assert.equal((await asignar({ empleadoId: 3 })).status, 403);                         // Dan es de Comercial
    assert.equal((await asignar({ empleadoId: 999 })).status, 403);
    assert.equal((await asignar({ empleadoId: 100 })).status, 403);                       // la jefa es el empleado 100: a sí misma, no
    assert.equal((await asignar({ empleadoId: 101 }, RRHH)).status, 403);                 // RRHH es el empleado 101: a sí mismo, no
    assert.equal(insertados.length, 0);
    assert.deepEqual(llamadas.find(x => x && x.length) || [], [10]);                      // consultó solo su departamento
    for (const empleadoId of [1, 3]) assert.equal((await asignar({ empleadoId, numeroIncapacidad: 'N' + empleadoId }, RRHH)).status, 201);
    assert.equal(insertados.length, 2);
  });

  test(`${nombre}: sin el permiso ${permiso} no se puede (ni listar), aunque lidere, vea toda la empresa o tenga el permiso del otro módulo`, async () => {
    for (const usuario of [{ id: 20, permisos: ['general.ver_toda_empresa'] }, { id: 20, permisos: [] }, { id: 20, permisos: [otro] }]) {
      assert.equal((await asignar({}, usuario)).status, 403);
      assert.equal((await llamar('GET', `/${ruta}/asignables`, null, usuario)).status, 403);
    }
    assert.equal(insertados.length, 0);
  });

  test(`${nombre}: GET /asignables lista solo a su equipo (sin él mismo) y no se confunde con GET /:id`, async () => {
    const r = await llamar('GET', `/${ruta}/asignables`);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json.map(e => e.nombre_completo), ['Ana Planilla']);
    const todos = await llamar('GET', `/${ruta}/asignables`, null, RRHH);
    assert.deepEqual(todos.json.map(e => e.nombre_completo), ['Jefa Consultoría', 'Ana Planilla', 'Dan Comercial']);
  });
}

// ===================================================== CANCELAR LO ASIGNADO =====================================================
const base_ = (extra = {}) => ({ id: 5, empleado_id: 1, estado: 'Aprobado', fecha_inicio: d('2026-12-14'), fecha_fin: d('2026-12-16'), creado_por_usuario_id: 20, asignado_por_usuario_id: 20, nombre_completo: 'Ana', codigo: 'EMP-001', departamento_id: 10, ...extra });
for (const [nombre, clave, ruta, permisoCancelar] of [['PERMISO', 'permiso', 'solicitudes-permiso', 'permisos.cancelar'], ['INCAPACIDAD', 'incapacidad', 'incapacidades', 'incapacidades.cancelar']]) {
  test(`${nombre} asignado: quien lo asignó SÍ puede cancelarlo (corregir), pero el empleado afectado no; uno que pidió el empleado sigue igual`, async () => {
    filas[clave] = base_();
    const jefe = await llamar('PUT', `/${ruta}/5/cancelar`, { motivo: 'Se asignó con la fecha equivocada' }, { id: 20, permisos: [permisoCancelar] });
    assert.equal(jefe.status, 200, JSON.stringify(jefe.json));
    filas[clave] = base_();
    const empleado = await llamar('PUT', `/${ruta}/5/cancelar`, { motivo: 'x' }, { id: 1, permisos: [permisoCancelar, 'general.ver_toda_empresa'] });   // el empleado 1 es Ana
    assert.equal(empleado.status, 403); assert.match(empleado.json.mensaje, /tu propia/);
    // el que pidió el propio empleado (sin asignación): su creador no lo cancela; otra persona sí
    filas[clave] = base_({ asignado_por_usuario_id: null, creado_por_usuario_id: 1 });
    assert.equal((await llamar('PUT', `/${ruta}/5/cancelar`, { motivo: 'x' }, { id: 1, permisos: [permisoCancelar, 'general.ver_toda_empresa'] })).status, 403);
    assert.equal((await llamar('PUT', `/${ruta}/5/cancelar`, { motivo: 'x' }, { id: 20, permisos: [permisoCancelar] })).status, 200);
  });
}

test('lo asignado ya está aprobado: no hay nada que aprobar y no se toca ningún saldo (la base simulada falla si se consulta vacaciones)', async () => {
  const r1 = await asignarPermiso(); const r2 = await asignarInc();
  assert.equal(r1.status, 201); assert.equal(r2.status, 201);
  assert.ok(insertados.every(i => /'Aprobado'/.test(i.sql)));
  assert.ok(insertados.every(i => !/dias_solicitados|saldo/i.test(i.sql)));
});
