import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';

const fixture = await openBrowser();
const errors = [];
try {
  const page = await fixture.browser.newPage({ ignoreHTTPSErrors:true, serviceWorkers:'block', isMobile:true, hasTouch:true, viewport:{width:390,height:844} });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/test-clock', route => route.fulfill({ contentType:'text/html', body:'<body></body>' }));
  await page.goto(fixture.origin + '/test-clock');
  const results = await page.evaluate(async () => {
    const audio = await import('/src/services/audioService.ts');
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
    const fundamental = 192;
    // A voiced, time-varying test signal. A pure sine is suppressed as noise.
    async function makeInput(sampleRate) {
      const ctx = new AudioContext({sampleRate});
      await ctx.resume();
      const input = ctx.createMediaStreamDestination();
      input.channelCount = 1;
      const voice = ctx.createBuffer(1,sampleRate,sampleRate);
      const data = voice.getChannelData(0);
      for (let i=0; i<data.length; i++) {
        const angle = 2*Math.PI*i/sampleRate;
        const phase = fundamental*angle;
        data[i] = (.09+.04*Math.sin(angle*4)) * (Math.sin(phase)+.46*Math.sin(phase*2)+
          .3*Math.sin(phase*5)+.22*Math.sin(phase*9)+.18*Math.sin(phase*12));
      }
      const source = ctx.createBufferSource();
      source.buffer = voice;
      source.loop = true;
      source.connect(input);
      source.start();
      return {ctx,stream:input.stream};
    }
    const chain = await audio.initAudioContext();
    const summary = [];
    let last;
    let analyser;
    let output;
    for (const rate of [48000,16000,24000,44100,48000]) {
      const source = await makeInput(rate);
      if (!last) {
        await audio.setupLocalAudioGraph(source.stream);
        output = audio.getProcessedStream().getAudioTracks()[0];
        analyser = chain.createAnalyser();
        analyser.fftSize = 8192;
        analyser.smoothingTimeConstant = 0;
        chain.createMediaStreamSource(audio.getProcessedStream()).connect(analyser);
      } else {
        if (!await audio.replaceMicInput(source.stream,audio.getMicTrack())) throw new Error('replacement failed');
        await last.ctx.close();
      }
      last = source;
      if (audio.getProcessedStream().getAudioTracks()[0]!==output) throw new Error('changed producer track');
      for (const enable of [false,true]) {
        if (!await audio.toggleNoiseSuppressor(enable) ||
            useMediaStore.getState().noiseStatus !== (enable ? 'running' : 'idle')) {
          throw new Error('Unexpected denoiser state at ' + rate);
        }
        await sleep(340);
        const bins = new Float32Array(analyser.frequencyBinCount);
        const hz = chain.sampleRate/analyser.fftSize;
        const peaks = [];
        for (let i=0;i<18;i++) {
          await sleep(65);
          analyser.getFloatFrequencyData(bins);
          let best = Math.floor(110/hz);
          for(let j=best+1;j<=Math.ceil(300/hz);j++) if (bins[j]>bins[best]) best = j;
          if (bins[best]>-76) peaks.push(+(best*hz).toFixed(2));
        }
        summary.push({input:rate, graph:chain.sampleRate, noise:useMediaStore.getState().noiseStatus,
          frames:peaks.length, min:Math.min(...peaks), max:Math.max(...peaks)});
      }
    }
    audio.destroyAudioGraph();
    await last.ctx.close();
    return summary;
  });
  console.table(results);
  assert.deepEqual(errors,[]);
  for (const row of results) {
    assert.ok(row.frames>=14 && row.min>183 && row.max<201, JSON.stringify(row));
  }
} finally {
  await fixture.close();
}
