// =====================================================================
// SERVICIO EMERGENCIAS (puerto 3003)
// Reporte de emergencias con víctimas y riesgos, validación y cambio de estado
// =====================================================================
const config = require('../../shared/config');
const { query } = require('../../shared/db');
const { crearApp, manejarErrores, AppError, ah } = require('../../shared/http');
const { autenticar, permitir, esOrganismo, soloInterno } = require('../../shared/auth');
const { Validador, CATALOGOS, idParam } = require('../../shared/validar');

const app = crearApp('emergencias');

// Transiciones de estado permitidas
const TRANSICIONES = {
  reportada: ['activa', 'descartada'],
  activa: ['controlada'],
  controlada: ['cerrada'],
  cerrada: [],
  descartada: []
};

// Consulta base: emergencia con sus víctimas y riesgos en arreglos JSON
const SELECT_EMERGENCIA = `
  select e.*,
    coalesce((select json_agg(json_build_object('estado', v.estado, 'cantidad', v.cantidad) order by v.estado)
              from emergencia_victima v where v.id_emergencia = e.id_emergencia), '[]') as victimas,
    coalesce((select json_agg(r.riesgo order by r.riesgo)
              from emergencia_riesgo r where r.id_emergencia = e.id_emergencia), '[]') as riesgos
  from emergencia e`;

function aJson(e) {
  return {
    id_emergencia: e.id_emergencia,
    codigo: e.codigo,
    tipo: e.tipo,
    descripcion: e.descripcion,
    estado: e.estado,
    fecha_evento: `${e.fecha_evento}T${String(e.hora_evento).slice(0, 8)}-05:00`,
    ubicacion: { latitud: e.latitud, longitud: e.longitud, zona_barrio: e.zona_barrio },
    victimas: e.victimas,
    riesgos: e.riesgos,
    nombre_reportante: e.nombre_reportante,
    fecha_registro: e.fecha_registro,
    actualizado_en: e.fecha_actualizacion
  };
}

async function buscar(id) {
  const [e] = await query(`${SELECT_EMERGENCIA} where e.id_emergencia = $1`, [id]);
  if (!e) throw new AppError(404, 'NO_ENCONTRADO', 'La emergencia no existe');
  return e;
}

// POST /emergencias -> reportar emergencia (ciudadano: reportada; organismo: activa)
app.post('/emergencias', autenticar, ah(async (req, res) => {
  const b = req.body;
  const v = new Validador(b);
  v.fecha('fecha_evento');
  v.hora('hora_evento');
  v.enCatalogo('tipo', 'tipo_emergencia');
  v.texto('descripcion', { requerido: false, max: 1000 });
  const u = b.ubicacion;
  if (!u || typeof u !== 'object') v.error('ubicacion', 'Es obligatoria: { latitud, longitud, zona_barrio }');
  else {
    if (typeof u.latitud !== 'number' || u.latitud < -90 || u.latitud > 90) v.error('ubicacion.latitud', 'Número entre -90 y 90');
    if (typeof u.longitud !== 'number' || u.longitud < -180 || u.longitud > 180) v.error('ubicacion.longitud', 'Número entre -180 y 180');
  }
  const victimas = b.victimas === undefined ? [] : b.victimas;
  if (!Array.isArray(victimas)) v.error('victimas', 'Debe ser una lista de { estado, cantidad }');
  else {
    const vistos = new Set();
    victimas.forEach((x, i) => {
      if (!x || !CATALOGOS.estado_victima.includes(x.estado)) v.error(`victimas[${i}].estado`, `Opciones: ${CATALOGOS.estado_victima.join(', ')}`);
      else if (vistos.has(x.estado)) v.error(`victimas[${i}].estado`, 'Estado repetido');
      else vistos.add(x.estado);
      if (!x || !Number.isInteger(x.cantidad) || x.cantidad < 0) v.error(`victimas[${i}].cantidad`, 'Entero mayor o igual a 0');
    });
  }
  const riesgos = b.riesgos === undefined ? [] : b.riesgos;
  if (!Array.isArray(riesgos)) v.error('riesgos', 'Debe ser una lista');
  else riesgos.forEach((x, i) => { if (!CATALOGOS.riesgo.includes(x)) v.error(`riesgos[${i}]`, `Opciones: ${CATALOGOS.riesgo.join(', ')}`); });
  v.verificar();

  const clave = req.get('idempotency-key') || null;
  if (clave) {
    const [existe] = await query('select * from emergencia where idempotency_key = $1 and id_reportante = $2', [clave, req.usuario.id]);
    if (existe) return res.status(200).json(aCreada(existe));
  }

  const estadoInicial = esOrganismo(req.usuario) ? 'activa' : 'reportada';
  // Una sola sentencia guarda la emergencia, sus víctimas y sus riesgos (todo o nada)
  const [e] = await query(
    `with nueva as (
       insert into emergencia (id_reportante, nombre_reportante, tipo, descripcion, fecha_evento, hora_evento,
         latitud, longitud, zona_barrio, estado, validado_por, idempotency_key)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning *
     ), vict as (
       insert into emergencia_victima (id_emergencia, estado, cantidad)
       select nueva.id_emergencia, x.estado, x.cantidad
       from nueva, jsonb_to_recordset($13::jsonb) as x(estado text, cantidad int)
     ), ries as (
       insert into emergencia_riesgo (id_emergencia, riesgo)
       select nueva.id_emergencia, x from nueva, jsonb_array_elements_text($14::jsonb) as x
     )
     select * from nueva`,
    [req.usuario.id, req.usuario.nombre, b.tipo, b.descripcion || null, b.fecha_evento, b.hora_evento,
      u.latitud, u.longitud, u.zona_barrio || null, estadoInicial, estadoInicial === 'activa' ? req.usuario.id : null,
      clave, JSON.stringify(victimas), JSON.stringify([...new Set(riesgos)])]
  );
  res.status(201).json(aCreada(e));
}));
const aCreada = (e) => ({ id_emergencia: e.id_emergencia, codigo: e.codigo, estado: e.estado, fecha_registro: e.fecha_registro });

