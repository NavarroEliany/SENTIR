// Mecanismos de resiliencia para llamadas entre servicios:
// Timeout, Retry con backoff y Circuit Breaker (Closed -> Open -> Half-Open)
const { AppError } = require('./http');
const config = require('./config');

class CircuitBreaker {
  constructor(nombre, { umbralFallos = 5, esperaMs = 30000 } = {}) {
    this.nombre = nombre;
    this.umbralFallos = umbralFallos;
    this.esperaMs = esperaMs;
    this.estado = 'CLOSED';
    this.fallos = 0;
    this.abiertoDesde = 0;
  }
  puedePasar() {
    if (this.estado === 'OPEN' && Date.now() - this.abiertoDesde >= this.esperaMs) {
      this.estado = 'HALF_OPEN'; // se permite una solicitud de prueba
      console.log(JSON.stringify({ circuit_breaker: this.nombre, estado: this.estado }));
    }
    return this.estado !== 'OPEN';
  }
  exito() {
    if (this.estado !== 'CLOSED') console.log(JSON.stringify({ circuit_breaker: this.nombre, estado: 'CLOSED' }));
    this.estado = 'CLOSED';
    this.fallos = 0;
  }
  fallo() {
    this.fallos += 1;
    if (this.estado === 'HALF_OPEN' || this.fallos >= this.umbralFallos) {
      this.estado = 'OPEN';
      this.abiertoDesde = Date.now();
      console.log(JSON.stringify({ circuit_breaker: this.nombre, estado: this.estado, fallos: this.fallos }));
    }
  }
  info() { return { servicio: this.nombre, estado: this.estado, fallos: this.fallos }; }
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// GET a otro servicio con timeout de 2 s, hasta 2 reintentos (200 ms y 400 ms + jitter)
// y circuit breaker. Si no se logra, lanza un 503.
async function llamarServicio(breaker, url, correlationId, { timeoutMs = 2000, reintentos = 2 } = {}) {
  if (!breaker.puedePasar()) {
    throw new AppError(503, 'SERVICIO_NO_DISPONIBLE', `El servicio ${breaker.nombre} no está disponible (circuito abierto)`);
  }
  let ultimoError;
  for (let intento = 0; intento <= reintentos; intento++) {
    try {
      const r = await fetch(url, {
        headers: { 'x-internal-key': config.internalKey, 'x-correlation-id': correlationId },
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (r.status >= 500) throw new Error(`HTTP ${r.status}`); // error del servidor: se reintenta
      const cuerpo = await r.json();
      if (!r.ok) throw new AppError(r.status, cuerpo.codigo, cuerpo.mensaje, cuerpo.detalles); // 4xx: no se reintenta
      breaker.exito();
      return cuerpo;
    } catch (e) {
      if (e instanceof AppError) { breaker.exito(); throw e; }
      ultimoError = e;
      if (intento < reintentos) await esperar(200 * 2 ** intento + Math.floor(Math.random() * 100));
    }
  }
  breaker.fallo();
  console.log(JSON.stringify({ llamada_fallida: breaker.nombre, url, error: ultimoError.message, correlation_id: correlationId }));
  throw new AppError(503, 'SERVICIO_NO_DISPONIBLE', `El servicio ${breaker.nombre} no responde`);
}

module.exports = { CircuitBreaker, llamarServicio };
