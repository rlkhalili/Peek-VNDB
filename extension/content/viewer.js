// the big view, one at a time. the grid and top bar have their own files

const HEADER_HEIGHT = 64; // title bar + tabs
const VIEWER_BUTTON_WIDTH = 64;
const VIEWER_MARGIN = 20;
const VIEWER_GAP = 10;

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5;
const ZOOM_SPEED = 0.0015;
const SWIPE_DISTANCE = 60;
const CLICK_WOBBLE = 5; // still a click if the mouse moves less than this
const DRIFT_DISTANCE = 16;
const FADE_OUT_MS = 110;

const viewer = element("div");
viewer.id = "peek-viewer";
viewer.hidden = true;
viewer.dataset.mode = "single";
viewer.style.setProperty("--peek-header-height", `${HEADER_HEIGHT}px`);
viewer.style.setProperty("--peek-button-width", `${VIEWER_BUTTON_WIDTH}px`);
viewer.style.setProperty("--peek-margin", `${VIEWER_MARGIN}px`);
viewer.style.setProperty("--peek-gap", `${VIEWER_GAP}px`);
viewer.style.setProperty("--peek-fade-out", `${FADE_OUT_MS}ms`);

const viewerFrame = element("div", "peek-frame");
const viewerCaption = element("div", "peek-caption");
const viewerCount = element("span", "peek-count");
const viewerStrip = element("div", "peek-strip");
viewerCaption.append(
  viewerCount,
  element("span", "peek-keys", "Drag or ← → to browse · Scroll to zoom · Click or Esc to close"),
);

const previousButton = element("button", "peek-previous", "‹");
const nextButton = element("button", "peek-next", "›");
previousButton.ariaLabel = "Previous screenshot";
nextButton.ariaLabel = "Next screenshot";

const modeTabs = element("div", "peek-tabs");
const singleTab = element("button", "peek-mode", "One at a time");
const gridTab = element("button", "peek-mode", "Show all");
singleTab.dataset.mode = "single";
gridTab.dataset.mode = "grid";
singleTab.title = gridTab.title = "Switch with G";
modeTabs.append(singleTab, gridTab);

viewer.append(viewerFrame, viewerCaption, viewerStrip, previousButton, nextButton, modeTabs);

const view = {
  shots: [],
  hiddenCount: 0,
  index: 0,
  source: null, // the link it was opened from
  inGrid: false,
  cameFromGrid: false,
  zoom: 1,
  pan: { x: 0, y: 0 },
  restingPan: { x: 0, y: 0 }, // carries over to the next screenshot
  drag: null, // { x, y, pan, moved } while dragging
  justDragged: false,
  swapTimer: null,
};

// open and close

function openViewer(shots, index, { grid = false, hiddenCount = 0 } = {}) {
  if (!shots.length) return;
  view.source = hovered?.link ?? null;
  findTitlePosition();
  updateTitleBar();
  endHover();
  view.cameFromGrid = false;
  view.index = index;
  viewer.hidden = false;
  setShots(shots, hiddenCount);
  if (grid) showGrid();
  else showSingle(index);
}

function setShots(shots, hiddenCount) {
  view.shots = shots;
  view.hiddenCount = hiddenCount;
  view.zoom = 1;
  view.restingPan = { x: 0, y: 0 };
  gridTab.hidden = shots.length < 2;
  buildStrip();
}

function closeViewer() {
  cancelSwap();
  cancelTitleStep();
  closeListMenu();
  viewer.hidden = true;
  view.drag = null;
  viewerFrame.replaceChildren();
  clearGrid();
  showWhereYouWere();
}

function showWhereYouWere() {
  const link = view.source;
  view.source = null;
  if (!link?.isConnected) return;

  const box = link.getBoundingClientRect();
  if (box.bottom < 0 || box.top > window.innerHeight) link.scrollIntoView({ block: "center" });
  link.classList.remove("peek-was-here");
  void link.offsetWidth; // restarts the animation
  link.classList.add("peek-was-here");
  link.addEventListener("animationend", () => link.classList.remove("peek-was-here"), { once: true });
}

function showSingle(index) {
  view.inGrid = false;
  viewer.dataset.mode = "single";
  showShot(index);
}

