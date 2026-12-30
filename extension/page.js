/* keeps vndb's "my labels" dropdown in sync with the buttons.
   it saves from its own memory, so itd undo changes otherwise.
   has to run inside the page to reach that memory. */

(() => {
  // see js/user/List.js and js/basic/utils.js in vndb's source
  const [widgetId, title] = window.pageVars?.widget?.UListVNPage?.[0] ?? [];
  const widget = document.querySelector(`#widget${widgetId}`);
  if (!title || !widget) return;

  let known = JSON.stringify(title.labels);

  new MutationObserver(() => {
    const labels = JSON.stringify(title.labels);
    if (labels === known) return;
    known = labels;
    document.dispatchEvent(
      new CustomEvent("peek-dropdown-changed", { detail: JSON.stringify({ id: title.vid, labels: title.labels }) }),
    );
  }).observe(widget, { childList: true, subtree: true, characterData: true });

  document.addEventListener("peek-labels-saved", (event) => {
    const { id, labels } = JSON.parse(event.detail);
    if (id !== title.vid) return;
    title.labels = labels;
    known = JSON.stringify(labels);
    if (typeof m !== "undefined") m.redraw(); // mithril, what vndb uses for its widgets
  });
})();