// GET /emergencias/pendientes -> bandeja del organismo (estado reportada)
app.get('/emergencias/pendientes', autenticar, permitir('organismo'), ah(async (req, res) => {
  const filas = await query(`${SELECT_EMERGENCIA} where e.estado = 'reportada' order by e.fecha_registro`);
  res.json(filas.map(aJson));
}));

// GET /emergencias/:id -> detalle (las "reportadas" solo las ve el organismo o quien reportó)
app.get('/emergencias/:id', autenticar, ah(async (req, res) => {
  const e = await buscar(idParam(req));
  const privado = esOrganismo(req.usuario) || Number(e.id_reportante) === Number(req.usuario.id);
  if (['reportada', 'descartada'].includes(e.estado) && !privado) throw new AppError(404, 'NO_ENCONTRADO', 'La emergencia no existe');
  res.json(aJson(e));
}));

// PUT /emergencias/:id/estado -> organismo cambia el estado según las transiciones permitidas
app.put('/emergencias/:id/estado', autenticar, permitir('organismo'), ah(async (req, res) => {
  const e = await buscar(idParam(req));
  const { estado } = req.body;
  const v = new Validador(req.body);
  v.enCatalogo('estado', 'estado_emergencia');
  v.verificar();
  if (!TRANSICIONES[e.estado].includes(estado)) {
    throw new AppError(409, 'TRANSICION_NO_PERMITIDA', `No se puede pasar de ${e.estado} a ${estado}`,
      [{ campo: 'estado', error: `Desde ${e.estado} se permite: ${TRANSICIONES[e.estado].join(', ') || 'ninguno'}` }]);
  }
  await query(
    `update emergencia set estado = $2, fecha_actualizacion = now(),
       validado_por = case when $3::boolean then $4 else validado_por end
     where id_emergencia = $1`, [e.id_emergencia, estado, e.estado === 'reportada', req.usuario.id]);
  res.json(aJson(await buscar(e.id_emergencia)));
}));

// PUT /emergencias/:id/victimas -> organismo actualiza el conteo de víctimas
app.put('/emergencias/:id/victimas', autenticar, permitir('organismo'), ah(async (req, res) => {
  const e = await buscar(idParam(req));
  const lista = req.body.victimas;
  const v = new Validador(req.body);
  if (!Array.isArray(lista) || !lista.length) v.error('victimas', 'Debe ser una lista no vacía de { estado, cantidad }');
  else lista.forEach((x, i) => {
    if (!x || !CATALOGOS.estado_victima.includes(x.estado)) v.error(`victimas[${i}].estado`, `Opciones: ${CATALOGOS.estado_victima.join(', ')}`);
    if (!x || !Number.isInteger(x.cantidad) || x.cantidad < 0) v.error(`victimas[${i}].cantidad`, 'Entero mayor o igual a 0');
  });
  v.verificar();
  if (['cerrada', 'descartada'].includes(e.estado)) throw new AppError(409, 'ESTADO_NO_PERMITE', 'La emergencia ya está cerrada');
  await query(
    `with nuevos as (
       select x.estado, sum(x.cantidad)::int as cantidad
       from jsonb_to_recordset($2::jsonb) as x(estado text, cantidad int) group by x.estado
     ), borrar as (
       delete from emergencia_victima where id_emergencia = $1 and estado not in (select estado from nuevos)
     ), upd as (
       update emergencia set fecha_actualizacion = now() where id_emergencia = $1
     )
     insert into emergencia_victima (id_emergencia, estado, cantidad)
     select $1, estado, cantidad from nuevos
     on conflict (id_emergencia, estado) do update set cantidad = excluded.cantidad`,
    [e.id_emergencia, JSON.stringify(lista)]);
  res.json(aJson(await buscar(e.id_emergencia)));
}));

// DELETE /emergencias/:id -> el administrador elimina un registro (por ejemplo, un reporte falso)
app.delete('/emergencias/:id', autenticar, permitir('administrador'), ah(async (req, res) => {
  const id = idParam(req);
  const r = await query('delete from emergencia where id_emergencia = $1 returning id_emergencia', [id]);
  if (!r.length) throw new AppError(404, 'NO_ENCONTRADO', 'La emergencia no existe');
  res.status(204).end();
}));

// ---------- endpoint interno (lo consume el servicio Consulta) ----------
// GET /internal/vigentes -> emergencias activas o controladas
app.get('/internal/vigentes', soloInterno, ah(async (req, res) => {
  const filas = await query(`${SELECT_EMERGENCIA} where e.estado in ('activa', 'controlada') order by e.fecha_actualizacion desc`);
  res.json(filas.map(aJson));
}));

manejarErrores(app);
app.listen(config.puertos.emergencias, () => console.log(`Servicio Emergencias en http://localhost:${config.puertos.emergencias}`));