function backOrClose() {
  if (view.cameFromGrid) showGrid();
  else closeViewer();
}

// thumbnail strip

function buildStrip() {
  viewerStrip.hidden = view.shots.length < 2;
  const thumbnails = view.shots.map((shot, index) => {
    const image = thumbnail(shot, index, `Screenshot ${index + 1}`);
    image.draggable = false;
    return image;
  });
  viewerStrip.replaceChildren(...thumbnails);
}

function updateStrip(smoothly) {
  const current = viewerStrip.children[view.index];
  for (const image of viewerStrip.children) {
    image.classList.toggle("peek-current", image === current);
  }
  if (!current || viewerStrip.hidden) return;
  const left = current.offsetLeft - (viewerStrip.clientWidth - current.offsetWidth) / 2;
  viewerStrip.scrollTo({ left, behavior: smoothly ? "smooth" : "instant" });
}

// size, zoom, position

function sizeFrame() {
  const [width, height] = view.shots[view.index].dims;
  const stripHeight = viewerStrip.hidden ? 0 : viewerStrip.offsetHeight + VIEWER_GAP;
  const below = VIEWER_GAP + viewerCaption.offsetHeight + stripHeight + VIEWER_MARGIN;
  const roomWidth = window.innerWidth - 2 * VIEWER_BUTTON_WIDTH;
  const roomHeight = window.innerHeight - HEADER_HEIGHT - below;
  const scale = Math.min(1, roomWidth / width, roomHeight / height);
  viewerFrame.style.width = `${Math.round(width * scale)}px`;
  viewerFrame.style.height = `${Math.round(height * scale)}px`;
}

// motions are in styles.css
function applyTransform(motion = "", opacity = 1) {
  viewerFrame.dataset.motion = motion;
  viewerFrame.style.opacity = opacity;
  viewerFrame.style.transform = `translate(${view.pan.x}px, ${view.pan.y}px) scale(${view.zoom})`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// don't let a zoomed image get dragged away
function limitPan() {
  const limitX = Math.max(0, (viewerFrame.offsetWidth * (view.zoom - 1)) / 2);
  const limitY = Math.max(0, (viewerFrame.offsetHeight * (view.zoom - 1)) / 2);
  view.pan.x = clamp(view.pan.x, -limitX, limitX);
  view.pan.y = clamp(view.pan.y, -limitY, limitY);
}

// zooms around the pointer
function zoomAt(pointerX, pointerY, factor) {
  const zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  if (zoom === view.zoom) return;

  // getBoundingClientRect is off mid-animation
  const x = pointerX - (viewerFrame.offsetLeft + viewerFrame.offsetWidth / 2);
  const y = pointerY - (viewerFrame.offsetTop + viewerFrame.offsetHeight / 2);
  const change = zoom / view.zoom;
  view.pan = { x: x - (x - view.pan.x) * change, y: y - (y - view.pan.y) * change };
  view.zoom = zoom;
  limitPan();
  applyTransform("zoom");
}

// browsing

function cancelSwap() {
  clearTimeout(view.swapTimer);
  view.swapTimer = null;
}

// direction: 1 or -1 to drift, 0 for instant
function showShot(index, direction = 0) {
  const count = view.shots.length;
  view.index = (index + count) % count;
  viewerCount.textContent = `${view.index + 1} of ${count}`;
  updateStrip(direction !== 0);

  for (const offset of [-1, 1]) {
    new Image().src = view.shots[(view.index + offset + count) % count].url;
  }

  // halfway through a swap, pan is off by the drift, so keep the position from before it
  if (view.swapTimer === null) view.restingPan = view.zoom > 1 ? { ...view.pan } : { x: 0, y: 0 };
  cancelSwap();
  if (!direction) {
    renderShot(0);
    return;
  }

  view.pan.x -= direction * DRIFT_DISTANCE;
  applyTransform("out", 0);
  view.swapTimer = setTimeout(() => {
    view.swapTimer = null;
    renderShot(direction);
  }, FADE_OUT_MS);
}

function renderShot(direction) {
  const shot = view.shots[view.index];

  // blurry thumbnail until the real one loads
  viewerFrame.style.backgroundImage = `url("${shot.thumbnail}")`;
  const image = element("img");
  image.alt = `Screenshot ${view.index + 1}`;
  image.draggable = false;
  image.addEventListener("load", () => image.classList.add("peek-loaded"));
  image.src = shot.url;
  if (image.complete) image.classList.add("peek-loaded");
  viewerFrame.replaceChildren(image);
  sizeFrame();

  view.pan = { ...view.restingPan };
  limitPan();
  if (!direction) {
    applyTransform();
    return;
  }

  const resting = { ...view.pan };
  view.pan.x += direction * DRIFT_DISTANCE;
  applyTransform("", 0);
  viewerFrame.getBoundingClientRect(); // makes the browser draw the start position
  view.pan = resting;
  applyTransform("in");
}

function step(direction) {
  showShot(view.index + direction, direction);
}

function jumpTo(index) {
  if (index !== view.index) showShot(index, Math.sign(index - view.index));
}

// mouse

viewer.addEventListener("pointerdown", (event) => {
  view.justDragged = false;
  if (view.inGrid || event.button !== 0) return;
  if (event.target.closest("button, a, .peek-strip, .peek-list-menu")) return;
  event.preventDefault();
  viewer.setPointerCapture(event.pointerId);
  view.drag = { x: event.clientX, y: event.clientY, pan: { ...view.pan }, moved: false };
  viewerFrame.classList.add("peek-dragging");
});

viewer.addEventListener("pointermove", (event) => {
  const { drag } = view;
  if (!drag) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < CLICK_WOBBLE) return;
  drag.moved = true;

  if (view.zoom > 1) {
    view.pan = { x: drag.pan.x + dx, y: drag.pan.y + dy };
    limitPan();
  } else {
    view.pan = { x: dx, y: 0 };
  }
  applyTransform();
});

