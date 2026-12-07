// =====================================================================
// SERVICIO USUARIOS (puerto 3001)
// Registro, inicio de sesión, perfil y panel de administración de cuentas
// =====================================================================
const config = require('../../shared/config');
const { query } = require('../../shared/db');
const { crearApp, manejarErrores, AppError, ah, paginacion } = require('../../shared/http');
const { hashClave, verificarClave, firmarToken, autenticar, permitir } = require('../../shared/auth');
const { Validador, idParam } = require('../../shared/validar');

const app = crearApp('usuarios');

// Columnas que se devuelven (nunca la clave)
const COLUMNAS = `id_usuario, nombres, apellidos, telefono, correo, rol, organismo, estado,
  acepta_tratamiento_datos, fecha_registro`;

function validarDatosPersona(v, { parcial = false } = {}) {
  v.texto('nombres', { requerido: !parcial, max: 80, min: 2 });
  v.texto('apellidos', { requerido: !parcial, max: 80, min: 2 });
  v.telefono('telefono', { requerido: !parcial });
}

// POST /auth/registro -> registro de ciudadanos
app.post('/auth/registro', ah(async (req, res) => {
  const b = req.body;
  const v = new Validador(b);
  validarDatosPersona(v);
  v.correo('correo');
  v.texto('clave', { min: 8, max: 72 });
  if (b.acepta_tratamiento_datos !== true) v.error('acepta_tratamiento_datos', 'Debe aceptar el tratamiento de datos (Ley 1581 de 2012)');
  v.verificar();

  const [u] = await query(
    `insert into usuario (nombres, apellidos, telefono, correo, clave_hash, rol, acepta_tratamiento_datos)
     values ($1, $2, $3, lower($4), $5, 'ciudadano', true) returning ${COLUMNAS}`,
    [b.nombres.trim(), b.apellidos.trim(), b.telefono, b.correo.trim(), hashClave(b.clave)]
  ).catch((e) => {
    if (e.code === '23505') throw new AppError(409, 'CORREO_REGISTRADO', 'Ya existe una cuenta con ese correo');
    throw e;
  });
  res.status(201).json(u);
}));

// POST /auth/login -> devuelve el token JWT
app.post('/auth/login', ah(async (req, res) => {
  const v = new Validador(req.body);
  v.correo('correo');
  v.texto('clave');
  v.verificar();

  const [u] = await query('select * from usuario where correo = lower($1)', [req.body.correo.trim()]);
  if (!u || !verificarClave(req.body.clave, u.clave_hash)) {
    throw new AppError(401, 'CREDENCIALES_INVALIDAS', 'Correo o contraseña incorrectos');
  }
  if (u.estado === 'bloqueado') throw new AppError(403, 'CUENTA_BLOQUEADA', 'La cuenta está bloqueada');
  delete u.clave_hash;
  res.json({ token: firmarToken(u), tipo: 'Bearer', expira_en: config.jwtExpira, usuario: u });
}));

// GET /usuarios/me -> perfil del usuario autenticado
app.get('/usuarios/me', autenticar, ah(async (req, res) => {
  const [u] = await query(`select ${COLUMNAS} from usuario where id_usuario = $1`, [req.usuario.id]);
  if (!u) throw new AppError(404, 'NO_ENCONTRADO', 'Usuario no encontrado');
  res.json(u);
}));

// PUT /usuarios/me -> actualizar nombres, apellidos o teléfono
app.put('/usuarios/me', autenticar, ah(async (req, res) => {
  const b = req.body;
  const v = new Validador(b);
  validarDatosPersona(v, { parcial: true });
  if (!b.nombres && !b.apellidos && !b.telefono) v.error('body', 'Envíe al menos nombres, apellidos o telefono');
  v.verificar();
  const [u] = await query(
    `update usuario set nombres = coalesce($2, nombres), apellidos = coalesce($3, apellidos),
       telefono = coalesce($4, telefono)
     where id_usuario = $1 returning ${COLUMNAS}`,
    [req.usuario.id, b.nombres || null, b.apellidos || null, b.telefono || null]
  );
  if (!u) throw new AppError(404, 'NO_ENCONTRADO', 'Usuario no encontrado');
  res.json(u);
}));

