const { randomBytes, createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const Snapshot = require('../models/GameSnapshot');
const { isUserMuted, muteUsers, getMutedList } = require('../services/muteService');
const { broadcastAllRoomOnlineCounts } = require('../mediasoup/roomManager');
const { check, GameError } = require('./rules');
const { getPack } = require('./catalog');
const { TableAudio, routesFor } = require('./tableAudio');
const engine = require('./engine');

const hash = raw => createHash('sha256').update(raw).digest('hex');
const GRACE = 120000;
const OFFLINE_TURN = 10000;
const LIFETIME = 6 * 3600000;

function issueTicket(player) {
  const key = randomBytes(32).toString('base64url');
  player.ticket = hash(key);
  return key;
}

// One writer per table. Membership, clocks and player commands use the
// same queue. No uncommitted choice is exposed to a player or to the SFU.
class Table {
  constructor(room, channel) {
    this.room = room;
    this.key = String(channel._id);
    this.state = engine.createTable(channel.gameKind, channel.maxUsers);
    this.pack = getPack(channel.gameKind);
    this.schema = this.pack.schema(this.state.capacity);
    this.audio = new TableAudio(room);
    this.chain = Promise.resolve();
    this.views = new Map();
    this.receipts = new Map();
    this.stored = false;
    this.idleUntil = 0;
  }

  async restore() {
    const doc = await Snapshot.findOne({ _id: this.key, expiresAt: { $gt: new Date() } }).select('+state').lean();
    if (!doc) return;
    const previous = doc.state;
    if (previous.kind !== this.state.kind || previous.version !== this.state.version ||
        previous.capacity !== this.state.capacity || !engine.active(previous)) {
      await Snapshot.deleteOne({ _id: this.key });
      return;
    }
    this.state = previous;
    this.stored = true;
    this.idleUntil = Date.now() + GRACE;
    this.state.pausedAt ??= Date.now();
    for (const s of this.state.seats) this.pack.disconnect?.(this.state, s.no);
    this.schedule();
  }

  context() {
    const online = new Set();
    const voice = new Set();
    const muted = new Set();
    for (const [sid, { userId }] of this.room.users) {
      if (!this.room.io.sockets.sockets.has(sid)) continue;
      online.add(userId);
      if (this.room.getProducersForUser(sid).length) voice.add(userId);
      if (isUserMuted(this.room.roomId, userId)) muted.add(userId);
    }
    return { online, voice, muted };
  }

  summary() {
    const s = this.state;
    return { kind: s.kind, size: s.options.size, taken: s.seats.length,
      practice: s.seats.some(p => p.bot), status: s.phase === 'lobby' ? 'open' : s.phase === 'end' ? 'end' : 'playing' };
  }

  get locked() {
    return this.state.phase !== 'lobby' || this.state.seats.length >= this.state.options.size;
  }

  send(sid, context, force = false) {
    const socket = this.room.io.sockets.sockets.get(sid);
    const userId = this.room.getUser(sid)?.userId;
    if (!socket || !userId) return;
    const view = engine.project(this.state, userId, context);
    if (!view) return;
    view.roomId = this.room.roomId;
    view.audio = this.audio.view(userId);
    // Skip unchanged projections: an observer cannot time other players'
    // checks, ballots, role confirmations or invitations via state events.
    const signature = JSON.stringify(view);
    if (!force && this.views.get(sid) === signature) return;
    const includeSchema = force || !this.views.has(sid) || view.phase === 'lobby';
    this.views.set(sid, signature);
    socket.emit('game:state', { ...view, now: Date.now(), schema: includeSchema ? this.schema : undefined });
  }

  publish() {
    if (this.closed) return;
    const context = this.context();
    for (const sid of this.views.keys()) if (!this.room.users.has(sid)) this.views.delete(sid);
    for (const sid of this.room.users.keys()) this.send(sid, context);
    const summary = JSON.stringify(this.summary());
    if (summary !== this.lastSummary) {
      this.lastSummary = summary;
      broadcastAllRoomOnlineCounts(this.room.io);
    }
  }

  async persist(next) {
    if (engine.active(next) && next.phase !== 'countdown') {
      await Snapshot.updateOne({ _id: this.key }, { $set: {
        state: next, expiresAt: new Date(Date.now() + LIFETIME),
      } }, { upsert: true });
      this.stored = true;
    } else if (this.stored) {
      await Snapshot.deleteOne({ _id: this.key });
      this.stored = false;
    }
  }

  // Do not spend an entire speaking turn waiting for an empty chair.
  // A returning player keeps the rest of the original turn if still current.
  adjustSpeaker(next, online) {
    if (!next.speaker || !online.size) return;
    const speaker = next.seats.find(s => s.no === next.speaker);
    if (!speaker || speaker.bot) return;
    if (online.has(speaker.userId)) {
      if (next.speakerUntil) next.until = next.speakerUntil;
      delete next.speakerUntil;
    } else if (!next.speakerUntil && next.until > Date.now() + OFFLINE_TURN) {
      next.speakerUntil = next.until;
      next.until = Date.now() + OFFLINE_TURN;
    }
  }

  async commit(next) {
    const tickets = new Map();
    if (this.state.id !== next.id) {
      for (const s of engine.occupied(next)) tickets.set(s.userId, issueTicket(s));
    }
    this.adjustSpeaker(next, this.context().online);
    const routes = routesFor(next);
    await this.audio.fence(routes);
    try {
      await this.persist(next);
    } catch (error) {
      // The old stage stays authoritative. Leave any revoked grants closed
      // until persistence works again, especially across a private boundary.
      this.publish();
      throw error;
    }
    if (this.state.id !== next.id) this.receipts.clear();
    this.state = next;
    await this.audio.install(routes);
    if (tickets.size) {
      for (const [sid, user] of this.room.users) {
        const key = tickets.get(user.userId);
        if (key) this.room.io.sockets.sockets.get(sid)?.emit('game:seat', { roomId: this.room.roomId, key });
      }
    }
    this.publish();
  }

  async advanceIfDue() {
    const now = Date.now();
    if (this.idleUntil) {
      if (this.idleUntil <= now) {
        await this.commit(engine.createTable(this.state.kind, this.state.capacity));
        this.idleUntil = 0;
      }
      return;
    }
    if (engine.nextWake(this.state) > now) return;
    const next = structuredClone(this.state);
    engine.tick(next, now, this.context());
    await this.commit(next);
  }

  schedule() {
    clearTimeout(this.timer);
    const due = this.idleUntil || engine.nextWake(this.state);
    if (this.closed || !Number.isFinite(due)) return;
    this.timer = setTimeout(() => {
      this.enqueue().catch(error => console.error('[Game] Timer failed', error.name));
    }, Math.max(1, due - Date.now(), (this.retryAt || 0) - Date.now()));
    this.timer.unref();
  }

  enqueue(job) {
    const turn = this.chain.then(async () => {
      check(!this.closed && !this.room.deleting, '游戏桌已关闭');
      try {
        await this.advanceIfDue();
        return await job?.();
      } catch (error) {
        if (!(error instanceof GameError)) this.retryAt = Date.now() + 2500;
        throw error;
      } finally { this.schedule(); }
    });
    this.chain = turn.catch(() => {});
    return turn;
  }

  // Admit only after room-level password, invitation, capacity and kick
  // checks. A ticket is a single-seat proof, never a site/admin login.
  join(conn, ticket, attach) {
    return this.enqueue(async () => {
      const next = structuredClone(this.state);
      let previous = engine.member(next, conn.userId);
      if (!previous && typeof ticket === 'string' && /^[\w-]{43}$/.test(ticket)) {
        const proof = hash(ticket);
        previous = next.seats.find(s => !s.bot && s.ticket === proof);
        check(!previous || !this.context().online.has(previous.userId), '该座位仍在线');
      }
      const displaced = previous?.userId;
      const player = engine.enter(next, conn, previous);
      const key = issueTicket(player);
      if (!attach(displaced)) return;
      if (displaced && displaced !== conn.userId) {
        const prior = this.room.mutes.get(displaced);
        const remaining = prior && prior.expiresAt - Date.now();
        if (remaining > 0 && prior.expiresAt > (this.room.mutes.get(conn.userId)?.expiresAt || 0)) {
          muteUsers(this.room.roomId, [conn.userId], prior.byAdmin, remaining);
          this.room.io.to(this.room.roomId).emit('user:server-muted-list', { muted: getMutedList(this.room.roomId) });
        }
      }
      if (this.idleUntil && next.until) {
        const now = Date.now();
        next.until = now + Math.max(15000, (next.speakerUntil || next.until) - (next.pausedAt || now));
        delete next.speakerUntil;
        delete next.pausedAt;
      }
      await this.commit(next);
      this.idleUntil = 0;
      const socket = this.room.io.sockets.sockets.get(conn.socketId);
      if (socket && this.room.getUser(conn.socketId)?.userId === conn.userId) {
        socket.emit('game:seat', { roomId: this.room.roomId, key });
        this.send(conn.socketId, this.context(), true);
      }
    });
  }

  command(socket, conn, data) {
    return this.enqueue(async () => {
      check(this.room.getUser(socket.id)?.userId === conn.userId && socket.connected &&
        conn.currentRoom === this.room.roomId && data.roomId === conn.currentRoom, '频道已变化');
      check(typeof data.nonce === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(data.nonce), '请求编号无效');
      const key = conn.userId + '/' + data.nonce;
      if (this.receipts.has(key)) {
        this.send(socket.id, this.context(), true);
        return;
      }
      const next = structuredClone(this.state);
      engine.act(next, conn.userId, data, Date.now(), this.context());
      await this.commit(next);
      this.receipts.set(key, true);
      if (this.receipts.size > 256) this.receipts.delete(this.receipts.keys().next().value);
    });
  }

  presence() {
    if (!this.closed) this.publish();
  }

  restrict(userId) {
    return this.enqueue(async () => {
      const next = structuredClone(this.state);
      const seat = engine.member(next, userId);
      if (!seat || !this.pack.disconnect) return;
      this.pack.disconnect(next, seat.no);
      if (!isDeepStrictEqual(next, this.state)) await this.commit(next);
    });
  }

  lost(userId, reason) {
    if (this.closed) return;
    this.enqueue(async () => {
      const context = this.context();
      const next = structuredClone(this.state);
      if (!engine.member(next, userId)) return;
      const leave = reason === 'leave' || reason === 'disconnect';
      if (leave && context.online.has(userId)) return;
      engine.departure(next, userId, Date.now(), context, leave);
      if (!context.online.size && reason === 'leave') {
        await this.commit(engine.createTable(next.kind, next.capacity));
        this.idleUntil = 0;
        return;
      }
      if (!context.online.size && engine.active(next)) {
        next.pausedAt ??= Date.now();
        this.idleUntil ||= Date.now() + GRACE;
      }
      this.adjustSpeaker(next, context.online);
      if (isDeepStrictEqual(next, this.state)) return this.publish();
      await this.commit(next);
    }).catch(error => {
      if (!this.closed) console.error('[Game] Departure failed', error.name);
    });
  }

  async dispose(discard = false) {
    this.closed = true;
    clearTimeout(this.timer);
    await this.chain;
    this.views.clear();
    this.receipts.clear();
    this.audio.routes.clear();
    if (discard && this.stored) {
      await Snapshot.deleteOne({ _id: this.key }).catch(error =>
        console.error('[Game] Snapshot cleanup failed', error.name));
    }
  }
}

module.exports = { Table };
