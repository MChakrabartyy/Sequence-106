// Every limit in one place. The website shows these numbers, the server enforces
// them, and together they keep the whole service inside free hosting.
const MB = 1_000_000;
const DAY = 86_400_000;

export const LIMITS = {
  /** As sent or stored. One stored row holds at most 2 MB. */
  packedBytes: 1.5 * MB,
  /** Unpacked, checked on the server. */
  plainBytes: 16 * MB,
  /** The engine cannot go past this. Many tiny messages need far more memory than their text. */
  engineMemory: 64 * 1024 * 1024,
  /** Unpacked, checked in the visitor's own browser. */
  browserBytes: 100 * MB,
  /** Pasted into an AI assistant. */
  pastedBytes: 200_000,

  recordingsEach: 20,
  storedBytesEach: 15 * MB,
  keysEach: 5,
  /** Everything stored by everyone. */
  storedBytesTotal: 400 * MB,

  keepMs: 30 * DAY,
  keepSharedMs: 180 * DAY,

  /** Requests of any kind from one visitor in one minute. */
  requestsEachMinute: 100,
  /** How often a day, for one visitor and for everyone together. */
  rates: {
    request: { each: 1_000, total: 10_000 },
    check: { each: 200, total: 2_000 },
    save: { each: 20, total: 300 },
    workspace: { each: 5, total: 200 },
  },
} as const;

export type Rate = keyof typeof LIMITS.rates;
