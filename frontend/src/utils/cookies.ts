const key = 'vc_nickname';

function removeLegacyCookie() {
  try { document.cookie = key + '=; Max-Age=0; path=/; SameSite=Lax'; } catch { /* Cookies disabled. */ }
}

// Nicknames are a convenience only. They should not be attached to unrelated
// HTTP requests and must never restore a previous role or private room.
export function saveNickname(nickname: string | null): boolean {
  removeLegacyCookie();
  try {
    if (nickname) localStorage.setItem(key, nickname);
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function getSavedNickname(): string | null {
  try {
    const current = localStorage.getItem(key);
    if (current?.trim() && current.length <= 16) return current;
    const legacy = document.cookie.match(/(?:^|;\s*)vc_nickname=([^;]*)/);
    if (!legacy) return null;
    removeLegacyCookie();
    const nickname = decodeURIComponent(legacy[1]).trim();
    if (!nickname || nickname.length > 16) return null;
    saveNickname(nickname);
    return nickname;
  } catch {
    return null;
  }
}
