/* League race: league position after every GW (1 at the top), one 2px line per manager, names at the line ends,
 * crosshair + tooltip with every position and total for the hovered GW. Colours: validated categorical palette,
 * fixed order by manager, light and dark steps (see the dataviz palette). */
(function () {
  "use strict";
  const box = document.getElementById("race");
  const src = document.getElementById("race-data");
  if (!box || !src) return;
  const d = JSON.parse(src.textContent);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
  const DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
  const dark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const col = (k) => (dark ? DARK : LIGHT)[k % 8];
  const dash = (k) => (k >= 8 ? ' stroke-dasharray="6 4"' : ""); // series 9+ reuse a hue, told apart by a dashed line
  const n = d.series.length, G = d.gws.length;
  const W = Math.max(600, G * 34 + 170), H = 40 + n * 34, L = 34, R = 120, T = 16, B = 26;
  const x = (i) => L + (G === 1 ? 0 : (i * (W - L - R)) / (G - 1));
  const y = (p) => T + ((p - 1) * (H - T - B)) / Math.max(1, n - 1);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="League position by gameweek" style="display:block;min-width:520px;font:12px system-ui">`;
  for (let p = 1; p <= n; p++) s += `<line x1="${L}" x2="${W - R}" y1="${y(p)}" y2="${y(p)}" stroke="var(--line)" stroke-width="1"/><text x="${L - 8}" y="${y(p) + 4}" text-anchor="end" fill="var(--mut)">${p}</text>`;
  d.gws.forEach((g, i) => { if (G <= 20 || i % 2 === 0 || i === G - 1) s += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" fill="var(--mut)">${g}</text>`; });
  const ends = [];
  d.series.forEach((sr, k) => {
    let path = "", pen = false;
    sr.pos.forEach((p, i) => {
      if (p == null) { pen = false; return; }
      path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`;
      pen = true;
    });
    s += `<path d="${path}" fill="none" stroke="${col(k)}" stroke-width="2"${dash(k)} stroke-linejoin="round" stroke-linecap="round" data-k="${k}"/>`;
    const li = sr.pos.length - 1 - [...sr.pos].reverse().findIndex((p) => p != null);
    if (li < sr.pos.length) ends.push({ k, p: sr.pos[li], i: li });
  });
  // end labels: managers tied on a position share one label line
  const byPos = {};
  for (const e of ends) (byPos[e.p] = byPos[e.p] || []).push(e);
  for (const [p, es] of Object.entries(byPos)) {
    s += `<text x="${W - R + 8}" y="${y(+p) + 4}" fill="var(--fg)">` +
      es.map((e, j) => `${j ? '<tspan fill="var(--mut)">, </tspan>' : ""}<tspan>${esc(d.series[e.k].name)}</tspan>`).join("") + "</text>";
    es.forEach((e) => { s += `<circle cx="${x(e.i)}" cy="${y(+p)}" r="4" fill="${col(e.k)}" stroke="var(--card)" stroke-width="2"/>`; });
  }
  s += `<line id="rx" y1="${T - 6}" y2="${H - B + 4}" stroke="var(--mut)" stroke-width="1" stroke-dasharray="3 3" visibility="hidden"/><g id="rdots"></g>`;
  s += `<rect x="${L - 10}" y="0" width="${W - L - R + 20}" height="${H}" fill="transparent" id="rhit"/></svg>`;
  box.style.position = "relative";
  box.innerHTML = s + '<div id="rtip" class="card" style="position:absolute;display:none;pointer-events:none;margin:0;padding:8px 10px;font-size:13px;min-width:150px;box-shadow:0 2px 8px rgba(0,0,0,.15)"></div>' +
    '<div class="sub" style="display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:6px">' +
    d.series.map((sr, k) => `<span><svg width="18" height="4" style="vertical-align:middle;margin-right:5px"><line x1="1" x2="17" y1="2" y2="2" stroke="${col(k)}" stroke-width="3" stroke-linecap="round"${dash(k) ? ' stroke-dasharray="5 3"' : ""}/></svg>${esc(sr.name)}</span>`).join("") + "</div>";
  const svg = box.querySelector("svg"), tip = box.querySelector("#rtip"), rx = box.querySelector("#rx"), dots = box.querySelector("#rdots");
  function show(ev) {
    const pt = svg.getBoundingClientRect();
    const sx = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - pt.left) * (W / pt.width);
    let i = Math.round(((sx - L) * (G - 1)) / (W - L - R));
    i = Math.max(0, Math.min(G - 1, isFinite(i) ? i : 0));
    rx.setAttribute("x1", x(i)); rx.setAttribute("x2", x(i)); rx.setAttribute("visibility", "visible");
    const rows = d.series.map((sr, k) => ({ k, name: sr.name, p: sr.pos[i], t: sr.total[i] })).filter((r) => r.p != null).sort((a, b) => a.p - b.p);
    dots.innerHTML = rows.map((r) => `<circle cx="${x(i)}" cy="${y(r.p)}" r="4" fill="${col(r.k)}" stroke="var(--card)" stroke-width="2"/>`).join("");
    tip.innerHTML = `<b>GW${d.gws[i]}</b>` + rows.map((r) => `<div style="display:flex;gap:8px;justify-content:space-between"><span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${col(r.k)};margin-right:5px"></span>${r.p}. ${esc(r.name)}</span><span class="mut">${r.t}</span></div>`).join("");
    tip.style.display = "block";
    const px = (x(i) * pt.width) / W;
    tip.style.left = Math.min(px + 12, box.clientWidth - tip.offsetWidth - 4) + box.scrollLeft + "px";
    tip.style.top = "8px";
  }
  function hide() { tip.style.display = "none"; rx.setAttribute("visibility", "hidden"); dots.innerHTML = ""; }
  const hit = box.querySelector("#rhit");
  hit.addEventListener("mousemove", show);
  hit.addEventListener("touchstart", show, { passive: true });
  hit.addEventListener("touchmove", show, { passive: true });
  hit.addEventListener("mouseleave", hide);
})();
