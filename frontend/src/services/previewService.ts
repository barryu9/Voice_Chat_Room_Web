import * as Tone from 'tone';
import { getUserAudioStream } from './captureService';
import { VOICE_PRESETS } from '../utils/voicePresets';
import { getMicTrack, initAudioContext } from './audioService';

const stopTracks = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop());

export async function recordSample(signal: AbortSignal, onStart: () => void): Promise<AudioBuffer> {
  if (typeof MediaRecorder === 'undefined') throw new Error('浏览器不支持录音');
  const ctx = await initAudioContext();
  signal.throwIfAborted();
  // A clone can be stopped without disturbing the microphone feeding the call.
  const current = getMicTrack();
  const stream = current?.readyState === 'live' ? new MediaStream([current.clone()])
    : await getUserAudioStream(localStorage.getItem('vc_selected_input') || undefined);
  try {
    signal.throwIfAborted();
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const blob = await new Promise<Blob>((resolve, reject) => {
      const stop = () => {
        if (recorder.state !== 'inactive') recorder.stop();
        stopTracks(stream);
      };
      const cleanup = () => {
        signal.removeEventListener('abort', cancel);
        window.clearTimeout(timer);
      };
      const cancel = () => {
        cleanup();
        stop();
        reject(signal.reason);
      };
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = () => {
        cleanup();
        resolve(new Blob(chunks, { type: recorder.mimeType }));
      };
      recorder.onerror = () => {
        cleanup();
        reject(new Error('录音失败'));
      };
      recorder.start();
      const timer = window.setTimeout(stop, 5000);
      signal.addEventListener('abort', cancel, { once: true });
      onStart();
    });
    signal.throwIfAborted();
    if (!blob.size) throw new Error('未录到声音');
    return await ctx.decodeAudioData(await blob.arrayBuffer());
  } finally {
    stopTracks(stream);
  }
}

export async function playSample(buffer: AudioBuffer, gain: number, presetId: string | undefined, signal: AbortSignal) {
  const ctx = await initAudioContext();
  signal.throwIfAborted();
  const source = ctx.createBufferSource();
  const volume = ctx.createGain();
  const nodes: Tone.ToneAudioNode[] = [];
  const stop = () => source.stop();
  try {
    source.buffer = buffer;
    volume.gain.value = gain;
    source.connect(volume);
    const preset = presetId && VOICE_PRESETS[presetId];
    if (preset) {
      const input = new Tone.Gain(1);
      const output = new Tone.Gain(1);
      nodes.push(input, ...preset.factory(), output);
      for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
      volume.connect(input.input);
      output.output.connect(ctx.destination);
    } else volume.connect(ctx.destination);

    await new Promise<void>(resolve => {
      source.onended = () => resolve();
      source.start();
      signal.addEventListener('abort', stop, { once: true });
    });
  } finally {
    signal.removeEventListener('abort', stop);
    source.disconnect();
    volume.disconnect();
    for (const node of nodes) node.dispose();
  }
}
