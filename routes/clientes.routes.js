const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const clienteModel = require('../models/cliente.model');
const sectorModel = require('../models/sector.model');
const multer = require('multer');
const XLSX = require('xlsx');
const ExcelJS = require('exceljs');

const router = express.Router();

const CAMPOS_OBLIGATORIOS = ['nombreEmpresa', 'rubroId', 'nombreContacto', 'correo'];
const NOMBRES_CAMPOS = { nombreEmpresa: 'Nombre de la Empresa', rubroId: 'Rubro', nombreContacto: 'Nombre de Contacto', correo: 'Correo' };

function validarCamposObligatorios(body) {
  for (const campo of CAMPOS_OBLIGATORIOS) {
    if (!body[campo] || !String(body[campo]).trim()) return campo;
  }
  return null;
}

const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Formato estandarizado (igual que en empleados): +504 9999-8888   (opcional)
const REGEX_TELEFONO = /^\+504 \d{4}-\d{4}$/;
const MSG_TELEFONO = 'El teléfono debe tener el formato +504 9999-8888';

function esTelefonoValido(valor) {
  if (!valor) return true; // el teléfono es opcional
  return REGEX_TELEFONO.test(valor);
}

function esCorreoValido(valor) {
  if (!valor) return true; // el correo es opcional
  return REGEX_CORREO.test(valor);
}

// El archivo que se sube debe llamarse igual que la plantilla descargada
const NOMBRE_PLANTILLA = 'plantilla_clientes.xlsx';

const uploadExcel = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 } // 5 MB
});

