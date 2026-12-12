// Pruebas de anuncios como EVENTO (rutas). Todo simulado en memoria: sin base de datos real ni correos reales.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const B = path.resolve(__dirname, '..') + '/';
const rutas = (p) => path.resolve(B + p);
const stub = (p, exports) => { require.cache[rutas(p)] = { id: rutas(p), filename: rutas(p), loaded: true, exports }; };
const ev = require(B + 'utils/eventoAnuncio.js');

// ---- "Base de datos" en memoria (modelo simulado, con la misma forma de salida que el real) ----
const BD = { anuncios: new Map(), asistencias: [], reinicios: [], sigId: 1 };
const dosD = (n) => String(n).padStart(2, '0');
function aFila(a) {
  const salida = { ...a, departamento_ids: a.departamento_ids || [], total_archivos: 0, es_evento: !!a.es_evento };
  if (salida.es_evento) {
    salida.enlace_google_calendar = ev.enlaceGoogleCalendar({ titulo: a.titulo, inicio: a.evento_inicio, fin: a.evento_fin, lugar: a.evento_lugar, esVirtual: !!a.evento_enlace_virtual, contenido: a.contenido });
    salida.evento_inicio = ev.aTextoLocal(a.evento_inicio); salida.evento_fin = ev.aTextoLocal(a.evento_fin);
  } else { salida.enlace_google_calendar = null; salida.evento_inicio = salida.evento_fin = salida.evento_lugar = salida.evento_enlace_virtual = null; }
  return salida;
}
const valores = (d) => (d.esEvento && d.evento ? { es_evento: 1, evento_inicio: d.evento.inicio, evento_fin: d.evento.fin, evento_lugar: d.evento.lugar || null, evento_enlace_virtual: d.evento.enlaceVirtual || null } : { es_evento: 0, evento_inicio: null, evento_fin: null, evento_lugar: null, evento_enlace_virtual: null });
const CORREO_CREADOR = {};   // { idUsuarioCreador: 'correo' }; vacío = no se le envía nada aparte
const USUARIOS = [{ id: 1, nombre: 'Ana', email: 'ana@prueba.test' }, { id: 2, nombre: 'Beto', email: 'beto@prueba.test' }, { id: 3, nombre: 'Carla', email: 'carla@prueba.test' }];
const modelo = {
  crear: async (d) => { const id = BD.sigId++; BD.anuncios.set(id, { id, titulo: d.titulo, contenido: d.contenido, fecha_publicacion: d.fechaPublicacion, notificado: d.notificado ? 1 : 0, creado_por_usuario_id: d.creadoPorUsuarioId, departamento_ids: d.departamentoIds, ...valores(d) }); return id; },
  buscarPorId: async (id) => { const a = BD.anuncios.get(Number(id)); return a ? aFila(a) : undefined; },
  listarTodos: async () => [...BD.anuncios.values()].map(aFila),
  listarVisiblesPara: async () => [...BD.anuncios.values()].map(aFila),
  actualizar: async (id, d) => { Object.assign(BD.anuncios.get(Number(id)), { titulo: d.titulo, contenido: d.contenido, fecha_publicacion: d.fechaPublicacion, departamento_ids: d.departamentoIds, ...valores(d) }); },
  eliminar: async (id) => { BD.anuncios.delete(Number(id)); },
  listarArchivos: async () => [], buscarArchivo: async () => undefined, agregarArchivos: async () => {}, eliminarArchivo: async () => {},
  empleadosSinUsuario: async () => [],
  obtenerCorreosDestinatarios: async () => USUARIOS.map(u => u.email),
  obtenerUsuariosDestinatarios: async () => USUARIOS,
  correoDelCreador: async (id) => CORREO_CREADOR[id] || null,
  responder: async (anuncioId, usuarioId, respuesta) => {
    const f = BD.asistencias.find(x => x.anuncio_id === anuncioId && x.usuario_id === usuarioId);
    if (f) { f.respuesta = respuesta; f.respondido_en = ev.ahoraHonduras(); } else BD.asistencias.push({ anuncio_id: anuncioId, usuario_id: usuarioId, respuesta, respondido_en: ev.ahoraHonduras() });
  },
  respuestasDeUsuario: async (usuarioId, ids) => { const m = {}; for (const f of BD.asistencias) if (f.usuario_id === usuarioId && ids.includes(f.anuncio_id)) m[f.anuncio_id] = f.respuesta; return m; },
  listarRespuestas: async (a) => ({ resumen: { total: 3, asistiran: BD.asistencias.filter(f => f.anuncio_id === a.id && f.respuesta === 'Si').length }, asistiran: [], no_asistiran: [], sin_responder: [] }),
  reiniciarRecordatorios: async (id) => { BD.reinicios.push(id); }
};
stub('models/anuncio.model.js', modelo);
stub('db.js', { query: async () => { throw new Error('La base de datos real no se debe usar en esta prueba'); } });
const correos = [];
stub('utils/mailer.js', { enviarCorreo: async (para, asunto, html) => { correos.push({ para, asunto, html }); } });
stub('middleware/verificarToken.js', (req, res, next) => { req.usuario = JSON.parse(req.headers['x-usuario']); next(); });
stub('middleware/uploadAnuncio.js', { uploadAnuncio: { array: () => (req, res, next) => next() }, MAX_ARCHIVOS: 5, mensajeErrorSubida: () => 'x' });
stub('utils/archivosCloudinary.js', { borrarDeCloudinary: async () => {}, borrarSubidos: async () => {}, urlFirmada: () => '', aArchivosParaGuardar: () => [] });
const LIDERA = { 20: [10] };
stub('models/departamento.model.js', { listarPorJefe: async (u) => (LIDERA[u] || []).map(id => ({ id })), buscarPorId: async (id) => ({ id }) });
stub('models/usuario.model.js', { obtenerEmpleadoDeUsuario: async () => ({ departamento_id: 10 }) });

