const MAX_TITLE_SKIPS = 10; // empty titles to skip in one go

const titleBar = element("div", "peek-title-bar");
const previousTitleButton = element("button", "peek-title-step peek-previous-title");
const nextTitleButton = element("button", "peek-title-step peek-next-title");
const currentTitle = element("div", "peek-current-title");
const viewerList = element("div", "peek-list");
previousTitleButton.title = "Previous title (Shift+←)";
nextTitleButton.title = "Next title (Shift+→)";
titleBar.append(previousTitleButton, currentTitle, viewerList, nextTitleButton);
viewer.append(titleBar);

let pageTitles = []; // { id, link } in page order
let titlePosition = -1;
let titleRequest = 0; // goes up each move, so old loads know to stop

// from a list, only count that list's entries
function collectPageTitles(source) {
  const listOnly = Boolean(source && isListEntry(source));
  const titles = new Map();
  for (const { id, link } of findTitleLinks()) {
    if (!titles.has(id) && (!listOnly || isListEntry(link))) titles.set(id, { id, link });
  }
  return [...titles.values()];
}

function findTitlePosition() {
  pageTitles = collectPageTitles(view.source);
  titlePosition = pageTitles.findIndex(({ link }) => link === view.source);
  if (titlePosition === -1) {
    const id = view.source && vnIdFromLink(view.source);
    titlePosition = pageTitles.findIndex((title) => title.id === id);
  }
}

function titleName({ id, link }) {
  return link.textContent.trim() || details.get(id)?.title || id;
}

function neighborTitle(from, direction) {
  for (let index = from + direction; pageTitles[index]; index += direction) {
    if (!hasNothingToShow(pageTitles[index].id)) return index;
  }
  return -1;
}

function updateTitleBar() {
  const here = pageTitles[titlePosition];
  if (here) {
    const link = element("a", "peek-title-link", titleName(here));
    link.href = `${location.origin}/${here.id}`;
    link.title = "Open this title's page";
    currentTitle.replaceChildren(link, ` · ${titlePosition + 1} of ${pageTitles.length}`);
  } else {
    currentTitle.textContent = view.source?.textContent.trim() ?? "";
  }
  showListControls(viewerList, here?.id ?? null);

  const previous = here && pageTitles[neighborTitle(titlePosition, -1)];
  const next = here && pageTitles[neighborTitle(titlePosition, 1)];
  previousTitleButton.classList.toggle("peek-none", !previous);
  nextTitleButton.classList.toggle("peek-none", !next);
  if (previous) previousTitleButton.textContent = `‹ ${titleName(previous)}`;
  if (next) nextTitleButton.textContent = `${titleName(next)} ›`;
}

async function stepTitle(direction) {
  const request = ++titleRequest;
  let index = neighborTitle(titlePosition, direction);
  // hide these so the user can't click the old title's buttons
  if (index !== -1) showListControls(viewerList, null);

  for (let tries = 0; index !== -1 && tries < MAX_TITLE_SKIPS; tries++) {
    currentTitle.textContent = `Loading ${titleName(pageTitles[index])}...`;
    let vn;
    try {
      vn = await loadTitle(pageTitles[index].id);
    } catch (error) {
      if (request === titleRequest) currentTitle.textContent = error.message;
      return;
    }
    if (request !== titleRequest || viewer.hidden) return;

    const shots = allowedShots(vn);
    if (shots.length) {
      switchTitle(index, shots, vn.screenshots.length - shots.length, direction);
      return;
    }
    index = neighborTitle(index, direction);
  }
  updateTitleBar();
}

function cancelTitleStep() {
  titleRequest++;
}

function switchTitle(index, shots, hiddenCount, direction) {
  titlePosition = index;
  view.source = pageTitles[index].link;
  setShots(shots, hiddenCount);
  updateTitleBar();

  if (view.inGrid) {
    view.index = 0;
    showGrid();
    gridArea.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "ease-out" });
  } else {
    showShot(0, direction);
  }
}
