// all title requests go through here. tabs share one cache and one request count

const API_URL = "https://api.vndb.org/kana/vn";
const FIELDS = "id, title, screenshots{url, dims, thumbnail, thumbnail_dims, sexual, violence, votecount}";

const SAVE_FOR_MS = 24 * 60 * 60 * 1000;
const SAVE_VERSION = 1; // bump when FIELDS changes
const CLEANUP_EVERY_MS = 6 * 60 * 60 * 1000;

// vndb allows 200 requests per 5 min, see https://api.vndb.org/kana#usage-terms
const LIMIT_WINDOW_MS = 5 * 60 * 1000;
const LIMIT_REQUESTS = 200;
const BATCH_SIZE = 50; // titles per request. vndb allows 100, but smaller ones are easier on their server
// preloading slows down, then stops, at these counts so hovering always has requests left
const PRELOAD_FREELY_BELOW = 0.5 * LIMIT_REQUESTS;
const PRELOAD_SLOWLY_BELOW = 0.8 * LIMIT_REQUESTS;
const SLOW_PRELOAD_GAP_MS = 10 * 1000;
// wait after a "too many requests", doubles each time
const FIRST_PAUSE_MS = 30 * 1000;
const LONGEST_PAUSE_MS = 5 * 60 * 1000;

// "vn:v123" -> { version, savedAt, vn }, vn is null if vndb doesn't have it

const memory = new Map();

const storageKey = (id) => `vn:${id}`;

function isFresh(entry) {
  return entry?.version === SAVE_VERSION && Date.now() - entry.savedAt < SAVE_FOR_MS;
}

async function readSaved(ids) {
  const unread = ids.filter((id) => !memory.has(id));
  if (unread.length) {
    const stored = await chrome.storage.local.get(unread.map(storageKey));
    for (const id of unread) {
      const entry = stored[storageKey(id)];
      if (entry) memory.set(id, entry);
    }
  }
  const saved = new Map();
  for (const id of ids) {
    const entry = memory.get(id);
    if (isFresh(entry)) saved.set(id, entry.vn);
  }
  return saved;
}

function save(results) {
  const entries = {};
  for (const [id, vn] of results) {
    const entry = { version: SAVE_VERSION, savedAt: Date.now(), vn };
    memory.set(id, entry);
    entries[storageKey(id)] = entry;
  }
  chrome.storage.local.set(entries).catch(() => {});
}

async function cleanUp() {
  const { lastCleanup = 0 } = await chrome.storage.local.get("lastCleanup");
  if (Date.now() - lastCleanup < CLEANUP_EVERY_MS) return;
  const everything = await chrome.storage.local.get(null);
  const old = Object.keys(everything).filter((key) => key.startsWith("vn:") && !isFresh(everything[key]));
  await chrome.storage.local.remove(old);
  await chrome.storage.local.set({ lastCleanup: Date.now() });
}

cleanUp();

// kept in session storage since chrome kills this script when idle

let limits = { requestTimes: [], pausedUntil: 0, pauseMs: 0 };
const limitsLoaded = chrome.storage.session.get("limits").then((stored) => {
  if (stored.limits) limits = stored.limits;
});

function saveLimits() {
  chrome.storage.session.set({ limits });
}

function recentRequests() {
  const since = Date.now() - LIMIT_WINDOW_MS;
  limits.requestTimes = limits.requestTimes.filter((time) => time > since);
  return limits.requestTimes.length;
}

function pauseAfterTooMany() {
  limits.pauseMs = Math.min(LONGEST_PAUSE_MS, limits.pauseMs ? limits.pauseMs * 2 : FIRST_PAUSE_MS);
  limits.pausedUntil = Date.now() + limits.pauseMs;
  saveLimits();
}

function tooManyMessage() {
  const seconds = Math.ceil((limits.pausedUntil - Date.now()) / 1000);
  const when = seconds > 60 ? "in a few minutes" : `in ${Math.max(seconds, 1)} seconds`;
  return `VNDB is limiting requests. Try again ${when}.`;
}

const inFlight = new Map(); // id -> promise of its vn

async function request(ids) {
  await limitsLoaded;
  recentRequests();
  limits.requestTimes.push(Date.now());
  saveLimits();

  const filters = ids.length === 1 ? ["id", "=", ids[0]] : ["or", ...ids.map((id) => ["id", "=", id])];
  let response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      body: JSON.stringify({ filters, fields: FIELDS, results: ids.length }),
    });
  } catch {
    throw new Error("Couldn't reach VNDB's API.");
  }

  if (response.status === 429) {
    pauseAfterTooMany();
    throw Object.assign(new Error(tooManyMessage()), { tooMany: true });
  }
  if (!response.ok) {
    throw new Error(`Couldn't load screenshots (VNDB returned ${response.status}).`);
  }
  if (limits.pauseMs) {
    limits.pauseMs = 0;
    saveLimits();
  }

  // results come back sorted by id, and missing titles are just left out
  const { results } = await response.json();
  const found = new Map(results.map((vn) => [vn.id, vn]));
  const answers = new Map(ids.map((id) => [id, found.get(id) ?? null]));
  save(answers);
  return answers;
}

