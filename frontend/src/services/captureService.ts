import { useMediaStore } from '../stores/mediaStore';

interface StreamOptions {
  echoCancellation?: boolean;
}

export function getAudioInputConstraints(deviceId?: string, options: StreamOptions = {}): MediaTrackConstraints {
  const media = useMediaStore.getState();
  const echoCancellation = options.echoCancellation ?? media.echoCancellationEnabled;
  const input = deviceId ? { exact: deviceId } : undefined;
  // In compatibility mode the browser owns format negotiation, AEC, NS and gain.
  if (media.headsetCompatibility) return {
    deviceId: input, echoCancellation, noiseSuppression: media.noiseSuppressionEnabled,
    autoGainControl: media.autoGainControlEnabled,
  };
  return {
    deviceId: input,
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
    sampleSize: { ideal: 16 },
    echoCancellation,
    noiseSuppression: false,
    autoGainControl: false,
  };
}

const MIC_TIMEOUT_MS = 20000;

export function getUserAudioStream(deviceId?: string, options: StreamOptions = {}): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) return Promise.reject(new Error('请通过 HTTPS 或 localhost 打开页面'));
  const request = navigator.mediaDevices.getUserMedia({
    audio: getAudioInputConstraints(deviceId, options), video: false,
  });
  // A permission prompt can resolve after our timeout. Always release that stream.
  return new Promise((resolve, reject) => {
    let expired = false;
    const timer = window.setTimeout(() => {
      expired = true;
      reject(new Error('麦克风权限请求超时，请检查浏览器授权'));
    }, MIC_TIMEOUT_MS);
    request.then(stream => {
      window.clearTimeout(timer);
      if (expired) stream.getTracks().forEach(track => track.stop());
      else resolve(stream);
    }, error => {
      window.clearTimeout(timer);
      reject(error);
    });
  });
}
