const GRID_GAP = 8;
const GRID_PADDING = 24;
// any smaller than this and it scrolls instead
const MIN_TILE_WIDTH = 200;
const MIN_ROW_HEIGHT = 110;

const gridView = element("div", "peek-grid-view");
const gridHeader = element("div", "peek-grid-header");
const gridCount = element("span", "peek-count");
const gridArea = element("div", "peek-grid-area");
gridHeader.append(
  gridCount,
  element("span", "peek-keys", "Click one or press Enter to enlarge · Esc to close"),
);
gridView.append(gridHeader, gridArea);
viewer.append(gridView);
viewer.style.setProperty("--peek-grid-gap", `${GRID_GAP}px`);
viewer.style.setProperty("--peek-grid-padding", `${GRID_PADDING}px`);

let gridRows = []; // screenshot indexes per row
let gridFocus = 0;

// swaps in the full image once a tile is on screen
const sharpener = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      sharpener.unobserve(target);
      const { url } = view.shots[target.dataset.index];
      const full = new Image();
      full.addEventListener("load", () => target.isConnected && (target.src = url));
      full.src = url;
    }
  },
  { root: gridArea, rootMargin: "200px" },
);

function showGrid() {
  cancelSwap();
  view.drag = null;
  view.inGrid = true;
  viewer.dataset.mode = "grid";
  const hidden = view.hiddenCount ? ` · ${view.hiddenCount} hidden by your image setting` : "";
  gridCount.textContent = `${view.shots.length} screenshots${hidden}`;
  gridFocus = view.index;
  buildGrid();
}

function enlargeFromGrid(index) {
  view.cameFromGrid = true;
  showSingle(index);
}

function clickGrid(target) {
  const tile = target.closest(".peek-tile");
  if (tile) enlargeFromGrid(Number(tile.dataset.index));
  else closeViewer();
}

function clearGrid() {
  sharpener.disconnect();
  gridArea.replaceChildren();
  gridRows = [];
}

function buildGrid() {
  clearGrid();
  const width = gridArea.clientWidth - 2 * GRID_PADDING;
  const height = gridArea.clientHeight - 2 * GRID_PADDING;
  const rows = layoutGrid(view.shots, width, height);

  for (const row of rows) {
    const rowElement = element("div", "peek-grid-row");
    rowElement.append(...row.map(gridTile));
    gridArea.append(rowElement);
  }
  gridRows = rows.map((row) => row.map(({ index }) => index));
  setGridFocus(gridFocus, true);
}

function gridTile({ index, width, height }) {
  const shot = view.shots[index];
  const tile = element("img", "peek-tile");
  tile.alt = `Screenshot ${index + 1}`;
  tile.draggable = false;
  tile.dataset.index = index;
  tile.style.width = `${Math.floor(width)}px`;
  tile.style.height = `${Math.floor(height)}px`;
  tile.src = shot.thumbnail;
  const needsFullImage = width * devicePixelRatio > shot.thumbnail_dims[0];
  if (needsFullImage && !navigator.connection?.saveData) sharpener.observe(tile);
  return tile;
}

// these return rows of { index, width, height }

function layoutGrid(shots, width, height) {
  const ratios = shots.map(({ dims: [w, h] }) => w / h);
  const sameShape = ratios.every((ratio) => Math.abs(ratio / ratios[0] - 1) < 0.02);
  return sameShape ? evenGrid(shots, ratios[0], width, height) : justifiedRows(ratios, width, height);
}

// tries every column count, keeps the biggest tiles
function evenGrid(shots, ratio, width, height) {
  const count = shots.length;
  const realWidth = shots[0].dims[0];
  const widthFor = (columns) => (width - GRID_GAP * (columns - 1)) / columns;

  let best = { columns: 1, tileWidth: 0 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const rowHeight = (height - GRID_GAP * (rows - 1)) / rows;
    const tileWidth = Math.min(widthFor(columns), rowHeight * ratio, realWidth);
    if (tileWidth > best.tileWidth) best = { columns, tileWidth };
  }
  if (best.tileWidth < MIN_TILE_WIDTH) {
    const columns = Math.max(1, Math.floor((width + GRID_GAP) / (MIN_TILE_WIDTH + GRID_GAP)));
    best = { columns, tileWidth: Math.min(widthFor(columns), realWidth) };
  }

  const rows = [];
  for (let index = 0; index < count; index++) {
    if (index % best.columns === 0) rows.push([]);
    rows.at(-1).push({ index, width: best.tileWidth, height: best.tileWidth / ratio });
  }
  return rows;
}

// for mixed shapes. finds the tallest rows that still fit
function justifiedRows(ratios, width, height) {
  const totalHeight = (rows) =>
    rows.reduce((sum, row) => sum + row[0].height, 0) + GRID_GAP * (rows.length - 1);

  let low = MIN_ROW_HEIGHT;
  let high = height;
  if (totalHeight(fillRows(ratios, width, low)) > height) return fillRows(ratios, width, low);
  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2;
    if (totalHeight(fillRows(ratios, width, middle)) <= height) low = middle;
    else high = middle;
  }
  return fillRows(ratios, width, low);
}

function fillRows(ratios, width, targetHeight) {
  const rows = [];
  let items = [];
  let rowRatio = 0;

  const finishRow = (rowHeight) => {
    rows.push(items.map((index) => ({ index, width: ratios[index] * rowHeight, height: rowHeight })));
    items = [];
    rowRatio = 0;
  };

  ratios.forEach((ratio, index) => {
    items.push(index);
    rowRatio += ratio;
    const gaps = GRID_GAP * (items.length - 1);
    if (rowRatio * targetHeight + gaps >= width) finishRow((width - gaps) / rowRatio);
  });
  if (items.length) finishRow(targetHeight);
  return rows;
}

function setGridFocus(index, scroll) {
  gridFocus = index;
  for (const tile of gridArea.querySelectorAll(".peek-tile")) {
    const focused = Number(tile.dataset.index) === index;
    tile.classList.toggle("peek-focus", focused);
    if (focused && scroll) tile.scrollIntoView({ block: "nearest" });
  }
}

function moveGridFocus(dx, dy) {
  const count = view.shots.length;
  if (dx) {
    setGridFocus((gridFocus + dx + count) % count, true);
    return;
  }

  // up/down picks the closest tile in that row
  const target = gridRows[gridRows.findIndex((row) => row.includes(gridFocus)) + dy];
  if (!target) return;
  const center = (index) => {
    const box = gridArea.querySelector(`.peek-tile[data-index="${index}"]`).getBoundingClientRect();
    return box.left + box.width / 2;
  };
  const from = center(gridFocus);
  const distance = (index) => Math.abs(center(index) - from);
  setGridFocus(target.reduce((a, b) => (distance(a) <= distance(b) ? a : b)), true);
}

gridArea.addEventListener("pointerover", (event) => {
  const tile = event.target.closest(".peek-tile");
  if (tile) setGridFocus(Number(tile.dataset.index), false);
});
