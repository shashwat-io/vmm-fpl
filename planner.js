/* Transfer planner: pick a friend, sell/buy players, see the legal best XI, captain, hits and xP vs making no moves.
 * Money is integer tenths of £1m. A player whose xP is unknown (null) is never picked for the XI and is flagged. */
const PlannerCore = (function () {
  "use strict";
  const POS = ["GKP", "DEF", "MID", "FWD"];
  const MIN = { GKP: 1, DEF: 3, MID: 2, FWD: 1 };
  /* Best legal XI for GW index k from 15 squad players: 1 GKP, >=3 DEF, >=2 MID, >=1 FWD, 11 players, max xP. */
  function bestXI(players, k) {
    const known = players.filter((p) => p.xp[k] != null).sort((a, b) => b.xp[k] - a.xp[k]);
    const xi = [], cnt = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
    for (const pos of POS) for (const p of known) if (p.pos === pos && cnt[pos] < MIN[pos]) { xi.push(p); cnt[pos]++; }
    for (const p of known) {
      if (xi.length >= 11) break;
      if (xi.includes(p) || p.pos === "GKP") continue;
      const max = { DEF: 5, MID: 5, FWD: 3 }[p.pos];
      if (cnt[p.pos] < max) { xi.push(p); cnt[p.pos]++; }
    }
    if (xi.length < 11 || cnt.GKP < 1) return null;
    const cap = xi.reduce((a, b) => (b.xp[k] > a.xp[k] ? b : a));
    return { xi, cap, pts: xi.reduce((s, p) => s + p.xp[k], 0) + cap.xp[k] };
  }

  return { POS, bestXI };
})();
if (typeof module !== "undefined") module.exports = PlannerCore;

