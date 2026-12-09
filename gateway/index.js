// =====================================================================
// API GATEWAY (puerto 3000) - único punto de entrada para la app móvil
// Prefijo /api/v1, Correlation ID, límite de peticiones, enrutamiento,
// documentación Swagger y catálogos
// =====================================================================
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const swaggerUi = require('swagger-ui-express');
const config = require('../shared/config');
const openapi = require('./openapi.json');
const { CATALOGOS } = require('../shared/validar');

const app = express();
app.use(cors({ exposedHeaders: ['X-Correlation-ID', 'Retry-After'] }));

// Correlation ID y log de cada petición
app.use((req, res, next) => {
  req.correlationId = req.get('x-correlation-id') || crypto.randomUUID();
  res.setHeader('X-Correlation-ID', req.correlationId);
  const inicio = Date.now();
  res.on('finish', () => console.log(JSON.stringify({
    fecha: new Date().toISOString(), servicio: 'gateway', metodo: req.method, ruta: req.originalUrl,
    estado: res.statusCode, ms: Date.now() - inicio, correlation_id: req.correlationId
  })));
  next();
});

// Límite: 60 peticiones por minuto por cliente (token o IP)
const contadores = new Map();
app.use((req, res, next) => {
  const cliente = req.get('authorization') || req.ip;
  const minuto = Math.floor(Date.now() / 60000);
  const clave = `${cliente}|${minuto}`;
  const n = (contadores.get(clave) || 0) + 1;
  contadores.set(clave, n);
  if (contadores.size > 10000) contadores.clear();
  if (n > 60) {
    res.setHeader('Retry-After', String(60 - Math.floor((Date.now() / 1000) % 60)));
    return res.status(429).json({ codigo: 'DEMASIADAS_PETICIONES', mensaje: 'Superó 60 peticiones por minuto', correlation_id: req.correlationId });
  }
  next();
});

// Documentación OpenAPI / Swagger
app.get('/api/v1/docs.json', (req, res) => res.json(openapi));
app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: 'SENTIR API' }));

// Catálogos (listas desplegables de la app)
app.get('/api/v1/catalogos', (req, res) => res.json(CATALOGOS));

// Estado del gateway y de los servicios
app.get('/api/v1/health', async (req, res) => {
  const estado = { gateway: 'ok' };
  await Promise.all(Object.entries(config.urls).map(async ([nombre, url]) => {
    try {
      const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) });
      estado[nombre] = r.ok ? 'ok' : `error ${r.status}`;
    } catch (e) { estado[nombre] = 'no responde'; }
  }));
  res.json(estado);
});

// Tabla de enrutamiento: primer segmento de la ruta -> servicio
const RUTAS = {
  auth: 'usuarios', usuarios: 'usuarios', organismos: 'usuarios',
  personas: 'personas',
  emergencias: 'emergencias',
  consulta: 'consulta'
};

// Reenvío de la petición al servicio correspondiente
app.use('/api/v1', express.raw({ type: '*/*', limit: '2mb' }), async (req, res) => {
  const segmento = req.path.split('/')[1];
  const servicio = RUTAS[segmento];
  if (!servicio) {
    return res.status(404).json({ codigo: 'NO_ENCONTRADO', mensaje: `La ruta ${req.originalUrl} no existe`, correlation_id: req.correlationId });
  }
  const headers = { 'x-correlation-id': req.correlationId };
  for (const h of ['authorization', 'content-type', 'idempotency-key']) if (req.get(h)) headers[h] = req.get(h);
  try {
    const r = await fetch(config.urls[servicio] + req.url, {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(req.method) || !Buffer.isBuffer(req.body) || !req.body.length ? undefined : req.body,
      signal: AbortSignal.timeout(Number(process.env.GATEWAY_TIMEOUT_MS || 20000)) // 20 s: en Render el primer pedido tras dormir tarda más
    });
    res.status(r.status);
    const tipo = r.headers.get('content-type');
    if (tipo) res.setHeader('Content-Type', tipo);
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    const timeout = e.name === 'TimeoutError';
    res.status(timeout ? 504 : 503).json({
      codigo: timeout ? 'TIEMPO_AGOTADO' : 'SERVICIO_NO_DISPONIBLE',
      mensaje: `El servicio ${servicio} ${timeout ? 'tardó demasiado en responder' : 'no está disponible'}`,
      correlation_id: req.correlationId
    });
  }
});

app.listen(config.puertos.gateway, () => {
  console.log(`API Gateway en http://localhost:${config.puertos.gateway}/api/v1`);
  console.log(`Swagger en     http://localhost:${config.puertos.gateway}/api/v1/docs`);
});
