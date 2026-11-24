require('dotenv').config(); //Librería que lee .env, siempre debe ir de primera
const mysql = require('mysql2/promise'); //Librería para bases de datos MySQL
const fs = require('fs'); //Leer archivos del disco, como ser el ca.pem
const dns = require('dns'); //Node lee Sistema de nombres de dominio

//Configuración dns para preferir primero IPV4
dns.setDefaultResultOrder('ipv4first');

//función que decide cómo conectar de forma segura a la BD
function construirSSL() {
  if (process.env.DB_SSL !== 'true') return undefined; //si el DB_SSL no es igual a true en el .env no devuelve nada

  if (process.env.DB_SSL_CA_PATH) {
    return { 
      ca: fs.readFileSync(process.env.DB_SSL_CA_PATH) //Lee el archivo del certificado 
    };
  }
  return { 
    rejectUnauthorized: true 
  }; //Exige que la conexión sea segura, sin el certificado
}
//Conexión con la BD - Grupo de conexiones
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT || 3306, // 3306 es por sino hay puerto en el .env
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: construirSSL(), //Función para conexión segura
  decimalNumbers: true, //Las columnas DECIMAL (días de vacaciones con medio día, ej. 2.5) llegan como número y no como texto "2.5"
  waitForConnections: true, //Para que la petición espere una conexión disponible en lugar de fallar
  connectionLimit: 10, //Conexiones simultaneas disponibles
  queueLimit: 0 //La fila de espera no tiene limite
});

module.exports = pool;