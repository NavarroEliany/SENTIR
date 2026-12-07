// Utilidades HTTP comunes a todos los servicios:
// creación de la app Express, Correlation ID, logs en JSON, manejo de errores
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');

// Error con código HTTP y código de negocio
class AppError extends Error {
  constructor(status, codigo, mensaje, detalles) {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

// Envuelve funciones async para que sus errores lleguen al manejador
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function crearApp(nombreServicio) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Correlation ID: se toma de la petición o se genera, y se devuelve en la respuesta
  app.use((req, res, next) => {
    req.correlationId = req.get('x-correlation-id') || crypto.randomUUID();
    res.setHeader('X-Correlation-ID', req.correlationId);
    const inicio = Date.now();
    res.on('finish', () => {
      console.log(JSON.stringify({
        fecha: new Date().toISOString(), servicio: nombreServicio, metodo: req.method,
        ruta: req.originalUrl, estado: res.statusCode, ms: Date.now() - inicio,
        correlation_id: req.correlationId, usuario: req.usuario ? req.usuario.id : null
      }));
    });
    next();
  });

  // Estado del servicio (para monitoreo)
  app.get('/health', (req, res) => res.json({ servicio: nombreServicio, estado: 'ok', fecha: new Date().toISOString() }));
  return app;
}

// Se agrega al final de cada servicio
function manejarErrores(app) {
  app.use((req, res) => {
    res.status(404).json({ codigo: 'NO_ENCONTRADO', mensaje: `La ruta ${req.method} ${req.originalUrl} no existe`, correlation_id: req.correlationId });
  });
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      err = new AppError(400, 'JSON_INVALIDO', 'El cuerpo de la petición no es un JSON válido');
    }
    if (err.code === '23505') err = new AppError(409, 'DUPLICADO', 'El registro ya existe');
    const status = err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({
      codigo: err.codigo || 'ERROR_INTERNO',
      mensaje: status === 500 ? 'Ocurrió un error interno' : err.message,
      detalles: err.detalles,
      // En desarrollo se muestra la causa técnica de los errores 500 para poder depurarlos
      detalle_tecnico: status === 500 && process.env.NODE_ENV !== 'production' ? err.message : undefined,
      correlation_id: req.correlationId
    });
  });
}

// Paginación: page desde 1, size por defecto 10 y máximo 50
function paginacion(q) {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const size = Math.min(50, Math.max(1, parseInt(q.size, 10) || 10));
  return { page, size, offset: (page - 1) * size };
}

// Fecha y hora actual en Colombia (ISO 8601 con -05:00)
const ahoraBogota = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().replace('Z', '-05:00');

module.exports = { crearApp, manejarErrores, AppError, ah, paginacion, ahoraBogota };
