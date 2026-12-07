// =====================================================================
// SERVICIO PERSONAS (puerto 3002)
// Reportes de personas desaparecidas: registro, fotos, seguimiento,
// validación por organismos, cambio de estado e historial
// =====================================================================
const config = require('../../shared/config');
const { query } = require('../../shared/db');
const { crearApp, manejarErrores, AppError, ah, paginacion } = require('../../shared/http');
const { autenticar, permitir, esOrganismo, soloInterno } = require('../../shared/auth');
const { Validador, normalizar, idParam } = require('../../shared/validar');

const app = crearApp('personas');

// ---------- utilidades ----------
async function buscarReporte(id) {
  const [r] = await query('select * from persona_reporte where id_reporte = $1', [id]);
  if (!r) throw new AppError(404, 'NO_ENCONTRADO', 'El reporte no existe');
  return r;
}
const esDueno = (r, u) => Number(r.id_reportante) === Number(u.id);

// Forma pública de un reporte (sin datos de contacto)
function aResumen(r) {
  return {
    id_reporte: r.id_reporte,
    codigo: r.codigo,
    nombre: r.nombre,
    edad: r.edad,
    documento: r.edad < 18 ? null : r.documento, // Ley 1581: menores sin documento
    estado_busqueda: r.estado_busqueda,
    ultimo_avistamiento: `${r.fecha_ultimo_avistamiento}T${String(r.hora_ultimo_avistamiento).slice(0, 8)}-05:00`,
    descripcion: r.descripcion,
    foto_url: r.foto_url || null,
    ubicacion: r.estado_busqueda === 'localizada'
      ? { tipo: 'lugar_localizacion', lugar: r.lugar_localizacion }
      : { tipo: 'ultimo_avistamiento', zona_barrio: r.zona_barrio },
    actualizado_en: r.fecha_actualizacion
  };
}

async function registrarHistorial(id, u, tipo, anterior, nuevo, nota) {
  await query(
    `insert into persona_historial (id_reporte, tipo_evento, estado_anterior, estado_nuevo, nota, id_usuario, nombre_usuario)
     values ($1, $2, $3, $4, $5, $6, $7)`, [id, tipo, anterior, nuevo, nota || null, u.id, u.nombre]);
}

function validarCamposPersona(v, parcial) {
  const req = !parcial;
  v.texto('nombre', { requerido: req, max: 120, min: 3 });
  v.entero('edad', { requerido: req, min: 0, max: 120 });
  v.texto('documento', { requerido: false, max: 20 });
  v.texto('zona_barrio', { requerido: req, max: 120 });
  if (req || v.b.fecha_ultimo_avistamiento !== undefined) v.fecha('fecha_ultimo_avistamiento');
  if (req || v.b.hora_ultimo_avistamiento !== undefined) v.hora('hora_ultimo_avistamiento');
  v.texto('descripcion', { requerido: req, max: 1000, min: 5 });
}

// ---------- endpoints para la app ----------

// POST /personas -> registrar persona desaparecida (queda pendiente de validación)
// El id y el nombre de quien reporta salen del token JWT
app.post('/personas', autenticar, ah(async (req, res) => {
  const b = req.body;
  const v = new Validador(b);
  validarCamposPersona(v, false);
  // Contacto de quien reporta (obligatorio: nombre y teléfono)
  if (!b.contacto || typeof b.contacto !== 'object') v.error('contacto', 'Es obligatorio: { nombre, telefono }');
  else {
    const vc = new Validador(b.contacto);
    vc.texto('nombre', { max: 120 });
    vc.telefono('telefono');
    vc.errores.forEach((e) => v.error(`contacto.${e.campo}`, e.error));
  }
  v.verificar();

  // Idempotencia: si la app reintenta con la misma clave, se devuelve el reporte ya creado
  const clave = req.get('idempotency-key') || null;
  if (clave) {
    const [existe] = await query('select * from persona_reporte where idempotency_key = $1 and id_reportante = $2', [clave, req.usuario.id]);
    if (existe) return res.status(200).json(aCreado(existe));
  }

  const [r] = await query(
    `with nuevo as (
       insert into persona_reporte (nombre, nombre_normalizado, edad, documento, zona_barrio, fecha_ultimo_avistamiento,
         hora_ultimo_avistamiento, descripcion, id_reportante, nombre_reportante, contacto_nombre, contacto_telefono, idempotency_key)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning *
     ), hist as (
       insert into persona_historial (id_reporte, tipo_evento, estado_nuevo, id_usuario, nombre_usuario)
       select id_reporte, 'creado', 'pendiente_validacion', $9, $10 from nuevo
     )
     select * from nuevo`,
    [b.nombre.trim(), normalizar(b.nombre), b.edad, b.documento || null, b.zona_barrio.trim(), b.fecha_ultimo_avistamiento,
      b.hora_ultimo_avistamiento, b.descripcion.trim(), req.usuario.id, req.usuario.nombre, b.contacto.nombre.trim(), b.contacto.telefono, clave]
  );
  res.status(201).json(aCreado(r));
}));
function aCreado(r) {
  return { id_reporte: r.id_reporte, codigo: r.codigo, estado_publicacion: r.estado_publicacion,
    estado_busqueda: r.estado_busqueda, fecha_registro: r.fecha_registro };
}

