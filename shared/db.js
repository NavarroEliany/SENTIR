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
const candidatas = config.databaseUrl.split(',').map((u) => u.trim()).filter(Boolean);
let pool = null;

function crearPool(url) {
  const esLocal = /localhost|127\.0\.0\.1/.test(url);
  return new Pool({
    connectionString: url,
    ssl: esLocal ? false : { rejectUnauthorized: false }, // Supabase exige SSL
    max: 5
  });
}

async function obtenerPool() {
  if (pool) return pool;
  let ultimo;
  for (const url of candidatas) {
    const p = crearPool(url);
    try {
      await p.query('select 1');
      pool = p;
      return pool;
    } catch (e) {
      ultimo = e;
      await p.end().catch(() => {});
    }
  }
  console.error('No se pudo conectar a la base de datos:', ultimo && ultimo.message);
  throw ultimo;
}

// query('select ... where id = $1', [id]) -> filas
async function query(sql, params = []) {
  const p = await obtenerPool();
  const r = await p.query(sql, params);
  return r.rows;
}

module.exports = { query, isoBogota };
