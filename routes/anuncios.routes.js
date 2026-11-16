const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const anuncioModel = require('../models/anuncio.model');
const departamentoModel = require('../models/departamento.model');
const { obtenerEmpleadoDeUsuario } = require('../models/usuario.model');
const { enviarCorreo } = require('../utils/mailer');
const { v2: cloudinary } = require('cloudinary');
const { uploadAnuncio, MAX_ARCHIVOS, tipoRecurso, mensajeErrorSubida } = require('../middleware/uploadAnuncio');

const router = express.Router();

function veTodaLaEmpresa(req) {
  return (req.usuario.permisos || []).includes('general.ver_toda_empresa');
}

// Solo esto permite editar/eliminar el anuncio de OTRA persona (equivalente
// a lo que antes solo podía hacer "Admin" por nombre de rol).
function puedeGestionarTodos(req) {
  return (req.usuario.permisos || []).includes('anuncios.gestionar_todos');
}

async function departamentosLideradosPor(usuarioId) {
  const departamentos = await departamentoModel.listarPorJefe(usuarioId);
  return departamentos.map(d => d.id);
}

// Departamentos destino que llegan del formulario (campo repetido "departamentoIds").
// Un solo valor llega como texto y varios como arreglo; sin ninguno = "Todos los departamentos".
function leerDepartamentoIds(body) {
  const ids = [].concat(body.departamentoIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0);
  return [...new Set(ids)];
}

// Valida los departamentos destino. Devuelve { status, mensaje } si hay un problema, o null si todo está bien.
// Un Jefe de área solo puede enviar a los departamentos que lidera (nunca a "Todos" ni a otros);
// quien ve toda la empresa (o gestiona todos los anuncios) puede elegir cualquier combinación.
async function validarDepartamentosDestino(req, departamentoIds, sinLimiteDeJefe = false) {
  for (const id of departamentoIds) {
    if (!(await departamentoModel.buscarPorId(id))) {
      return { status: 404, mensaje: 'Alguno de los departamentos seleccionados no existe' };
    }
  }

  if (!sinLimiteDeJefe && !veTodaLaEmpresa(req)) {
    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    if (idsLiderados.length === 0 || departamentoIds.length === 0 || !departamentoIds.every(id => idsLiderados.includes(id))) {
      return { status: 403, mensaje: 'Solo puedes enviar anuncios a los departamentos que lideras' };
    }
  }
  return null;
}

// Gestionar (editar/eliminar) un anuncio: permiso de gestionar todos, ser su creador, o liderar
// TODOS los departamentos a los que va dirigido (si va a "Todos" solo aplican los dos primeros).
async function puedeGestionarAnuncio(req, anuncio) {
  if (puedeGestionarTodos(req)) return true;
  if (anuncio.creado_por_usuario_id === req.usuario.id) return true;
  if (veTodaLaEmpresa(req) || anuncio.departamento_ids.length === 0) return false;

  const idsLiderados = await departamentosLideradosPor(req.usuario.id);
  return anuncio.departamento_ids.every(id => idsLiderados.includes(id));
}

// ---------- Archivos adjuntos ----------

// Borra un archivo de Cloudinary (ignora errores: no debe impedir la operación principal)
async function borrarDeCloudinary(ruta, mime) {
  if (!ruta) return;
  await cloudinary.uploader.destroy(ruta, { resource_type: tipoRecurso(mime), type: 'authenticated' }).catch(() => {});
}

async function borrarSubidos(archivos) {
  for (const f of archivos || []) await borrarDeCloudinary(f.filename, f.mimetype);
}

function urlFirmada(ruta, mime) {
  return cloudinary.url(ruta, {
    resource_type: tipoRecurso(mime),
    type: 'authenticated',
    sign_url: true,
    secure: true
  });
}

// Multer entrega los nombres en latin1; se restauran los acentos y la ñ.
function nombreOriginal(nombre) {
  const decodificado = Buffer.from(nombre, 'latin1').toString('utf8');
  return decodificado.includes('�') ? nombre : decodificado;
}

function aArchivosParaGuardar(files) {
  return (files || []).map(f => ({
    nombre: nombreOriginal(f.originalname).slice(0, 255),
    ruta: f.filename,
    mime: f.mimetype
  }));
}

// Sube los archivos (campo "archivos", máx. 5) antes de leer el resto del formulario.
function subirArchivos(req, res, siguiente) {
  uploadAnuncio.array('archivos', MAX_ARCHIVOS)(req, res, (err) => {
    if (err) return res.status(400).json({ mensaje: mensajeErrorSubida(err) });
    siguiente();
  });
}

