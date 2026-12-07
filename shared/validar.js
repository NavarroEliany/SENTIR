// Validaciones sencillas. Acumulan los errores y lanzan un 400 con el detalle.
const { AppError } = require('./http');

const CATALOGOS = {
  tipo_emergencia: ['deslizamiento', 'inundacion', 'avenida_torrencial', 'incendio_forestal', 'incendio_estructural',
    'sismo', 'vendaval', 'colapso_estructural', 'accidente_transito', 'otro'],
  riesgo: ['riesgo_derrumbe', 'restriccion_via', 'creciente_quebrada', 'corte_energia', 'fuga_gas', 'contaminacion_agua', 'otro'],
  estado_victima: ['ilesas', 'heridas', 'atrapadas', 'desaparecidas', 'fallecidas'],
  estado_emergencia: ['reportada', 'activa', 'controlada', 'cerrada', 'descartada'],
  estado_busqueda: ['en_busqueda', 'localizada'],
  estado_publicacion: ['pendiente_validacion', 'publicado', 'rechazado'],
  rol: ['ciudadano', 'organismo', 'administrador']
};

class Validador {
  constructor(body) { this.b = body || {}; this.errores = []; }
  error(campo, error) { this.errores.push({ campo, error }); }
  texto(campo, { requerido = true, max = 200, min = 1 } = {}) {
    const v = this.b[campo];
    if (v === undefined || v === null || v === '') { if (requerido) this.error(campo, 'Es obligatorio'); return; }
    if (typeof v !== 'string') return this.error(campo, 'Debe ser texto');
    if (v.trim().length < min) return this.error(campo, `Debe tener al menos ${min} caracteres`);
    if (v.length > max) this.error(campo, `Máximo ${max} caracteres`);
  }
  entero(campo, { requerido = true, min, max } = {}) {
    const v = this.b[campo];
    if (v === undefined || v === null || v === '') { if (requerido) this.error(campo, 'Es obligatorio'); return; }
    if (!Number.isInteger(v)) return this.error(campo, 'Debe ser un número entero');
    if (min !== undefined && v < min) this.error(campo, `Debe ser mayor o igual a ${min}`);
    if (max !== undefined && v > max) this.error(campo, `Debe ser menor o igual a ${max}`);
  }
  correo(campo) {
    this.texto(campo, { max: 120 });
    const v = this.b[campo];
    if (typeof v === 'string' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) this.error(campo, 'No es un correo válido');
  }
  telefono(campo, { requerido = true } = {}) {
    const v = this.b[campo];
    if (v === undefined || v === null || v === '') { if (requerido) this.error(campo, 'Es obligatorio'); return; }
    if (typeof v !== 'string' || !/^\d{7,15}$/.test(v)) this.error(campo, 'Debe tener entre 7 y 15 dígitos');
  }
  fecha(campo, { noFutura = true } = {}) {
    const v = this.b[campo];
    if (!v) return this.error(campo, 'Es obligatorio');
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v))) return this.error(campo, 'Formato YYYY-MM-DD');
    const hoy = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10); // hoy en Colombia
    if (noFutura && v > hoy) this.error(campo, 'No puede ser una fecha futura');
  }
  hora(campo) {
    const v = this.b[campo];
    if (!v) return this.error(campo, 'Es obligatorio');
    if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v)) this.error(campo, 'Formato HH:mm o HH:mm:ss');
  }
  enCatalogo(campo, catalogo, { requerido = true } = {}) {
    const v = this.b[campo];
    if (v === undefined || v === null || v === '') { if (requerido) this.error(campo, 'Es obligatorio'); return; }
    if (!CATALOGOS[catalogo].includes(v)) this.error(campo, `Valor no permitido. Opciones: ${CATALOGOS[catalogo].join(', ')}`);
  }
  verificar() {
    if (this.errores.length) throw new AppError(400, 'VALIDACION', 'Hay campos inválidos', this.errores);
  }
}

// Minúsculas y sin tildes: "Andrés Peña" -> "andres pena"
function normalizar(t) {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

function idParam(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw new AppError(400, 'VALIDACION', 'El id debe ser un número entero positivo');
  return id;
}

module.exports = { Validador, CATALOGOS, normalizar, idParam };
