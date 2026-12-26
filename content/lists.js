/* buttons and menu for the user's vndb list.
   the api won't save with a normal login, so this uses the same requests
   as vndb's own button. if it breaks, check js/user/List.js in their source. */

const LIST_API_URL = "https://api.vndb.org/kana";
const LABELS_FRESH_MS = 24 * 60 * 60 * 1000;
const LABELS_FRESH_IN_MENU_MS = 10 * 60 * 1000;
const STATES_FRESH_MS = 5 * 60 * 1000;
const STATES_PER_REQUEST = 100; // vndb's max
const VOTED_LABEL = 7;
const MENU_HEIGHT = 200;

const userId = findUserId(); // "u123", or null if logged out
const listStates = new Map(); // title id -> { labels, readAt }, labels is null if not on the list
const listReads = new Set(); // title ids being read
const listSaves = new Map(); // title id -> promise of its last save
const listNotices = new Map(); // title id -> { saving: label id } or { error: text }
let userLabels = BUILT_IN_LABELS;
let userLabelsReadAt = 0;

const popupList = element("div", "peek-list");
const pageList = element("div", "peek-list");
pageList.id = "peek-page-list";
const listMenu = element("div", "peek-list-menu");
let listMenuFor = null; // title id

function findUserId() {
  for (const link of document.querySelectorAll("body > nav a[href]")) {
    const match = new URL(link.href).pathname.match(/^\/(u\d+)\/ulist$/);
    if (match) return match[1];
  }
  return null;
}

// reading

async function readUserLabels(freshFor) {
  if (!userId) return;
  if (!userLabelsReadAt) {
    const { listLabels } = await chrome.storage.local.get("listLabels");
    if (listLabels?.userId === userId) {
      userLabels = [...BUILT_IN_LABELS, ...listLabels.labels];
      userLabelsReadAt = listLabels.readAt;
    }
  }
  if (Date.now() - userLabelsReadAt > freshFor) {
    const response = await fetch(`${LIST_API_URL}/ulist_labels`, { credentials: "include" });
    if (!response.ok) throw new Error(`VNDB returned ${response.status}`);
    const labels = (await response.json()).labels
      .filter(({ id }) => id >= FIRST_OWN_LABEL)
      .map(({ id, label }) => ({ id, label }));
    userLabels = [...BUILT_IN_LABELS, ...labels];
    userLabelsReadAt = Date.now();
    await chrome.storage.local.set({ listLabels: { userId, readAt: userLabelsReadAt, labels } });
  }
  drawListControls();
}

function needsReading(id) {
  const readAt = listStates.get(id)?.readAt ?? 0;
  return Date.now() - readAt >= STATES_FRESH_MS && !listReads.has(id);
}

// also asks about the other titles on the page, so it's one request instead of one each
async function readListState(id) {
  if (!needsReading(id)) return;
  const others = findTitleLinks().map((title) => title.id).filter(needsReading);
  const ids = [...new Set([id, ...others])].slice(0, STATES_PER_REQUEST);

  for (const each of ids) listReads.add(each);
  try {
    await fetchListStates(ids);
  } catch {
    // buttons still work, they just won't show what's ticked
  }
  for (const each of ids) listReads.delete(each);
  drawListControls();
}

async function fetchListStates(ids) {
  const askedAt = Date.now();
  const response = await fetch(`${LIST_API_URL}/ulist`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      user: userId,
      filters: ids.length === 1 ? ["id", "=", ids[0]] : ["or", ...ids.map((id) => ["id", "=", id])],
      fields: "labels.id",
      results: STATES_PER_REQUEST,
    }),
  });
  if (!response.ok) return;

  const { results } = await response.json();
  const found = new Map(results.map(({ id, labels }) => [id, labels.map((label) => label.id)]));
  for (const id of ids) {
    // don't overwrite a newer save
    if ((listStates.get(id)?.readAt ?? 0) > askedAt) continue;
    listStates.set(id, { labels: found.get(id) ?? null, readAt: askedAt });
  }
}

// saving

