require('dotenv').config();
const mysql = require('mysql2/promise');
const fs = require('fs');
const dns = require('dns');

// En algunas redes (sobre todo en Windows con IPv6 mal configurado por el
// proveedor de internet), Node intenta conectar primero por IPv6 y se queda
// esperando hasta que truena por tiempo, aunque el host sí responda bien por
// IPv4. Esto fuerza a que siempre se prefiera IPv4 al resolver el host.
dns.setDefaultResultOrder('ipv4first');

function construirSSL() {
  if (process.env.DB_SSL !== 'true') return undefined;

  // Si además diste la ruta al certificado CA que descargaste de Aiven,
  // se usa para verificar la conexión de forma más estricta y confiable.
  if (process.env.DB_SSL_CA_PATH) {
    return { ca: fs.readFileSync(process.env.DB_SSL_CA_PATH) };
  }
  return { rejectUnauthorized: true };
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: construirSSL(),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

module.exports = pool;