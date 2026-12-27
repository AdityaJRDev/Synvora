import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { handshake, maxFrame, Switch } from './room.mjs';

export function createRelay(WebSocketServer) {
  const rooms = new Switch();
  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end('{"service":"synvora-relay","protocol":1}');
    }
    res.writeHead(404).end();
  });
  const sockets = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: maxFrame });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const route = handshake(req.url, req.headers['x-synvora-room'], req.headers.origin);
    const info = route ? rooms.reserve(route, socket.remoteAddress) : 400;
    if (typeof info === 'number') return socket.end('HTTP/1.1 ' + info + ' Unavailable\r\nConnection: close\r\n\r\n');
    sockets.handleUpgrade(req, socket, head, ws => {
      ws.on('error', () => rooms.drop(ws));
      ws.on('close', () => rooms.drop(ws));
      ws.on('message', (data, binary) => rooms.message(ws, binary ? data : data.toString()));
      ws.on('pong', () => { ws.alive = true; });
      rooms.attach(ws, info);
    });
  });
  const pulse = setInterval(() => {
    rooms.expire();
    for (const ws of sockets.clients) {
      if (ws.alive === false) ws.terminate();
      else { ws.alive = false; ws.ping(); }
    }
  }, 30000);
  pulse.unref();
  server.once('close', () => clearInterval(pulse));
  return { server, sockets, rooms, close() {
    for (const ws of sockets.clients) ws.terminate();
    sockets.close();
    server.close();
  } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { WebSocketServer } = await import('ws');
  const { server } = createRelay(WebSocketServer);
  server.listen(Number(process.env.PORT || 8787), '127.0.0.1', () =>
    console.log('Synvora Relay v1 on 127.0.0.1:' + server.address().port));
}
