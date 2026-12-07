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
// Supabase reparte los proyectos entre varios servidores del pooler (aws-0, aws-1, aws-2...).
// Si la cadena usa uno de ellos, también se prueban los otros por si el proyecto está en otro.
const candidatas = [...new Set(base.flatMap((u) => /aws-\d-/.test(u)
  ? [u.replace(/aws-\d-/, "aws-2-"), u, ...[0, 1, 3].map((n) => u.replace(/aws-\d-/, `aws-${n}-`))]
  : [u]))];
let pool = null;

function crearPool(url) {
  const esLocal = /localhost|127\.0\.0\.1/.test(url);
  return new Pool({
    connectionString: url,
    connectionTimeoutMillis: 8000,
    ssl: esLocal ? false : { rejectUnauthorized: false }, // Supabase exige SSL
    max: 5
  });
}

async function obtenerPool() {
  if (pool) return pool;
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

module.exports = { query, isoBogota };
