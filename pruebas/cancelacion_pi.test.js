// Pruebas de cancelar (revertir) permisos e incapacidades aprobados. Solo historial: NO tocan días ni saldos.
// NO toca la base de datos real ni envía correos: todo está simulado en memoria.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

const d = (iso) => new Date(iso + 'T00:00:00');
const filas = { permiso: null, incapacidad: null };
const updates = [];
stub('db.js', {
  query: async (sql, params) => {
    if (/vacaciones/i.test(sql)) throw new Error('PROHIBIDO: cancelar un permiso/incapacidad no debe tocar vacaciones ni días: ' + sql.slice(0, 60));
    if (/FROM solicitudes_permiso s/.test(sql) && /WHERE s\.id = \?/.test(sql)) return [[filas.permiso ? { ...filas.permiso } : undefined]];
    if (/FROM incapacidades i/.test(sql) && /WHERE i\.id = \?/.test(sql)) return [[filas.incapacidad ? { ...filas.incapacidad } : undefined]];
    const m = /UPDATE (solicitudes_permiso|incapacidades)\s+SET estado = 'Cancelada'/.exec(sql);
    if (m) {
      const clave = m[1] === 'solicitudes_permiso' ? 'permiso' : 'incapacidad';
      updates.push({ clave, sql, params });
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
stub('middleware/uploadIncapacidad.js', { single: () => (req, res, next) => next() });
stub('models/feriado.model.js', { listarFechasEnRango: async () => new Set(), buscarEnFechas: async () => [] });
stub('models/disponibilidad.model.js', { existeTraslape: async () => null });
const LIDERA = { 20: [10], 21: [99] };
stub('models/departamento.model.js', { listarPorJefe: async (u) => (LIDERA[u] || []).map(id => ({ id })) });
stub('models/usuario.model.js', { obtenerEmpleadoDeUsuario: async () => null });
stub('models/copiaSolicitud.model.js', { listarConCorreo: async () => [{ email: 'copiado@prueba.test' }], esCopiado: async () => false, listar: async () => [], validarCopiados: async () => ({ ids: [], usuarios: [] }), guardar: async () => {} });
stub('models/empleado.model.js', { buscarPorId: async () => ({}), listarTodos: async () => [] });

const express = require(B + 'node_modules/express');
const app = express(); app.use(express.json());
app.use('/api/solicitudes-permiso', require(B + 'routes/solicitudesPermiso.routes.js'));
app.use('/api/incapacidades', require(B + 'routes/incapacidades.routes.js'));
let server, base;
test.before(async () => { await new Promise(r => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}/api`; });
test.after(() => server.close());
test.beforeEach(() => { updates.length = 0; correos.length = 0; });

const baseFila = (extra = {}) => ({ id: 5, empleado_id: 1, estado: 'Aprobado', fecha_inicio: d('2026-11-10'), fecha_fin: d('2026-11-12'), creado_por_usuario_id: 8, nombre_completo: 'Ana', codigo: 'EMP-001', departamento_id: 10, numero_incapacidad: 'INC-1', ...extra });
const CASOS = {
  permiso: { ruta: 'solicitudes-permiso', permiso: 'permisos.cancelar', otro: 'incapacidades.cancelar', asunto: /permiso de Ana fue cancelado/i, texto: /El permiso de/ },
  incapacidad: { ruta: 'incapacidades', permiso: 'incapacidades.cancelar', otro: 'permisos.cancelar', asunto: /incapacidad de Ana fue cancelada/i, texto: /La incapacidad de/ }
};
const cancelar = async (clave, body, usuario) => {
  const c = CASOS[clave];
  const r = await fetch(`${base}/${c.ruta}/5/cancelar`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'x-usuario': JSON.stringify(usuario || { id: 9, permisos: [c.permiso, 'general.ver_toda_empresa'] }) }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};

for (const clave of ['permiso', 'incapacidad']) {
  const c = CASOS[clave];

  test(`${clave}: cancelar uno aprobado que YA TERMINÓ se puede (equivocación de fecha): queda Cancelada y avisa por correo`, async () => {
    filas[clave] = baseFila();                                                  // 10 al 12 de noviembre: ya pasó
    const r = await cancelar(clave, { motivo: 'Se registró con la fecha equivocada' });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(filas[clave].estado, 'Cancelada');
    assert.deepEqual(updates[0].params, [9, 'Se registró con la fecha equivocada', 5]);
    assert.match(updates[0].sql, /AND estado = 'Aprobado'/);
    assert.deepEqual(correos[0].para.sort(), ['empleado@prueba.test', 'jefe@prueba.test', 'rrhh@prueba.test']);
    assert.match(correos[0].asunto, c.asunto); assert.match(correos[0].html, c.texto); assert.match(correos[0].html, /fecha equivocada/);
    assert.match(correos[0].html, /historial/);
    assert.equal(correos.length, 1);   // ya no hay un correo aparte para "copiados": los destinatarios fijos van en el principal
  });

  test(`${clave}: también uno que está en curso o es futuro`, async () => {
    for (const [ini, fin] of [['2026-11-20', '2026-12-30'], ['2027-01-10', '2027-01-12']]) {
      filas[clave] = baseFila({ fecha_inicio: d(ini), fecha_fin: d(fin) });
      assert.equal((await cancelar(clave, { motivo: 'Ya no lo necesitó' })).status, 200);
    }
  });

  test(`${clave}: el motivo es obligatorio (y tiene máximo)`, async () => {
    filas[clave] = baseFila();
    for (const motivo of [undefined, '', '   ']) { const r = await cancelar(clave, { motivo }); assert.equal(r.status, 400); assert.match(r.json.mensaje, /motivo es obligatorio/); }
    assert.equal((await cancelar(clave, { motivo: 'a'.repeat(501) })).status, 400);
    assert.equal(updates.length, 0);
  });

  test(`${clave}: solo se cancelan los aprobados (pendiente, rechazado o ya cancelado dan error)`, async () => {
    for (const estado of ['Pendiente', 'Rechazado', 'Cancelada']) {
      filas[clave] = baseFila({ estado });
      const r = await cancelar(clave, { motivo: 'x' });
      assert.equal(r.status, 409, estado); assert.match(r.json.mensaje, /aprobad/);
    }
    assert.equal(updates.length, 0);
  });

  test(`${clave}: sin el permiso ${c.permiso} no se puede (ni con el permiso del otro módulo); nadie cancela lo suyo; el jefe solo su departamento`, async () => {
    filas[clave] = baseFila();
    assert.equal((await cancelar(clave, { motivo: 'x' }, { id: 9, permisos: ['general.ver_toda_empresa'] })).status, 403);
    assert.equal((await cancelar(clave, { motivo: 'x' }, { id: 9, permisos: [c.otro, 'general.ver_toda_empresa'] })).status, 403);
    assert.equal((await cancelar(clave, { motivo: 'x' }, { id: 8, permisos: [c.permiso, 'general.ver_toda_empresa'] })).status, 403);   // la creó el usuario 8
    assert.equal((await cancelar(clave, { motivo: 'x' }, { id: 21, permisos: [c.permiso] })).status, 403);                               // jefe de otro departamento
    assert.equal(updates.length, 0);
    assert.equal((await cancelar(clave, { motivo: 'x' }, { id: 20, permisos: [c.permiso] })).status, 200);                               // jefe del departamento
  });

  test(`${clave}: si no existe, 404; si se cancela dos veces, la segunda da 409 y no se pisa`, async () => {
    filas[clave] = null;
    assert.equal((await cancelar(clave, { motivo: 'x' })).status, 404);
    filas[clave] = baseFila();
    assert.equal((await cancelar(clave, { motivo: 'primera' })).status, 200);
    assert.equal((await cancelar(clave, { motivo: 'segunda' })).status, 409);
  });
}

test('no devuelve días ni toca vacaciones (la base simulada falla si se consulta algo de vacaciones) y el resto del sistema solo mira las aprobadas', () => {
  const leer = (p) => fs.readFileSync(B + p, 'utf8');
  assert.match(leer('models/ausenciaCalendario.model.js'), /s\.estado = 'Aprobado'/);          // calendario: permisos
  assert.match(leer('models/ausenciaCalendario.model.js'), /i\.estado = 'Aprobado'/);          // calendario: incapacidades
  assert.match(leer('models/disponibilidad.model.js'), /FROM solicitudes_permiso\s+WHERE empleado_id = \? AND estado IN \('Pendiente','Aprobado'\)/);
  assert.match(leer('models/disponibilidad.model.js'), /FROM incapacidades\s+WHERE empleado_id = \? AND estado IN \('Pendiente','Aprobado'\)/);
  const rutaPermiso = leer('routes/solicitudesPermiso.routes.js'); const rutaInc = leer('routes/incapacidades.routes.js');
  assert.doesNotMatch(rutaPermiso.slice(rutaPermiso.indexOf("'/:id/cancelar'")), /vacacion/i.test.bind(/x/) ? /obtenerSaldoEmpleado/ : /obtenerSaldoEmpleado/);
  assert.ok(!/obtenerSaldoEmpleado/.test(rutaInc.slice(rutaInc.indexOf("'/:id/cancelar'"), rutaInc.indexOf("router.put('/:id', verificarToken"))));
});
