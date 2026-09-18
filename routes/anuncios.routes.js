const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const anuncioModel = require('../models/anuncio.model');
const departamentoModel = require('../models/departamento.model');
const { obtenerEmpleadoDeUsuario } = require('../models/usuario.model');
const { enviarCorreo } = require('../utils/mailer');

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

async function notificarPublicacion(anuncio) {
  const correos = await anuncioModel.obtenerCorreosDestinatarios(anuncio.departamento_id);
  if (correos.length === 0) return;

  await enviarCorreo(
    correos,
    `📢 ${anuncio.titulo}`,
    `<p><strong>${anuncio.titulo}</strong></p>
     <p>${anuncio.contenido.replace(/\n/g, '<br>')}</p>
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
    res.json(anuncio);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el anuncio' });
  }
});

// POST /api/anuncios -> crear (y programar, si fechaPublicacion es futura)
router.post('/', verificarToken, requierePermiso('anuncios.crear'), async (req, res) => {
  try {
    let { titulo, contenido, departamentoId, fechaPublicacion } = req.body;

    if (!titulo || !titulo.trim() || !contenido || !contenido.trim()) {
      return res.status(400).json({ mensaje: 'El título y el contenido son obligatorios' });
    }

    if (departamentoId && !(await departamentoModel.buscarPorId(departamentoId))) {
      return res.status(404).json({ mensaje: 'El departamento seleccionado no existe' });
    }

    // Un Jefe de área solo puede enviar a su propio departamento (nunca a "Todos" ni a otro).
    if (!veTodaLaEmpresa(req)) {
      const idsLiderados = await departamentosLideradosPor(req.usuario.id);
      if (idsLiderados.length === 0 || !departamentoId || !idsLiderados.includes(Number(departamentoId))) {
        return res.status(403).json({ mensaje: 'Solo puedes enviar anuncios a tu propio departamento' });
      }
    }

    const fecha = fechaPublicacion ? new Date(fechaPublicacion) : new Date();
    const esInmediato = fecha <= new Date();

    const id = await anuncioModel.crear({
      titulo: titulo.trim(),
      contenido: contenido.trim(),
      departamentoId: departamentoId || null,
      fechaPublicacion: fecha,
      notificado: esInmediato,
      creadoPorUsuarioId: req.usuario.id
    });

    if (esInmediato) {
      const anuncio = await anuncioModel.buscarPorId(id);
      await notificarPublicacion(anuncio);
    }

    res.status(201).json({ id, mensaje: esInmediato ? 'Anuncio publicado correctamente' : 'Anuncio programado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el anuncio' });
  }
});

// PUT /api/anuncios/:id -> editar
router.put('/:id', verificarToken, requierePermiso('anuncios.editar'), async (req, res) => {
  try {
    const { titulo, contenido, departamentoId, fechaPublicacion } = req.body;

    if (!titulo || !titulo.trim() || !contenido || !contenido.trim()) {
      return res.status(400).json({ mensaje: 'El título y el contenido son obligatorios' });
    }

    const anuncio = await anuncioModel.buscarPorId(req.params.id);
    if (!anuncio) return res.status(404).json({ mensaje: 'Anuncio no encontrado' });

    if (departamentoId && !(await departamentoModel.buscarPorId(departamentoId))) {
      return res.status(404).json({ mensaje: 'El departamento seleccionado no existe' });
    }

    if (!puedeGestionarTodos(req)) {
      const idsLiderados = veTodaLaEmpresa(req) ? [] : await departamentosLideradosPor(req.usuario.id);
      const esCreador = anuncio.creado_por_usuario_id === req.usuario.id;
      const lideraDepartamentoDelAnuncio = !!anuncio.departamento_id && idsLiderados.includes(anuncio.departamento_id);

      // Sin el permiso de "gestionar todos", solo se puede editar lo que uno
      // mismo creó, o lo de un departamento que se lidera (ej. el jefe de
      // área gestionando un anuncio de su equipo que publicó otra persona).
      if (!esCreador && !lideraDepartamentoDelAnuncio) {
        return res.status(403).json({ mensaje: 'Solo puedes editar anuncios que tú creaste o de un departamento que lideras' });
      }

      // Y no se puede reasignar el anuncio a un departamento que no se lidera.
      if (!veTodaLaEmpresa(req) && departamentoId && !idsLiderados.includes(Number(departamentoId))) {
        return res.status(403).json({ mensaje: 'Solo puedes enviar anuncios a tu propio departamento' });
      }
    }

    await anuncioModel.actualizar(req.params.id, {
      titulo: titulo.trim(),
      contenido: contenido.trim(),
      departamentoId: departamentoId || null,
      fechaPublicacion: fechaPublicacion ? new Date(fechaPublicacion) : anuncio.fecha_publicacion
    });

    res.json({ mensaje: 'Anuncio actualizado correctamente' });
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

    if (!puedeGestionarTodos(req)) {
      const idsLiderados = veTodaLaEmpresa(req) ? [] : await departamentosLideradosPor(req.usuario.id);
      const esCreador = anuncio.creado_por_usuario_id === req.usuario.id;
      const lideraDepartamentoDelAnuncio = !!anuncio.departamento_id && idsLiderados.includes(anuncio.departamento_id);

      // Sin el permiso de "gestionar todos", solo se puede eliminar lo que
      // uno mismo creó, o lo de un departamento que se lidera.
      if (!esCreador && !lideraDepartamentoDelAnuncio) {
        return res.status(403).json({ mensaje: 'Solo puedes eliminar anuncios que tú creaste o de un departamento que lideras' });
      }
    }

    await anuncioModel.eliminar(req.params.id);
    res.json({ mensaje: 'Anuncio eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el anuncio' });
  }
});

module.exports = router;