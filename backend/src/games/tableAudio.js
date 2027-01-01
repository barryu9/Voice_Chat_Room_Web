const { randomUUID } = require('node:crypto');
const { audioGroups } = require('./engine');
const { applyMicrophone } = require('../services/microphoneService');

// A consumer may exist even when the listener is not permitted to hear it.
// Keep the client's playback intent separate from SFU forwarding permission.
async function reconcileConsumer(room, info) {
  if (!info.syncing) {
    info.syncing = Promise.resolve().then(async () => {
      const consumer = info.instance;
      try {
        while (!consumer.closed) {
          const producer = room.getProducer(info.producerId);
          const listener = room.getUser(info.socketId);
          const forward = info.wantsAudio && producer && listener &&
            room.table.audio.canHear(producer.userId, listener.userId);
          if (consumer.paused === !forward) return;
          let timer;
          try {
            await Promise.race([
              forward ? consumer.resume() : consumer.pause(),
              new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('Subscription transition timed out')), 4500);
                timer.unref();
              }),
            ]);
            if (consumer.paused !== !forward) throw new Error('Subscription state mismatch');
          } finally { clearTimeout(timer); }
        }
      } catch {
        // Never carry a subscription with unknown forwarding state across
        // the boundary between public speech and a private audience.
        if (!consumer.closed) {
          info.routeFailed = true;
          consumer.close();
        }
      } finally { info.syncing = null; }
    });
  }
  await info.syncing;
}

function routesFor(game) {
  const routes = new Map();
  const ids = new Map(game.seats.concat(game.ghosts || []).filter(s => !s.bot).map(s => [s.no, s.userId]));
  for (const { mode, send, receive, space, continuity } of audioGroups(game)) {
    const audience = new Set(receive.map(n => ids.get(n)).filter(Boolean));
    for (const n of send) {
      const id = ids.get(n);
      if (!id) continue;
      const groupKey = mode === 'pair' || mode === 'team' ? [...audience].sort().join(',') : '';
      const boundary = [game.id, continuity ?? game.epoch, mode, space || '', groupKey].join('/');
      routes.set(id, { boundary, audience, mode });
    }
  }
  return routes;
}

class TableAudio {
  constructor(room) {
    this.room = room;
    this.routes = new Map();
  }

  canHear(from, to) {
    return this.routes.get(from)?.audience.has(to) === true;
  }

  permits(userId, grant) {
    return !!grant && this.routes.get(userId)?.grant === grant;
  }

  view(userId) {
    const grant = this.routes.get(userId);
    if (grant) return { mode: grant.mode, grant: grant.grant };
    const listening = [...this.routes.values()].some(r => r.audience.has(userId));
    return { mode: listening ? 'listen' : 'locked' };
  }

  publish(from, event, data) {
    for (const [sid, user] of this.room.users) {
      if (this.canHear(from, user.userId)) this.room.io.sockets.sockets.get(sid)?.emit(event, data);
    }
  }

  syncConsumers() {
    return Promise.all([...this.room.consumers.values()].map(info => reconcileConsumer(this.room, info)));
  }

  async fence(next) {
    const revoked = new Set();
    let lostAudience = false;
    for (const [id, route] of this.routes) {
      const replacement = next.get(id);
      if (replacement?.boundary === route.boundary) {
        replacement.grant = route.grant;
        // People staying in a scene keep their microphones. A departing
        // listener must lose their old subscriptions before joining another.
        for (const listener of route.audience) {
          if (!replacement.audience.has(listener)) {
            route.audience.delete(listener);
            lostAudience = true;
          }
        }
      }
      else {
        // Revoke grants synchronously before waiting for any worker ACK.
        this.routes.delete(id);
        revoked.add(id);
      }
    }
    if (!revoked.size && !lostAudience) return;
    const closing = [this.syncConsumers()];
    for (const info of this.room.producers.values()) {
      if (!revoked.has(info.userId)) continue;
      closing.push(applyMicrophone(this.room, info, true, { publish: false }).catch(() => {
        if (!info.instance.closed) this.room.closeVoice(info.socketId, 'mic-error');
      }));
    }
    await Promise.all(closing);
  }

  async install(next) {
    for (const route of next.values()) route.grant ??= randomUUID();
    this.routes = next;
    await this.syncConsumers();
  }
}

module.exports = { TableAudio, reconcileConsumer, routesFor };
