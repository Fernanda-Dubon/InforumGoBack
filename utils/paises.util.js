// País del empleado: define el código del teléfono (+504 Honduras, +502 Guatemala).
// La identidad se maneja igual en ambos países (1111-2222-33333).
const PAISES = ['Honduras', 'Guatemala'];
const PAIS_POR_DEFECTO = 'Honduras';

const CODIGO_TELEFONO = {
  Honduras: '+504',
  Guatemala: '+502'
};

const sinTildes = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '');

// Acepta "Honduras", "guatemala", " GUATEMALA "... y devuelve el nombre oficial; null si no es válido.
// Un valor vacío o ausente se considera "no indicado" (undefined), para que quien llama decida qué hacer.
function normalizarPais(valor) {
  if (valor === undefined || valor === null || String(valor).trim() === '') return undefined;
  const buscado = sinTildes(valor).trim().toLowerCase();
  return PAISES.find(p => sinTildes(p).toLowerCase() === buscado) || null;
}

function regexTelefono(pais) {
  const codigo = (CODIGO_TELEFONO[pais] || CODIGO_TELEFONO[PAIS_POR_DEFECTO]).replace('+', '\\+');
  return new RegExp(`^${codigo} \\d{4}-\\d{4}$`);
}

function formatoTelefono(pais) {
  return `${CODIGO_TELEFONO[pais] || CODIGO_TELEFONO[PAIS_POR_DEFECTO]} 9999-8888`;
}

module.exports = { PAISES, PAIS_POR_DEFECTO, CODIGO_TELEFONO, normalizarPais, regexTelefono, formatoTelefono };
