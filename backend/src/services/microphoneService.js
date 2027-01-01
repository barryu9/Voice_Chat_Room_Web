const { isUserMuted } = require('./muteService');
const { broadcastAllRoomOnlineCounts } = require('../mediasoup/roomManager');
const { broadcastOnlineUsers } = require('../socket/handlers/connection');
const { EVENTS } = require('../socket/events');

const controls = new WeakMap();
const WORKER_TIMEOUT_MS = 6000;

function live(room, info) {
  return !info.instance.closed && room.getProducer(info.instance.id) === info;
}

function stopVoice(room, info) {
  if (live(room, info) && room.closeVoice(info.socketId, 'mic-error')) {
    broadcastAllRoomOnlineCounts(room.io);
    broadcastOnlineUsers(room.io);
  }
}

// One worker operation per producer at a time. A newer intent replaces the
// target while we wait. Never publish an intermediate, already revoked resume.
async function reconcile(room, info, control, publish) {
  const producer = info.instance;
  let failures = 0;
  let requireConfirmation = false;
  while (live(room, info)) {
    if (isUserMuted(room.roomId, info.userId) ||
        (room.table && !room.table.audio.permits(info.userId, control.grant))) control.target = true;
    const muted = control.target;
    if (!requireConfirmation && producer.paused === muted) {
      const changed = info.selfMuted !== muted;
      info.selfMuted = muted;
      if (publish && changed) {
        const event = { userId: info.userId, deviceId: info.deviceId, muted };
        if (room.table) room.table.audio.publish(info.userId, EVENTS.SERVER.SELF_MUTED, event);
        else room.broadcast(room.roomId, EVENTS.SERVER.SELF_MUTED, event);
      }
      return;
    }

    let timer;
    let timedOut = false;
    try {
      // A wedged worker cannot safely be raced by a second command. Tear
      // down only this voice session if its state can no longer be proven.
      await Promise.race([
        muted ? producer.pause() : producer.resume(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            reject(new Error('Microphone operation timed out'));
          }, WORKER_TIMEOUT_MS);
          timer.unref();
        }),
      ]);
      if (producer.paused !== muted) throw new Error('Microphone state not applied');
      requireConfirmation = false;
      failures = 0;
    } catch (error) {
      if (timedOut) stopVoice(room, info);
      if (!live(room, info)) throw error;
      console.warn('[Media] Microphone', muted ? 'pause' : 'resume', error.message);
      // A rejected operation may have reached the worker. Explicitly confirm
      // pause on cancellation or after one failed retry, even if cached as paused.
      requireConfirmation = true;
      if (control.target !== muted) failures = 0;
      else if (++failures >= 2) {
        if (muted) {
          stopVoice(room, info);
          throw error;
        }
        control.target = true;
        failures = 0;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Voice session ended');
}

async function applyMicrophone(room, info, muted, { sequence, publish = true, grant } = {}) {
  if (!live(room, info)) throw new Error('Voice session ended');
  // The route is revoked before the next game snapshot reaches the browser.
  // Distinguish that boundary from a failed operation or moderator mute.
  const expired = () => room.table && !muted && !room.table.audio.permits(info.userId, grant);
  const refused = () => ({ producerId:info.instance.id, sequence, muted:true, restricted:true, expiredGrant:true });
  if (expired()) return refused();
  let control = controls.get(info);
  if (!control) {
    control = { sequence: 0, target: true };
    controls.set(info, control);
  }
  if (sequence !== undefined && (!Number.isSafeInteger(sequence) || sequence < 1 || sequence < control.sequence ||
    (sequence === control.sequence && muted !== control.requested))) throw new Error('Invalid microphone sequence');

  // A repeated ACK request observes the original operation. It cannot undo
  // an intervening moderator mute, including a one-shot mute.
  if (sequence === undefined || sequence > control.sequence) {
    if (sequence !== undefined) {
      control.sequence = sequence;
      control.requested = muted;
    }
    info.muted = isUserMuted(room.roomId, info.userId);
    control.grant = grant;
    control.target = muted || info.muted;
    if (!control.running) {
      control.running = Promise.resolve().then(async () => {
        try {
          // Even a no-op yields to the microtask queue. Check for a new
          // target and retire this runner in the same synchronous turn.
          do {
            await reconcile(room, info, control, publish);
          } while (control.target !== info.selfMuted);
        } finally {
          control.running = null;
        }
      });
    }
  }
  await control.running;
  if (!live(room, info)) throw new Error('Voice session ended');
  if (expired()) return refused();
  return { producerId: info.instance.id, sequence, muted: info.selfMuted, restricted: info.muted };
}

module.exports = { applyMicrophone };
