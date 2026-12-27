import { DurableObject } from 'cloudflare:workers';
import { Switch, handshake } from './room.mjs';

// One isolated, capacity-limited switch per deployment. No project database.
export default {
  async fetch(request, env) {
    const { pathname, search } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/health' && !search)
      return Response.json({ service: 'synvora-relay', protocol: 1 }, { headers: { 'Cache-Control': 'no-store' } });
    if (request.method !== 'GET' || search || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
        !handshake(pathname, request.headers.get('X-Synvora-Room'), request.headers.get('Origin')))
      return new Response(null, { status: 404 });
    const id = env.SWITCH.idFromName('synvora-v1');
    return env.SWITCH.get(id).fetch(request);
  },
};

export class Relay extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rooms = new Switch();
    // Restore the channel map after hibernation, hosts before guests.
    const peers = ctx.getWebSockets().map(ws => [ws, ws.deserializeAttachment()]);
    peers.sort((a, b) => a[1].channel - b[1].channel);
    for (const [ws, info] of peers) this.rooms.attach(ws, info, true);
  }

  async fetch(request) {
    this.rooms.expire();
    const route = handshake(new URL(request.url).pathname, request.headers.get('X-Synvora-Room'), request.headers.get('Origin'));
    if (!route) return new Response(null, { status: 400 });
    const info = this.rooms.reserve(route, request.headers.get('CF-Connecting-IP') || 'local');
    if (typeof info === 'number') return new Response(null, { status: info });
    const [client, ws] = Object.values(new WebSocketPair());
    ws.binaryType = 'arraybuffer';
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment(info);
    this.rooms.attach(ws, info);
    if (route.host && this.rooms.hosts.size === 1) await this.ctx.storage.setAlarm(info.expires);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, data) { this.rooms.message(ws, data); }
  webSocketClose(ws) { this.rooms.drop(ws); }
  webSocketError(ws) { this.rooms.drop(ws); }
  async alarm() {
    this.rooms.expire();
    const expiry = Math.min(...Array.from(this.rooms.hosts.values(), host => host.expires));
    if (Number.isFinite(expiry)) await this.ctx.storage.setAlarm(expiry);
  }
}