// GET /usuarios -> listado para el panel de administración
app.get('/usuarios', autenticar, permitir('administrador'), ah(async (req, res) => {
  const { page, size, offset } = paginacion(req.query);
  const filtros = [];
  const params = [];
  if (req.query.rol) { params.push(req.query.rol); filtros.push(`rol = $${params.length}`); }
  if (req.query.estado) { params.push(req.query.estado); filtros.push(`estado = $${params.length}`); }
  if (req.query.q) {
    params.push(`%${req.query.q.toLowerCase()}%`);
    filtros.push(`(lower(nombres || ' ' || apellidos) like $${params.length} or correo like $${params.length})`);
  }
  const where = filtros.length ? `where ${filtros.join(' and ')}` : '';
  const [{ total }] = await query(`select count(*)::int as total from usuario ${where}`, params);
  const items = await query(
    `select ${COLUMNAS} from usuario ${where} order by id_usuario limit ${size} offset ${offset}`, params);
  res.json({ items, page, size, total });
}));

// POST /organismos -> el administrador crea cuentas de organismos de socorro
app.post('/organismos', autenticar, permitir('administrador'), ah(async (req, res) => {
  const b = req.body;
  const v = new Validador(b);
  validarDatosPersona(v);
  v.correo('correo');
  v.texto('clave', { min: 8, max: 72 });
  v.texto('organismo', { max: 120, min: 3 });
  v.verificar();
  const [u] = await query(
    `insert into usuario (nombres, apellidos, telefono, correo, clave_hash, rol, organismo, acepta_tratamiento_datos)
     values ($1, $2, $3, lower($4), $5, 'organismo', $6, true) returning ${COLUMNAS}`,
    [b.nombres.trim(), b.apellidos.trim(), b.telefono, b.correo.trim(), hashClave(b.clave), b.organismo.trim()]
  ).catch((e) => {
    if (e.code === '23505') throw new AppError(409, 'CORREO_REGISTRADO', 'Ya existe una cuenta con ese correo');
    throw e;
  });
  res.status(201).json(u);
}));

// PUT /usuarios/:id/estado -> bloquear o reactivar una cuenta
app.put('/usuarios/:id/estado', autenticar, permitir('administrador'), ah(async (req, res) => {
  const id = idParam(req);
  const { estado } = req.body;
  if (!['activo', 'bloqueado'].includes(estado)) {
    throw new AppError(400, 'VALIDACION', 'Hay campos inválidos', [{ campo: 'estado', error: 'Debe ser activo o bloqueado' }]);
  }
  if (id === req.usuario.id) throw new AppError(409, 'OPERACION_NO_PERMITIDA', 'No puede cambiar el estado de su propia cuenta');
  const [u] = await query(`update usuario set estado = $2 where id_usuario = $1 returning ${COLUMNAS}`, [id, estado]);
  if (!u) throw new AppError(404, 'NO_ENCONTRADO', 'Usuario no encontrado');
  res.json(u);
}));

// DELETE /usuarios/:id -> el administrador elimina una cuenta
app.delete('/usuarios/:id', autenticar, permitir('administrador'), ah(async (req, res) => {
  const id = idParam(req);
  if (id === req.usuario.id) throw new AppError(409, 'OPERACION_NO_PERMITIDA', 'No puede eliminar su propia cuenta');
  const r = await query('delete from usuario where id_usuario = $1 returning id_usuario', [id]);
  if (!r.length) throw new AppError(404, 'NO_ENCONTRADO', 'Usuario no encontrado');
  res.status(204).end();
}));

manejarErrores(app);
app.listen(config.puertos.usuarios, () => console.log(`Servicio Usuarios en http://localhost:${config.puertos.usuarios}`));
