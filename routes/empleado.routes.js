const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const empleadoModel = require('../models/empleado.model');
const departamentoModel = require('../models/departamento.model');
const puestoModel = require('../models/puesto.model');
const multer = require('multer');
const XLSX = require('xlsx');
const ExcelJS = require('exceljs');
const { TIPOS_EMPLEADO } = require('../utils/vacaciones.util');
const { PAISES, PAIS_POR_DEFECTO, normalizarPais, regexTelefono, formatoTelefono } = require('../utils/paises.util');

const router = express.Router();

const CAMPOS_OBLIGATORIOS = [
  'nombreCompleto', 'identidad', 'genero', 'estadoCivil',
  'departamentoId', 'puestoId', 'tipoEmpleado', 'fechaIngreso'
];

function validarCamposObligatorios(body) {
  for (const campo of CAMPOS_OBLIGATORIOS) {
    if (!body[campo]) return campo;
  }
  return null;
}

const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Formatos estandarizados:
//   Teléfono:  +504 9999-8888 (Honduras) o +502 9999-8888 (Guatemala)   (opcional)
//   Identidad: 1111-2222-33333   (igual en ambos países)
const REGEX_IDENTIDAD = /^\d{4}-\d{4}-\d{5}$/;

const MSG_IDENTIDAD = 'La identidad debe tener el formato 1111-2222-33333';
const MSG_PAIS = `El país debe ser ${PAISES.map(p => `"${p}"`).join(' o ')}`;
const mensajeTelefono = (pais) => `El teléfono debe tener el formato ${formatoTelefono(pais)}`;

function esTelefonoValido(valor, pais) {
  if (!valor) return true; // el teléfono es opcional
  return regexTelefono(pais).test(valor);
}

function esIdentidadValida(valor) {
  return REGEX_IDENTIDAD.test(valor || '');
}

function esCorreoValido(valor) {
  if (!valor) return true; // el correo es opcional
  return REGEX_CORREO.test(valor);
}

// Traduce el error de MySQL ("Duplicate entry 'x' for key 'empleados.correo'")
// al campo real que chocó, en vez de asumir siempre que es código o identidad
// (empleados también tiene un UNIQUE en correo).
function mensajeDuplicado(sqlMessage) {
  const clave = /for key '(?:[^.']+\.)?([^']+)'/.exec(sqlMessage || '');
  switch (clave && clave[1]) {
    case 'correo':
      return 'Ese correo electrónico ya está en uso por otro empleado';
    case 'identidad':
      return 'Ya existe un empleado con esa identidad';
    case 'codigo':
      return 'Ese código ya está en uso por otro empleado';
    default:
      return 'El código, la identidad o el correo ya están en uso por otro empleado';
  }
}

// El archivo que se sube debe llamarse igual que la plantilla descargada
const NOMBRE_PLANTILLA = 'plantilla_empleados.xlsx';

const uploadExcel = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 } // 5 MB
});

const GENEROS_VALIDOS = ['Masculino', 'Femenino'];
const MSG_TIPO_EMPLEADO = 'El tipo de empleado debe ser "planilla" o "servicio"';

// Acepta "Planilla" / "Servicio" (como se escribe en el Excel) y lo devuelve en minúsculas; null si no es válido
function normalizarTipoEmpleado(valor) {
  const t = String(valor || '').trim().toLowerCase();
  return TIPOS_EMPLEADO.includes(t) ? t : null;
}

const ESTADOS_VALIDOS = ['Soltero', 'Casado', 'Divorciado', 'Viudo', 'Unión libre'];

function convertirFecha(valor) {
  if (!valor) return null;
  if (valor instanceof Date) return valor.toISOString().substring(0, 10);
  return String(valor).substring(0, 10);
}

// GET /api/empleados
router.get('/', verificarToken, requierePermiso('empleados.ver'), async (req, res) => {
  try {
    const empleados = await empleadoModel.listarTodos();
    res.json(empleados);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener empleados' });
  }
});

// GET /api/empleados/disponibles?usuarioId=5
router.get('/disponibles', verificarToken, async (req, res) => {
  try {
    const usuarioId = req.query.usuarioId ? Number(req.query.usuarioId) : null;
    const empleados = await empleadoModel.listarDisponibles(usuarioId);
    res.json(empleados);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener empleados disponibles' });
  }
});

