/* Live VMM table: reads data/live.json (written by `fpl site live` / the full build) and re-checks every 2 minutes. */
(function () {
  "use strict";
  const CHIP = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
  const STATE = { done: "✓", playing: "▶", to_play: "·", out: "✗", unknown: "?" };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ist = (u) => new Date(u).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const open = new Set();

  function render(d) {
    const el = document.getElementById("live");
    if (!d || !d.gw) { el.innerHTML = '<p class="mut">No gameweek has started yet.</p>'; return; }
    const m = d.matches;
    let h = `<div class="card"><div class="big">GW${d.gw} ${m.live ? '<span class="tag">LIVE</span>' : m.finished === m.total ? "· finished" : ""}</div>` +
      `<p class="mut">${m.finished}/${m.total} matches done${m.live ? `, ${m.live} in play` : ""} · data from ${esc(ist(d.built_utc))} IST` +
      `${d.bonus_provisional ? " · includes provisional bonus" : ""}. Updates every ~20 min during matches.</p></div>`;
    h += '<div class="card"><h2>Table</h2><div class="scroll"><table><tr><th>#</th><th>Manager</th><th class="n">GW</th><th class="n">Total</th><th>Captain</th><th class="n">Left</th></tr>';
    for (const r of d.table) {
      if (r.error) { h += `<tr><td></td><td>${esc(r.name)}</td><td colspan="4" class="mut">${esc(r.error)}</td></tr>`; continue; }
      h += `<tr class="row-click" data-n="${esc(r.name)}"><td>${r.rank}</td><td><b>${esc(r.name)}</b>${r.chip ? ` <span class="pill">${esc(CHIP[r.chip] || r.chip)}</span>` : ""}</td>` +
        `<td class="n"><b>${r.gw_points}</b>${r.hit ? `<div class="sub warn">−${r.hit} hit</div>` : ""}</td><td class="n">${r.total == null ? "–" : r.total}</td>` +
        `<td>${esc(r.captain || "–")}</td><td class="n">${r.left_to_play}</td></tr>`;
      if (open.has(r.name)) h += `<tr><td></td><td colspan="5">${detail(r)}</td></tr>`;
    }
    h += '</table></div><p class="mut">Tap a name to see their players. Left = players still to play. ✓ played · ▶ playing · · yet to play · ✗ didn\'t play.</p></div>';
    h += moves(d.table);
    h += '<div class="card"><h2>Matches</h2><table>' + d.fixtures.map((f) =>
      `<tr><td class="n">${esc(f.h)}</td><td style="text-align:center">${f.started ? `<b>${f.hs ?? 0} – ${f.as ?? 0}</b>` : `<span class="mut">${f.kickoff ? esc(ist(f.kickoff)) : "TBC"}</span>`}</td>` +
      `<td>${esc(f.a)}</td><td class="mut">${f.done ? "FT" : f.started ? esc(f.minutes) + "'" : ""}</td></tr>`).join("") + "</table></div>";
    el.innerHTML = h;
    el.querySelectorAll("tr.row-click").forEach((tr) => tr.addEventListener("click", () => {
      const n = tr.dataset.n;
      open.has(n) ? open.delete(n) : open.add(n);
      render(d);
    }));
  }

  /* Deadline day: everyone's moves for this GW (transfers, chip, captain, hit) in one place. */
  function moves(table) {
    const rows = table.filter((r) => !r.error).map((r) => {
      const mv = r.moves;
      const tr = mv == null ? '<span class="mut">last week\'s team not saved</span>'
        : !mv.n ? '<span class="mut">no transfers</span>'
        : mv.pairs.map((x) => `${esc(x.out)} → <b>${esc(x.in)}</b>`).join("<br>");
      return `<tr><td><b>${esc(r.name)}</b>${r.chip ? `<div class="sub"><span class="pill">${esc(CHIP[r.chip] || r.chip)}</span></div>` : ""}</td>` +
        `<td class="sub">${tr}${r.hit ? `<div class="warn">−${r.hit} hit</div>` : ""}</td><td>${esc(r.captain || "–")}</td></tr>`;
    }).join("");
    return `<div class="card"><h2>This week's moves</h2><div class="scroll"><table><tr><th>Manager</th><th>Out → in</th><th>Captain</th></tr>${rows}</table></div>` +
      '<p class="mut">Compared with each squad last gameweek, so it shows up as soon as the deadline passes. Players are paired by position; with two moves in the same position the pairing may differ from the swap they made. On a Free Hit it shows the temporary team.</p></div>';
  }

  function detail(r) {
    const rows = r.players.map((p) => `<tr class="${p.mult ? "" : "mut"}"><td>${esc(p.pos)}</td><td>${esc(p.name)}${p.captain ? ' <span class="tag">C</span>' : ""}` +
      `${p.sub_in ? ' <span class="good sub">sub in</span>' : ""}${p.sub_out ? ' <span class="warn sub">subbed off</span>' : ""}</td>` +
      `<td>${STATE[p.state] || ""}</td><td class="n">${p.points == null ? "–" : p.points}${p.mult > 1 ? " ×" + p.mult : ""}</td></tr>`).join("");
    return `<table class="sub">${rows}</table>` +
      (r.differentials.length ? `<p class="sub"><b>Only they have:</b> ${r.differentials.map(esc).join(", ")}</p>` : "") +
      (r.threats.length ? `<p class="sub"><b>Threats</b> (most of the league has, they don't): ${r.threats.map(esc).join(", ")}</p>` : "");
  }

  function load() {
    fetch("data/live.json?t=" + Date.now()).then((r) => (r.ok ? r.json() : null)).then(render)
      .catch(() => { document.getElementById("live").innerHTML = '<p class="bad">Couldn\'t load the live table. Refresh to try again.</p>'; });
  }
  load();
  setInterval(load, 120000);
})();
