// Autenticación con JWT y control de roles
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const config = require('./config');
const { AppError } = require('./http');

// Contraseñas: hash con scrypt (incluido en Node, no requiere librerías)
function hashClave(clave) {
  const sal = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(clave, sal, 64).toString('hex');
  return `scrypt$${sal}$${hash}`;
}
function verificarClave(clave, guardado) {
  const [, sal, hash] = String(guardado).split('$');
  if (!sal || !hash) return false;
  const calculado = crypto.scryptSync(clave, sal, 64);
  return crypto.timingSafeEqual(calculado, Buffer.from(hash, 'hex'));
}

function firmarToken(usuario) {
  const nombre = `${usuario.nombres} ${usuario.apellidos}`;
  return jwt.sign({ id: usuario.id_usuario, rol: usuario.rol, nombre }, config.jwtSecret, { expiresIn: config.jwtExpira });
}

// Middleware: exige "Authorization: Bearer <token>"
function autenticar(req, res, next) {
  const h = req.get('authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return next(new AppError(401, 'NO_AUTENTICADO', 'Falta el token de acceso'));
  try {
    const p = jwt.verify(token, config.jwtSecret);
    req.usuario = { id: p.id, rol: p.rol, nombre: p.nombre };
    next();
  } catch (e) {
    next(new AppError(401, 'TOKEN_INVALIDO', 'El token es inválido o está vencido'));
  }
}

// Middleware: solo deja pasar los roles indicados. El administrador puede todo lo del organismo.
function permitir(...roles) {
  return (req, res, next) => {
    const rol = req.usuario && req.usuario.rol;
    const ok = roles.includes(rol) || (rol === 'administrador' && roles.includes('organismo'));
    if (!ok) return next(new AppError(403, 'SIN_PERMISO', 'Tu rol no tiene permiso para esta operación'));
    next();
  };
}

const esOrganismo = (u) => u && (u.rol === 'organismo' || u.rol === 'administrador');

// Middleware para endpoints que solo usan otros servicios (no la app)
function soloInterno(req, res, next) {
  if (req.get('x-internal-key') !== config.internalKey) {
    return next(new AppError(403, 'SOLO_INTERNO', 'Endpoint de uso exclusivo entre servicios'));
  }
  next();
}

module.exports = { hashClave, verificarClave, firmarToken, autenticar, permitir, esOrganismo, soloInterno };
