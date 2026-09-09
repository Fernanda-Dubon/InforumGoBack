const express = require('express');
const verificarToken = require('../middleware/verificarToken');
const requierePermiso = require('../middleware/requierePermiso');
const clienteModel = require('../models/cliente.model');
const sectorModel = require('../models/sector.model');
const multer = require('multer');
const XLSX = require('xlsx');
const ExcelJS = require('exceljs');

const router = express.Router();

const CAMPOS_OBLIGATORIOS = ['nombreEmpresa', 'nombreContacto'];

function validarCamposObligatorios(body) {
  for (const campo of CAMPOS_OBLIGATORIOS) {
    if (!body[campo] || !String(body[campo]).trim()) return campo;
  }
  return null;
}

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

    for (let fila = 2; fila <= 200; fila++) {
      ws.getCell(`B${fila}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: [`"${nombresSectores}"`]
      };
    }

    const buffer = await wb.xlsx.writeBuffer();

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="plantilla_clientes.xlsx"');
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
      return res.status(400).json({ mensaje: `El campo "${campoFaltante}" es obligatorio` });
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

          if (!nombreEmpresa || !nombreContacto) {
            errores.push({ fila: numeroFila, mensaje: 'Faltan campos obligatorios en esta fila (Nombre de la Empresa y Nombre de Contacto)' });
            continue;
          }

          let rubroId = null;
          if (rubroNombre) {
            const sector = await sectorModel.buscarPorNombre(rubroNombre);
            if (!sector) {
              errores.push({ fila: numeroFila, mensaje: `El sector "${rubroNombre}" no existe` });
              continue;
            }
            rubroId = sector.id;
          }

          await clienteModel.crear({
            nombreEmpresa,
            rubroId: rubroId || undefined,
            direccion: String(fila['Dirección'] || '').trim() || undefined,
            nombreContacto,
            cargoContacto: String(fila['Cargo del Contacto'] || '').trim() || undefined,
            telefono: String(fila['Teléfono'] || '').trim() || undefined,
            correo: String(fila['Correo'] || '').trim() || undefined,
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
      return res.status(400).json({ mensaje: `El campo "${campoFaltante}" es obligatorio` });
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

    await clienteModel.actualizarEstado(req.params.id, activo ? 1 : 0);
    res.json({ mensaje: activo ? 'Cliente activado' : 'Cliente inactivado' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al actualizar el estado' });
  }
});

// DELETE /api/clientes/:id
router.delete('/:id', verificarToken, requierePermiso('clientes.eliminar'), async (req, res) => {
  try {
    await clienteModel.eliminar(req.params.id);
    res.json({ mensaje: 'Cliente eliminado correctamente' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ mensaje: 'Error al eliminar el cliente' });
  }
});

module.exports = router;