// GET /api/empleados/plantilla-importacion -> descarga la plantilla con estilo y desplegables
// IMPORTANTE: tiene que ir ANTES de GET /:id, o Express confunde
// "plantilla-importacion" con un ID de empleado.
router.get('/plantilla-importacion', verificarToken, requierePermiso('empleados.crear'), async (req, res) => {
  try {
    const departamentos = await departamentoModel.listarTodos();
    const nombresDepartamentos = departamentos.map(d => d.nombre).join(',');

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Empleados');

    ws.columns = [
      { header: 'Nombre Completo', key: 'nombreCompleto', width: 28 },
      { header: 'Identidad', key: 'identidad', width: 18 },
      { header: 'Correo', key: 'correo', width: 26 },
      { header: 'Teléfono', key: 'telefono', width: 14 },
      { header: 'Fecha de Nacimiento', key: 'fechaNacimiento', width: 18 },
      { header: 'Género', key: 'genero', width: 12 },
      { header: 'Estado Civil', key: 'estadoCivil', width: 14 },
      { header: 'Departamento', key: 'departamento', width: 22 },
      { header: 'Puesto', key: 'puesto', width: 22 },
      { header: 'Fecha de Ingreso', key: 'fechaIngreso', width: 16 },
      { header: 'Dirección', key: 'direccion', width: 30 },
      { header: 'Tipo de Empleado', key: 'tipoEmpleado', width: 18 },
      { header: 'País', key: 'pais', width: 14 }
    ];

    const filaEncabezado = ws.getRow(1);
    filaEncabezado.eachCell(cell => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B4E85' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];

    // Identidad y Teléfono como texto, para que Excel no convierta ni altere lo que se escribe
    ws.getColumn('identidad').numFmt = '@';
    ws.getColumn('telefono').numFmt = '@';

    // Notas con el formato requerido (se ven al pasar el cursor sobre el encabezado)
    ws.getCell('B1').note = 'Formato: 1111-2222-33333\n(4, 4 y 5 dígitos separados por guiones)';
    ws.getCell('D1').note = 'Formato: +504 9999-8888 (Honduras) o +502 9999-8888 (Guatemala)\n(opcional; el código debe coincidir con el país, seguido de un espacio y un guion)';
    ws.getCell('L1').note = 'Planilla: vacaciones según el Código del Trabajo.\nServicio: 15 días de vacaciones.';
    ws.getCell('M1').note = 'Honduras o Guatemala.\nDefine el código del teléfono (+504 o +502).\nSi se deja vacío, se toma Honduras.';

    for (let fila = 2; fila <= 200; fila++) {
      ws.getCell(`F${fila}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: ['"Masculino,Femenino"']
      };
      ws.getCell(`G${fila}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: ['"Soltero,Casado,Divorciado,Viudo,Unión libre"']
      };
      ws.getCell(`H${fila}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: [`"${nombresDepartamentos}"`]
      };
      ws.getCell(`L${fila}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: ['"Planilla,Servicio"']
      };
      ws.getCell(`M${fila}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: [`"${PAISES.join(',')}"`]
      };
    }

    const buffer = await wb.xlsx.writeBuffer();

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${NOMBRE_PLANTILLA}"`);
    res.send(buffer);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al generar la plantilla' });
  }
});

// GET /api/empleados/:id
router.get('/:id', verificarToken, requierePermiso('empleados.ver'), async (req, res) => {
  try {
    const empleado = await empleadoModel.buscarPorId(req.params.id);
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado' });
    res.json(empleado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el empleado' });
  }
});

// POST /api/empleados
router.post('/', verificarToken, requierePermiso('empleados.crear'), async (req, res) => {
  try {
    const campoFaltante = validarCamposObligatorios(req.body);
    if (campoFaltante) {
      return res.status(400).json({ mensaje: `El campo "${campoFaltante}" es obligatorio` });
    }

    // País: si no se indica se toma Honduras (como se validaba hasta ahora)
    const paisIndicado = normalizarPais(req.body.pais);
    if (paisIndicado === null) {
      return res.status(400).json({ mensaje: MSG_PAIS });
    }
    const pais = paisIndicado || PAIS_POR_DEFECTO;

    if (!esIdentidadValida(req.body.identidad)) {
      return res.status(400).json({ mensaje: MSG_IDENTIDAD });
    }
    if (!esTelefonoValido(req.body.telefono, pais)) {
      return res.status(400).json({ mensaje: mensajeTelefono(pais) });
    }
    if (!esCorreoValido(req.body.correo)) {
      return res.status(400).json({ mensaje: 'El correo electrónico no es válido' });
    }

    const tipoEmpleado = normalizarTipoEmpleado(req.body.tipoEmpleado);
    if (!tipoEmpleado) {
      return res.status(400).json({ mensaje: MSG_TIPO_EMPLEADO });
    }

    const identidadExistente = await empleadoModel.buscarPorIdentidad(req.body.identidad);
    if (identidadExistente) {
      return res.status(409).json({ mensaje: 'Ya existe un empleado con esa identidad' });
    }

    const departamento = await departamentoModel.buscarPorId(req.body.departamentoId);
    if (!departamento) {
      return res.status(404).json({ mensaje: 'El departamento seleccionado no existe' });
    }

    const puesto = await puestoModel.buscarPorId(req.body.puestoId);
    if (!puesto) {
      return res.status(404).json({ mensaje: 'El puesto seleccionado no existe' });
    }
    if (puesto.departamento_id !== Number(req.body.departamentoId)) {
      return res.status(400).json({ mensaje: 'El puesto seleccionado no pertenece al departamento seleccionado' });
    }

    const codigo = await empleadoModel.siguienteCodigo();
    const id = await empleadoModel.crear({ ...req.body, tipoEmpleado, pais, codigo });

    res.status(201).json({ id, codigo, mensaje: 'Empleado creado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: mensajeDuplicado(err.sqlMessage) });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el empleado' });
  }
});

// POST /api/empleados/importar -> procesa el Excel subido, fila por fila
router.post('/importar', verificarToken, requierePermiso('empleados.crear'), (req, res) => {
  uploadExcel.single('archivo')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ mensaje: err.message || 'Error al subir el archivo' });
    }
    if (!req.file) {
      return res.status(400).json({ mensaje: 'Debes seleccionar un archivo Excel' });
    }
    if (String(req.file.originalname).toLowerCase() !== NOMBRE_PLANTILLA) {
      return res.status(400).json({
        mensaje: `El archivo debe llamarse "${NOMBRE_PLANTILLA}", igual que la plantilla descargada. Descarga la plantilla, llénala y súbela sin cambiarle el nombre.`
      });
    }

    try {
      const wb = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: true });
      const hoja = wb.Sheets[wb.SheetNames[0]];
      const filas = XLSX.utils.sheet_to_json(hoja, { defval: '' });

      let exitosos = 0;
      const errores = [];

      for (let i = 0; i < filas.length; i++) {
        const fila = filas[i];
        const numeroFila = i + 2;

        try {
          const nombreCompleto = String(fila['Nombre Completo'] || '').trim();
          const identidad = String(fila['Identidad'] || '').trim();
          const genero = String(fila['Género'] || '').trim();
          const estadoCivil = String(fila['Estado Civil'] || '').trim();
          const departamentoNombre = String(fila['Departamento'] || '').trim();
          const puestoNombre = String(fila['Puesto'] || '').trim();
          const fechaIngreso = convertirFecha(fila['Fecha de Ingreso']);
          const tipoEmpleado = normalizarTipoEmpleado(fila['Tipo de Empleado']);

          if (!nombreCompleto || !identidad || !genero || !estadoCivil || !departamentoNombre || !puestoNombre || !fechaIngreso) {
            errores.push({ fila: numeroFila, mensaje: 'Faltan campos obligatorios en esta fila' });
            continue;
          }

          if (!esIdentidadValida(identidad)) {
            errores.push({ fila: numeroFila, mensaje: MSG_IDENTIDAD });
            continue;
          }

          // País (opcional en el Excel): vacío = Honduras. Define el código del teléfono.
          const paisFila = normalizarPais(fila['País']);
          if (paisFila === null) {
            errores.push({ fila: numeroFila, mensaje: `El país "${String(fila['País']).trim()}" no es válido (debe ser Honduras o Guatemala)` });
            continue;
          }
          const pais = paisFila || PAIS_POR_DEFECTO;

          const telefonoFila = String(fila['Teléfono'] || '').trim();
          if (!esTelefonoValido(telefonoFila, pais)) {
            errores.push({ fila: numeroFila, mensaje: mensajeTelefono(pais) });
            continue;
          }

          const correoFila = String(fila['Correo'] || '').trim();
          if (!esCorreoValido(correoFila)) {
            errores.push({ fila: numeroFila, mensaje: 'El correo electrónico no es válido' });
            continue;
          }

          if (!GENEROS_VALIDOS.includes(genero)) {
            errores.push({ fila: numeroFila, mensaje: `El género "${genero}" no es válido (debe ser Masculino o Femenino)` });
            continue;
          }

          if (!ESTADOS_VALIDOS.includes(estadoCivil)) {
            errores.push({ fila: numeroFila, mensaje: `El estado civil "${estadoCivil}" no es válido` });
            continue;
          }

          if (!tipoEmpleado) {
            errores.push({ fila: numeroFila, mensaje: 'El tipo de empleado es obligatorio y debe ser "Planilla" o "Servicio"' });
            continue;
          }

          const departamento = await departamentoModel.buscarPorNombre(departamentoNombre);
          if (!departamento) {
            errores.push({ fila: numeroFila, mensaje: `El departamento "${departamentoNombre}" no existe` });
            continue;
          }

          const puesto = await puestoModel.buscarPorNombreYDepartamento(puestoNombre, departamento.id);
          if (!puesto) {
            errores.push({ fila: numeroFila, mensaje: `El puesto "${puestoNombre}" no existe en el departamento "${departamentoNombre}"` });
            continue;
          }

          const identidadExistente = await empleadoModel.buscarPorIdentidad(identidad);
          if (identidadExistente) {
            errores.push({ fila: numeroFila, mensaje: `Ya existe un empleado con la identidad "${identidad}"` });
            continue;
          }

          const codigo = await empleadoModel.siguienteCodigo();

          await empleadoModel.crear({
            codigo,
            nombreCompleto,
            identidad,
            pais,
            correo: String(fila['Correo'] || '').trim() || null,
            telefono: String(fila['Teléfono'] || '').trim() || null,
            fechaNacimiento: convertirFecha(fila['Fecha de Nacimiento']),
            genero,
            estadoCivil,
            departamentoId: departamento.id,
            puestoId: puesto.id,
            tipoEmpleado,
            fechaIngreso,
            direccion: String(fila['Dirección'] || '').trim() || null
          });

          exitosos++;
        } catch (errFila) {
          console.error(errFila);
          errores.push({ fila: numeroFila, mensaje: 'Error inesperado al procesar esta fila' });
        }
      }

      res.json({
        totalFilas: filas.length,
        exitosos,
        fallidos: errores.length,
        errores
      });
    } catch (err2) {
      console.error(err2);
      res.status(500).json({ mensaje: 'No se pudo leer el archivo. Confirma que sea un Excel (.xlsx) válido.' });
    }
  });
});

