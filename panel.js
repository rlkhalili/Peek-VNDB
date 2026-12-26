const form = document.querySelector("form");
const RATING_GROUPS = [
  ["showSafe", "showSuggestive", "showExplicit"],
  ["showTame", "showViolent", "showBrutal"],
];

// if a whole group is unticked, nothing rated can show
function updateWarning() {
  const emptyGroup = RATING_GROUPS.some((names) => names.every((name) => !form.elements[name].checked));
  form.querySelector(".warning").hidden = !emptyGroup;
}

async function addShortcuts(chosen) {
  const { listLabels } = await chrome.storage.local.get("listLabels");
  const boxes = [...BUILT_IN_LABELS, ...(listLabels?.labels ?? [])].map(({ id, label }) => {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.name = "shortcut";
    box.value = id;
    box.checked = chosen.includes(id);
    const line = document.createElement("label");
    line.append(box, ` ${label}`);
    return line;
  });
  document.querySelector("#shortcuts").replaceChildren(...boxes);
}

readSettings().then((settings) => {
  addShortcuts(settings.shortcuts);
  for (const [name, value] of Object.entries(settings)) {
    const field = form.elements[name];
    if (!field) continue;
    if (field.type === "checkbox") field.checked = value;
    else field.value = value;
  }
  updateWarning();
});

form.addEventListener("change", ({ target }) => {
  if (target.name === "shortcut") {
    const ticked = [...form.querySelectorAll("[name=shortcut]:checked")].map((box) => Number(box.value));
    chrome.storage.sync.set({ shortcuts: ticked });
    return;
  }
  const value = target.type === "checkbox" ? target.checked : target.value;
  chrome.storage.sync.set({ [target.name]: value });
  updateWarning();
});
