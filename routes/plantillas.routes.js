const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const plantillaModel = require('../models/plantillaCorreo.model');
const { uploadPlantilla, MAX_ARCHIVOS, mensajeErrorSubida } = require('../middleware/uploadAnuncio');
const { borrarDeCloudinary, borrarSubidos, urlFirmada, aArchivosParaGuardar } = require('../utils/archivosCloudinary');

const router = express.Router();

// Sube los archivos (campo "archivos", máx. 5) antes de leer el resto del formulario.
function subirArchivos(req, res, siguiente) {
  uploadPlantilla.array('archivos', MAX_ARCHIVOS)(req, res, (err) => {
    if (err) return res.status(400).json({ mensaje: mensajeErrorSubida(err) });
    siguiente();
  });
}

router.get('/', verificarToken, requierePermiso('plantillas.ver'), async (req, res) => {
  try {
    res.json(await plantillaModel.listarTodas());
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener las plantillas' });
  }
});

router.get('/:id', verificarToken, requierePermiso('plantillas.ver'), async (req, res) => {
  try {
    const plantilla = await plantillaModel.buscarPorId(req.params.id);
    if (!plantilla) return res.status(404).json({ mensaje: 'Plantilla no encontrada' });

    const archivos = await plantillaModel.listarArchivos(plantilla.id);
    // La ruta interna en Cloudinary no se expone; se descarga por /:id/archivos/:archivoId
    res.json({
      ...plantilla,
      archivos: archivos.map(a => ({ id: a.id, nombre: a.archivo_nombre, mime: a.archivo_mime }))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener la plantilla' });
  }
});

// GET /api/plantillas/:id/archivos/:archivoId -> redirige a una URL firmada del archivo
router.get('/:id/archivos/:archivoId', verificarToken, requierePermiso('plantillas.ver'), async (req, res) => {
  try {
    const archivo = await plantillaModel.buscarArchivo(req.params.id, req.params.archivoId);
    if (!archivo) return res.status(404).json({ mensaje: 'Archivo no encontrado' });

    res.redirect(urlFirmada(archivo.archivo_ruta, archivo.archivo_mime));
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el archivo' });
  }
});

// POST /api/plantillas -> multipart: nombre, asunto, cuerpo y hasta 5 "archivos"
router.post('/', verificarToken, requierePermiso('plantillas.crear'), subirArchivos, async (req, res) => {
  const subidos = req.files || [];
  try {
    const { nombre, asunto, cuerpo } = req.body;
    if (!nombre || !asunto || !cuerpo) {
      await borrarSubidos(subidos);
      return res.status(400).json({ mensaje: 'Nombre, asunto y cuerpo son obligatorios' });
    }

    const existente = await plantillaModel.buscarPorNombre(nombre);
    if (existente) {
      await borrarSubidos(subidos);
      return res.status(409).json({ mensaje: 'Ya existe una plantilla con ese nombre' });
    }

    const id = await plantillaModel.crear({ nombre, asunto, cuerpo, creadoPorUsuarioId: req.usuario.id });

    try {
      await plantillaModel.agregarArchivos(id, aArchivosParaGuardar(subidos));
    } catch (errArchivos) {
      // Si no se pudieron registrar los archivos, se deshace todo para no dejar una plantilla incompleta.
      await plantillaModel.eliminar(id).catch(() => {});
      await borrarSubidos(subidos);
      throw errArchivos;
    }

    res.status(201).json({ id, mensaje: 'Plantilla creada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear la plantilla' });
  }
});

// PUT /api/plantillas/:id -> multipart: campos de texto, "archivos" (nuevos) y "eliminarArchivos" (ids a quitar)
router.put('/:id', verificarToken, requierePermiso('plantillas.editar'), subirArchivos, async (req, res) => {
  const subidos = req.files || [];
  try {
    const { nombre, asunto, cuerpo } = req.body;
    if (!nombre || !asunto || !cuerpo) {
      await borrarSubidos(subidos);
      return res.status(400).json({ mensaje: 'Nombre, asunto y cuerpo son obligatorios' });
    }

    const existente = await plantillaModel.buscarPorNombre(nombre, req.params.id);
    if (existente) {
      await borrarSubidos(subidos);
      return res.status(409).json({ mensaje: 'Ya existe una plantilla con ese nombre' });
    }

    if (!(await plantillaModel.buscarPorId(req.params.id))) {
      await borrarSubidos(subidos);
      return res.status(404).json({ mensaje: 'Plantilla no encontrada' });
    }

    // Archivos que ya tiene y cuáles se quitan (un solo valor llega como texto, varios como arreglo)
    const actuales = await plantillaModel.listarArchivos(req.params.id);
    const idsAQuitar = [].concat(req.body.eliminarArchivos || []).map(Number);
    const aEliminar = actuales.filter(a => idsAQuitar.includes(a.id));
    const quedan = actuales.length - aEliminar.length;

    if (quedan + subidos.length > MAX_ARCHIVOS) {
      await borrarSubidos(subidos);
      return res.status(400).json({ mensaje: `Una plantilla puede tener como máximo ${MAX_ARCHIVOS} archivos adjuntos` });
    }

    await plantillaModel.actualizar(req.params.id, { nombre, asunto, cuerpo });
    await plantillaModel.agregarArchivos(req.params.id, aArchivosParaGuardar(subidos));

    for (const archivo of aEliminar) {
      await plantillaModel.eliminarArchivo(archivo.id);
      await borrarDeCloudinary(archivo.archivo_ruta, archivo.archivo_mime);
    }

    res.json({ mensaje: 'Plantilla actualizada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar la plantilla' });
  }
});

router.put('/:id/estado', verificarToken, requierePermiso('plantillas.cambiar_estado'), async (req, res) => {
  try {
    const { activa } = req.body;
    if (typeof activa !== 'boolean') {
      return res.status(400).json({ mensaje: 'El campo "activa" debe ser true o false' });
    }

    if (!(await plantillaModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Plantilla no encontrada' });
    }

    await plantillaModel.actualizarEstado(req.params.id, activa ? 1 : 0);
    res.json({ mensaje: activa ? 'Plantilla activada' : 'Plantilla desactivada' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el estado' });
  }
});

router.delete('/:id', verificarToken, requierePermiso('plantillas.eliminar'), async (req, res) => {
  try {
    if (!(await plantillaModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Plantilla no encontrada' });
    }

    const archivos = await plantillaModel.listarArchivos(req.params.id);
    await plantillaModel.eliminar(req.params.id); // los registros de archivos se borran en cascada
    for (const archivo of archivos) await borrarDeCloudinary(archivo.archivo_ruta, archivo.archivo_mime);

    res.json({ mensaje: 'Plantilla eliminada correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar la plantilla' });
  }
});

module.exports = router;
