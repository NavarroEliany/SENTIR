// =====================================================================
// SERVICIO CONSULTA (puerto 3004) - servicio compuesto de solo lectura
// No tiene base de datos: arma las vistas de la app consultando por API
// a Personas y Emergencias, con Timeout, Retry, Circuit Breaker y Fallback
// =====================================================================
const config = require('../../shared/config');
const { crearApp, manejarErrores, ah, AppError, ahoraBogota } = require('../../shared/http');
const { autenticar } = require('../../shared/auth');
const { CircuitBreaker, llamarServicio } = require('../../shared/resiliencia');

const app = crearApp('consulta');

const breakerPersonas = new CircuitBreaker('personas', { umbralFallos: 5, esperaMs: 30000 });
const breakerEmergencias = new CircuitBreaker('emergencias', { umbralFallos: 5, esperaMs: 30000 });

// Último resultado correcto de la pantalla de inicio (para el Fallback)
let cacheInicio = null;

// GET /consulta/personas?estado=&q=&page=&size= -> listado de personas con estado y ubicación
app.get('/consulta/personas', autenticar, ah(async (req, res) => {
  const qs = new URLSearchParams();
  for (const k of ['estado', 'q', 'page', 'size']) if (req.query[k]) qs.set(k, req.query[k]);
  // Si Personas falla se responde 503: una lista incompleta haría creer que no hay más personas
  const datos = await llamarServicio(breakerPersonas, `${config.urls.personas}/internal/publicados?${qs}`, req.correlationId);
  const { items, page, size, total } = datos;
  res.json({ items, page, size, total });
}));

// GET /consulta/emergencias -> emergencias vigentes (activas o controladas)
app.get('/consulta/emergencias', autenticar, ah(async (req, res) => {
  const datos = await llamarServicio(breakerEmergencias, `${config.urls.emergencias}/internal/vigentes`, req.correlationId);
  res.json(datos);
}));

// GET /consulta/inicio -> datos de la pantalla de inicio (combina los dos servicios)
app.get('/consulta/inicio', autenticar, ah(async (req, res) => {
  try {
    const [personas, emergencias] = await Promise.all([
      llamarServicio(breakerPersonas, `${config.urls.personas}/internal/publicados?size=5`, req.correlationId),
      llamarServicio(breakerEmergencias, `${config.urls.emergencias}/internal/vigentes`, req.correlationId)
    ]);
    const respuesta = {
      emergencia_activa: emergencias.some((e) => e.estado === 'activa'),
      emergencias_vigentes: emergencias.length,
      totales: personas.totales,
      reportes_recientes: personas.items,
      datos_en_cache: false,
      generado_en: ahoraBogota()
    };
    cacheInicio = respuesta;
    res.json(respuesta);
  } catch (e) {
    // Fallback: si un servicio no responde, se entrega el último inicio guardado con su hora de corte
    if (e instanceof AppError && e.status === 503 && cacheInicio) {
      return res.json({ ...cacheInicio, datos_en_cache: true, aviso: `Un servicio no responde. Datos guardados a las ${cacheInicio.generado_en.slice(11, 16)}` });
    }
    throw e;
  }
}));

// GET /consulta/estado-servicios -> estado de los circuit breakers (útil en la demostración)
app.get('/consulta/estado-servicios', (req, res) => {
  res.json([breakerPersonas.info(), breakerEmergencias.info()]);
});

manejarErrores(app);
app.listen(config.puertos.consulta, () => console.log(`Servicio Consulta en http://localhost:${config.puertos.consulta}`));
