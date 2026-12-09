// Conexión a PostgreSQL (Supabase) con un pool de conexiones
const { Pool, types } = require('pg');
const config = require('./config');

// Convierte una fecha a ISO 8601 con la zona horaria de Colombia (-05:00)
function isoBogota(valor) {
  if (valor === null || valor === undefined) return null;
  const d = new Date(valor);
  if (isNaN(d)) return valor;
  return new Date(d.getTime() - 5 * 3600 * 1000).toISOString().replace('Z', '-05:00');
}

// timestamptz (1184) -> texto ISO en hora de Colombia; date (1082) -> texto YYYY-MM-DD
types.setTypeParser(1184, (v) => isoBogota(v));
types.setTypeParser(1082, (v) => v);
// bigint (20) y numeric (1700) -> número de JavaScript
types.setTypeParser(20, (v) => Number(v));
types.setTypeParser(1700, (v) => Number(v));

if (!config.databaseUrl) {
  console.error('Falta DATABASE_URL en el archivo .env');
  process.exit(1);
}

// Se puede dar más de una cadena de conexión separada por comas (por ejemplo, dos
// servidores del pooler de Supabase). Se usa la primera que responda.
const base = config.databaseUrl.split(',').map((u) => u.trim()).filter(Boolean);

// Variantes de una cadena de Supabase. La "Direct connection" (db.<ref>.supabase.co) solo
// funciona con IPv6, que muchos servidores (como Render) no tienen; por eso también se prueba
// el pooler (aws-N-us-east-1.pooler.supabase.com, usuario <rol>.<ref>), que funciona con IPv4.
function variantes(u) {
  const out = [];
  const directa = u.match(/^postgres(?:ql)?:\/\/([^:@]+):([^@]*)@db\.([a-z0-9]+)\.supabase\.co:\d+\/(\w+)/);
  if (directa) {
    const [, usuario, clave, ref, base] = directa;
    for (const n of [2, 0, 1]) out.push(`postgresql://${usuario}.${ref}:${clave}@aws-${n}-us-east-1.pooler.supabase.com:5432/${base}`);
    out.push(u);
    return out;
  }
  if (/aws-\d-/.test(u)) {
    return [u.replace(/aws-\d-/, 'aws-2-'), u, ...[0, 1, 3].map((n) => u.replace(/aws-\d-/, `aws-${n}-`))];
  }
  return [u];
}
const candidatas = [...new Set(base.flatMap(variantes))];
let pool = null;

function crearPool(url) {
  const esLocal = /localhost|127\.0\.0\.1/.test(url);
  return new Pool({
    connectionString: url,
    connectionTimeoutMillis: 6000,
    ssl: esLocal ? false : { rejectUnauthorized: false }, // Supabase exige SSL
    max: 5
  });
}

let conectando = null;
function obtenerPool() {
  if (pool) return Promise.resolve(pool);
  if (!conectando) conectando = conectar().finally(() => { conectando = null; });
  return conectando;
}

async function conectar() {
  const errores = [];
  for (const url of candidatas) {
    const p = crearPool(url);
    const host = (url.split('@')[1] || '').split('/')[0];
    try {
      await p.query('select 1');
      console.log(`Base de datos conectada (${host})`);
      pool = p;
      return pool;
    } catch (e) {
      errores.push(`${host}: ${e.message}`);
      await p.end().catch(() => {});
    }
  }
  const error = new Error('No se pudo conectar a la base de datos -> ' + errores.join(' | '));
  console.error(error.message);
  throw error;
}

// query('select ... where id = $1', [id]) -> filas
async function query(sql, params = []) {
  const p = await obtenerPool();
  const r = await p.query(sql, params);
  return r.rows;
}

// Se conecta apenas arranca el servicio, para que el primer pedido no espere
obtenerPool().catch(() => {});

module.exports = { query, isoBogota };
