const HOVER_DELAY_MS = 300;
const CLOSE_DELAY_MS = 250; // time to get from the link to the popup
const TYPICAL_HEIGHT = 300;
const MIN_HEIGHT = 120;
const WARM_UP_THUMBNAILS = 9; // first three rows

const popup = element("div");
popup.id = "peek-popup";
popup.hidden = true;
popup.style.setProperty("--peek-edge-gap", `${EDGE_GAP}px`);

let hovered = null; // { link, id }
let popupShots = [];
let popupHiddenCount = 0;
let openTimer = null;
let closeTimer = null;
let removedTooltip = null; // { link, text }

function wantsPopup(id) {
  if (details.get(id) === null) return false;
  // if the user's logged in, open it even without screenshots, for the list buttons
  return Boolean(userId) || !hasNothingToShow(id);
}

function popupHeader(vn, shots, linkText) {
  const header = element("div", "peek-header");
  // link text is already in the user's language
  header.append(element("div", "peek-title", linkText || vn.title));
  if (userId) {
    header.append(popupList);
    showListControls(popupList, vn.id);
  }
  if (shots.length > 1) header.append(element("button", "peek-show-all", "Show all"));
  return header;
}

function popupNote(shotCount, total) {
  const notes = [];
  if (shotCount > 1) notes.push("Click a screenshot or press → to enlarge, or G to show all.");
  else if (shotCount) notes.push("Click the screenshot or press → to enlarge.");
  if (shotCount < total) {
    notes.push(
      `${total - shotCount} of ${total} hidden by your image setting ` +
        "(change it from the extension's button in the toolbar).",
    );
  }
  return element("div", "peek-note", notes.join(" "));
}

function popupContent(vn, shots, linkText) {
  const header = popupHeader(vn, shots, linkText);
  const total = vn.screenshots.length;
  if (!total) return [header, element("div", "peek-empty", "No screenshots on VNDB for this title.")];
  if (!shots.length) return [header, popupNote(0, total)];

  const grid = element("div", "peek-grid");
  grid.style.setProperty("--peek-columns", Math.min(shots.length, 3));
  grid.append(...shots.map((shot, index) => thumbnail(shot, index)));
  const scroller = element("div", "peek-scroll");
  scroller.append(grid);
  return [header, scroller, popupNote(shots.length, total)];
}

function positionPopup(link) {
  const anchor = link.getBoundingClientRect();
  const below = window.innerHeight - anchor.bottom - 2 * EDGE_GAP;
  const above = anchor.top - 2 * EDGE_GAP;
  const placeBelow = below >= Math.min(above, TYPICAL_HEIGHT);
  popup.style.maxHeight = `${Math.max(placeBelow ? below : above, MIN_HEIGHT)}px`;
  popup.classList.toggle("peek-below", placeBelow);

  const box = popup.getBoundingClientRect();
  const top = placeBelow ? anchor.bottom + EDGE_GAP : anchor.top - EDGE_GAP - box.height;
  const left = Math.min(anchor.left, document.documentElement.clientWidth - box.width - EDGE_GAP);
  popup.style.top = `${Math.max(EDGE_GAP, top)}px`;
  popup.style.left = `${Math.max(EDGE_GAP, left)}px`;
}

function showInPopup(link, nodes) {
  popup.replaceChildren(...nodes);
  popup.hidden = false;
  positionPopup(link);
}

// the browser tooltip gets in the way
function removeTooltip(link) {
  const text = link.getAttribute("title");
  if (text === null) return;
  removedTooltip = { link, text };
  link.removeAttribute("title");
}

function restoreTooltip() {
  removedTooltip?.link.setAttribute("title", removedTooltip.text);
  removedTooltip = null;
}

async function openPopup() {
  clearTimeout(openTimer);
  const { link, id } = hovered;
  popupShots = [];
  removeTooltip(link);
  applyPopupTheme(link);
  showInPopup(link, [element("div", "peek-note", "Loading screenshots...")]);

  let nodes;
  let shots = [];
  let hiddenCount = 0;
  try {
    const vn = await loadTitle(id);
    if (vn) {
      shots = allowedShots(vn);
      hiddenCount = vn.screenshots.length - shots.length;
      nodes = popupContent(vn, shots, link.textContent.trim());
    } else {
      nodes = [element("div", "peek-error", "VNDB's API has no entry for this link.")];
    }
  } catch (error) {
    nodes = [element("div", "peek-error", error.message)];
  }

  // the pointer might've left while loading
  if (hovered?.link !== link || popup.hidden) return;
  popupShots = shots;
  popupHiddenCount = hiddenCount;
  showInPopup(link, nodes);
}

function hidePopup() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  if (popup.contains(listMenu)) closeListMenu();
  popup.hidden = true;
  restoreTooltip();
}

// hidePopup keeps the popup shut while the pointer stays on the link. this one resets that
function endHover() {
  hidePopup();
  hovered = null;
}

function endHoverSoon() {
  clearTimeout(closeTimer);
  closeTimer = setTimeout(endHover, CLOSE_DELAY_MS);
}

function startHover(link, id, shiftHeld) {
  hovered = { link, id };
  if (settings.openWith === "shift") {
    if (shiftHeld) openPopup();
  } else {
    warmUp(id);
    openTimer = setTimeout(openPopup, HOVER_DELAY_MS);
  }
}

// loads thumbnails early, but only for saved titles so it never costs a request
async function warmUp(id) {
  if (navigator.connection?.saveData) return;
  const vn = await peekTitle(id).catch(() => null);
  for (const shot of allowedShots(vn).slice(0, WARM_UP_THUMBNAILS)) {
    new Image().src = shot.thumbnail;
  }
}

function enlargeFromPopup(index, grid = false) {
  openViewer(popupShots, index, { grid, hiddenCount: popupHiddenCount });
}

popup.addEventListener("click", (event) => {
  if (handleListClick(event)) return;
  const image = event.target.closest("img[data-index]");
  if (event.target.closest(".peek-show-all")) enlargeFromPopup(0, true);
  else if (image) enlargeFromPopup(Number(image.dataset.index));
});
