// localStorage wrapper. Every read is defensive: a corrupt or foreign value
// degrades to "no data" rather than throwing at boot. Falls back to memory when
// storage is unavailable (Safari private mode, file:// quirks).

const PREFIX = 'sudoku.v1.';
const KEYS = {
  save: `${PREFIX}save`,
  theme: `${PREFIX}theme`,
  difficulty: `${PREFIX}difficulty`,
  cursor: `${PREFIX}cursor`,
  best: `${PREFIX}best`,
};

export function createStore(source) {
  // A counter field is only trustworthy as a non-negative finite number;
  // anything else (hand-edited, half-written) degrades to 0, never NaN/undefined
  const sanitizeCount = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  };

  // Write-through overlay: every write lands in `memory` first, so the session
  // reads exactly what it wrote even when the disk write fails (quota, Safari
  // private mode). Reading memory before the source also stops a stale on-disk
  // value from shadowing a fresh in-session write.
  const memory = new Map();
  const backend = {
    get(key) {
      if (memory.has(key)) return memory.get(key);
      try {
        return source.getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      memory.set(key, value);
      try {
        source.setItem(key, value);
      } catch {
        /* quota or disabled storage: in-memory copy still serves this session */
      }
    },
    remove(key) {
      memory.delete(key);
      try {
        source.removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };

  const readJSONCache = new Map();
  const readJSON = (key) => {
    const raw = backend.get(key);
    if (raw === null) {
      readJSONCache.delete(key);
      return null;
    }
    // render() reads the best-times blob twice a frame; only re-parse on change
    const cached = readJSONCache.get(key);
    if (cached && cached.raw === raw) return cached.value;
    try {
      const value = JSON.parse(raw);
      readJSONCache.set(key, { raw, value });
      return value;
    } catch {
      readJSONCache.delete(key);
      backend.remove(key);
      return null;
    }
  };

  return {
    // theme + last difficulty
    getTheme() {
      const value = backend.get(KEYS.theme);
      return value === 'light' || value === 'dark' ? value : null;
    },
    setTheme(theme) {
      backend.set(KEYS.theme, theme);
    },
    /** Drops the override: an absent value means "follow the OS". */
    clearTheme() {
      backend.remove(KEYS.theme);
    },
    getDifficulty() {
      const value = backend.get(KEYS.difficulty);
      return typeof value === 'string' && value.length ? value : null;
    },
    setDifficulty(mode) {
      backend.set(KEYS.difficulty, mode);
    },

    // which puzzle of the tier is next
    getPuzzleIndex(mode) {
      const cursor = readJSON(KEYS.cursor);
      const n = cursor && Number(cursor[mode]);
      return Number.isInteger(n) && n >= 0 ? n : 0;
    },
    setPuzzleIndex(mode, index) {
      // readJSON hands back any parsed JSON: a hand-edited primitive (5, "x",
      // true) would throw on property assignment in strict mode, and an array
      // silently drops named props on stringify — both degrade to "no cursor"
      const cursor = readJSON(KEYS.cursor);
      const base = cursor && typeof cursor === 'object' && !Array.isArray(cursor) ? cursor : {};
      base[mode] = index;
      backend.set(KEYS.cursor, JSON.stringify(base));
    },

    // in-progress game — one slot per puzzle key, so switching tiers or to the
    // daily never overwrites another game's progress
    saveGame(data) {
      const key = data && data.key;
      if (typeof key !== 'string' || key.length === 0) return;
      backend.set(`${KEYS.save}.${key}`, JSON.stringify(data));
    },
    loadSave(key) {
      const data = readJSON(`${KEYS.save}.${key}`);
      if (data && data.key === key) return data;
      // one-time pickup of the old single-slot layout
      const legacy = readJSON(KEYS.save);
      if (legacy && legacy.key === key) {
        backend.set(`${KEYS.save}.${key}`, JSON.stringify(legacy));
        backend.remove(KEYS.save);
        return legacy;
      }
      return null;
    },
    clearSave(key) {
      backend.remove(`${KEYS.save}.${key}`);
    },
    /** The exact storage slot a save key lives in (for cross-tab listeners). */
    saveSlotKey(key) {
      return `${KEYS.save}.${key}`;
    },
    /**
     * Adopts a save another tab wrote to this puzzle's slot. `raw` is the
     * storage event's value - the winning write itself - because reading
     * through `backend.get` would serve this session's own last autosave out
     * of the write-through overlay, which is the exact clobber the cross-tab
     * listener exists to end. The adopted value replaces the local copy, so
     * later reads and saves in this session continue from it.
     */
    adoptSave(key, raw) {
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        return null;
      }
      if (!data || data.key !== key) return null;
      const slot = `${KEYS.save}.${key}`;
      memory.set(slot, raw);
      readJSONCache.set(slot, { raw, value: data });
      return data;
    },
    /**
     * Drops daily save slots older than `keepDays`. A fresh daily:YYYY-MM-DD
     * slot appears every day and nothing else ever removes it, so without this
     * the bank grows ~365 keys a year until the quota fills and saves stop
     * persisting. Date strings compare lexically; anything unparsable stays.
     */
    pruneOldDailySaves(keepDays = 7, now = new Date()) {
      const cutoff = new Date(now.getTime());
      cutoff.setDate(cutoff.getDate() - keepDays);
      const stamp = (d) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const prefix = `${KEYS.save}.daily:`;
      const staleDate = (key) =>
        typeof key === 'string' &&
        key.startsWith(prefix) &&
        /^\d{4}-\d{2}-\d{2}$/.test(key.slice(prefix.length)) &&
        key.slice(prefix.length) < stamp(cutoff);
      const stale = new Set();
      // Enumeration is not part of the Storage contract: a source that throws
      // on `length` or `key()` must not take the boot down with it.
      try {
        for (let i = 0; i < (Number(source?.length) || 0); i++) {
          const key = typeof source.key === 'function' ? source.key(i) : null;
          if (staleDate(key)) stale.add(key);
        }
      } catch {
        /* no enumeration available: the memory scan below still runs */
      }
      // and scan the write-through overlay too: a daily slot whose disk write
      // failed (quota, Safari private mode) is invisible above but still ours
      for (const key of memory.keys()) {
        if (staleDate(key)) stale.add(key);
      }
      // remove after the scan: deleting mid-scan shifts source indices and skips keys
      for (const key of stale) backend.remove(key);
    },

    // best times per difficulty ('daily' included)
    /**
     * The best board, sanitized: an entry with a non-numeric or negative time
     * is dropped rather than trusted, because one hand-edited or half-written
     * record would otherwise render as `NaN:NaN` and stand as a time no real
     * solve could beat. Companions are sanitized too: a record with a real
     * time but corrupt mistakes/hints keeps the time and zeroes the counts,
     * rather than rendering `undefined` in the table. Copies travel out, so a
     * caller cannot rewrite history through the parsed-value cache.
     */
    getAllBest() {
      const best = readJSON(KEYS.best);
      if (!best || typeof best !== 'object') return {};
      const clean = {};
      for (const [mode, entry] of Object.entries(best)) {
        if (entry && Number.isFinite(entry.timeMs) && entry.timeMs >= 0) {
          clean[mode] = {
            ...entry,
            mistakes: sanitizeCount(entry.mistakes),
            hints: sanitizeCount(entry.hints),
          };
        }
      }
      return clean;
    },
    getBest(mode) {
      const entry = this.getAllBest()[mode];
      return entry && Number.isFinite(entry.timeMs) ? entry : null;
    },
    /** Keeps the fastest time; mistakes/hints travel with the record. */
    recordBest(mode, { timeMs, mistakes, hints }) {
      const all = this.getAllBest();
      const previous = all[mode];
      // a clock step can hand us junk: never store, and never let it stand as
      // the record a later solve must beat
      if (!Number.isFinite(timeMs) || timeMs < 0) return { isRecord: false, best: previous ?? null };
      const isRecord = !previous || timeMs < previous.timeMs;
      if (isRecord) {
        // `all` is the sanitized copy, so this write also purges the corrupt
        // entries it dropped
        all[mode] = { timeMs, mistakes: sanitizeCount(mistakes), hints: sanitizeCount(hints) };
        backend.set(KEYS.best, JSON.stringify(all));
      }
      return { isRecord, best: all[mode] };
    },
  };
}
