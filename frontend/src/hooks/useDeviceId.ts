import { preferences } from '../utils/preferences';
import { useCallback } from 'react';
import { useUserStore } from '../stores/userStore';
import { useAdminStore } from '../stores/adminStore';

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return 'device-' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function fallbackId(): string {
  const id = randomId();
  try {
    const stored = preferences.getItem('vc_device_id');
    if (stored && stored.length <= 128) return stored;
    preferences.setItem('vc_device_id', id);
  } catch {
    // Private browsing may only allow an in-memory ID.
  }
  return id;
}

async function resolveDeviceId() {
  try {
    if (import.meta.env.DEV && (preferences.getItem('vc_random_device_id') === 'true' ||
        useAdminStore.getState().config.randomDeviceId)) return randomId();
    const { default: FingerprintJS } = await import('@fingerprintjs/fingerprintjs');
    // The installed v4 browser bundle honors monitoring even though its public
    // LoadOptions definition doesn't list the opt-out.
    const options = { debug: false, monitoring: false };
    const agent = await FingerprintJS.load(options);
    return (await agent.get()).visitorId;
  } catch {
    return fallbackId();
  }
}

// Defer device identification until an explicit login or a remembered visit.
// The server returns a different, site-specific alias for other members.
export function useDeviceId() {
  return useCallback(async () => {
    const current = useUserStore.getState().loginDeviceId;
    if (current) return current;
    const id = await resolveDeviceId();
    useUserStore.getState().setLoginDeviceId(id);
    return id;
  }, []);
}
