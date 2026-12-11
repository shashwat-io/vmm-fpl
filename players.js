/* Player projections table: filters + sorting over data/players.json. Unknown xP (null) sorts last, never as 0. */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const box = document.getElementById("players");
  const v = box.dataset.v;
  let P = null, sortKey = "total", sortDir = -1, limit = 60;
  const f = { pos: "", team: "", max: "", q: "", n: 4, vmm: "" };

  const total = (p, n) => { let s = 0; for (let k = 0; k < n; k++) { if (p.xp[k] == null) return null; s += p.xp[k]; } return s; };
  const val = (p, key, n) => ({
    name: p.name, team: p.team, pos: p.pos, price: p.price, own: p.owned_pct, p60: p.p60[0], total: total(p, n),
    per: total(p, n) == null ? null : total(p, n) / (p.price / 10),
  })[key] ?? (key.startsWith("gw") ? p.xp[+key.slice(2)] : null);

  function rows() {
    const n = Math.min(f.n, P.gws.length), q = norm(f.q.trim());
    let L = P.players.filter((p) => (!f.pos || p.pos === f.pos) && (!f.team || p.team === f.team) &&
      (!f.max || p.price <= Math.round(parseFloat(f.max) * 10)) && (!q || norm(p.name + " " + p.full).includes(q)) &&
      (!f.vmm || (f.vmm === "any" ? p.vmm.length : !p.vmm.length)) && p.status !== "u");
    L.sort((a, b) => {
      const x = val(a, sortKey, n), y = val(b, sortKey, n);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "string" ? x.localeCompare(y) : x - y) * sortDir;
    });
    return { L, n };
  }

  function draw() {
    const { L, n } = rows();
    const gwh = P.gws.slice(0, n).map((g, k) => `<th class="n sort" data-k="gw${k}">GW${g}</th>`).join("");
    const th = (k, t, cls = "") => `<th class="sort ${cls}" data-k="${k}">${t}${sortKey === k ? (sortDir < 0 ? " ▼" : " ▲") : ""}</th>`;
    let h = `<p class="mut">${L.length} players. Tap a column to sort.</p><div class="scroll"><table><tr>${th("name", "Player")}${th("pos", "Pos")}` +
      `${th("price", "£", "n")}${th("own", "Own%", "n")}${th("p60", "60+ min", "n")}${gwh}${n > 1 ? th("total", "Total", "n") : ""}${th("per", "Pts/£m", "n")}</tr>`;
    for (const p of L.slice(0, limit)) {
      const t = total(p, n);
      const flag = p.status !== "a" ? ` <span class="warn" title="${esc(p.news)}">⚠${p.chance != null ? " " + p.chance + "%" : ""}</span>` : "";
      h += `<tr><td><b>${esc(p.name)}</b>${flag}<div class="sub mut">${esc(p.team)}${p.vmm.length ? " · VMM: " + p.vmm.map(esc).join(", ") : ""}</div></td>` +
        `<td>${p.pos}</td><td class="n">${(p.price / 10).toFixed(1)}</td><td class="n">${p.owned_pct.toFixed(1)}</td>` +
        `<td class="n">${p.p60[0] == null ? "–" : Math.round(p.p60[0] * 100) + "%"}</td>` +
        P.gws.slice(0, n).map((g, k) => `<td class="n">${p.xp[k] == null ? "–" : p.xp[k].toFixed(1)}</td>`).join("") +
        (n > 1 ? `<td class="n"><b>${t == null ? "–" : t.toFixed(1)}</b></td>` : "") +
        `<td class="n">${t == null ? "–" : (t / (p.price / 10)).toFixed(2)}</td></tr>`;
    }
    h += "</table></div>";
    if (L.length > limit) h += `<p><button type="button" id="more" class="pill" style="padding:6px 12px">Show ${Math.min(60, L.length - limit)} more</button></p>`;
    const out = document.getElementById("ptable");
    out.innerHTML = h;
    out.querySelectorAll("th.sort").forEach((e) => e.addEventListener("click", () => {
      const k = e.dataset.k;
      if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = ["name", "team", "pos", "price"].includes(k) ? 1 : -1; }
      draw();
    }));
    const more = document.getElementById("more");
    if (more) more.addEventListener("click", () => { limit += 60; draw(); });
  }

  fetch(`data/players.json?v=${encodeURIComponent(v)}`).then((r) => r.json()).then((d) => {
    P = d;
    const teams = [...new Set(P.players.map((p) => p.team))].sort();
    box.innerHTML = `<div class="flt">
      <select data-f="pos"><option value="">All positions</option><option>GKP</option><option>DEF</option><option>MID</option><option>FWD</option></select>
      <select data-f="team"><option value="">All teams</option>${teams.map((t) => `<option>${esc(t)}</option>`).join("")}</select>
      <input data-f="max" type="number" step="0.5" min="3.5" max="16" placeholder="Max £m" style="width:90px">
      <select data-f="n">${P.gws.map((g, k) => `<option value="${k + 1}" ${k + 1 === Math.min(4, P.gws.length) ? "selected" : ""}>Next ${k + 1} GW${k ? "s" : ""}</option>`).join("")}</select>
      <select data-f="vmm"><option value="">Everyone</option><option value="any">Owned in VMM</option><option value="none">Not owned in VMM</option></select>
      <input data-f="q" type="search" placeholder="Search name" style="flex:1;min-width:120px"></div><div id="ptable"></div>`;
    box.querySelectorAll("[data-f]").forEach((e) => e.addEventListener("input", () => {
      f[e.dataset.f] = e.dataset.f === "n" ? +e.value : e.value;
      limit = 60;
      draw();
    }));
    draw();
  }).catch(() => { box.innerHTML = '<p class="bad">Couldn\'t load player data. Refresh to try again.</p>'; });
})();
