// =====================================================================
// Pruebas de integración del backend SENTIR (a través del API Gateway)
// Uso: con los servicios encendidos (npm start), en otra terminal: npm test
// Guarda el resultado en tests/resultado-pruebas.md
// =====================================================================
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE_URL || 'http://localhost:3000/api/v1';
const resultados = [];
const hoy = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const manana = new Date(Date.now() + 19 * 3600 * 1000).toISOString().slice(0, 10);

async function api(metodo, ruta, { token, body, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + ruta, { method: metodo, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const texto = await r.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch (e) { json = texto; }
  return { status: r.status, json, headers: r.headers };
}

async function prueba(descripcion, metodo, ruta, esperado, opciones = {}, verificar) {
  const r = await api(metodo, ruta, opciones);
  let ok = r.status === esperado;
  let nota = '';
  if (ok && verificar) {
    try { const v = verificar(r); if (v === false) { ok = false; nota = 'verificación del cuerpo falló'; } } catch (e) { ok = false; nota = e.message; }
  }
  if (!ok && !nota && r.json && r.json.mensaje) nota = r.json.mensaje;
  resultados.push({ n: resultados.length + 1, descripcion, metodo, ruta, esperado, obtenido: r.status, ok, nota });
  console.log(`${ok ? 'OK  ' : 'FALLA'} ${String(resultados.length).padStart(2)} ${metodo.padEnd(6)} ${ruta.padEnd(42)} esperado ${esperado} obtenido ${r.status} ${nota}`);
  return r;
}

(async () => {
  console.log(`Probando ${BASE}\n`);
  // ---------- General ----------
  await prueba('Estado del gateway y servicios', 'GET', '/health', 200, {}, (r) => r.json.usuarios === 'ok' && r.json.personas === 'ok');
  await prueba('Catálogos de la app', 'GET', '/catalogos', 200, {}, (r) => r.json.tipo_emergencia.length === 10);

  // ---------- Usuarios ----------
  const admin = (await prueba('Login administrador', 'POST', '/auth/login', 200, { body: { correo: 'admin@sentir.co', clave: 'Admin123*' } })).json.token;
  const org = (await prueba('Login organismo', 'POST', '/auth/login', 200, { body: { correo: 'organismo@sentir.co', clave: 'Organismo123*' } })).json.token;
  const ciu = (await prueba('Login ciudadano', 'POST', '/auth/login', 200, { body: { correo: 'ciudadano@sentir.co', clave: 'Ciudadano123*' } })).json.token;
  await prueba('Login con clave incorrecta', 'POST', '/auth/login', 401, { body: { correo: 'ciudadano@sentir.co', clave: 'otra-clave' } });

  const correo = `prueba${Date.now()}@correo.com`;
  const nuevo = (await prueba('Registro de ciudadano', 'POST', '/auth/registro', 201,
    { body: { nombres: 'Ana', apellidos: 'Torres', telefono: '3157654321', correo, clave: 'Segura2026*', acepta_tratamiento_datos: true } },
    (r) => r.json.rol === 'ciudadano' && r.json.clave_hash === undefined)).json;
  await prueba('Registro con correo repetido', 'POST', '/auth/registro', 409,
    { body: { nombres: 'Ana', apellidos: 'Torres', telefono: '3157654321', correo, clave: 'Segura2026*', acepta_tratamiento_datos: true } });
  await prueba('Registro con datos inválidos', 'POST', '/auth/registro', 400,
    { body: { nombres: 'A', apellidos: '', telefono: '12', correo: 'malo', clave: '123', acepta_tratamiento_datos: false } }, (r) => r.json.detalles.length >= 5);
  const ana = (await api('POST', '/auth/login', { body: { correo, clave: 'Segura2026*' } })).json.token;

  await prueba('Ver mi perfil', 'GET', '/usuarios/me', 200, { token: ciu }, (r) => r.json.correo === 'ciudadano@sentir.co');
  await prueba('Ver perfil sin token', 'GET', '/usuarios/me', 401);
  await prueba('Actualizar mi teléfono', 'PUT', '/usuarios/me', 200, { token: ana, body: { telefono: '3009998877' } }, (r) => r.json.telefono === '3009998877');
  await prueba('Listar usuarios como ciudadano', 'GET', '/usuarios', 403, { token: ciu });
  await prueba('Listar usuarios como administrador', 'GET', '/usuarios?rol=ciudadano', 200, { token: admin }, (r) => r.json.total >= 2);
  const correoOrg = `org${Date.now()}@ocana.gov.co`;
  const nuevoOrg = (await prueba('Crear cuenta de organismo', 'POST', '/organismos', 201, { token: admin,
    body: { nombres: 'Jorge', apellidos: 'Pallares', telefono: '3125550000', correo: correoOrg, clave: 'Bomberos2026*', organismo: 'Bomberos Ocaña' } },
    (r) => r.json.rol === 'organismo')).json;
  await prueba('Bloquear cuenta', 'PUT', `/usuarios/${nuevo.id_usuario}/estado`, 200, { token: admin, body: { estado: 'bloqueado' } });
  await prueba('Login de cuenta bloqueada', 'POST', '/auth/login', 403, { body: { correo, clave: 'Segura2026*' } });
  await prueba('Reactivar cuenta', 'PUT', `/usuarios/${nuevo.id_usuario}/estado`, 200, { token: admin, body: { estado: 'activo' } });

  // ---------- Personas ----------
  const persona = {
    nombre: 'Martha Lucía Sánchez', edad: 58, documento: '37320111', zona_barrio: 'Barrio Primavera',
    fecha_ultimo_avistamiento: hoy, hora_ultimo_avistamiento: '06:15:00',
    descripcion: 'Blusa roja, pantalón negro. Salió hacia el mercado y no regresó.',
    contacto: { nombre: 'Luis Mendoza', telefono: '3001234567' }
  };
  const clave = `idem-${Date.now()}`;
  const creada = (await prueba('Registrar persona desaparecida', 'POST', '/personas', 201,
    { token: ciu, body: persona, headers: { 'Idempotency-Key': clave } }, (r) => r.json.estado_publicacion === 'pendiente_validacion')).json;
  await prueba('Reintento con el mismo Idempotency-Key', 'POST', '/personas', 200,
    { token: ciu, body: persona, headers: { 'Idempotency-Key': clave } }, (r) => r.json.id_reporte === creada.id_reporte);
  await prueba('Registrar persona con edad y fecha inválidas', 'POST', '/personas', 400,
    { token: ciu, body: { ...persona, edad: -3, fecha_ultimo_avistamiento: manana } }, (r) => r.json.detalles.length === 2);
  const id = creada.id_reporte;
  await prueba('Agregar foto al reporte', 'POST', `/personas/${id}/fotos`, 201, { token: ciu, body: { url: 'https://ejemplo.com/fotos/martha.jpg' } });
  await prueba('Agregar foto con formato no válido', 'POST', `/personas/${id}/fotos`, 400, { token: ciu, body: { url: 'archivo.pdf' } });
  await prueba('Otro ciudadano no ve un reporte pendiente', 'GET', `/personas/${id}`, 404, { token: ana });
  await prueba('El dueño ve su reporte con historial', 'GET', `/personas/${id}`, 200, { token: ciu }, (r) => r.json.historial.length >= 2 && r.json.contacto);
  await prueba('El dueño corrige la descripción', 'PUT', `/personas/${id}`, 200, { token: ciu, body: { descripcion: 'Blusa roja, pantalón negro y bolso café.' } });
  await prueba('Mis reportes', 'GET', '/personas/mis-reportes', 200, { token: ciu }, (r) => r.json.some((x) => x.id_reporte === id));
  await prueba('Bandeja de pendientes como ciudadano', 'GET', '/personas/pendientes', 403, { token: ciu });
  await prueba('Bandeja de pendientes como organismo', 'GET', '/personas/pendientes', 200, { token: org }, (r) => r.json.some((x) => x.id_reporte === id));
  await prueba('Rechazar sin motivo', 'PUT', `/personas/${id}/validacion`, 400, { token: org, body: { decision: 'rechazar' } });
  await prueba('Aprobar reporte (organismo)', 'PUT', `/personas/${id}/validacion`, 200, { token: org, body: { decision: 'aprobar' } }, (r) => r.json.estado_publicacion === 'publicado');
  await prueba('Aprobar un reporte ya publicado', 'PUT', `/personas/${id}/validacion`, 409, { token: org, body: { decision: 'aprobar' } });
  await prueba('El dueño ya no puede editar un reporte publicado', 'PUT', `/personas/${id}`, 409, { token: ciu, body: { edad: 59 } });
  await prueba('Nota de seguimiento', 'POST', `/personas/${id}/seguimiento`, 201, { token: ciu, body: { nota: 'La vieron cerca del parque San Agustín a las 9 a. m.' } });
  await prueba('Buscar en la lista por nombre sin tildes', 'GET', '/consulta/personas?q=martha%20lucia%20sanchez', 200, { token: ana },
    (r) => r.json.items.length >= 1 && r.json.items[0].contacto === undefined);
  await prueba('Filtrar personas en búsqueda', 'GET', '/consulta/personas?estado=en_busqueda&page=1&size=5', 200, { token: ana },
    (r) => r.json.items.every((x) => x.estado_busqueda === 'en_busqueda'));
  await prueba('Marcar como localizada', 'PUT', `/personas/${id}/estado`, 200, { token: org,
    body: { estado_busqueda: 'localizada', lugar_localizacion: 'Coliseo El Roble', nota: 'A salvo. Contactada con su familia.' } }, (r) => r.json.estado_busqueda === 'localizada');
  await prueba('Seguimiento a un caso cerrado', 'POST', `/personas/${id}/seguimiento`, 409, { token: ciu, body: { nota: 'Información adicional del caso.' } });

  const borrable = (await api('POST', '/personas', { token: ana, body: { ...persona, nombre: 'Reporte de prueba' } })).json;
  await prueba('Otro usuario intenta borrar el reporte', 'DELETE', `/personas/${borrable.id_reporte}`, 403, { token: ciu });
  await prueba('El dueño borra su reporte pendiente', 'DELETE', `/personas/${borrable.id_reporte}`, 204, { token: ana });
  await prueba('Consultar reporte borrado', 'GET', `/personas/${borrable.id_reporte}`, 404, { token: ana });

  // ---------- Emergencias ----------
  const emergencia = {
    fecha_evento: hoy, hora_evento: '07:40:00', tipo: 'deslizamiento', descripcion: 'Cayó parte del talud sobre la vía.',
    ubicacion: { latitud: 8.2378, longitud: -73.356, zona_barrio: 'Zona oriental' },
    victimas: [{ estado: 'heridas', cantidad: 3 }, { estado: 'atrapadas', cantidad: 2 }],
    riesgos: ['restriccion_via', 'riesgo_derrumbe']
  };
  const em = (await prueba('Ciudadano reporta emergencia', 'POST', '/emergencias', 201, { token: ciu, body: emergencia },
    (r) => r.json.estado === 'reportada')).json;
  await prueba('Emergencia con tipo y cantidad inválidos', 'POST', '/emergencias', 400,
    { token: ciu, body: { ...emergencia, tipo: 'tsunami', victimas: [{ estado: 'heridas', cantidad: -1 }] } }, (r) => r.json.detalles.length === 2);
  await prueba('Organismo reporta emergencia (nace activa)', 'POST', '/emergencias', 201, { token: org, body: { ...emergencia, tipo: 'inundacion' } },
    (r) => r.json.estado === 'activa');
  await prueba('Bandeja de emergencias reportadas', 'GET', '/emergencias/pendientes', 200, { token: org }, (r) => r.json.some((x) => x.id_emergencia === em.id_emergencia));
  await prueba('Otro ciudadano no ve una emergencia sin validar', 'GET', `/emergencias/${em.id_emergencia}`, 404, { token: ana });
  await prueba('Organismo confirma la emergencia', 'PUT', `/emergencias/${em.id_emergencia}/estado`, 200, { token: org, body: { estado: 'activa' } },
    (r) => r.json.estado === 'activa' && r.json.victimas.length === 2 && r.json.riesgos.length === 2);
  await prueba('Transición no permitida (activa a cerrada)', 'PUT', `/emergencias/${em.id_emergencia}/estado`, 409, { token: org, body: { estado: 'cerrada' } });
  await prueba('Actualizar víctimas', 'PUT', `/emergencias/${em.id_emergencia}/victimas`, 200, { token: org,
    body: { victimas: [{ estado: 'heridas', cantidad: 5 }, { estado: 'fallecidas', cantidad: 1 }] } },
    (r) => r.json.victimas.find((v) => v.estado === 'heridas').cantidad === 5 && !r.json.victimas.find((v) => v.estado === 'atrapadas'));
  await prueba('Ciudadano ve la emergencia activa', 'GET', `/emergencias/${em.id_emergencia}`, 200, { token: ana });

  // ---------- Consulta (servicio compuesto) ----------
  await prueba('Emergencias vigentes', 'GET', '/consulta/emergencias', 200, { token: ana }, (r) => r.json.some((x) => x.id_emergencia === em.id_emergencia));
  const inicio = await prueba('Pantalla de inicio', 'GET', '/consulta/inicio', 200, { token: ana },
    (r) => r.json.emergencia_activa === true && r.json.totales.localizadas >= 1 && r.json.datos_en_cache === false);
  await prueba('Estado de los circuit breakers', 'GET', '/consulta/estado-servicios', 200, {}, (r) => r.json.every((b) => b.estado === 'CLOSED'));

  // ---------- Borrados y permisos ----------
  await prueba('Organismo intenta borrar emergencia', 'DELETE', `/emergencias/${em.id_emergencia}`, 403, { token: org });
  await prueba('Administrador borra emergencia', 'DELETE', `/emergencias/${em.id_emergencia}`, 204, { token: admin });
  await prueba('Administrador borra cuenta de prueba', 'DELETE', `/usuarios/${nuevo.id_usuario}`, 204, { token: admin });
  await api('DELETE', `/usuarios/${nuevoOrg.id_usuario}`, { token: admin });
  await prueba('Ruta inexistente', 'GET', '/no-existe', 404);
  await prueba('Toda respuesta trae X-Correlation-ID', 'GET', '/catalogos', 200, {}, (r) => !!r.headers.get('x-correlation-id'));

  // ---------- Resumen ----------
  const ok = resultados.filter((r) => r.ok).length;
  console.log(`\n${ok} de ${resultados.length} pruebas correctas`);
  const md = [
    '# Resultado de las pruebas de integración - SENTIR',
    '',
    `Fecha: ${new Date().toISOString()}  ·  Base: ${BASE}  ·  **${ok} de ${resultados.length} correctas**`,
    '',
    '| N.º | Prueba | Método | Ruta | Esperado | Obtenido | Resultado |',
    '|---|---|---|---|---|---|---|',
    ...resultados.map((r) => `| ${r.n} | ${r.descripcion} | ${r.metodo} | ${r.ruta} | ${r.esperado} | ${r.obtenido} | ${r.ok ? 'OK' : 'FALLA ' + r.nota} |`)
  ].join('\n');
  fs.writeFileSync(path.join(__dirname, 'resultado-pruebas.md'), md);
  fs.writeFileSync(path.join(__dirname, 'resultado-pruebas.json'), JSON.stringify({ fecha: new Date().toISOString(), ejemplo_inicio: inicio.json, resultados }, null, 2));
  process.exit(ok === resultados.length ? 0 : 1);
})().catch((e) => { console.error('No se pudo conectar con el gateway. ¿Está corriendo npm start?\n', e.message); process.exit(1); });
