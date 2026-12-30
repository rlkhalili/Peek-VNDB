// used by both the page scripts and the panel

const DEFAULT_SETTINGS = Object.freeze({
  openWith: "delay", // or "shift"

  // a screenshot needs both of its ratings ticked
  showSafe: true,
  showSuggestive: false,
  showExplicit: false,
  showTame: true,
  showViolent: false,
  showBrutal: false,
  showUnrated: false,

  shortcuts: [5], // label ids that get their own button
});

// vndb's label ids. 7 is "voted", vndb itself handles that one
const BUILT_IN_LABELS = [
  { id: 1, label: "Playing" },
  { id: 2, label: "Finished" },
  { id: 3, label: "Stalled" },
  { id: 4, label: "Dropped" },
  { id: 5, label: "Wishlist" },
  { id: 6, label: "Blacklist" },
];
const FIRST_OWN_LABEL = 10; // labels the user makes on vndb get ids from 10 up

function readSettings() {
  return chrome.storage.sync.get({ ...DEFAULT_SETTINGS }); // fills in whatever isn't saved yet
}

function watchSettings(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    const changed = {};
    for (const [name, { newValue }] of Object.entries(changes)) {
      if (name in DEFAULT_SETTINGS) changed[name] = newValue ?? DEFAULT_SETTINGS[name];
    }
    callback(changed);
  });
}
