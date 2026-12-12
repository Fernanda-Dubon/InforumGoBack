// Pruebas de "Destinatarios de solicitudes" (reemplaza a "Copiar a" y a general.notificar_rrhh). NO toca la base de datos real ni envía correos.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const { mock } = require('node:test');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };

const d = (iso) => new Date(iso + 'T12:00:00');
// ---- usuarios y lista de destinatarios en memoria
const USUARIOS = {
  1: { id: 1, nombre: 'Fernanda', email: 'fernanda@prueba.test', activo: 1, rol_nombre: 'Admin' },
  2: { id: 2, nombre: 'Delmi', email: 'delmi@prueba.test', activo: 1, rol_nombre: 'Comercial' },
  3: { id: 3, nombre: 'Karen', email: 'karen@prueba.test', activo: 1, rol_nombre: 'RRHH' },
  4: { id: 4, nombre: 'Inactivo', email: 'inactivo@prueba.test', activo: 0, rol_nombre: 'RRHH' },
  5: { id: 5, nombre: 'SinCorreo', email: null, activo: 1, rol_nombre: 'RRHH' },
  6: { id: 6, nombre: 'Nuevo', email: 'nuevo@prueba.test', activo: 1, rol_nombre: 'RRHH' }
};
let lista;                       // ids de los destinatarios
const filas = { vacacion: null, permiso: null, incapacidad: null };
const insertados = [];
stub('db.js', {
  query: async (sql, params) => {
    // --- tabla destinatarios_solicitudes
    if (/FROM destinatarios_solicitudes d\s+JOIN usuarios u ON u\.id = d\.usuario_id\s+LEFT JOIN roles/.test(sql))
      return [lista.map(id => ({ usuario_id: id, ...USUARIOS[id], creado_en: new Date() })).sort((a, b) => a.nombre.localeCompare(b.nombre))];
    if (/NOT IN \(SELECT usuario_id FROM destinatarios_solicitudes\)/.test(sql))
      return [Object.values(USUARIOS).filter(u => u.activo && u.email && !lista.includes(u.id))];
    if (/SELECT id, nombre, email, activo FROM usuarios WHERE id = \?/.test(sql)) return [[USUARIOS[params[0]]]];
    if (/INSERT INTO destinatarios_solicitudes/.test(sql)) {
      if (lista.includes(params[0])) { const e = new Error('dup'); e.code = 'ER_DUP_ENTRY'; throw e; }
      lista.push(params[0]); return [{ affectedRows: 1 }];
    }
    if (/DELETE FROM destinatarios_solicitudes/.test(sql)) { const i = lista.indexOf(params[0]); if (i >= 0) lista.splice(i, 1); return [{ affectedRows: i >= 0 ? 1 : 0 }]; }
    if (/SELECT DISTINCT u\.email\s+FROM destinatarios_solicitudes d/.test(sql))
      return [lista.map(id => USUARIOS[id]).filter(u => u.activo && u.email).map(u => ({ email: u.email }))];
    if (/SELECT 1 FROM destinatarios_solicitudes WHERE usuario_id = \?/.test(sql)) return [lista.includes(params[0]) ? [{ 1: 1 }] : []];
    // --- solicitudes
    if (/INSERT INTO solicitudes_vacaciones/.test(sql)) { insertados.push({ sql, params }); return [{ insertId: 77 }]; }
    if (/FROM solicitudes_vacaciones v/.test(sql) && /WHERE v\.id = \?/.test(sql)) return [[filas.vacacion ? { ...filas.vacacion } : undefined]];
    if (/FROM solicitudes_permiso s/.test(sql) && /WHERE s\.id = \?/.test(sql)) return [[filas.permiso ? { ...filas.permiso } : undefined]];
    if (/FROM incapacidades i/.test(sql) && /WHERE i\.id = \?/.test(sql)) return [[filas.incapacidad ? { ...filas.incapacidad } : undefined]];
    if (/UPDATE (solicitudes_vacaciones|solicitudes_permiso|incapacidades)\s+SET estado = \?/.test(sql)) return [{ affectedRows: 1 }];
    if (/SELECT fecha_inicio, dias_solicitados FROM solicitudes_vacaciones/.test(sql) || /SELECT periodo_inicio, dias FROM vacaciones_ajustes/.test(sql)) return [[]];   // detalle por período (saldo negativo): sin datos
    if (/SUM\(dias_solicitados\)/.test(sql) || /SUM\(dias\)/.test(sql)) return [[{ total: 0 }]];
    if (/SELECT email FROM usuarios WHERE empleado_id/.test(sql)) return [[{ email: 'empleado@prueba.test' }]];
    if (/SELECT uj\.email/.test(sql)) return [[{ email: 'jefe@prueba.test' }]];
    throw new Error('Consulta no prevista en la prueba: ' + sql.slice(0, 80));
  }
});
const correos = [];
stub('utils/mailer.js', { enviarCorreo: async (para, asunto, html, cc, bcc) => { correos.push({ para, asunto, html, cc, bcc }); } });
stub('middleware/verificarToken.js', (req, res, next) => { req.usuario = JSON.parse(req.headers['x-usuario']); next(); });
stub('middleware/uploadIncapacidad.js', { single: () => (req, res, next) => next() });
stub('models/feriado.model.js', { listarFechasEnRango: async () => new Set(), buscarEnFechas: async () => [] });
stub('models/disponibilidad.model.js', { existeTraslape: async () => null });
stub('models/departamento.model.js', { listarPorJefe: async () => [] });
stub('models/usuario.model.js', { obtenerEmpleadoDeUsuario: async () => ({ id: 1, nombre_completo: 'Ana', departamento_nombre: 'D', puesto_nombre: 'P' }) });
stub('models/empleado.model.js', { buscarPorId: async () => ({ id: 1, fecha_ingreso: d('2024-03-10'), tipo_empleado: 'planilla', activo: 1 }), listarTodos: async () => [] });

