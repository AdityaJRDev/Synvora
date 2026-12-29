// Only the host operator selects an endpoint. Never accept a URI from the client.
function target(id, desktop, env = process.env, engine = 'postgres') {
  const prefix = engine === 'mysql' ? 'SYNVORA_MYSQL_' : 'SYNVORA_PG_';
  if (!desktop && env[prefix + 'WORKSPACE'] !== id) return null;
  const host = env[prefix + 'HOST'] || '127.0.0.1';
  const port = Number(env[prefix + 'PORT'] || (engine === 'mysql' ? 3306 : 5432));
  if (!/^[a-z0-9][a-z0-9.-]{0,252}$/i.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port, tls: host !== '127.0.0.1' && host !== 'localhost' };
}

function session(id, desktop, env, engine = 'postgres') {
  return require('./external').session(target(id, desktop, env, engine), engine, (env || process.env).SYNVORA_MYSQL_PUBLIC_KEY);
}

module.exports = { session, target };
