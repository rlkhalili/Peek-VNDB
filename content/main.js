const GRID_MOVES = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

document.addEventListener("mouseover", (event) => {
  if (!viewer.hidden) return;
  const link = event.target.closest("a[href]");
  if (popup.contains(event.target) || (link && link === hovered?.link)) {
    clearTimeout(closeTimer);
    return;
  }

  const id = link && vnIdFromLink(link);
  if (id && wantsPopup(id)) {
    endHover();
    startHover(link, id, event.shiftKey);
  } else if (hovered && !popup.hidden) {
    endHoverSoon();
  } else {
    endHover();
  }
});

function hideUnlessInPopup(event) {
  if (!popup.contains(event.target)) hidePopup();
}

document.documentElement.addEventListener("mouseleave", endHover);
window.addEventListener("blur", endHover);
document.addEventListener("click", hideUnlessInPopup, true);
// capture catches scrolling inside boxes too
document.addEventListener("scroll", hideUnlessInPopup, { capture: true, passive: true });

function isTyping(target) {
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

function pressedG(event) {
  return event.key.toLowerCase() === "g" && !event.ctrlKey && !event.altKey && !event.metaKey;
}

function handlePopupKey(event) {
  if (event.key === "Escape") {
    if (listMenuFor) closeListMenu();
    else hidePopup();
    return;
  }
  if (isTyping(event.target)) return;
  if (event.key === "Shift") {
    if (settings.openWith === "shift" && hovered && popup.hidden) openPopup();
    return;
  }

  if (popup.hidden || !popupShots.length) return;
  if (event.key === "ArrowRight") enlargeFromPopup(0);
  else if (event.key === "ArrowLeft") enlargeFromPopup(popupShots.length - 1);
  else if (pressedG(event) && popupShots.length > 1) enlargeFromPopup(0, true);
  else return;
  event.preventDefault();
}

// these return true if they used the key
function handleViewerKey(event) {
  if (event.key === "Escape" && listMenuFor) closeListMenu();
  else if (event.shiftKey && event.key === "ArrowLeft") stepTitle(-1);
  else if (event.shiftKey && event.key === "ArrowRight") stepTitle(1);
  else return view.inGrid ? handleGridKey(event) : handleSingleKey(event);
  return true;
}

function handleGridKey(event) {
  if (event.key === "Escape") closeViewer();
  else if (event.key in GRID_MOVES) moveGridFocus(...GRID_MOVES[event.key]);
  else if (event.key === "Enter" || pressedG(event)) enlargeFromGrid(gridFocus);
  else return false;
  return true;
}

function handleSingleKey(event) {
  if (event.key === "Escape") backOrClose();
  else if (event.key === "ArrowLeft") step(-1);
  else if (event.key === "ArrowRight") step(1);
  else if (pressedG(event) && view.shots.length > 1) showGrid();
  else return false;
  return true;
}

window.addEventListener(
  "keydown",
  (event) => {
    if (viewer.hidden) {
      handlePopupKey(event);
    } else if (handleViewerKey(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  },
  true,
);

document.addEventListener("keyup", (event) => {
  // stay open if the pointer is already inside
  if (event.key === "Shift" && settings.openWith === "shift" && !popup.matches(":hover")) hidePopup();
});

function whenIdle(callback) {
  const start = () => requestIdleCallback(callback, { timeout: 3000 });
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}

readSettings().then((stored) => (settings = stored));
watchSettings((changed) => {
  Object.assign(settings, changed);
  hidePopup();
  scheduleMarking();
  drawListControls();
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.type !== "details") return;
  for (const [id, vn] of Object.entries(message.details)) remember(id, vn);
  scheduleMarking();
});

addPageList();
document.body.append(popup, viewer);
applyPageTheme();
addRoleFilter();

whenIdle(() => {
  preloadLinks();
  readUserLabels(LABELS_FRESH_MS).catch(() => {});
  pageWatcher.observe(document.body, { childList: true, subtree: true });
});