// Mismas reglas que el listado: quien ve toda la empresa ve todo; el resto ve los
// generales ya publicados y los de sus departamentos (los programados solo si es jefe de ellos).
async function puedeVerAnuncio(req, anuncio) {
  if (veTodaLaEmpresa(req)) return true;

  const publicado = new Date(anuncio.fecha_publicacion) <= new Date();
  const destinos = anuncio.departamento_ids;
  if (destinos.length === 0) return publicado;

  const idsLiderados = await departamentosLideradosPor(req.usuario.id);
  if (destinos.some(id => idsLiderados.includes(id))) return true;

  const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
  return !!empleado && destinos.includes(empleado.departamento_id) && publicado;
}

// Empleados de los departamentos destino sin usuario. Es solo informativo: si falla, no debe impedir guardar el anuncio.
async function empleadosSinUsuarioSeguro(departamentoIds) {
  try {
    return await anuncioModel.empleadosSinUsuario(departamentoIds);
  } catch (err) {
    console.error(err);
    return [];
  }
}

async function notificarPublicacion(anuncio) {
  const correos = await anuncioModel.obtenerCorreosDestinatarios(anuncio.departamento_ids);
  if (correos.length === 0) return;

  await enviarCorreo(
    correos,
    `📢 ${anuncio.titulo}`,
    `<p><strong>${anuncio.titulo}</strong></p>
     <p>${anuncio.contenido.replace(/\n/g, '<br>')}</p>
     ${anuncio.total_archivos > 0 ? `<p>📎 Este anuncio incluye ${anuncio.total_archivos} archivo(s) adjunto(s). Ingresa a InforumGo para verlos.</p>` : ''}
     <p style="color:#888; font-size:12px;">Ingresa a InforumGo para ver el anuncio completo.</p>`
  );
}

// GET /api/anuncios
router.get('/', verificarToken, requierePermiso('anuncios.ver'), async (req, res) => {
  try {
    if (veTodaLaEmpresa(req)) {
      return res.json(await anuncioModel.listarTodos());
    }

    const idsLiderados = await departamentosLideradosPor(req.usuario.id);
    const empleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
    const misDeptos = new Set(idsLiderados);
    if (empleado) misDeptos.add(empleado.departamento_id);

    const anuncios = await anuncioModel.listarVisiblesPara([...misDeptos], idsLiderados.length > 0);
    res.json(anuncios);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener los anuncios' });
  }
});

