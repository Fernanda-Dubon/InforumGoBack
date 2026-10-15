const pool = require('../db');

// Tarjetas resumen ----------------------------------------------------

async function totalEmpresasContactadas() {
  const [rows] = await pool.query(
    'SELECT COUNT(DISTINCT cliente_id) AS total FROM interacciones_cliente' //cuenta las filas distintas
  );
  return rows[0].total;
}

async function totalLlamadasRealizadas() {
  const [rows] = await pool.query(
    //cuenta todas las filas que cumplan el WHERE, sin quitar repetidos.
    "SELECT COUNT(*) AS total FROM interacciones_cliente WHERE tipo = 'Llamada'" 
  );
  return rows[0].total;
}

async function totalReunionesAgendadas() {
  const [rows] = await pool.query(
    "SELECT COUNT(*) AS total FROM seguimientos WHERE tipo = 'Reunión'"
  );
  return rows[0].total;
}

async function totalClientesInteresados() {
  const [rows] = await pool.query(
     //cuenta todas las filas que cumplan el WHERE, sin quitar repetidos, que esten activos e interesados.
    "SELECT COUNT(*) AS total FROM clientes WHERE activo = 1 AND estado = 'Interesado'"
  );
  return rows[0].total;
}

// Gráficos --------------------------------------------------------------

// Clientes distintos contactados por mes, últimos 6 meses.
async function clientesContactadosPorMes() {
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(fecha, '%Y-%m') AS mes, COUNT(DISTINCT cliente_id) AS total
     FROM interacciones_cliente
     WHERE fecha >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)
     GROUP BY mes
     ORDER BY mes ASC`
  );
  return rows;
}

//Clientes activos por estado
async function clientesPorEstado() {
  const [rows] = await pool.query(
    `SELECT estado, COUNT(*) AS total
     FROM clientes
     WHERE activo = 1
     GROUP BY estado`
  );
  return rows;
}

//Clientes activos por sector
async function clientesPorSector() {
  const [rows] = await pool.query(
    `SELECT COALESCE(s.nombre, 'Sin sector') AS sector, COUNT(c.id) AS total
     FROM clientes c
     LEFT JOIN sectores s ON s.id = c.rubro_id
     WHERE c.activo = 1
     GROUP BY sector`
  );
  return rows;
}

// Todo junto, en una sola llamada (más simple para el frontend).
async function obtenerResumenCompleto() {
  const [
    empresasContactadas,
    llamadasRealizadas,
    reunionesAgendadas,
    clientesInteresados,
    porMes,
    porEstado,
    porSector
  ] = await Promise.all([
    totalEmpresasContactadas(),
    totalLlamadasRealizadas(),
    totalReunionesAgendadas(),
    totalClientesInteresados(),
    clientesContactadosPorMes(),
    clientesPorEstado(),
    clientesPorSector()
  ]);

  return { //objeto organizado en dos grupos, para que el frontend lo reciba con una sola petición
    tarjetas: { empresasContactadas, llamadasRealizadas, reunionesAgendadas, clientesInteresados },
    graficos: { porMes, porEstado, porSector }
  };
}

module.exports = { obtenerResumenCompleto };