// GET /personas/mis-reportes -> reportes creados por el usuario
app.get('/personas/mis-reportes', autenticar, ah(async (req, res) => {
  const filas = await query(
    `select r.*, (select url from foto_persona f where f.id_reporte = r.id_reporte order by orden limit 1) as foto_url
     from persona_reporte r where id_reportante = $1 order by fecha_actualizacion desc`, [req.usuario.id]);
  res.json(filas.map((r) => ({ ...aResumen(r), estado_publicacion: r.estado_publicacion, motivo_rechazo: r.motivo_rechazo })));
}));

// GET /personas/pendientes -> bandeja de validación del organismo
app.get('/personas/pendientes', autenticar, permitir('organismo'), ah(async (req, res) => {
  const filas = await query(
    `select r.*, (select url from foto_persona f where f.id_reporte = r.id_reporte order by orden limit 1) as foto_url
     from persona_reporte r where estado_publicacion = 'pendiente_validacion' order by fecha_registro`);
  res.json(filas.map((r) => ({ ...aResumen(r), documento: r.documento, nombre_reportante: r.nombre_reportante,
    contacto: { nombre: r.contacto_nombre, telefono: r.contacto_telefono }, fecha_registro: r.fecha_registro })));
}));

// GET /personas/:id -> detalle con fotos e historial
app.get('/personas/:id', autenticar, ah(async (req, res) => {
  const r = await buscarReporte(idParam(req));
  const privado = esDueno(r, req.usuario) || esOrganismo(req.usuario);
  if (r.estado_publicacion !== 'publicado' && !privado) {
    throw new AppError(404, 'NO_ENCONTRADO', 'El reporte no existe');
  }
  const fotos = await query('select id_foto, url, orden from foto_persona where id_reporte = $1 order by orden', [r.id_reporte]);
  const historial = await query(
    `select tipo_evento, estado_anterior, estado_nuevo, nota, nombre_usuario, fecha_hora
     from persona_historial where id_reporte = $1 order by fecha_hora, id_evento`, [r.id_reporte]);
  const detalle = {
    ...aResumen({ ...r, foto_url: fotos[0] ? fotos[0].url : null }),
    zona_barrio: r.zona_barrio,
    estado_publicacion: r.estado_publicacion,
    fecha_registro: r.fecha_registro,
    fotos,
    historial
  };
  if (privado) {
    detalle.documento = r.documento;
    detalle.contacto = { nombre: r.contacto_nombre, telefono: r.contacto_telefono };
    detalle.motivo_rechazo = r.motivo_rechazo;
  }
  res.json(detalle);
}));

// PUT /personas/:id -> corregir datos del reporte (dueño mientras está pendiente, u organismo)
app.put('/personas/:id', autenticar, ah(async (req, res) => {
  const r = await buscarReporte(idParam(req));
  if (!esOrganismo(req.usuario)) {
    if (!esDueno(r, req.usuario)) throw new AppError(403, 'SIN_PERMISO', 'El reporte no le pertenece');
    if (r.estado_publicacion !== 'pendiente_validacion') {
      throw new AppError(409, 'ESTADO_NO_PERMITE', 'Solo se puede editar mientras el reporte está pendiente de validación');
    }
  }
  const b = req.body;
  const v = new Validador(b);
  validarCamposPersona(v, true);
  v.verificar();
  const campos = ['nombre', 'edad', 'documento', 'zona_barrio', 'fecha_ultimo_avistamiento', 'hora_ultimo_avistamiento', 'descripcion'];
  const enviados = campos.filter((c) => b[c] !== undefined);
  if (!enviados.length) throw new AppError(400, 'VALIDACION', 'Envíe al menos un campo para actualizar');
  const sets = enviados.map((c, i) => `${c} = $${i + 2}`);
  const params = [r.id_reporte, ...enviados.map((c) => b[c])];
  if (b.nombre) { params.push(normalizar(b.nombre)); sets.push(`nombre_normalizado = $${params.length}`); }
  const [act] = await query(
    `update persona_reporte set ${sets.join(', ')}, fecha_actualizacion = now() where id_reporte = $1 returning *`, params);
  await registrarHistorial(r.id_reporte, req.usuario, 'editado', null, null, `Campos: ${enviados.join(', ')}`);
  res.json({ ...aResumen(act), estado_publicacion: act.estado_publicacion });
}));