// GET /api/anuncios/:id
router.get('/:id', verificarToken, requierePermiso('anuncios.ver'), async (req, res) => {
  try {
    const anuncio = await anuncioModel.buscarPorId(req.params.id);
    if (!anuncio) return res.status(404).json({ mensaje: 'Anuncio no encontrado' });

    const archivos = await anuncioModel.listarArchivos(anuncio.id);
    // La ruta interna en Cloudinary no se expone; se descarga por /:id/archivos/:archivoId
    res.json({
      ...anuncio,
      archivos: archivos.map(a => ({ id: a.id, nombre: a.archivo_nombre, mime: a.archivo_mime }))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el anuncio' });
  }
});

// GET /api/anuncios/:id/archivos/:archivoId -> redirige a una URL firmada del archivo
router.get('/:id/archivos/:archivoId', verificarToken, requierePermiso('anuncios.ver'), async (req, res) => {
  try {
    const anuncio = await anuncioModel.buscarPorId(req.params.id);
    if (!anuncio) return res.status(404).json({ mensaje: 'Anuncio no encontrado' });

    if (!(await puedeVerAnuncio(req, anuncio))) {
      return res.status(403).json({ mensaje: 'No tienes permiso para ver este archivo' });
    }

    const archivo = await anuncioModel.buscarArchivo(anuncio.id, req.params.archivoId);
    if (!archivo) return res.status(404).json({ mensaje: 'Archivo no encontrado' });

    res.redirect(urlFirmada(archivo.archivo_ruta, archivo.archivo_mime));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el archivo' });
  }
});

// POST /api/anuncios -> crear (y programar, si fechaPublicacion es futura). Recibe multipart con hasta 5 archivos en "archivos".
router.post('/', verificarToken, requierePermiso('anuncios.crear'), subirArchivos, async (req, res) => {
  const subidos = req.files || [];
  try {
    let { titulo, contenido, fechaPublicacion } = req.body;
    const departamentoIds = leerDepartamentoIds(req.body);

    if (!titulo || !titulo.trim() || !contenido || !contenido.trim()) {
      await borrarSubidos(subidos);
      return res.status(400).json({ mensaje: 'El título y el contenido son obligatorios' });
    }

    const problema = await validarDepartamentosDestino(req, departamentoIds);
    if (problema) {
      await borrarSubidos(subidos);
      return res.status(problema.status).json({ mensaje: problema.mensaje });
    }

    const fecha = fechaPublicacion ? new Date(fechaPublicacion) : new Date();
    const esInmediato = fecha <= new Date();

    const id = await anuncioModel.crear({
      titulo: titulo.trim(),
      contenido: contenido.trim(),
      departamentoIds,
      fechaPublicacion: fecha,
      notificado: esInmediato,
      creadoPorUsuarioId: req.usuario.id
    });

    try {
      await anuncioModel.agregarArchivos(id, aArchivosParaGuardar(subidos));
    } catch (errArchivos) {
      // Si no se pudieron registrar los archivos, se deshace todo para no dejar un anuncio incompleto.
      await anuncioModel.eliminar(id).catch(() => {});
      await borrarSubidos(subidos);
      throw errArchivos;
    }

    if (esInmediato) {
      const anuncio = await anuncioModel.buscarPorId(id);
      await notificarPublicacion(anuncio);
    }

    const sinUsuario = await empleadosSinUsuarioSeguro(departamentoIds);
    res.status(201).json({ id, sinUsuario, mensaje: esInmediato ? 'Anuncio publicado correctamente' : 'Anuncio programado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el anuncio' });
  }
});

// PUT /api/anuncios/:id -> editar. Multipart: "archivos" (nuevos) y "eliminarArchivos" (ids de adjuntos a quitar).
router.put('/:id', verificarToken, requierePermiso('anuncios.editar'), subirArchivos, async (req, res) => {
  const subidos = req.files || [];
  try {
    const { titulo, contenido, fechaPublicacion } = req.body;
    const departamentoIds = leerDepartamentoIds(req.body);

    if (!titulo || !titulo.trim() || !contenido || !contenido.trim()) {
      await borrarSubidos(subidos);
      return res.status(400).json({ mensaje: 'El título y el contenido son obligatorios' });
    }

    const anuncio = await anuncioModel.buscarPorId(req.params.id);
    if (!anuncio) {
      await borrarSubidos(subidos);
      return res.status(404).json({ mensaje: 'Anuncio no encontrado' });
    }

    // Sin el permiso de "gestionar todos", solo se puede editar lo que uno mismo creó, o lo que
    // va únicamente a departamentos que se lideran (ej. el jefe de área gestionando un anuncio
    // de su equipo que publicó otra persona).
    if (!(await puedeGestionarAnuncio(req, anuncio))) {
      await borrarSubidos(subidos);
      return res.status(403).json({ mensaje: 'Solo puedes editar anuncios que tú creaste o dirigidos únicamente a departamentos que lideras' });
    }

    // Y no se puede reasignar el anuncio a departamentos que no se lideran.
    const problema = await validarDepartamentosDestino(req, departamentoIds, puedeGestionarTodos(req));
    if (problema) {
      await borrarSubidos(subidos);
      return res.status(problema.status).json({ mensaje: problema.mensaje });
    }

    // Archivos que ya tiene y cuáles se quitan (un solo valor llega como texto, varios como arreglo)
    const actuales = await anuncioModel.listarArchivos(anuncio.id);
    const idsAQuitar = [].concat(req.body.eliminarArchivos || []).map(Number);
    const aEliminar = actuales.filter(a => idsAQuitar.includes(a.id));
    const quedan = actuales.length - aEliminar.length;

    if (quedan + subidos.length > MAX_ARCHIVOS) {
      await borrarSubidos(subidos);
      return res.status(400).json({ mensaje: `Un anuncio puede tener como máximo ${MAX_ARCHIVOS} archivos adjuntos` });
    }

    await anuncioModel.actualizar(req.params.id, {
      titulo: titulo.trim(),
      contenido: contenido.trim(),
      departamentoIds,
      fechaPublicacion: fechaPublicacion ? new Date(fechaPublicacion) : anuncio.fecha_publicacion
    });

    await anuncioModel.agregarArchivos(anuncio.id, aArchivosParaGuardar(subidos));

    for (const archivo of aEliminar) {
      await anuncioModel.eliminarArchivo(archivo.id);
      await borrarDeCloudinary(archivo.archivo_ruta, archivo.archivo_mime);
    }

    const sinUsuario = await empleadosSinUsuarioSeguro(departamentoIds);
    res.json({ sinUsuario, mensaje: 'Anuncio actualizado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el anuncio' });
  }
});

// DELETE /api/anuncios/:id
router.delete('/:id', verificarToken, requierePermiso('anuncios.eliminar'), async (req, res) => {
  try {
    const anuncio = await anuncioModel.buscarPorId(req.params.id);
    if (!anuncio) return res.status(404).json({ mensaje: 'Anuncio no encontrado' });

    // Sin el permiso de "gestionar todos", solo se puede eliminar lo que uno mismo creó,
    // o lo que va únicamente a departamentos que se lideran.
    if (!(await puedeGestionarAnuncio(req, anuncio))) {
      return res.status(403).json({ mensaje: 'Solo puedes eliminar anuncios que tú creaste o dirigidos únicamente a departamentos que lideras' });
    }

    const archivos = await anuncioModel.listarArchivos(anuncio.id);
    await anuncioModel.eliminar(req.params.id); // los registros de archivos se borran en cascada
    for (const archivo of archivos) await borrarDeCloudinary(archivo.archivo_ruta, archivo.archivo_mime);

    res.json({ mensaje: 'Anuncio eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el anuncio' });
  }
});

module.exports = router;