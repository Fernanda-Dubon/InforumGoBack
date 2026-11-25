// Envío de los correos de un anuncio: lo usan las rutas (publicación inmediata, cambio de un evento) y el proceso automático de
// anuncios programados, para que a todos les llegue lo mismo.
//  - A los destinatarios (departamentos del anuncio o todos): el aviso de siempre; si es un evento, la invitación a agregarlo al calendario.
//  - Si es un evento, la persona que lo creó también recibe su aviso (si no estaba ya entre los destinatarios), para que tenga
//    su propio enlace dentro de InforumGo para agregarlo a su calendario.
const anuncioModel = require('../models/anuncio.model');
const { enviarCorreo } = require('./mailer');
const { correoPublicacion, correoCambioEvento, correoCreadorEvento } = require('./anuncioCorreo');

const minusculas = (lista) => lista.map(c => String(c).toLowerCase());

// Envía el aviso de publicación del anuncio (y, si es evento, el aviso a quien lo creó).
async function enviarPublicacion(anuncio, plantillaDestinatarios = correoPublicacion) {
  const correos = await anuncioModel.obtenerCorreosDestinatarios(anuncio.departamento_ids);
  if (correos.length > 0) {
    const { asunto, html } = plantillaDestinatarios(anuncio);
    await enviarCorreo(correos, asunto, html);
  }
  await enviarAlCreador(anuncio, correos);
}

// Si es un evento y quien lo creó no estaba entre los destinatarios, también se le avisa (a él solo, con su propio texto).
async function enviarAlCreador(anuncio, correosDestinatarios) {
  if (!anuncio.es_evento) return;
  const correoCreador = await anuncioModel.correoDelCreador(anuncio.creado_por_usuario_id);
  if (!correoCreador || minusculas(correosDestinatarios).includes(correoCreador.toLowerCase())) return;
  const { asunto, html } = correoCreadorEvento(anuncio);
  await enviarCorreo([correoCreador], asunto, html);
}

// Aviso de que un evento ya publicado cambió: a todos los destinatarios y a quien lo creó.
async function enviarCambioEvento(anuncio) {
  const correos = await anuncioModel.obtenerCorreosDestinatarios(anuncio.departamento_ids);
  const creador = await anuncioModel.correoDelCreador(anuncio.creado_por_usuario_id);
  const todos = creador && !minusculas(correos).includes(creador.toLowerCase()) ? [...correos, creador] : correos;
  if (todos.length === 0) return;
  const { asunto, html } = correoCambioEvento(anuncio);
  await enviarCorreo(todos, asunto, html);
}

module.exports = { enviarPublicacion, enviarCambioEvento };