// DELETE /personas/:id -> el dueño retira su reporte pendiente; el administrador puede borrar cualquiera
app.delete('/personas/:id', autenticar, ah(async (req, res) => {
  const r = await buscarReporte(idParam(req));
  const admin = req.usuario.rol === 'administrador';
  if (!admin) {
    if (!esDueno(r, req.usuario)) throw new AppError(403, 'SIN_PERMISO', 'El reporte no le pertenece');
    if (r.estado_publicacion !== 'pendiente_validacion') {
      throw new AppError(409, 'ESTADO_NO_PERMITE', 'Solo se puede eliminar un reporte pendiente de validación');
    }
  }
  await query('delete from persona_reporte where id_reporte = $1', [r.id_reporte]);
  res.status(204).end();
}));

// POST /personas/:id/fotos -> agrega una foto (URL). Máximo 3 por reporte
app.post('/personas/:id/fotos', autenticar, ah(async (req, res) => {
  const r = await buscarReporte(idParam(req));
  if (!esDueno(r, req.usuario) && !esOrganismo(req.usuario)) throw new AppError(403, 'SIN_PERMISO', 'El reporte no le pertenece');
  const { url } = req.body;
  if (typeof url !== 'string' || !/^https?:\/\/\S+\.(jpg|jpeg|png)(\?\S*)?$/i.test(url)) {
    throw new AppError(400, 'VALIDACION', 'Hay campos inválidos', [{ campo: 'url', error: 'Debe ser una URL http(s) de una imagen JPG o PNG' }]);
  }
  const [{ total }] = await query('select count(*)::int as total from foto_persona where id_reporte = $1', [r.id_reporte]);
  if (total >= 3) throw new AppError(409, 'LIMITE_FOTOS', 'El reporte ya tiene 3 fotos');
  const [f] = await query('insert into foto_persona (id_reporte, url, orden) values ($1, $2, $3) returning id_foto, url, orden',
    [r.id_reporte, url, total + 1]);
  await query('update persona_reporte set fecha_actualizacion = now() where id_reporte = $1', [r.id_reporte]);
  await registrarHistorial(r.id_reporte, req.usuario, 'foto_agregada', null, null, null);
  res.status(201).json(f);
}));

// POST /personas/:id/seguimiento -> nota con información nueva
app.post('/personas/:id/seguimiento', autenticar, ah(async (req, res) => {
  const r = await buscarReporte(idParam(req));
  if (!esDueno(r, req.usuario) && !esOrganismo(req.usuario)) throw new AppError(403, 'SIN_PERMISO', 'El reporte no le pertenece');
  if (r.estado_busqueda === 'localizada' || r.estado_publicacion === 'rechazado') {
    throw new AppError(409, 'ESTADO_NO_PERMITE', 'El reporte ya está cerrado (localizado o rechazado)');
  }
  const v = new Validador(req.body);
  v.texto('nota', { max: 1000, min: 5 });
  v.verificar();
  const [ev] = await query(
    `insert into persona_historial (id_reporte, tipo_evento, nota, id_usuario, nombre_usuario)
     values ($1, 'informacion_agregada', $2, $3, $4) returning id_evento, tipo_evento, nota, nombre_usuario, fecha_hora`,
    [r.id_reporte, req.body.nota.trim(), req.usuario.id, req.usuario.nombre]);
  await query('update persona_reporte set fecha_actualizacion = now() where id_reporte = $1', [r.id_reporte]);
  res.status(201).json(ev);
}));

