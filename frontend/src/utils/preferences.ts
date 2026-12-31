// Some privacy modes block the localStorage getter itself. Keep non-sensitive
// preferences available for the current page, including mute across reconnects.
// Login and session data deliberately use separate storage rules.
const temporary = new Map<string, string | null>();

export const preferences = {
  getItem(key: string): string | null {
    if (temporary.has(key)) return temporary.get(key) ?? null;
    try { return localStorage.getItem(key); } catch { return null; }
  },
  setItem(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
      temporary.delete(key);
    } catch {
      temporary.set(key, value);
    }
  },
  removeItem(key: string) {
    try {
      localStorage.removeItem(key);
      temporary.delete(key);
    } catch {
      temporary.set(key, null);
    }
  },
};