async function askVndb(name, data) {
  let response;
  try {
    response = await fetch(`${location.origin}/js/${name}.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(data),
    });
  } catch {
    throw new Error("Couldn't reach VNDB.");
  }
  if (response.status === 403) throw new Error("VNDB says you're logged out. Log in and reload.");
  if (response.status === 429) throw new Error("VNDB is busy. Try again soon.");
  if (!response.ok) throw new Error(`Not saved (VNDB returned ${response.status}).`);

  const reply = await response.json().catch(() => null);
  if (!reply || typeof reply !== "object" || reply._err || reply._redir) {
    throw new Error("Not saved: VNDB didn't accept it.");
  }
  return reply;
}

// built-in labels replace each other, custom ones don't
function labelsAfter(labels, labelId, on) {
  const isBuiltIn = (id) => BUILT_IN_LABELS.some((label) => label.id === id);
  const kept = labels.filter((id) => id !== labelId && !(on && isBuiltIn(labelId) && isBuiltIn(id)));
  return on ? [...kept, labelId] : kept;
}

async function saveLabel(id, labelId, on) {
  /* saving overwrites every label, so read them again first.
     don't use the api here, it can skip private labels and they'd get deleted. */
  const { results } = await askVndb("UListWidget", { vid: id });
  if (results?.vid !== id || !(results.labels === null || Array.isArray(results.labels))) {
    throw new Error("Not saved: VNDB's answer has changed. The extension needs an update.");
  }

  let labels = results.labels;
  if (on !== (labels ?? []).includes(labelId)) {
    labels = labelsAfter(labels ?? [], labelId, on);
    // vndb handles "voted" itself
    const sent = labels.filter((each) => each !== VOTED_LABEL);
    await askVndb("UListLabelEdit", { vid: id, labels: sent });
  }
  listStates.set(id, { labels, readAt: Date.now() });
  // tells page.js, so vndb's own dropdown shows the change too
  document.dispatchEvent(new CustomEvent("peek-labels-saved", { detail: JSON.stringify({ id, labels }) }));
}

// saves for the same title go one at a time
async function setLabel(id, labelId, on) {
  listNotices.set(id, { saving: labelId });
  drawListControls();

  const previous = listSaves.get(id) ?? Promise.resolve();
  const saving = previous.then(() => saveLabel(id, labelId, on)).then(
    () => null,
    (error) => ({ error: error.message }),
  );
  listSaves.set(id, saving);

  const notice = await saving;
  if (listSaves.get(id) !== saving) return; // a newer click is still saving
  listSaves.delete(id);
  if (notice) listNotices.set(id, notice);
  else listNotices.delete(id);
  drawListControls();
}

// drawing

function showListControls(container, id) {
  if (!userId) return;
  if (container.dataset.id !== (id ?? "")) {
    if (listMenuFor === container.dataset.id) closeListMenu();
    listNotices.forEach((notice, key) => notice.error && listNotices.delete(key));
  }
  container.dataset.id = id ?? "";
  if (id) readListState(id);
  drawListControls();
}

function drawListControls() {
  if (!userId) return;
  for (const container of [popupList, viewerList, pageList]) drawListButtons(container);
  if (listMenuFor) drawListMenu();
}

function drawListButtons(container) {
  const { id } = container.dataset;
  if (!id) {
    container.replaceChildren();
    return;
  }

  const shortcuts = userLabels.filter((label) => settings.shortcuts.includes(label.id));
  container.replaceChildren(...shortcuts.map((label) => labelButton(id, label, "peek-shortcut")));
  // vndb already has a dropdown on title pages
  if (container !== pageList) {
    const menuButton = element("button", "peek-list-open", "My list ▾");
    menuButton.title = "Put this title on your VNDB list";
    menuButton.ariaExpanded = listMenuFor === id;
    container.prepend(menuButton);
  }
  const error = listNotices.get(id)?.error;
  if (error) container.append(element("span", "peek-list-error", error));
}

function drawListMenu() {
  const scrolled = listMenu.scrollTop;
  const buttons = userLabels.map((label) =>
    labelButton(listMenuFor, label, label.id < FIRST_OWN_LABEL ? "" : "peek-own-label"),
  );
  listMenu.replaceChildren(...buttons);
  listMenu.scrollTop = scrolled;
}

function labelButton(id, { id: labelId, label }, className) {
  const on = Boolean(listStates.get(id)?.labels?.includes(labelId));
  const saving = listNotices.get(id)?.saving;
  const mark = saving === labelId ? "…" : on ? "✓" : "+";
  const button = element("button", className, `${mark} ${label}`);
  button.type = "button"; // it's inside a form on title pages
  button.dataset.label = labelId;
  button.classList.toggle("peek-on", on);
  button.ariaPressed = on;
  button.disabled = Boolean(saving);
  return button;
}

// menu and clicks

function openListMenu(container) {
  const button = container.querySelector(".peek-list-open").getBoundingClientRect();
  listMenuFor = container.dataset.id;
  drawListControls();
  (popup.contains(container) ? popup : viewer).append(listMenu);

  const below = window.innerHeight - button.bottom - EDGE_GAP;
  const above = button.top - EDGE_GAP;
  const opensUp = below < MENU_HEIGHT && above > below;
  listMenu.style.maxHeight = `${opensUp ? above : below}px`;
  listMenu.style.top = opensUp ? "auto" : `${button.bottom}px`;
  listMenu.style.bottom = opensUp ? `${window.innerHeight - button.top}px` : "auto";
  const furthestLeft = document.documentElement.clientWidth - listMenu.offsetWidth - EDGE_GAP;
  listMenu.style.left = `${Math.max(EDGE_GAP, Math.min(button.left, furthestLeft))}px`;

  readUserLabels(LABELS_FRESH_IN_MENU_MS).catch(() => {});
}

function closeListMenu() {
  if (!listMenuFor) return;
  listMenuFor = null;
  listMenu.remove();
  drawListControls();
}

// returns true if the click was ours
function handleListClick(event) {
  const container = event.target.closest(".peek-list");
  const inMenu = event.target.closest(".peek-list-menu");
  if (!container && !inMenu) {
    const wasOpen = Boolean(listMenuFor);
    closeListMenu();
    return wasOpen;
  }

  const button = event.target.closest("button");
  if (button?.dataset.label) {
    const id = inMenu ? listMenuFor : container.dataset.id;
    setLabel(id, Number(button.dataset.label), !button.classList.contains("peek-on"));
  } else if (button) {
    if (listMenuFor) closeListMenu();
    else openListMenu(container);
  }
  return true;
}

// title pages

function addPageList() {
  const cell = document.querySelector(".ulistvn td.labels");
  if (!userId || !cell) return;

  // the labels are already in the page
  let title;
  try {
    title = JSON.parse(document.querySelector("#pagevars").textContent).widget.UListVNPage[0][1];
  } catch {
    return;
  }
  listStates.set(title.vid, { labels: title.labels, readAt: Date.now() });
  document.addEventListener("peek-dropdown-changed", (event) => {
    const { id, labels } = JSON.parse(event.detail);
    listStates.set(id, { labels, readAt: Date.now() });
    drawListControls();
  });

  pageList.addEventListener("click", handleListClick);
  cell.append(pageList);
  showListControls(pageList, title.vid);
}