function fetchBatch(ids) {
  const batch = request(ids);
  batch.then(tellWaitingTabs, () => {});
  for (const id of ids) {
    const answer = batch.then((answers) => answers.get(id));
    answer.catch(() => {}); // whoever asked for it shows the error
    inFlight.set(id, answer);
    batch.finally(() => inFlight.get(id) === answer && inFlight.delete(id)).catch(() => {});
  }
  return batch;
}

// gets one title right away when the user hovers it, instead of waiting behind the preload queue
async function getVn(id) {
  const saved = await readSaved([id]);
  if (saved.has(id)) return saved.get(id);
  if (inFlight.has(id)) return inFlight.get(id);

  await limitsLoaded;
  if (Date.now() < limits.pausedUntil) throw new Error(tooManyMessage());
  queue.delete(id);
  return (await fetchBatch([id])).get(id);
}

/* loads the titles linked on a page before the user hovers them, up to 50 per request.
   the queue is gone if chrome kills this script, but those titles still load on hover. */

let queue = new Set();
let preloading = false;
let preloadTimer = null;
let lastPreload = 0;

const waitingTabs = new Map(); // id -> Map of "tab:frame" -> { tabId, frameId }

function sendDetails(tab, details) {
  // this errors if the tab was closed before its titles loaded. nothing to do then, so ignore it
  chrome.tabs.sendMessage(tab.tabId, { type: "details", details }, { frameId: tab.frameId }).catch(() => {});
}

function tellWaitingTabs(answers) {
  const byTab = new Map(); // "tab:frame" -> { tab, details }
  for (const [id, vn] of answers) {
    for (const [key, tab] of waitingTabs.get(id) ?? []) {
      if (!byTab.has(key)) byTab.set(key, { tab, details: {} });
      byTab.get(key).details[id] = vn;
    }
    waitingTabs.delete(id);
  }
  for (const { tab, details } of byTab.values()) sendDetails(tab, details);
}

async function preload(ids, tab) {
  const saved = await readSaved(ids);
  if (saved.size) sendDetails(tab, Object.fromEntries(saved));

  for (const id of ids) {
    if (saved.has(id)) continue;
    if (!waitingTabs.has(id)) waitingTabs.set(id, new Map());
    waitingTabs.get(id).set(`${tab.tabId}:${tab.frameId}`, tab);
    if (!inFlight.has(id)) queue.add(id);
  }
  preloadNext();
}

function preloadWait() {
  const now = Date.now();
  if (now < limits.pausedUntil) return limits.pausedUntil - now;
  const used = recentRequests();
  if (used < PRELOAD_FREELY_BELOW) return 0;
  if (used < PRELOAD_SLOWLY_BELOW) return lastPreload + SLOW_PRELOAD_GAP_MS - now;
  // too many requests, so wait until the oldest one is 5 min old and stops counting
  return Math.max(1000, limits.requestTimes[0] + LIMIT_WINDOW_MS - now);
}

async function preloadNext() {
  clearTimeout(preloadTimer);
  if (preloading || !queue.size) return;
  await limitsLoaded;

  const wait = preloadWait();
  if (wait > 0) {
    preloadTimer = setTimeout(preloadNext, wait);
    return;
  }

  const ids = [];
  for (const id of queue) {
    queue.delete(id);
    if (!inFlight.has(id)) ids.push(id);
    if (ids.length === BATCH_SIZE) break;
  }
  if (!ids.length) return;

  preloading = true;
  lastPreload = Date.now();
  try {
    await fetchBatch(ids);
  } catch (error) {
    // retry after the pause. other errors can wait for a hover
    if (error.tooMany) queue = new Set([...ids, ...queue]);
  }
  preloading = false;
  preloadNext();
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case "get-vn":
      getVn(message.id).then(
        (vn) => sendResponse({ vn }),
        (error) => sendResponse({ error: error.message }),
      );
      return true; // keeps the channel open for the reply

    case "peek":
      readSaved([message.id]).then((saved) =>
        sendResponse(saved.has(message.id) ? { found: true, vn: saved.get(message.id) } : { found: false }),
      );
      return true;

    case "preload":
      if (sender.tab) preload(message.ids, { tabId: sender.tab.id, frameId: sender.frameId });
      return false;

    default:
      return false;
  }
});