// PUT /api/empleados/:id
router.put('/:id', verificarToken, requierePermiso('empleados.editar'), async (req, res) => {
  try {
    const campoFaltante = validarCamposObligatorios(req.body);
    if (campoFaltante) {
      return res.status(400).json({ mensaje: `El campo "${campoFaltante}" es obligatorio` });
    }

    // País: si no se indica se conserva el que ya tiene el empleado
    const paisIndicado = normalizarPais(req.body.pais);
    if (paisIndicado === null) {
      return res.status(400).json({ mensaje: MSG_PAIS });
    }
    const empleadoActual = await empleadoModel.buscarPorId(req.params.id);
    if (!empleadoActual) {
      return res.status(404).json({ mensaje: 'Empleado no encontrado' });
    }
    const pais = paisIndicado || empleadoActual.pais || PAIS_POR_DEFECTO;

    if (!esIdentidadValida(req.body.identidad)) {
      return res.status(400).json({ mensaje: MSG_IDENTIDAD });
    }
    if (!esTelefonoValido(req.body.telefono, pais)) {
      return res.status(400).json({ mensaje: mensajeTelefono(pais) });
    }
    if (!esCorreoValido(req.body.correo)) {
      return res.status(400).json({ mensaje: 'El correo electrónico no es válido' });
    }

    const tipoEmpleado = normalizarTipoEmpleado(req.body.tipoEmpleado);
    if (!tipoEmpleado) {
      return res.status(400).json({ mensaje: MSG_TIPO_EMPLEADO });
    }

    const departamento = await departamentoModel.buscarPorId(req.body.departamentoId);
    if (!departamento) {
      return res.status(404).json({ mensaje: 'El departamento seleccionado no existe' });
    }

    const puesto = await puestoModel.buscarPorId(req.body.puestoId);
    if (!puesto) {
      return res.status(404).json({ mensaje: 'El puesto seleccionado no existe' });
    }
    if (puesto.departamento_id !== Number(req.body.departamentoId)) {
      return res.status(400).json({ mensaje: 'El puesto seleccionado no pertenece al departamento seleccionado' });
    }

    await empleadoModel.actualizar(req.params.id, { ...req.body, tipoEmpleado, pais });
    res.json({ mensaje: 'Empleado actualizado correctamente' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: mensajeDuplicado(err.sqlMessage) });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el empleado' });
  }
});

// PUT /api/empleados/:id/estado -> activar/inactivar
router.put('/:id/estado', verificarToken, requierePermiso(req => req.body.activo ? 'empleados.activar' : 'empleados.inactivar'), async (req, res) => {
  try {
    const { activo } = req.body;
    if (typeof activo !== 'boolean') {
      return res.status(400).json({ mensaje: 'El campo "activo" debe ser true o false' });
    }

    if (!(await empleadoModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Empleado no encontrado' });
    }

    await empleadoModel.actualizarEstado(req.params.id, activo ? 1 : 0);
    res.json({ mensaje: activo ? 'Empleado activado' : 'Empleado inactivado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el estado' });
  }
});

// DELETE /api/empleados/:id
router.delete('/:id', verificarToken, requierePermiso('empleados.eliminar'), async (req, res) => {
  try {
    if (!(await empleadoModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Empleado no encontrado' });
    }
    await empleadoModel.eliminar(req.params.id);
    res.json({ mensaje: 'Empleado eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el empleado' });
  }
});

module.exports = router;