// GET /api/clientes
router.get('/', verificarToken, requierePermiso('clientes.ver'), async (req, res) => {
  try {
    const clientes = await clienteModel.listarTodos();
    res.json(clientes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener clientes' });
  }
});

// GET /api/clientes/plantilla-importacion -> descarga la plantilla con estilo y desplegable
// IMPORTANTE: tiene que ir ANTES de GET /:id, o Express confunde
// "plantilla-importacion" con un ID de cliente.
router.get('/plantilla-importacion', verificarToken, requierePermiso('clientes.crear'), async (req, res) => {
  try {
    const sectores = await sectorModel.listarTodos();
    const nombresSectores = sectores.map(s => s.nombre).join(',');

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Clientes');

    ws.columns = [
      { header: 'Nombre de la Empresa', key: 'nombreEmpresa', width: 28 },
      { header: 'Rubro', key: 'rubro', width: 20 },
      { header: 'Dirección', key: 'direccion', width: 30 },
      { header: 'Nombre de Contacto', key: 'nombreContacto', width: 24 },
      { header: 'Cargo del Contacto', key: 'cargoContacto', width: 20 },
      { header: 'Teléfono', key: 'telefono', width: 14 },
      { header: 'Correo', key: 'correo', width: 26 },
      { header: 'Producto Ofrecido', key: 'productoOfrecido', width: 26 }
    ];

    const filaEncabezado = ws.getRow(1);
    filaEncabezado.eachCell(cell => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B4E85' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];

        const CARGOS = ['Gerente General', 'Jefe de Operaciones', 'Jefe de IT', 'Finanzas', 'Ventas', 'Otro'];
    const PRODUCTOS = ['SAP', 'Lynx', 'Mobily', 'Horas consultoría', 'Otro'];

    // Teléfono (columna F) como texto, para que Excel no convierta ni altere lo que se escribe
    ws.getColumn('telefono').numFmt = '@';
    ws.getCell('F1').note = 'Formato: +504 9999-8888\n(opcional; con +504, un espacio y un guion)';

    for (let fila = 2; fila <= 200; fila++) {
      ws.getCell(`B${fila}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: [`"${nombresSectores}"`]
      };
      // Cargo del Contacto (columna E) y Producto Ofrecido (columna H): se
      // permite escribir libremente además del desplegable (showErrorMessage
      // false), para que la opción "Otro" siga funcionando como texto libre,
      // igual que en el formulario web.
      ws.getCell(`E${fila}`).dataValidation = {
        type: 'list', allowBlank: true, showErrorMessage: false, formulae: [`"${CARGOS.join(',')}"`]
      };
      ws.getCell(`H${fila}`).dataValidation = {
        type: 'list', allowBlank: true, showErrorMessage: false, formulae: [`"${PRODUCTOS.join(',')}"`]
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

// GET /api/clientes/:id
router.get('/:id', verificarToken, requierePermiso('clientes.ver'), async (req, res) => {
  try {
    const cliente = await clienteModel.buscarPorId(req.params.id);
    if (!cliente) return res.status(404).json({ mensaje: 'Cliente no encontrado' });
    res.json(cliente);
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al obtener el cliente' });
  }
});

// POST /api/clientes
router.post('/', verificarToken, requierePermiso('clientes.crear'), async (req, res) => {
  try {
    const campoFaltante = validarCamposObligatorios(req.body);
    if (campoFaltante) {
      return res.status(400).json({ mensaje: `El campo "${NOMBRES_CAMPOS[campoFaltante] || campoFaltante}" es obligatorio` });
    }

    if (!esTelefonoValido(req.body.telefono)) {
      return res.status(400).json({ mensaje: MSG_TELEFONO });
    }
    if (!esCorreoValido(req.body.correo)) {
      return res.status(400).json({ mensaje: 'El correo electrónico no es válido' });
    }
    if (!(await sectorModel.buscarPorId(req.body.rubroId))) {
      return res.status(404).json({ mensaje: 'El rubro seleccionado no existe' });
    }

    const id = await clienteModel.crear(req.body);
    res.status(201).json({ id, mensaje: 'Cliente creado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al crear el cliente' });
  }
});

// POST /api/clientes/importar -> procesa el Excel subido, fila por fila
router.post('/importar', verificarToken, requierePermiso('clientes.crear'), (req, res) => {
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
          const nombreEmpresa = String(fila['Nombre de la Empresa'] || '').trim();
          const nombreContacto = String(fila['Nombre de Contacto'] || '').trim();
          const rubroNombre = String(fila['Rubro'] || '').trim();
          const correoFila = String(fila['Correo'] || '').trim();

          if (!nombreEmpresa || !rubroNombre || !nombreContacto || !correoFila) {
            errores.push({ fila: numeroFila, mensaje: 'Faltan campos obligatorios en esta fila (Nombre de la Empresa, Rubro, Nombre de Contacto y Correo)' });
            continue;
          }

          const telefonoFila = String(fila['Teléfono'] || '').trim();
          if (!esTelefonoValido(telefonoFila)) {
            errores.push({ fila: numeroFila, mensaje: MSG_TELEFONO });
            continue;
          }

          if (!esCorreoValido(correoFila)) {
            errores.push({ fila: numeroFila, mensaje: 'El correo electrónico no es válido' });
            continue;
          }

          const sector = await sectorModel.buscarPorNombre(rubroNombre);
          if (!sector) {
            errores.push({ fila: numeroFila, mensaje: `El sector "${rubroNombre}" no existe` });
            continue;
          }
          const rubroId = sector.id;

          await clienteModel.crear({
            nombreEmpresa,
            rubroId,
            direccion: String(fila['Dirección'] || '').trim() || undefined,
            nombreContacto,
            cargoContacto: String(fila['Cargo del Contacto'] || '').trim() || undefined,
            telefono: telefonoFila || undefined,
            correo: correoFila,
            productoOfrecido: String(fila['Producto Ofrecido'] || '').trim() || undefined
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

// PUT /api/clientes/:id
router.put('/:id', verificarToken, requierePermiso('clientes.editar'), async (req, res) => {
  try {
    const campoFaltante = validarCamposObligatorios(req.body);
    if (campoFaltante) {
      return res.status(400).json({ mensaje: `El campo "${NOMBRES_CAMPOS[campoFaltante] || campoFaltante}" es obligatorio` });
    }

    if (!esTelefonoValido(req.body.telefono)) {
      return res.status(400).json({ mensaje: MSG_TELEFONO });
    }
    if (!esCorreoValido(req.body.correo)) {
      return res.status(400).json({ mensaje: 'El correo electrónico no es válido' });
    }
    if (!(await sectorModel.buscarPorId(req.body.rubroId))) {
      return res.status(404).json({ mensaje: 'El rubro seleccionado no existe' });
    }

    if (!(await clienteModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Cliente no encontrado' });
    }

    await clienteModel.actualizar(req.params.id, req.body);
    res.json({ mensaje: 'Cliente actualizado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el cliente' });
  }
});

// PUT /api/clientes/:id/estado -> activar/inactivar
router.put('/:id/estado', verificarToken, requierePermiso(req => req.body.activo ? 'clientes.activar' : 'clientes.inactivar'), async (req, res) => {
  try {
    const { activo } = req.body;
    if (typeof activo !== 'boolean') {
      return res.status(400).json({ mensaje: 'El campo "activo" debe ser true o false' });
    }

    if (!(await clienteModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Cliente no encontrado' });
    }

    await clienteModel.actualizarEstado(req.params.id, activo ? 1 : 0);
    res.json({ mensaje: activo ? 'Cliente activado' : 'Cliente inactivado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el estado' });
  }
});

// Traduce el nombre de la tabla que MySQL menciona en el error a un texto
// claro para la persona — así el aviso dice exactamente cuál es la causa
// real, en vez de listar las 3 posibilidades juntas "por si acaso".
function motivoNoSePuedeEliminar(sqlMessage) {
  const coincidencia = /"[^"]+"\.\s*"([^"]+)"/.exec(sqlMessage || '');
  const tabla = coincidencia ? coincidencia[1] : '';

  switch (tabla) {
    case 'interacciones_cliente':
      return 'tiene interacciones registradas en su historial';
    case 'seguimientos':
      return 'tiene seguimientos programados o registrados';
    case 'envios_correo_destinatarios':
      return 'ya recibió correos de una campaña de Envíos';
    default:
      return 'tiene información asociada en otro módulo';
  }
}

// DELETE /api/clientes/:id
router.delete('/:id', verificarToken, requierePermiso('clientes.eliminar'), async (req, res) => {
  try {
    if (!(await clienteModel.buscarPorId(req.params.id))) {
      return res.status(404).json({ mensaje: 'Cliente no encontrado' });
    }
    await clienteModel.eliminar(req.params.id);
    res.json({ mensaje: 'Cliente eliminado correctamente' });
  } catch (err) {
    // ER_ROW_IS_REFERENCED_2 = MySQL bloqueó el borrado por el ON DELETE RESTRICT.
    if (err.code === 'ER_ROW_IS_REFERENCED_2') {
      const motivo = motivoNoSePuedeEliminar(err.sqlMessage);
      return res.status(409).json({
        mensaje: `No se puede eliminar: este cliente ${motivo}. Puedes inactivarlo en su lugar.`
      });
    }
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el cliente' });
  }
});

module.exports = router;