const express = require(B + 'node_modules/express');
const app = express(); app.use(express.json());
app.use('/api/destinatarios-solicitudes', require(B + 'routes/destinatariosSolicitudes.routes.js'));
app.use('/api/vacaciones', require(B + 'routes/vacaciones.routes.js'));
app.use('/api/solicitudes-permiso', require(B + 'routes/solicitudesPermiso.routes.js'));
app.use('/api/incapacidades', require(B + 'routes/incapacidades.routes.js'));
let server, base;
test.before(async () => { await new Promise(r => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}/api`; });
test.after(() => { mock.timers.reset(); server.close(); });
test.beforeEach(() => {
  lista = [1, 2, 3]; correos.length = 0; insertados.length = 0; filas.vacacion = filas.permiso = filas.incapacidad = null;
  mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-09T12:00:00') });
});

const ADMIN = { id: 1, permisos: ['destinatarios_solicitudes.editar'] };
const llamar = async (metodo, url, body, usuario = ADMIN) => {
  const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', 'x-usuario': JSON.stringify(usuario) }, body: body ? JSON.stringify(body) : undefined });
  const texto = await r.text();
  return { status: r.status, json: texto ? JSON.parse(texto) : null };
};

// ---------------- Configuración (lista de destinatarios) ----------------
test('la pantalla de configuración solo la usa quien tiene destinatarios_solicitudes.editar', async () => {
  const sin = { id: 9, permisos: ['usuarios.ver', 'general.ver_toda_empresa'] };
  for (const [m, u, b] of [['GET', '/destinatarios-solicitudes'], ['GET', '/destinatarios-solicitudes/candidatos'], ['POST', '/destinatarios-solicitudes', { usuarioId: 6 }], ['DELETE', '/destinatarios-solicitudes/1']]) {
    assert.equal((await llamar(m, u, b, sin)).status, 403, `${m} ${u}`);
  }
  assert.deepEqual(lista, [1, 2, 3]);
});

test('lista actual y candidatos: solo usuarios activos con correo que aún no están', async () => {
  const r = await llamar('GET', '/destinatarios-solicitudes');
  assert.deepEqual(r.json.map(x => x.nombre), ['Delmi', 'Fernanda', 'Karen']);
  const c = await llamar('GET', '/destinatarios-solicitudes/candidatos');
  assert.deepEqual(c.json.map(x => x.nombre), ['Nuevo']);                    // sin el inactivo, sin el que no tiene correo, sin los que ya están
});

test('agregar: sin límite de cantidad, y se valida a la persona', async () => {
  assert.equal((await llamar('POST', '/destinatarios-solicitudes', { usuarioId: 6 })).status, 201);
  assert.deepEqual(lista, [1, 2, 3, 6]);                                       // ya son 4: no hay tope
  assert.equal((await llamar('POST', '/destinatarios-solicitudes', { usuarioId: 6 })).status, 409);   // duplicado
  assert.equal((await llamar('POST', '/destinatarios-solicitudes', { usuarioId: 4 })).status, 400);   // inactivo
  assert.equal((await llamar('POST', '/destinatarios-solicitudes', { usuarioId: 5 })).status, 400);   // sin correo
  assert.equal((await llamar('POST', '/destinatarios-solicitudes', { usuarioId: 99 })).status, 404);  // no existe
  assert.equal((await llamar('POST', '/destinatarios-solicitudes', {})).status, 400);
  assert.equal((await llamar('POST', '/destinatarios-solicitudes', { usuarioId: 'x' })).status, 400);
});

test('quitar: se puede dejar la lista con 1 o incluso vacía (con advertencia); quitar a quien no está da 404', async () => {
  const r1 = await llamar('DELETE', '/destinatarios-solicitudes/3'); assert.equal(r1.status, 200); assert.equal(r1.json.advertencia, null);
  const r2 = await llamar('DELETE', '/destinatarios-solicitudes/2'); assert.equal(r2.status, 200); assert.equal(r2.json.advertencia, null);   // queda 1
  const r3 = await llamar('DELETE', '/destinatarios-solicitudes/1'); assert.equal(r3.status, 200); assert.match(r3.json.advertencia, /solo llegarán al jefe/);
  assert.deepEqual(lista, []);
  assert.equal((await llamar('DELETE', '/destinatarios-solicitudes/1')).status, 404);
  assert.equal((await llamar('DELETE', '/destinatarios-solicitudes/abc')).status, 400);
});

// ---------------- Correos: nueva solicitud ----------------
const manana = '2026-12-14';       // lunes
test('nueva solicitud de vacaciones: llega al jefe y a TODOS los destinatarios fijos; "Copiar a" ya no existe (se ignora si llega)', async () => {
  const r = await llamar('POST', '/vacaciones', { fechaInicio: manana, fechaFin: manana, motivo: 'x', copiarA: [6] }, { id: 7, permisos: ['vacaciones.crear'] });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.deepEqual(correos[0].para.sort(), ['delmi@prueba.test', 'fernanda@prueba.test', 'jefe@prueba.test', 'karen@prueba.test']);
  assert.ok(!(correos[0].bcc || []).length, 'no hay copias ocultas');
  assert.doesNotMatch(correos[0].html, /Con copia a/);
  assert.equal(correos.length, 1);
});

test('si se agrega o quita a alguien, el siguiente correo ya refleja el cambio (sin depender de roles, nombres ni departamentos)', async () => {
  await llamar('POST', '/destinatarios-solicitudes', { usuarioId: 6 });
  await llamar('DELETE', '/destinatarios-solicitudes/3');
  await llamar('POST', '/vacaciones', { fechaInicio: manana, fechaFin: manana }, { id: 7, permisos: ['vacaciones.crear'] });
  assert.deepEqual(correos[0].para.sort(), ['delmi@prueba.test', 'fernanda@prueba.test', 'jefe@prueba.test', 'nuevo@prueba.test']);
});

test('los destinatarios inactivos o sin correo no reciben (aunque sigan en la lista); lista vacía = solo el jefe', async () => {
  lista = [1, 4, 5];                                                          // Fernanda (activa), un inactivo y uno sin correo
  await llamar('POST', '/vacaciones', { fechaInicio: manana, fechaFin: manana }, { id: 7, permisos: ['vacaciones.crear'] });
  assert.deepEqual(correos[0].para.sort(), ['fernanda@prueba.test', 'jefe@prueba.test']);
  correos.length = 0; lista = [];
  await llamar('POST', '/vacaciones', { fechaInicio: manana, fechaFin: manana }, { id: 7, permisos: ['vacaciones.crear'] });
  assert.deepEqual(correos[0].para, ['jefe@prueba.test']);
});

// ---------------- Correos: resultado ----------------
const solicitudBase = (extra = {}) => ({ id: 5, empleado_id: 1, estado: 'Pendiente', fecha_inicio: d('2026-12-14'), fecha_fin: d('2026-12-14'), dias_solicitados: 1, medio_dia: null,
  creado_por_usuario_id: 8, nombre_completo: 'Ana', codigo: 'EMP-001', departamento_id: 10, fecha_ingreso: d('2024-03-10'), tipo_empleado: 'planilla', numero_incapacidad: '', ...extra });
const REVISOR = (permiso) => ({ id: 9, permisos: [permiso, 'general.ver_toda_empresa'] });

for (const [clave, ruta, aprobar, etiqueta] of [['vacacion', 'vacaciones', 'vacaciones.aprobar', 'vacaciones'], ['permiso', 'solicitudes-permiso', 'permisos.aprobar', 'permiso'], ['incapacidad', 'incapacidades', 'incapacidades.aprobar', 'incapacidad']]) {
  test(`${etiqueta}: al rechazar, el empleado recibe su correo y los destinatarios fijos reciben el suyo (sin repetir al empleado)`, async () => {
    filas[clave] = solicitudBase();
    const rechazar = clave === 'vacacion' ? 'vacaciones.rechazar' : clave === 'permiso' ? 'permisos.rechazar' : 'incapacidades.rechazar';
    const r = await llamar('PUT', `/${ruta}/5/estado`, { estado: 'Rechazado', comentario: 'No aplica' }, REVISOR(rechazar));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(correos[0].para, ['empleado@prueba.test']);                                            // el empleado
    assert.deepEqual(correos[1].para.sort(), ['delmi@prueba.test', 'fernanda@prueba.test', 'karen@prueba.test']);   // los destinatarios fijos
    assert.match(correos[1].asunto, /fue Rechazado/); assert.match(correos[1].html, /No aplica/);
  });

  test(`${etiqueta}: si el empleado también es destinatario, no recibe el aviso doble`, async () => {
    USUARIOS[7] = { id: 7, nombre: 'EsElEmpleado', email: 'empleado@prueba.test', activo: 1, rol_nombre: 'X' };
    lista = [1, 7];
    filas[clave] = solicitudBase();
    const rechazar = clave === 'vacacion' ? 'vacaciones.rechazar' : clave === 'permiso' ? 'permisos.rechazar' : 'incapacidades.rechazar';
    await llamar('PUT', `/${ruta}/5/estado`, { estado: 'Rechazado' }, REVISOR(rechazar));
    assert.deepEqual(correos[1].para, ['fernanda@prueba.test']);
    delete USUARIOS[7];
  });

  test(`${etiqueta}: un destinatario fijo puede abrir la solicitud del correo (solo lectura) aunque su rol no tenga permiso de ver; otros no`, async () => {
    filas[clave] = solicitudBase({ estado: 'Aprobado' });
    const fijo = await llamar('GET', `/${ruta}/5`, null, { id: 2, permisos: [] });                          // Delmi está en la lista
    assert.equal(fijo.status, 200, JSON.stringify(fijo.json));
    assert.ok(!('copiados' in fijo.json), 'ya no se devuelve "copiados"');
    const otro = await llamar('GET', `/${ruta}/5`, null, { id: 6, permisos: [] });                          // no está en la lista
    assert.equal(otro.status, 403);
  });
}

test('el campo "Copiar a" y lo que dependía de él ya no existen en el servidor, y el permiso viejo ya no decide los correos', () => {
  const leer = (p) => fs.readFileSync(B + p, 'utf8');
  for (const p of ['routes/vacaciones.routes.js', 'routes/solicitudesPermiso.routes.js', 'routes/incapacidades.routes.js', 'utils/avisoCancelacion.js']) {
    assert.doesNotMatch(leer(p), /copiarA|copiaModel|notaCopiaHtml|avisarResultadoACopiados|esCopiado/, p);
  }
  for (const p of ['models/vacaciones.model.js', 'models/solicitudPermiso.model.js', 'models/incapacidad.model.js']) {
    assert.doesNotMatch(leer(p).replace(/\/\/[^\n]*\n/g, ''), /general\.notificar_rrhh/, p);
    assert.match(leer(p), /destinatarioModel\.correos\(\)/, p);
  }
  assert.match(leer('models/destinatarioSolicitud.model.js'), /u\.activo = 1 AND u\.email IS NOT NULL/);
  assert.ok(!fs.existsSync(B + 'routes/copias.routes.js'));
});
