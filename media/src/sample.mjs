// Made-up numbers for the pictures. The wording comes from src/format.ts.
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const LOCALE = 'en-US';
export const NOW = new Date(2027, 0, 12, 14, 16).getTime(); // A Tuesday, 2:16 PM.

const limit = (key, label, usedPercent, hours, minutes = 0) => ({
  key,
  label,
  usedPercent,
  resetsAt: NOW + hours * HOUR + minutes * MINUTE,
});

const state = (windows) => ({
  windows,
  fetchedAt: NOW - 2 * MINUTE - 5_000,
  checkedAt: NOW,
  nextAllowedAt: 0,
  blockedUntil: 0,
  failures: 0,
  problem: null,
});

// The keys are the ones src/parse.ts gives, which tell the status bar what to list.
const claude = (used) =>
  state([limit('session::', '5 hours', used, 2, 14), limit('weekly_all::', 'Week', 31, 66, 44)]);
const codex = (used) =>
  state([limit('codex:300', '5 hours', used, 3, 39), limit('codex:10080', 'Week', 22, 114, 44)]);

export const NORMAL = { claude: claude(48), codex: codex(36) };
export const YELLOW = { claude: claude(78), codex: codex(36) };
export const RED = { claude: claude(78), codex: codex(92) };
