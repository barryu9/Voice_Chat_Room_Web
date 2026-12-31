// The SFU, browser and driver run on one host. Wall-clock timestamps can be
// compared across these processes. No raw signals, credentials or audio logged.
export async function traceMicrophone(page, serverSocket, info) {
  const events = [];
  const record = (name, muted, seq) => events.push([Date.now(), name, muted, seq]);
  serverSocket.prependAny((event, payload) => {
    if (event === 'user:mute-self') record('server receive', payload.muted, payload.sequence);
  });
  serverSocket.onAnyOutgoing((event, payload) => {
    if (event === 'self:muted' && payload.userId === info.userId) record('server broadcast', payload.muted);
  });
  for (const op of ['pause', 'resume']) {
    const original = info.instance[op].bind(info.instance);
    info.instance[op] = async () => {
      record('worker request', op === 'pause');
      try {
        await original();
        record('worker complete', info.instance.paused);
      } catch (error) {
        record('worker error', error.name);
        throw error;
      }
    };
  }
  info.instance.observer.once('close', () => record('producer closed'));
  await page.evaluate(async () => {
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    const { useUserStore } = await import('/src/stores/userStore.ts');
    const socket = (await import('/src/services/socketService.ts')).getSocket();
    window.micTrace = [];
    const add = (name, value, seq) => window.micTrace.push([Date.now(), name, value, seq]);
    socket.onAnyOutgoing((event, data) => {
      if (event === 'user:mute-self') add('client send ' + socket.io.engine.transport.name, data.muted, data.sequence);
    });
    socket.onAny((event, data) => {
      if (data?.userId !== useUserStore.getState().userId) return;
      if (event === 'self:muted') add('client notice', data.muted);
      else if (['user:server-muted','user:server-unmuted','temp-muted'].includes(event)) add(event);
    });
    socket.on('disconnect', reason => add('disconnect', reason));
    useMediaStore.subscribe((s, previous) => {
      if (s.micOpening !== previous.micOpening) add('client pending', s.micOpening);
      if (s.isMicMuted !== previous.isMicMuted) add('client mic', s.isMicMuted);
      if (s.producer !== previous.producer) add('client producer changed');
    });
  });
  return async () => {
    const client = await page.evaluate(() => window.micTrace);
    const all = [...client, ...events].sort((a,b) => a[0] - b[0]);
    // The moderation loop waits for a fresh RTP sample before each new
    // command. Count a retransmission once and pair only completed stages.
    const unique = rows => rows.filter((row, i) => rows.findIndex(other => other[3] === row[3]) === i);
    const outbound = client.filter(([, key, flag]) => key.startsWith('client send') && flag === false);
    const sent = unique(outbound);
    const stage = name => events.filter(([, key, flag]) => key === name && flag === false);
    const received = unique(stage('server receive'));
    const issued = stage('worker request');
    const applied = stage('worker complete');
    const opened = client.filter(([, key, flag]) => key === 'client mic' && flag === false);
    const maxTime = (from, to) => Math.max(0, ...to.slice(0, from.length).map(([end], i) => end - from[i][0]));
    console.log('Mic timing', JSON.stringify({ sent: sent.length, retries: outbound.length - sent.length,
      resumes: applied.length, opened: opened.length, maxSignalingMs: maxTime(sent, received),
      maxWorkerMs: maxTime(issued, applied), maxTotalMs: maxTime(sent, applied), maxOpenMs: maxTime(sent, opened),
      paused: info.instance.paused, closed: info.instance.closed }));
    console.log('Mic trace', JSON.stringify(all.slice(-27).map(([t,...rest]) => [t - all[0][0], ...rest])));
  };
}
