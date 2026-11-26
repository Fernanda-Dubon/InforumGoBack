// Empleados a los que una persona puede ASIGNARLES permisos o incapacidades (igual que las vacaciones):
// quien lidera departamentos asigna a los empleados activos de esos departamentos; quien tiene "general.ver_toda_empresa"
// asigna a cualquier empleado activo. Nadie se asigna a sí mismo.
const departamentoModel = require('../models/departamento.model');
const empleadoModel = require('../models/empleado.model');
const { obtenerEmpleadoDeUsuario } = require('../models/usuario.model');

async function empleadosAsignables(req) {
  const miEmpleado = await obtenerEmpleadoDeUsuario(req.usuario.id);
  const veTodo = (req.usuario.permisos || []).includes('general.ver_toda_empresa');
  let lista;
  if (veTodo) {
    lista = await empleadoModel.listarActivosPorDepartamentos(null);
  } else {
    const departamentos = await departamentoModel.listarPorJefe(req.usuario.id);
    lista = await empleadoModel.listarActivosPorDepartamentos(departamentos.map(d => d.id));
  }
  return { miEmpleadoId: miEmpleado ? miEmpleado.id : null, lista: lista.filter(e => !miEmpleado || e.id !== miEmpleado.id) };
}

module.exports = { empleadosAsignables };