function endDrag() {
  if (!view.drag) return;
  view.justDragged = view.drag.moved;
  view.drag = null;
  viewerFrame.classList.remove("peek-dragging");
  if (!view.justDragged || view.zoom > 1) return;

  if (Math.abs(view.pan.x) >= SWIPE_DISTANCE) {
    step(view.pan.x < 0 ? 1 : -1);
  } else {
    view.pan.x = 0;
    applyTransform("spring");
  }
}

viewer.addEventListener("pointerup", endDrag);
viewer.addEventListener("pointercancel", endDrag);

// wait for click, not pointerup, or it hits the page underneath
viewer.addEventListener("click", (event) => {
  const { target } = event;
  const wasDrag = view.justDragged;
  view.justDragged = false;
  if (handleListClick(event) || target.closest(".peek-title-link")) return;

  const titleButton = target.closest(".peek-title-step");
  const tab = target.closest(".peek-mode");
  if (titleButton) stepTitle(titleButton === nextTitleButton ? 1 : -1);
  else if (tab) switchMode(tab.dataset.mode);
  else if (view.inGrid) clickGrid(target);
  else clickSingle(target, wasDrag);
});

function switchMode(mode) {
  if (mode === viewer.dataset.mode) return;
  if (mode === "grid") showGrid();
  else enlargeFromGrid(gridFocus);
}

function clickSingle(target, wasDrag) {
  if (target.closest(".peek-strip")) {
    if (target.matches("img")) jumpTo(Number(target.dataset.index));
  } else if (target === previousButton) {
    step(-1);
  } else if (target === nextButton) {
    step(1);
  } else if (!wasDrag) {
    backOrClose();
  }
}

viewer.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    if (event.target.closest(".peek-list-menu")) listMenu.scrollTop += event.deltaY;
    else if (view.inGrid) gridArea.scrollTop += event.deltaY;
    else if (event.target.closest(".peek-strip")) viewerStrip.scrollLeft += event.deltaY + event.deltaX;
    else zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * ZOOM_SPEED));
  },
  { passive: false },
);

window.addEventListener("resize", () => {
  if (viewer.hidden) return;
  if (view.inGrid) {
    buildGrid();
    return;
  }
  sizeFrame();
  limitPan();
  applyTransform();
  updateStrip(false);
});
