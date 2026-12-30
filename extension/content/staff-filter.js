const roleFilter = element("div");
roleFilter.id = "peek-role-filter";

const roleOf = (row) => row.querySelector(".tc3")?.textContent.trim() ?? "";

function findCreditsTable() {
  // the voiced characters table looks the same but says "Cast" here
  return [...document.querySelectorAll(".staffroles table")].find(
    (table) => table.querySelector("thead .tc3")?.textContent.trim() === "Role",
  );
}

function addRoleFilter() {
  if (!/^\/s\d+/.test(location.pathname)) return;
  const table = findCreditsTable();
  const body = table?.tBodies[0];
  if (!body) return;

  const rows = [...body.rows];
  const totals = new Map();
  for (const role of rows.map(roleOf)) totals.set(role, (totals.get(role) ?? 0) + 1);
  if (totals.size < 2) return;

  const ticked = new Set();
  const status = element("span", "peek-role-status");
  const applyFilter = () => {
    const shown = rows.filter((row) => !ticked.size || ticked.has(roleOf(row)));
    // remove rows instead of hiding them, keeps the striping even
    body.replaceChildren(...shown);
    status.textContent = ticked.size ? `Showing ${shown.length} of ${rows.length}` : "";
    scheduleMarking();
  };

  roleFilter.append(element("span", "peek-role-heading", "Show only:"));
  for (const [role, total] of [...totals].sort((a, b) => b[1] - a[1])) {
    const box = element("input");
    box.type = "checkbox";
    box.addEventListener("change", () => {
      if (box.checked) ticked.add(role);
      else ticked.delete(role);
      applyFilter();
    });
    const label = element("label");
    label.append(box, ` ${role} (${total})`);
    roleFilter.append(label);
  }
  roleFilter.append(status);
  table.before(roleFilter);
}