// PUT /personas/:id/validacion -> organismo aprueba o rechaza
app.put('/personas/:id/validacion', autenticar, permitir('organismo'), ah(async (req, res) => {
  const r = await buscarReporte(idParam(req));
  const { decision, motivo } = req.body;
  if (!['aprobar', 'rechazar'].includes(decision)) {
    throw new AppError(400, 'VALIDACION', 'Hay campos inválidos', [{ campo: 'decision', error: 'Debe ser aprobar o rechazar' }]);
  }
  if (decision === 'rechazar' && (!motivo || String(motivo).trim().length < 5)) {
    throw new AppError(400, 'VALIDACION', 'Hay campos inválidos', [{ campo: 'motivo', error: 'Indique el motivo del rechazo' }]);
  }
  if (r.estado_publicacion !== 'pendiente_validacion') {
    throw new AppError(409, 'ESTADO_NO_PERMITE', `El reporte ya fue ${r.estado_publicacion}`);
  }
  const nuevo = decision === 'aprobar' ? 'publicado' : 'rechazado';
  const [act] = await query(
    `update persona_reporte set estado_publicacion = $2, motivo_rechazo = $3, validado_por = $4, fecha_actualizacion = now()
     where id_reporte = $1 returning *`, [r.id_reporte, nuevo, decision === 'rechazar' ? motivo.trim() : null, req.usuario.id]);
  await registrarHistorial(r.id_reporte, req.usuario, decision === 'aprobar' ? 'validado' : 'rechazado',
    'pendiente_validacion', nuevo, decision === 'rechazar' ? motivo.trim() : null);
  res.json({ id_reporte: act.id_reporte, codigo: act.codigo, estado_publicacion: act.estado_publicacion,
    motivo_rechazo: act.motivo_rechazo, actualizado_en: act.fecha_actualizacion });
}));

// PUT /personas/:id/estado -> organismo marca a la persona como localizada
app.put('/personas/:id/estado', autenticar, permitir('organismo'), ah(async (req, res) => {
  const r = await buscarReporte(idParam(req));
  const b = req.body;
  const v = new Validador(b);
  if (b.estado_busqueda !== 'localizada') v.error('estado_busqueda', 'El único cambio permitido es a localizada');
  v.texto('lugar_localizacion', { max: 160, min: 3 });
  v.texto('nota', { requerido: false, max: 1000 });
  v.verificar();
  if (r.estado_publicacion !== 'publicado' || r.estado_busqueda !== 'en_busqueda') {
    throw new AppError(409, 'ESTADO_NO_PERMITE', 'Solo un reporte publicado y en búsqueda puede pasar a localizada');
  }
  const [act] = await query(
    `update persona_reporte set estado_busqueda = 'localizada', lugar_localizacion = $2, fecha_actualizacion = now()
     where id_reporte = $1 returning *`, [r.id_reporte, b.lugar_localizacion.trim()]);
  await registrarHistorial(r.id_reporte, req.usuario, 'localizada', 'en_busqueda', 'localizada', b.nota);
  res.json({ id_reporte: act.id_reporte, codigo: act.codigo, estado_busqueda: act.estado_busqueda,
    lugar_localizacion: act.lugar_localizacion, actualizado_en: act.fecha_actualizacion });
}));

// ---------- endpoint interno (lo consume el servicio Consulta) ----------

// GET /internal/publicados?estado=&q=&page=&size=
app.get('/internal/publicados', soloInterno, ah(async (req, res) => {
  const { page, size, offset } = paginacion(req.query);
  const params = [];
  const filtros = [`estado_publicacion = 'publicado'`];
  if (req.query.estado) {
    if (!['en_busqueda', 'localizada'].includes(req.query.estado)) {
      throw new AppError(400, 'VALIDACION', 'estado debe ser en_busqueda o localizada');
    }
    params.push(req.query.estado); filtros.push(`estado_busqueda = $${params.length}`);
  }
  if (req.query.q) {
    params.push(`%${normalizar(req.query.q)}%`);
    params.push(String(req.query.q).trim());
    filtros.push(`(nombre_normalizado like $${params.length - 1} or (documento = $${params.length} and edad >= 18))`);
  }
  const where = filtros.join(' and ');
  const [{ total }] = await query(`select count(*)::int as total from persona_reporte where ${where}`, params);
  const filas = await query(
    `select r.*, (select url from foto_persona f where f.id_reporte = r.id_reporte order by orden limit 1) as foto_url
     from persona_reporte r where ${where} order by fecha_actualizacion desc limit ${size} offset ${offset}`, params);
  const [totales] = await query(
    `select count(*) filter (where estado_busqueda = 'en_busqueda')::int as en_busqueda,
            count(*) filter (where estado_busqueda = 'localizada')::int as localizadas
     from persona_reporte where estado_publicacion = 'publicado'`);
  res.json({ items: filas.map(aResumen), page, size, total, totales });
}));

manejarErrores(app);
app.listen(config.puertos.personas, () => console.log(`Servicio Personas en http://localhost:${config.puertos.personas}`));
