const key = 'vc_nickname';
const expires = 'vc_nickname_expires';
const rememberFor = 30 * 24 * 60 * 60 * 1000;

export function removeLegacyCookie() {
  try { document.cookie = key + '=; Max-Age=0; path=/; SameSite=Lax'; } catch { /* Cookies disabled. */ }
}

function validNickname(value: string | null) {
  const name = value?.trim();
  return name && name.length <= 16 ? name : null;
}

// Old releases saved this cookie automatically. Prefill it once, but never
// infer permission to sign in or identify this device from an old cookie.
export function readLegacyNickname(): string | null {
  try {
    const legacy = document.cookie.match(/(?:^|;\s*)vc_nickname=([^;]*)/);
    return legacy ? validNickname(decodeURIComponent(legacy[1])) : null;
  } catch {
    return null;
  }
}

// Only an explicit choice can restore the nickname, never a role or a room.
export function saveNickname(nickname: string | null): boolean {
  removeLegacyCookie();
  try {
    // Invalidate the previous visitor before any fallible quota writes.
    // Publish an expiry only after the corresponding name has been stored.
    localStorage.removeItem(expires);
    localStorage.removeItem(key);
    if (nickname) {
      localStorage.setItem(key, nickname);
      try {
        localStorage.setItem(expires, String(Date.now() + rememberFor));
      } catch {
        localStorage.removeItem(key);
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function getSavedNickname(): string | null {
  try {
    const current = localStorage.getItem(key);
    if (!current) return null;
    const until = Number(localStorage.getItem(expires));
    const name = validNickname(current);
    if (name && Number.isFinite(until) && Date.now() < until) return name;
    saveNickname(null);
  } catch { /* Storage disabled. */ }
  return null;
}
