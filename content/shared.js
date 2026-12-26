// stuff the other files use. load order is in manifest.json

const EDGE_GAP = 8; // gap around the popup

// ratings are averages from 0 to 2. this keeps a few votes from bumping one up
const RATING_SLACK = 0.4;
const SEXUAL_STEPS = ["showSafe", "showSuggestive", "showExplicit"];
const VIOLENCE_STEPS = ["showTame", "showViolent", "showBrutal"];

let settings = { ...DEFAULT_SETTINGS };

const requests = new Map(); // title id -> promise of its details
const details = new Map(); // title id -> details, null if vndb doesn't have it

function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function thumbnail(shot, index, alt = "") {
  const image = element("img");
  [image.width, image.height] = shot.thumbnail_dims;
  image.alt = alt;
  image.loading = "lazy";
  image.dataset.index = index;
  image.src = shot.thumbnail;
  return image;
}

function remember(id, vn) {
  details.set(id, vn);
  if (!requests.has(id)) requests.set(id, Promise.resolve(vn));
}

function loadTitle(id) {
  if (!requests.has(id)) {
    const request = chrome.runtime.sendMessage({ type: "get-vn", id }).then((reply) => {
      if (reply.error) throw new Error(reply.error);
      remember(id, reply.vn);
      scheduleMarking();
      return reply.vn;
    });
    // forget failures so hovering again retries
    request.catch(() => requests.delete(id));
    requests.set(id, request);
  }
  return requests.get(id);
}

// like loadTitle, but only checks saved results and never asks vndb
async function peekTitle(id) {
  if (requests.has(id)) return requests.get(id).catch(() => null);
  const reply = await chrome.runtime.sendMessage({ type: "peek", id });
  if (!reply.found) return null;
  remember(id, reply.vn);
  return reply.vn;
}

function ratingStep(average) {
  if (average < RATING_SLACK) return 0;
  return average < 1 + RATING_SLACK ? 1 : 2;
}

function isAllowed(shot) {
  if (shot.votecount === 0) return settings.showUnrated;
  const sexual = SEXUAL_STEPS[ratingStep(shot.sexual)];
  const violence = VIOLENCE_STEPS[ratingStep(shot.violence)];
  return settings[sexual] && settings[violence];
}

function allowedShots(vn) {
  return vn ? vn.screenshots.filter(isAllowed) : [];
}

// false if it hasn't loaded yet
function hasNothingToShow(id) {
  return details.has(id) && !allowedShots(details.get(id)).length;
}

function vnIdFromLink(link) {
  if (!(link instanceof HTMLAnchorElement) || viewer.contains(link)) return null;
  const url = new URL(link.href);
  if (url.origin !== location.origin) return null;

  const id = url.pathname.match(/^\/(v\d+)$/)?.[1];
  const currentPage = location.pathname.match(/^\/(v\d+)/)?.[1];
  return id && id !== currentPage ? id : null;
}

function findTitleLinks() {
  const found = [];
  for (const link of document.querySelectorAll("a[href]")) {
    const id = vnIdFromLink(link);
    if (id) found.push({ id, link });
  }
  return found;
}

// is this link the main thing in its cell, or just a mention in some text
function isListEntry(link) {
  const text = link.textContent.trim();
  const container = link.closest("td, li");
  if (!text || !container) return false;
  // ignore our own count or short titles flicker
  const countLength = shotCounts.get(link)?.textContent.length ?? 0;
  const otherText = container.textContent.length - link.textContent.length - countLength;
  return otherText <= text.length;
}
