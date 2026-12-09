// Configuración común: lee las variables del archivo .env
require('dotenv').config();

const config = {
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET || 'cambiar-esta-clave',
  jwtExpira: process.env.JWT_EXPIRA || '8h',
  internalKey: process.env.INTERNAL_KEY || 'clave-interna-sentir',
  puertos: {
    gateway: Number(process.env.PORT || process.env.PORT_GATEWAY || 3000),
    usuarios: Number(process.env.PORT_USUARIOS || 3001),
    personas: Number(process.env.PORT_PERSONAS || 3002),
    emergencias: Number(process.env.PORT_EMERGENCIAS || 3003),
    consulta: Number(process.env.PORT_CONSULTA || 3004)
  }
};

// URL de cada servicio. En local todos corren en la misma máquina;
// al desplegar se cambian por las URL reales en el .env
config.urls = {
  usuarios: process.env.URL_USUARIOS || `http://localhost:${config.puertos.usuarios}`,
  personas: process.env.URL_PERSONAS || `http://localhost:${config.puertos.personas}`,
  emergencias: process.env.URL_EMERGENCIAS || `http://localhost:${config.puertos.emergencias}`,
  consulta: process.env.URL_CONSULTA || `http://localhost:${config.puertos.consulta}`
};

module.exports = config;
