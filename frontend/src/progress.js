// Student progress, saved in this browser's localStorage.
//
// The API doesn't track progress yet, so it lives on the device, keyed by the
// signed-in Onyen so two people sharing a browser keep separate progress. When
// a real /api/progress endpoint exists, only the load/save helpers below need
// to change; the rest of the app just calls the exported functions.
//
// Lifecycle of a module:
//   not started -> in progress (student opens it)
//   in progress -> completed   (scrolls to the end of the lesson text)
//
// Only reaching the end completes a module. Opening the practice quiz does
// not, so a lesson can't be completed without reading down to the bottom.

export const STATUS = {
  NOT_STARTED: 'not_started',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
};

// Whose progress we are reading and writing: set to the signed-in Onyen by
// AuthProvider as soon as the server says who it is, before any page renders.
let owner = 'anonymous';

export function setProgressUser(onyen) {
  owner = onyen || 'anonymous';
}

function storageKey() {
  return `dmra_progress_v2:${owner}`;
}

function load() {
  try {
    return JSON.parse(localStorage.getItem(storageKey())) ?? {};
  } catch {
    return {};
  }
}

function save(all) {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(all));
  } catch {
    /* storage unavailable: progress just won't persist */
  }
}

const EMPTY = { status: STATUS.NOT_STARTED, percent: 0, bestScore: null };

export function getModuleProgress(moduleId) {
  const entry = load()[moduleId];
  if (!entry) return EMPTY;
  return {
    status: entry.status ?? STATUS.NOT_STARTED,
    percent: entry.status === STATUS.COMPLETED ? 100 : (entry.percent ?? 0),
    bestScore: entry.bestScore ?? null,
  };
}

function update(moduleId, change) {
  const all = load();
  const current = all[moduleId] ?? { ...EMPTY };
  const next = change(current);
  if (next !== current) {
    all[moduleId] = next;
    save(all);
  }
}

// The student opened the module. Never moves a completed module backwards.
export function markStarted(moduleId) {
  update(moduleId, (p) =>
    p.status === STATUS.NOT_STARTED ? { ...p, status: STATUS.IN_PROGRESS } : p,
  );
}

// Record how far (0-1) the student has read. Only ever moves forward, and
// never reaches 100: that takes markCompleted, which the lecture page calls
// once the student has actually reached the end of the text.
export function recordReading(moduleId, fraction) {
  const percent = Math.min(
    99,
    Math.round(Math.min(1, Math.max(0, fraction)) * 100),
  );
  update(moduleId, (p) => {
    if (p.status === STATUS.COMPLETED) return p;
    if (p.status === STATUS.IN_PROGRESS && percent <= p.percent) return p;
    return { ...p, status: STATUS.IN_PROGRESS, percent };
  });
}

// Where the reader last was on the module page, as a fraction (0-1) of the
// page's scrollable height. Unlike the reading percent above, this follows the
// reader both ways: scroll back up and it moves back up, so reopening the
// module drops them exactly where they left off. A fraction (not pixels) keeps
// the spot roughly right if the window is resized between visits.
export function getScrollPosition(moduleId) {
  const scroll = load()[moduleId]?.scroll;
  return typeof scroll === 'number' ? Math.min(1, Math.max(0, scroll)) : 0;
}

export function saveScrollPosition(moduleId, fraction) {
  const scroll = Math.round(Math.min(1, Math.max(0, fraction)) * 10000) / 10000;
  update(moduleId, (p) => (p.scroll === scroll ? p : { ...p, scroll }));
}

export function markCompleted(moduleId) {
  update(moduleId, (p) =>
    p.status === STATUS.COMPLETED
      ? p
      : { ...p, status: STATUS.COMPLETED, percent: 100 },
  );
}
