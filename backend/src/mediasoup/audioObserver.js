const { EVENTS } = require('../socket/events');

async function createAudioLevelObserver(router, roomId, io) {
  let observedRoomId = roomId;
  const audioLevelObserver = await router.createAudioLevelObserver({
    // The room limit is 100. Never let three loud voices hide another talker.
    maxEntries: 100,
    threshold: -65,
    interval: 200,
  });

  audioLevelObserver.on('volumes', (volumes) => {
    const { getRoom } = require('./roomManager');
    const room = getRoom(observedRoomId);
    if (!room) return;
    const speakers = [];
    let deviceId;
    for (const { producer, volume: level } of volumes) {
      const info = room.getProducer(producer.id);
      if (!info || info.instance.paused || info.selfMuted) continue;
      if (!speakers.length) deviceId = info.deviceId;
      speakers.push({ userId: info.userId, level, isSpeaking: level > -55 });
    }
    if (!speakers.length) return;
    if (room.table) {
      for (const [sid, listener] of room.users) {
        const visible = speakers.filter(s => room.table.audio.canHear(s.userId, listener.userId));
        if (!visible.length) continue;
        io.sockets.sockets.get(sid)?.volatile.emit(EVENTS.SERVER.ACTIVE_SPEAKER, {
          roomId: observedRoomId, ...visible[0], speakers: visible,
        });
      }
      return;
    }
    // One expendable update per observation, even with many simultaneous
    // speakers. Retain the strongest speaker's fields for old clients.
    io.to(observedRoomId).volatile.emit(EVENTS.SERVER.ACTIVE_SPEAKER, {
      roomId: observedRoomId, deviceId, ...speakers[0], speakers,
    });
  });

  audioLevelObserver.setRoomId = (nextRoomId) => {
    observedRoomId = nextRoomId;
  };

  return audioLevelObserver;
}

module.exports = { createAudioLevelObserver };