const express = require(B + 'node_modules/express');
const app = express(); app.use(express.json());
app.use('/api/anuncios', require(B + 'routes/anuncios.routes.js'));
let server, base;
test.before(async () => { await new Promise(r => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}/api/anuncios`; });
test.after(() => server.close());
test.beforeEach(() => { BD.anuncios.clear(); BD.asistencias.length = 0; BD.reinicios.length = 0; BD.sigId = 1; correos.length = 0; for (const k of Object.keys(CORREO_CREADOR)) delete CORREO_CREADOR[k]; });

const ADMIN = { id: 9, permisos: ['anuncios.ver', 'anuncios.crear', 'anuncios.editar', 'anuncios.eliminar', 'anuncios.gestionar_todos', 'general.ver_toda_empresa'] };
const JEFE = { id: 20, permisos: ['anuncios.ver', 'anuncios.crear', 'anuncios.editar'] };
const EMPLEADO = { id: 1, permisos: ['anuncios.ver'] };
const EMPLEADO_CREA = { id: 1, permisos: ['anuncios.ver', 'anuncios.crear', 'general.ver_toda_empresa'] };
const llamar = async (metodo, url, usuario, body) => {
  const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', 'x-usuario': JSON.stringify(usuario) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};
// Fecha/hora futura de Honduras como 'AAAA-MM-DDTHH:mm'
const enHN = (dias, horas = 0) => ev.ahoraHonduras(new Date(Date.now() + dias * 86400000 + horas * 3600000)).replace(' ', 'T').slice(0, 16);
const evento = (extra = {}) => ({ titulo: 'Capacitación', contenido: 'Contenido del evento', esEvento: 'true', eventoInicio: enHN(3), eventoFin: enHN(3, 2), eventoLugar: 'Sala 2', eventoEnlaceVirtual: 'https://meet.google.com/abc-defg-hij', ...extra });

test('anuncio normal: se crea igual que antes y el correo no cambia (sin bloque de evento)', async () => {
  const r = await llamar('POST', '/', ADMIN, { titulo: 'Aviso', contenido: 'Hola' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const a = BD.anuncios.get(r.json.id);
  assert.equal(a.es_evento, 0); assert.equal(a.evento_inicio, null);
  assert.equal(correos.length, 1);
  assert.equal(correos[0].asunto, '📢 Aviso');
  assert.doesNotMatch(correos[0].html, /Google Calendar|Confirmar asistencia/);
  assert.match(correos[0].html, /Ingresa a InforumGo para ver el anuncio completo/);
});

test('evento: se guarda y el correo lleva fecha/lugar, botón de Google Calendar e invitación a confirmar en la plataforma', async () => {
  const body = evento();
  const r = await llamar('POST', '/', ADMIN, body);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const a = BD.anuncios.get(r.json.id);
  assert.equal(a.es_evento, 1); assert.equal(a.evento_lugar, 'Sala 2');
  assert.equal(a.evento_inicio, body.eventoInicio.replace('T', ' ') + ':00');
  assert.equal(correos.length, 1);
  assert.deepEqual(correos[0].para, USUARIOS.map(u => u.email));
  assert.match(correos[0].asunto, /^📅 Capacitación/);
  assert.match(correos[0].html, /Sala 2/);
  // el correo SOLO avisa que hay una invitación: ningún enlace de Google Calendar (está dentro del anuncio, en InforumGo)
  assert.doesNotMatch(correos[0].html, /calendar\.google\.com/);
  assert.doesNotMatch(correos[0].html, /Agregar a Google Calendar/);
  assert.match(correos[0].html, /Tienes una invitación para agregar este evento a tu calendario/);
  assert.match(correos[0].html, /Abrir el evento en InforumGo/);
  assert.match(correos[0].html, /\/novedades\/anuncios\/1/);
  // El enlace de la reunión virtual NO va en el correo (ni en el enlace de Google Calendar): solo está en la plataforma
  assert.doesNotMatch(correos[0].html, /meet\.google\.com/);
  assert.match(correos[0].html, /el enlace para unirte está en InforumGo/);
  assert.doesNotMatch(correos[0].html, /https?:\/\/(?!.*(localhost|127\.0\.0\.1))[^"' ]*google[^"' ]*/);   // ningún enlace de Google en el correo
  // y no hay botones de "Sí/No" en el correo: la confirmación es solo desde la plataforma
  assert.doesNotMatch(correos[0].html, /Asistiré|No podré/);
});

test('el enlace de Google Calendar trae título, fecha/hora de Honduras, zona horaria y lugar; sin el enlace virtual', async () => {
  const r = await llamar('POST', '/', ADMIN, evento({ eventoInicio: '2099-12-15T14:00', eventoFin: '2099-12-15T15:30' }));
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const g = (await llamar('GET', '/' + r.json.id, ADMIN)).json.enlace_google_calendar;
  const u = new URL(g);
  assert.equal(u.origin + u.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(u.searchParams.get('action'), 'TEMPLATE');
  assert.equal(u.searchParams.get('text'), 'Capacitación');
  assert.equal(u.searchParams.get('dates'), '20991215T140000/20991215T153000');
  assert.equal(u.searchParams.get('ctz'), 'America/Tegucigalpa');
  assert.equal(u.searchParams.get('location'), 'Sala 2');
  assert.doesNotMatch(g, /meet\.google/);
  assert.doesNotMatch(decodeURIComponent(g), /meet\.google/);
});

test('evento solo virtual: ubicación indica que el enlace está en InforumGo', async () => {
  const r = await llamar('POST', '/', ADMIN, evento({ eventoLugar: '' }));
  const g = new URL((await llamar('GET', '/' + r.json.id, ADMIN)).json.enlace_google_calendar);
  assert.match(g.searchParams.get('location'), /Reunión virtual/);
  assert.match(g.searchParams.get('details'), /el enlace para unirte está en InforumGo/);
});

test('validaciones del evento: fechas obligatorias, fin posterior al inicio, inicio futuro, enlace http(s), lugar máx. 200', async () => {
  const casos = [
    [{ eventoInicio: '' }, /fecha y hora de inicio y de fin/],
    [{ eventoFin: '' }, /fecha y hora de inicio y de fin/],
    [{ eventoInicio: enHN(3), eventoFin: enHN(3) }, /posterior/],
    [{ eventoInicio: enHN(3), eventoFin: enHN(2) }, /posterior/],
    [{ eventoInicio: enHN(-1), eventoFin: enHN(0, 2) }, /futura/],
    [{ eventoEnlaceVirtual: 'javascript:alert(1)' }, /http/],
    [{ eventoEnlaceVirtual: 'meet.google.com/abc' }, /http/],
    [{ eventoLugar: 'x'.repeat(201) }, /200/]
  ];
  for (const [extra, texto] of casos) {
    const r = await llamar('POST', '/', ADMIN, evento(extra));
    assert.equal(r.status, 400, JSON.stringify(extra)); assert.match(r.json.mensaje, texto);
  }
  assert.equal(BD.anuncios.size, 0); assert.equal(correos.length, 0);
});

test('evento programado: no puede empezar antes de la fecha de publicación; no se envía correo hasta publicarse', async () => {
  const pub = new Date(Date.now() + 5 * 86400000).toISOString();
  const r1 = await llamar('POST', '/', ADMIN, evento({ fechaPublicacion: pub, eventoInicio: enHN(3), eventoFin: enHN(3, 1) }));
  assert.equal(r1.status, 400); assert.match(r1.json.mensaje, /antes de la fecha de publicación/);
  const r2 = await llamar('POST', '/', ADMIN, evento({ fechaPublicacion: pub, eventoInicio: enHN(7), eventoFin: enHN(7, 1) }));
  assert.equal(r2.status, 201, JSON.stringify(r2.json));
  assert.equal(BD.anuncios.get(r2.json.id).notificado, 0);
  assert.equal(correos.length, 0);
});

test('confirmar asistencia: solo "Si" o "No", cambiable, y solo si es evento publicado, que el usuario puede ver y que no ha terminado', async () => {
  const id = (await llamar('POST', '/', ADMIN, evento())).json.id;
  assert.equal((await llamar('POST', `/${id}/asistencia`, EMPLEADO, { respuesta: 'Tal vez' })).status, 400);
  assert.equal((await llamar('POST', `/${id}/asistencia`, EMPLEADO, {})).status, 400);
  const si = await llamar('POST', `/${id}/asistencia`, EMPLEADO, { respuesta: 'Si' });
  assert.equal(si.status, 200); assert.equal(si.json.mi_asistencia, 'Si');
  assert.equal((await llamar('GET', '/' + id, EMPLEADO)).json.mi_asistencia, 'Si');
  assert.equal((await llamar('POST', `/${id}/asistencia`, EMPLEADO, { respuesta: 'No' })).status, 200);   // se puede cambiar
  assert.equal((await llamar('GET', '/' + id, EMPLEADO)).json.mi_asistencia, 'No');
  assert.equal(BD.asistencias.length, 1);                                                                   // una sola respuesta por persona
  // en el listado también viene la respuesta
  assert.equal((await llamar('GET', '/', EMPLEADO)).json.find(a => a.id === id).mi_asistencia, 'No');
  // otra persona no ve la respuesta de la primera
  assert.equal((await llamar('GET', '/' + id, { id: 2, permisos: ['anuncios.ver'] })).json.mi_asistencia, null);
  // sin permiso para ver anuncios
  assert.equal((await llamar('POST', `/${id}/asistencia`, { id: 5, permisos: [] }, { respuesta: 'Si' })).status, 403);
});

test('no se confirma en un anuncio que no es evento, inexistente, no publicado o que ya terminó', async () => {
  const normal = (await llamar('POST', '/', ADMIN, { titulo: 'Aviso', contenido: 'x' })).json.id;
  assert.equal((await llamar('POST', `/${normal}/asistencia`, EMPLEADO, { respuesta: 'Si' })).status, 400);
  assert.equal((await llamar('POST', `/999/asistencia`, EMPLEADO, { respuesta: 'Si' })).status, 404);
  // programado (no publicado): un empleado no lo ve (403); quien ve toda la empresa sí lo ve pero aún no se confirma (409)
  const pub = new Date(Date.now() + 5 * 86400000).toISOString();
  const prog = (await llamar('POST', '/', ADMIN, evento({ fechaPublicacion: pub, eventoInicio: enHN(7), eventoFin: enHN(7, 1) }))).json.id;
  assert.equal((await llamar('POST', `/${prog}/asistencia`, ADMIN, { respuesta: 'Si' })).status, 409);
  // terminado
  const pasado = (await llamar('POST', '/', ADMIN, evento())).json.id;
  Object.assign(BD.anuncios.get(pasado), { evento_inicio: '2020-01-01 10:00:00', evento_fin: '2020-01-01 11:00:00' });
  const r = await llamar('POST', `/${pasado}/asistencia`, EMPLEADO, { respuesta: 'Si' });
  assert.equal(r.status, 409); assert.match(r.json.mensaje, /ya terminó/);
});

test('la lista de quién asistirá la ve solo el creador o quien administra anuncios', async () => {
  const id = (await llamar('POST', '/', JEFE, evento({ departamentoIds: [10] }))).json.id;   // lo crea el jefe (id 20)
  assert.equal((await llamar('GET', `/${id}/asistencias`, JEFE)).status, 200);                                  // el creador
  assert.equal((await llamar('GET', `/${id}/asistencias`, ADMIN)).status, 200);                                 // gestionar_todos
  assert.equal((await llamar('GET', `/${id}/asistencias`, EMPLEADO)).status, 403);                              // un empleado, no
  assert.equal((await llamar('GET', `/${id}/asistencias`, { id: 21, permisos: ['anuncios.ver', 'anuncios.editar'] })).status, 403);  // otro jefe/editor sin gestionar_todos
  const normal = (await llamar('POST', '/', ADMIN, { titulo: 'Aviso', contenido: 'x' })).json.id;
  assert.equal((await llamar('GET', `/${normal}/asistencias`, ADMIN)).status, 400);
});

test('editar un evento ya publicado: si cambia la hora → correo "cambió" a todos con el enlace nuevo y se reinician los recordatorios; las respuestas se mantienen', async () => {
  const id = (await llamar('POST', '/', ADMIN, evento())).json.id;
  await llamar('POST', `/${id}/asistencia`, EMPLEADO, { respuesta: 'Si' });
  correos.length = 0;
  const nuevo = evento({ eventoInicio: '2099-12-20T09:00', eventoFin: '2099-12-20T10:00' });
  const r = await llamar('PUT', '/' + id, ADMIN, nuevo);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(BD.asistencias.length, 1); assert.equal(BD.asistencias[0].respuesta, 'Si');   // confirmaciones intactas
  assert.deepEqual(BD.reinicios, [id]);
  assert.equal(correos.length, 1);
  assert.deepEqual(correos[0].para, USUARIOS.map(u => u.email));
  assert.match(correos[0].asunto, /Cambió el evento/);
  assert.match(correos[0].html, /20\/12\/2099, 9:00 AM a 10:00 AM/);
  assert.doesNotMatch(correos[0].html, /calendar\.google\.com|20991220T090000/);   // sin enlace de calendario en el correo
  assert.match(correos[0].html, /vuelve a agregarlo desde InforumGo/);
  assert.doesNotMatch(correos[0].html, /meet\.google\.com/);
});

test('editar solo el lugar o el enlace virtual: avisa del cambio pero NO reinicia recordatorios; sin cambios del evento no se envía nada', async () => {
  const id = (await llamar('POST', '/', ADMIN, evento())).json.id;
  correos.length = 0;
  const igual = BD.anuncios.get(id);
  const mismo = evento({ eventoInicio: igual.evento_inicio.slice(0, 16).replace(' ', 'T'), eventoFin: igual.evento_fin.slice(0, 16).replace(' ', 'T') });
  assert.equal((await llamar('PUT', '/' + id, ADMIN, { ...mismo, titulo: 'Capacitación (corregida)' })).status, 200);
  assert.equal(correos.length, 0);                                                                          // cambió solo el título: no hay aviso
  assert.equal((await llamar('PUT', '/' + id, ADMIN, { ...mismo, eventoLugar: 'Sala 5' })).status, 200);
  assert.equal(correos.length, 1); assert.match(correos[0].asunto, /Cambió el evento/); assert.match(correos[0].html, /Sala 5/);
  assert.deepEqual(BD.reinicios, []);
  correos.length = 0;
  assert.equal((await llamar('PUT', '/' + id, ADMIN, { ...mismo, eventoLugar: 'Sala 5', eventoEnlaceVirtual: 'https://zoom.us/j/1' })).status, 200);
  assert.equal(correos.length, 1);
});

test('un evento que ya terminó se puede seguir editando si no se toca el horario; pero un horario nuevo debe ser futuro', async () => {
  const id = (await llamar('POST', '/', ADMIN, evento())).json.id;
  Object.assign(BD.anuncios.get(id), { evento_inicio: '2020-01-01 10:00:00', evento_fin: '2020-01-01 11:00:00' });
  const mismo = evento({ eventoInicio: '2020-01-01T10:00', eventoFin: '2020-01-01T11:00', titulo: 'Corregido' });
  assert.equal((await llamar('PUT', '/' + id, ADMIN, mismo)).status, 200);
  const r = await llamar('PUT', '/' + id, ADMIN, evento({ eventoInicio: '2020-02-01T10:00', eventoFin: '2020-02-01T11:00' }));
  assert.equal(r.status, 400); assert.match(r.json.mensaje, /futura/);
});

test('convertir en evento un anuncio ya publicado envía la invitación; quitar "es evento" lo deja como anuncio normal sin correo', async () => {
  const id = (await llamar('POST', '/', ADMIN, { titulo: 'Aviso', contenido: 'x' })).json.id;
  correos.length = 0;
  assert.equal((await llamar('PUT', '/' + id, ADMIN, evento({ titulo: 'Aviso' }))).status, 200);
  assert.equal(correos.length, 1); assert.match(correos[0].asunto, /^📅/);
  correos.length = 0;
  assert.equal((await llamar('PUT', '/' + id, ADMIN, { titulo: 'Aviso', contenido: 'x' })).status, 200);
  assert.equal(BD.anuncios.get(id).es_evento, 0); assert.equal(BD.anuncios.get(id).evento_lugar, null);
  assert.equal(correos.length, 0);
});

test('un evento programado que se edita antes de publicarse no envía "cambió" (el aviso normal sale al publicarse)', async () => {
  const pub = new Date(Date.now() + 5 * 86400000).toISOString();
  const id = (await llamar('POST', '/', ADMIN, evento({ fechaPublicacion: pub, eventoInicio: enHN(7), eventoFin: enHN(7, 1) }))).json.id;
  const r = await llamar('PUT', '/' + id, ADMIN, evento({ fechaPublicacion: pub, eventoInicio: enHN(8), eventoFin: enHN(8, 1) }));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(correos.length, 0); assert.deepEqual(BD.reinicios, []);
});

test('un jefe solo envía eventos a sus departamentos (las reglas de anuncios siguen igual)', async () => {
  assert.equal((await llamar('POST', '/', JEFE, evento())).status, 403);                         // a "Todos": no
  assert.equal((await llamar('POST', '/', JEFE, evento({ departamentoIds: [10] }))).status, 201);
  assert.equal((await llamar('POST', '/', JEFE, evento({ departamentoIds: [11] }))).status, 403);
});

test('QUIEN CREA el evento también recibe su aviso para agregarlo a su calendario (si no estaba entre los invitados)', async () => {
  CORREO_CREADOR[9] = 'admin@prueba.test';                      // el administrador (id 9) no es destinatario del anuncio
  const r = await llamar('POST', '/', ADMIN, evento());
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(correos.length, 2);
  assert.deepEqual(correos[0].para, USUARIOS.map(u => u.email));                // los invitados: la invitación
  assert.match(correos[0].asunto, /^📅 Capacitación/);
  assert.deepEqual(correos[1].para, ['admin@prueba.test']);                     // el creador, solo él
  assert.match(correos[1].asunto, /^📅 Creaste el evento: Capacitación/);
  assert.match(correos[1].html, /Agrega también este evento a tu calendario/);
  assert.match(correos[1].html, /Abrir el evento en InforumGo/);
  for (const c of correos) { assert.doesNotMatch(c.html, /calendar\.google\.com/); assert.doesNotMatch(c.html, /meet\.google\.com/); }
});

test('si el creador ya está entre los invitados NO recibe un segundo correo; en un anuncio normal el creador no recibe nada extra', async () => {
  CORREO_CREADOR[1] = 'ANA@prueba.test';                        // mismo correo que Ana (sin importar mayúsculas)
  assert.equal((await llamar('POST', '/', EMPLEADO_CREA, evento())).status, 201);
  assert.equal(correos.length, 1);
  correos.length = 0;
  CORREO_CREADOR[9] = 'admin@prueba.test';
  assert.equal((await llamar('POST', '/', ADMIN, { titulo: 'Aviso', contenido: 'x' })).status, 201);
  assert.equal(correos.length, 1); assert.deepEqual(correos[0].para, USUARIOS.map(u => u.email));
});

test('el aviso de CAMBIO del evento también le llega al creador (en el mismo correo)', async () => {
  CORREO_CREADOR[9] = 'admin@prueba.test';
  const id = (await llamar('POST', '/', ADMIN, evento())).json.id;
  correos.length = 0;
  assert.equal((await llamar('PUT', '/' + id, ADMIN, evento({ eventoInicio: '2099-12-20T09:00', eventoFin: '2099-12-20T10:00' }))).status, 200);
  assert.equal(correos.length, 1);
  assert.deepEqual(correos[0].para, [...USUARIOS.map(u => u.email), 'admin@prueba.test']);
  assert.match(correos[0].asunto, /Cambió el evento/);
});

test('el creador SIEMPRE ve el enlace de Google Calendar dentro del anuncio (también si el evento está programado y el correo sale después)', async () => {
  const pub = new Date(Date.now() + 5 * 86400000).toISOString();
  const id = (await llamar('POST', '/', ADMIN, evento({ fechaPublicacion: pub, eventoInicio: enHN(7), eventoFin: enHN(7, 1) }))).json.id;
  assert.equal(correos.length, 0);
  const d = (await llamar('GET', '/' + id, ADMIN)).json;
  assert.match(d.enlace_google_calendar, /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
  assert.doesNotMatch(d.enlace_google_calendar, /meet\.google/);
  const invitado = (await llamar('GET', '/' + id, ADMIN)).json;                 // (mismo dato para cualquiera que pueda ver el anuncio)
  assert.equal(invitado.enlace_google_calendar, d.enlace_google_calendar);
});
