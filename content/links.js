// preloads the titles linked on the page and marks them

const NEW_LINKS_DELAY_MS = 1000;
const CAMERA_SHAPE =
  "M9 4 7.2 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.2L15 4H9z" +
  "m3 4.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z";

const sentForPreload = new Set();
const shotCounts = new WeakMap(); // link -> its count
let markingQueued = false;
let newLinksTimer = null;

function preloadLinks() {
  const ids = new Set(findTitleLinks().map(({ id }) => id));
  const unsent = [...ids].filter((id) => !sentForPreload.has(id));
  if (!unsent.length) return;
  for (const id of unsent) sentForPreload.add(id);
  // only fails if the extension got reloaded
  chrome.runtime.sendMessage({ type: "preload", ids: unsent }).catch(() => {});
}

function isOurs(node) {
  return (
    [popup, viewer, roleFilter, pageList].some((part) => part.contains(node)) ||
    node.classList?.contains("peek-shot-count")
  );
}

// skip our own changes or this loops forever
const pageWatcher = new MutationObserver((changes) => {
  const onlyOurs = changes.every(
    ({ target, addedNodes, removedNodes }) =>
      isOurs(target) || [...addedNodes, ...removedNodes].every(isOurs),
  );
  if (onlyOurs) return;
  clearTimeout(newLinksTimer);
  newLinksTimer = setTimeout(() => {
    preloadLinks();
    scheduleMarking();
  }, NEW_LINKS_DELAY_MS);
});

function scheduleMarking() {
  if (markingQueued) return;
  markingQueued = true;
  requestAnimationFrame(() => {
    markingQueued = false;
    for (const { id, link } of findTitleLinks()) {
      link.classList.toggle("peek-nothing", hasNothingToShow(id));
      showShotCount(link, id);
    }
  });
}

// inline svg because vndb's csp blocks data: images
function cameraIcon() {
  const svgNamespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(svgNamespace, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const shape = document.createElementNS(svgNamespace, "path");
  shape.setAttribute("d", CAMERA_SHAPE);
  icon.append(shape);
  return icon;
}

function showShotCount(link, id) {
  const vn = details.get(id);
  const shown = allowedShots(vn).length;
  let count = shotCounts.get(link);
  if (!shown || !isListEntry(link)) {
    count?.remove();
    shotCounts.delete(link);
    return;
  }

  if (!count) {
    count = element("span", "peek-shot-count");
    shotCounts.set(link, count);
  }
  if (link.nextSibling !== count) link.after(count);
  if (count.textContent !== String(shown)) count.replaceChildren(cameraIcon(), String(shown));

  const hidden = vn.screenshots.length - shown;
  count.title =
    `${shown} screenshot${shown === 1 ? "" : "s"}` +
    (hidden ? `, and ${hidden} hidden by your image setting` : "");
}
