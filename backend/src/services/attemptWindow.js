// Bound memory even when many distinct guest IDs are supplied. Counters live
// outside Socket.IO sessions so reconnecting cannot reset the window.
function createAttemptWindow(limit, windowMs, capacity = 4096) {
  const counters = new Map();
  function current(key, now) {
    const item = counters.get(key);
    if (item?.until > now) return item;
    counters.delete(key);
    return null;
  }

  function remaining(key, now = Date.now()) {
    const item = current(key, now);
    if (item) return item.count >= limit ? Math.ceil((item.until - now) / 1000) : 0;
    if (counters.size >= capacity) {
      // Fixed windows are inserted in expiration order.
      for (const [id, entry] of counters) {
        if (entry.until > now) break;
        counters.delete(id);
      }
      if (counters.size >= capacity) return Math.ceil((counters.values().next().value.until - now) / 1000);
    }
    return 0;
  }

  function record(key, now = Date.now()) {
    const wait = remaining(key, now);
    if (wait) return wait;
    const item = counters.get(key) || { count: 0, until: now + windowMs };
    item.count++;
    counters.set(key, item);
    return remaining(key, now);
  }

  return { remaining, record, clear: key => counters.delete(key) };
}

module.exports = { createAttemptWindow };