if (typeof document !== "undefined") (function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const m = (t) => "£" + (t / 10).toFixed(1) + "m";
  const box = document.getElementById("planner");
  const v = box.dataset.v;
  const friends = JSON.parse(box.dataset.friends);
  const POS = PlannerCore.POS;
  const bestXI = (ids, k) => PlannerCore.bestXI(ids.map((i) => byId[i]), k);
  let P = null, byId = null, F = null, squad = [], base = [], sells = {}, n = 1, picking = null, q = "";

  function horizon(ids) {
    let s = 0;
    const per = [];
    for (let k = 0; k < n; k++) {
      const r = bestXI(ids, k);
      if (!r) return { total: null, per };
      per.push(r);
      s += r.pts;
    }
    return { total: s, per };
  }

  function bank() {
    let b = F.bank;
    for (const [out, inn] of Object.entries(sells)) b += sellPrice(+out) - (inn ? byId[inn].price : 0);
    return b;
  }
  const sellPrice = (id) => { const s = F.squad.find((x) => x.element === id); return s ? s.sell : byId[id].price; };
  const done = () => Object.values(sells).filter(Boolean).length;
  const clubCount = (ids, team) => ids.filter((i) => byId[i].team === team).length;

  function draw() {
    const ids = squad.slice();
    const k = done(), hits = Math.max(0, k - F.free_transfers) * F.hit_cost, b = bank();
    const pending = Object.values(sells).some((x) => !x);
    const now = horizon(ids), old = horizon(base);
    const gain = now.total == null || old.total == null ? null : now.total - hits - old.total;
    let h = `<p class="mut">GW${P.gws[0]} deadline ${esc(F.deadline_ist || "")}. ${F.free_transfers} free transfer${F.free_transfers === 1 ? "" : "s"}, ` +
      `bank ${m(F.bank)}, extra transfers cost ${F.hit_cost} pts each.${F.estimated_prices ? " Some sale prices are estimated." : ""}</p>`;
    h += `<div class="flt"><label>Plan over <select id="hz">${P.gws.map((g, i) => `<option value="${i + 1}" ${i + 1 === n ? "selected" : ""}>${i + 1} GW${i ? "s" : ""}</option>`).join("")}</select></label>` +
      `<button type="button" class="pill" id="reset" style="padding:6px 12px">Reset</button></div>`;
    h += `<div class="card" style="margin:8px 0"><b>${k} transfer${k === 1 ? "" : "s"}</b> · hits <b class="${hits ? "bad" : ""}">−${hits}</b> · bank after <b class="${b < 0 ? "bad" : ""}">${m(b)}</b>` +
      (pending ? ' · <span class="warn">pick a replacement for every player you sell</span>' : "") +
      `<div style="margin-top:6px">Expected points over ${n} GW${n > 1 ? "s" : ""} (best XI + captain each week): ` +
      `<b>${now.total == null ? "–" : (now.total - hits).toFixed(1)}</b> vs <b>${old.total == null ? "–" : old.total.toFixed(1)}</b> with no moves → ` +
      `<b class="${gain == null ? "" : gain >= 0 ? "good" : "bad"}">${gain == null ? "unknown" : (gain >= 0 ? "+" : "") + gain.toFixed(1)}</b></div></div>`;
    h += '<div class="scroll"><table><tr><th>Pos</th><th>Player</th><th class="n">Sell/Buy</th>' +
      P.gws.slice(0, n).map((g) => `<th class="n">GW${g}</th>`).join("") + "<th></th></tr>";
    const first = now.per[0];
    const sorted = ids.slice().sort((a, b) => POS.indexOf(byId[a].pos) - POS.indexOf(byId[b].pos));
    for (const id of sorted) {
      const p = byId[id], isNew = !base.includes(id);
      const inXI = first && first.xi.includes(p), isCap = first && first.cap === p;
      h += `<tr${inXI ? "" : ' class="mut"'}><td>${p.pos}</td><td><b>${esc(p.name)}</b>${isCap ? " (C)" : ""}${isNew ? ' <span class="pill good">in</span>' : ""}` +
        `${p.status !== "a" ? ` <span class="warn" title="${esc(p.news)}">⚠</span>` : ""}<div class="sub mut">${esc(p.team)}${inXI ? "" : " · bench GW" + P.gws[0]}</div></td>` +
        `<td class="n">${m(isNew ? p.price : sellPrice(id))}</td>` +
        P.gws.slice(0, n).map((g, i) => `<td class="n">${p.xp[i] == null ? "–" : p.xp[i].toFixed(1)}</td>`).join("") +
        `<td><button type="button" class="pill" data-sell="${id}" style="padding:4px 10px">${isNew ? "undo" : "sell"}</button></td></tr>`;
    }
    for (const [out, inn] of Object.entries(sells)) {
      if (inn) continue;
      const p = byId[+out];
      h += `<tr><td>${p.pos}</td><td class="mut"><s>${esc(p.name)}</s> <span class="sub">sold for ${m(sellPrice(+out))}</span></td>` +
        `<td colspan="${n + 1}"><button type="button" class="pill" data-pick="${out}" style="padding:4px 10px">choose replacement</button>` +
        ` <button type="button" class="pill" data-keep="${out}" style="padding:4px 10px">keep him</button></td><td></td></tr>`;
    }
    h += "</table></div>";
    if (picking != null) h += pickerHTML(+picking);
    box.querySelector("#pl").innerHTML = h;
    wire();
  }

  function pickerHTML(out) {
    const pos = byId[out].pos, budget = bank() + 0, ids = squad;
    const total = (p) => { let s = 0; for (let k = 0; k < n; k++) { if (p.xp[k] == null) return null; s += p.xp[k]; } return s; };
    const qq = norm(q.trim());
    const L = P.players.filter((p) => p.pos === pos && !ids.includes(p.id) && p.can_select && p.status !== "u" &&
      (!qq || norm(p.name + " " + p.full).includes(qq)))
      .map((p) => ({ p, t: total(p), ok: p.price <= budget, club: clubCount(ids, p.team) < P.team_limit }))
      .sort((a, b) => (b.ok && b.club) - (a.ok && a.club) || (b.t ?? -1) - (a.t ?? -1)).slice(0, 25);
    let h = `<div class="card" style="margin-top:10px"><h2>Replace ${esc(byId[out].name)} (${pos}) · up to ${m(budget)}</h2>` +
      `<input id="pq" type="search" placeholder="Search name" value="${esc(q)}" style="width:100%;margin-bottom:6px">` +
      `<div class="scroll"><table><tr><th>Player</th><th class="n">Price</th><th class="n">xP ${n} GW${n > 1 ? "s" : ""}</th><th></th></tr>`;
    for (const { p, t, ok, club } of L) {
      const why = !ok ? "too expensive" : !club ? `already ${P.team_limit} from ${esc(p.team)}` : "";
      h += `<tr${why ? ' class="mut"' : ""}><td><b>${esc(p.name)}</b>${p.status !== "a" ? ` <span class="warn" title="${esc(p.news)}">⚠</span>` : ""}` +
        `<div class="sub mut">${esc(p.team)}${p.vmm.length ? " · VMM: " + p.vmm.map(esc).join(", ") : ""}</div></td>` +
        `<td class="n">${m(p.price)}</td><td class="n">${t == null ? "–" : t.toFixed(1)}</td>` +
        `<td>${why ? `<span class="sub">${why}</span>` : `<button type="button" class="pill" data-buy="${p.id}" style="padding:4px 10px">buy</button>`}</td></tr>`;
    }
    return h + "</table></div></div>";
  }

  function wire() {
    const $ = (s) => box.querySelectorAll(s);
    box.querySelector("#hz").addEventListener("change", (e) => { n = +e.target.value; draw(); });
    box.querySelector("#reset").addEventListener("click", () => { squad = base.slice(); sells = {}; picking = null; draw(); });
    $("[data-sell]").forEach((b) => b.addEventListener("click", () => {
      const id = +b.dataset.sell;
      if (!base.includes(id)) {  // undo a buy: back to "sold, needs replacement"
        const out = Object.keys(sells).find((o) => sells[o] === id);
        sells[out] = null; squad = squad.filter((x) => x !== id); picking = out;
      } else { sells[id] = null; squad = squad.filter((x) => x !== id); picking = id; }
      q = ""; draw();
    }));
    $("[data-keep]").forEach((b) => b.addEventListener("click", () => {
      const id = +b.dataset.keep; delete sells[id]; squad.push(id); if (picking == id) picking = null; draw();
    }));
    $("[data-pick]").forEach((b) => b.addEventListener("click", () => { picking = +b.dataset.pick; q = ""; draw(); }));
    $("[data-buy]").forEach((b) => b.addEventListener("click", () => {
      const id = +b.dataset.buy; sells[picking] = id; squad.push(id); picking = null; draw();
    }));
    const pq = box.querySelector("#pq");
    if (pq) pq.addEventListener("input", (e) => {
      q = e.target.value; const pos = e.target.selectionStart; draw();
      const nq = box.querySelector("#pq"); nq.focus(); nq.setSelectionRange(pos, pos);
    });
  }

  function load(slug) {
    box.querySelector("#pl").innerHTML = '<p class="mut">Loading…</p>';
    fetch(`data/${slug}.json?v=${encodeURIComponent(v)}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
      F = d;
      if (!d.ok || !d.squad.length) { box.querySelector("#pl").innerHTML = `<p class="bad">No team data for ${esc(d.name)} in this build.</p>`; return; }
      base = d.squad.map((s) => s.element).filter((i) => byId[i]);
      squad = base.slice(); sells = {}; picking = null; draw();
    }).catch(() => { box.querySelector("#pl").innerHTML = '<p class="bad">Couldn\'t load that team. Refresh to try again.</p>'; });
  }

  fetch(`data/players.json?v=${encodeURIComponent(v)}`).then((r) => r.json()).then((d) => {
    P = d; byId = {}; for (const p of P.players) byId[p.id] = p;
    n = Math.min(3, P.gws.length);
    const saved = localStorage.getItem("vmm-planner-friend");
    box.innerHTML = `<div class="flt"><label>Team <select id="who">${friends.map(([s, name]) => `<option value="${esc(s)}" ${s === saved ? "selected" : ""}>${esc(name)}</option>`).join("")}</select></label></div><div id="pl"></div>`;
    const who = box.querySelector("#who");
    who.addEventListener("change", () => { localStorage.setItem("vmm-planner-friend", who.value); load(who.value); });
    load(who.value);
  }).catch(() => { box.innerHTML = '<p class="bad">Couldn\'t load player data. Refresh to try again.</p>'; });
})();
