/* VMM FPL bot: a small rule-based helper that runs entirely in the browser.
 * No AI, no server, nothing sent anywhere. It reads two files published with the site:
 *   data/players.json   every player's public FPL facts + the model's expected points (xP) per upcoming GW
 *   data/<friend>.json  that friend's squad, sale prices, bank, free transfers, chips and this week's plan
 * Money is in tenths of £1m (as FPL stores it). A null xP means "unknown", never zero.
 * Copied verbatim into the built site as bot.js by fplpipe/site.py.
 */
(function (root) {
  "use strict";

  const CHIPS = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
  const CHIP_WORDS = [
    [/\b(wild ?card|wc)\b/, "wildcard"], [/\b(free ?hit|fh)\b/, "freehit"],
    [/\b(bench ?boost|bb)\b/, "bboost"], [/\b(triple ?capt(ain)?|tc|3xc)\b/, "3xc"],
  ];
  const POS_WORDS = [
    [/\b(gk|gkp|gks|goalkeepers?|keepers?|goalies?)\b/, "GKP"], [/\b(def|defs|defenders?|defence|defense|cbs?|full ?backs?)\b/, "DEF"],
    [/\b(mid|mids|midfielders?|midfield)\b/, "MID"], [/\b(fwd|fwds|forwards?|strikers?|st)\b/, "FWD"],
  ];
  const POS_NAME = { GKP: "goalkeeper", DEF: "defender", MID: "midfielder", FWD: "forward" };
  // Words that are never read as player names (so "best" or "captain" can't match a surname).
  const STOP = new Set(("a an and are am be best better bench boost bring budget buy by can captain cheap cheapest chip chips " +
    "compare def defender defenders do does for fh fwd forward from get gk gkp goalkeeper good gw gws hit how i if in is it " +
    "keep keeper m me mid midfielder million my next of on or out over pick play player players points pts replace sell " +
    "should squad st striker swap team than that the this to top transfer triple tc under use vs wc week weeks what when " +
    "which who whom why wildcard will with worth you your free bb 3xc help hi hello hey team plan options option instead " +
    "cap capt vice c v captaincy against fixtures fixture price cost value now today tomorrow good bad below max less upto " +
    "up rather than or else also any all some about think playing play plays against form injured injury fit start " +
    "starting starts minutes nailed rotation home away double blank dgw bgw bank ft fts then there them they he his him " +
    "she her need want would could maybe really still just going gonna wanna buying selling sold bought holding hold " +
    "gameweek gameweeks games game matches match transfers bring get got have has had been being was were did done " +
    "more most less least much many very too so not no yes yeah ok okay please thanks thank lol bro mate guys rate rating rated " +
    "replacement replacements upgrade downgrade alternative alternatives recommend suggest enabler enablers rid instead " +
    "versus armband defenders midfielders forwards strikers keepers goalies midfield defence defense fullback fullbacks " +
    "backs full cb cbs fwds mids defs gks goalkeepers forwards chance odds xp xpts expected score scores fpl fantasy " +
    "premier league differential differentials punt template owned ownership ahead look looks there's what's who's " +
    "it's i'm should've like go going than our out in where hit hits minus cost costs wildcarding bboost").split(" "));

  // ------------------------------------------------------------------ helpers
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function norm(s) {
    return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/[øØ]/g, "o").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, " ").trim();
  }
  function money(t) { return t == null ? "–" : "£" + (t / 10).toFixed(1) + "m"; }
  function pts(v, sign) { return v == null ? "–" : (sign && v > 0 ? "+" : "") + v.toFixed(1); }
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        best = Math.min(best, cur[j]);
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  // Sum of xP over the first n GWs; null if any of them is unknown.
  function total(p, n) {
    let s = 0;
    for (let k = 0; k < n; k++) { const v = p.xp[k]; if (v == null) return null; s += v; }
    return s;
  }
  function gwLabel(ctx, n) {
    const g = ctx.gws;
    return n === 1 ? "GW" + g[0] : "GW" + g[0] + "–" + g[n - 1];
  }

  // ------------------------------------------------------------------ context
  function makeCtx(P, me) {
    const byId = new Map(P.players.map((p) => [p.id, p]));
    const squad = new Map((me.squad || []).map((s) => [s.element, s.sell]));
    // name index: key -> [{p, rank}] ; rank 0 = display name, 1 = full name, 2 = surname / name part, 3 = first name
    const idx = new Map();
    const add = (k, p, rank) => {
      k = norm(k);
      if (!k || STOP.has(k)) return;
      if (!idx.has(k)) idx.set(k, []);
      const l = idx.get(k);
      const e = l.find((x) => x.p === p);
      if (e) e.rank = Math.min(e.rank, rank); else l.push({ p, rank });
    };
    for (const p of P.players) {
      add(p.name, p, 0);
      add(p.full, p, 1);
      const parts = norm(p.full).split(" ");
      if (parts.length > 1) add(parts.slice(1).join(" "), p, 2);
      add(parts[parts.length - 1], p, 2);
      for (const w of norm(p.name).split(" ")) if (w.length > 2) add(w, p, 2);
      add(parts[0], p, 3);
    }
    const single = [...idx.keys()].filter((k) => !k.includes(" ") && k.length >= 4);
    return { P, me, byId, squad, idx, single, gws: P.gws, H: P.gws.length };
  }

  function pickBest(ctx, cands) {
    // prefer: closest name match, then your own player, then most owned
    return cands.slice().sort((a, b) => a.rank - b.rank || (ctx.squad.has(b.p.id) - ctx.squad.has(a.p.id))
      || b.p.owned_pct - a.p.owned_pct);
  }

  // Find player mentions in order. Returns [{p, alts, typed}]
  function findPlayers(ctx, text) {
    const toks = norm(text).split(" ").filter(Boolean);
    const out = [];
    let i = 0;
    while (i < toks.length) {
      let hit = null;
      for (let len = Math.min(4, toks.length - i); len >= 1 && !hit; len--) {
        const k = toks.slice(i, i + len).join(" ");
        if (len === 1 && (STOP.has(k) || /^\d/.test(k))) break;
        const c = ctx.idx.get(k);
        if (c) hit = { cands: pickBest(ctx, c), len, typed: k };
      }
      if (!hit && !STOP.has(toks[i]) && toks[i].length >= 5 && !/^\d/.test(toks[i])) {
        const w = toks[i], max = w.length >= 8 ? 2 : 1;
        let best = null, bd = max + 1;
        for (const k of ctx.single) {
          const d = lev(w, k, max);
          if (d < bd) { bd = d; best = k; }
        }
        if (best) hit = { cands: pickBest(ctx, ctx.idx.get(best)), len: 1, typed: w };
      }
      if (hit) {
        const p = hit.cands[0].p;
        if (!out.some((o) => o.p === p)) {
          const alts = hit.cands.slice(1).filter((c) => c.rank === hit.cands[0].rank).map((c) => c.p);
          out.push({ p, alts, typed: hit.typed });
        }
        i += hit.len;
      } else i++;
    }
    return out;
  }

  // Words that look like they were meant as a name but matched nobody.
  function unknownWords(ctx, raw, found) {
    const used = new Set(found.flatMap((f) => f.typed.split(" ")));
    const left = norm(raw.replace(/→|->|=>|>/g, " to ")).split(" ")
      .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d/.test(w) && !used.has(w) && !/^(gws?|gameweeks?|weeks?)$/.test(w));
    return [...new Set(left)];
  }

  function ambiguity(found) {
    const notes = found.filter((f) => f.alts.length).map((f) =>
      `“${esc(f.typed)}” → I took <b>${esc(f.p.name)}</b> (${esc(f.p.team)} ${f.p.pos}). Also matches ` +
      f.alts.slice(0, 3).map((a) => `${esc(a.name)} (${esc(a.team)})`).join(", ") + ". Use the full name if you meant another.");
    return notes.length ? `<p class="mut">${notes.join("<br>")}</p>` : "";
  }

  // ------------------------------------------------------------------ small renderers
  function fixturesFor(ctx, p, n) {
    const fx = ctx.P.fixtures[p.team] || {};
    return ctx.gws.slice(0, n).map((g) => {
      const l = fx[String(g)] || [];
      return l.length ? l.map((f) => esc(f.opp) + (f.home ? " (H)" : " (a)")).join(" + ") : "no game";
    });
  }
  function statusLine(p) {
    if (p.status === "a" && !p.news) return "";
    const ch = p.chance == null ? "" : p.chance + "% chance · ";
    return `<p class="warn">⚠ ${esc(p.name)}: ${esc(ch)}${esc(p.news || "flagged by FPL")}</p>`;
  }
  function xpTable(ctx, ps, n, title) {
    const head = ctx.gws.slice(0, n).map((g) => `<th class="n">GW${g}</th>`).join("");
    const rows = ps.map((p) => {
      const fx = fixturesFor(ctx, p, n);
      const cells = ctx.gws.slice(0, n).map((g, k) => `<td class="n">${pts(p.xp[k])}<div class="mut">${fx[k]}</div></td>`).join("");
      return `<tr><td><b>${esc(p.name)}</b><div class="mut">${esc(p.team)} · ${money(p.price)}</div></td>${cells}` +
        (n > 1 ? `<td class="n"><b>${pts(total(p, n))}</b></td>` : "") + "</tr>";
    }).join("");
    return `<div class="scroll"><table><tr><th>${esc(title || "Player")}</th>${head}${n > 1 ? '<th class="n">Total</th>' : ""}</tr>${rows}</table></div>`;
  }
  function horizon(ctx, t, dflt) {
    let n = dflt;
    const m = t.match(/next (\d+) ?(gw|gws|gameweeks?|weeks?|games?|matches)/);
    if (m) n = +m[1];
    else if (/\b(this|next) (gw|gameweek|week)\b|\bthis gw\b/.test(t)) n = 1;
    return Math.max(1, Math.min(ctx.H, n));
  }

  // ------------------------------------------------------------------ tools
  function myTeam(ctx) {
    const me = ctx.me;
    const order = { GKP: 0, DEF: 1, MID: 2, FWD: 3 };
    const ps = [...ctx.squad.keys()].map((i) => ctx.byId.get(i)).filter(Boolean)
      .sort((a, b) => order[a.pos] - order[b.pos] || (b.xp[0] ?? -1) - (a.xp[0] ?? -1));
    const plan = me.plan || {};
    const outs = new Set((plan.transfers || []).map((m) => m.out));
    const starts = new Set(me.xi);
    const tr = (plan.transfers || []).map((m) => `${esc(m.out)} → ${esc(m.in)}`).join(", ");
    let h = `<p>Bank <b>${money(me.bank)}</b> · free transfers <b>${me.free_transfers}</b> · captain <b>${esc(plan.captain)}</b>, vice ${esc(plan.vice)}.</p>`;
    h += `<p>${me.decision === "LINEUP_ONLY" ? "Final lineup check this week (no transfers advised)." :
      tr ? `This week's plan: <b>${tr}</b>${plan.hit_cost ? ` (−${plan.hit_cost} hit)` : ""}.` : "This week's plan: roll the free transfer."}</p>`;
    const rows = ps.map((p) => `<tr><td>${esc(p.pos)}</td><td>${esc(p.name)}${p.status !== "a" ? ' <span class="warn">⚠</span>' : ""}` +
      `${outs.has(p.name) ? ' <span class="mut">(plan: sell)</span>' : starts.has(p.id) ? "" : ' <span class="mut">(bench)</span>'}</td>` +
      `<td class="n">${money(ctx.squad.get(p.id))}</td><td class="n">${pts(p.xp[0])}</td><td class="n">${pts(total(p, ctx.H))}</td></tr>`).join("");
    h += `<div class="scroll"><table><tr><th>Pos</th><th>Player</th><th class="n">Sells for</th><th class="n">GW${ctx.gws[0]} xP</th><th class="n">${gwLabel(ctx, ctx.H)}</th></tr>${rows}</table></div>`;
    return h;
  }

  function playerCard(ctx, f, n) {
    const p = f.p;
    const own = ctx.squad.has(p.id);
    let h = `<p><b>${esc(p.full)}</b> · ${esc(p.team)} ${POS_NAME[p.pos]} · ${money(p.price)} · ${p.owned_pct.toFixed(1)}% owned` +
      (own ? ` · <b>in your team</b>, sells for ${money(ctx.squad.get(p.id))}` : "") + "</p>";
    h += statusLine(p) + xpTable(ctx, [p], n, "xP");
    const t = total(p, n);
    if (t == null) h += `<p class="mut">Some weeks are unknown to the model (no projection yet), so there's no total.</p>`;
    return h + ambiguity([f]);
  }

  function compare(ctx, found, n, captain) {
    const ps = found.map((f) => f.p);
    if (captain) {
      const g = ctx.gws[0];
      const ranked = ps.slice().sort((a, b) => (b.xp[0] ?? -1) - (a.xp[0] ?? -1));
      const best = ranked[0];
      let h;
      if (best.xp[0] == null) h = `<p>The model has no GW${g} number for these players, so I can't compare them.</p>`;
      else {
        const gap = ranked.length > 1 && ranked[1].xp[0] != null ? best.xp[0] - ranked[1].xp[0] : null;
        h = `<p>Captain <b>${esc(best.name)}</b> for GW${g}: ${pts(best.xp[0])} xP, so about ${pts(best.xp[0] * 2)} as captain.` +
          (gap != null ? ` That's ${pts(gap)} more than ${esc(ranked[1].name)} before doubling.` : "") + "</p>";
        if (gap != null && gap < 0.5) h += `<p class="mut">Under half a point apart: basically a coin flip. Go with whoever you trust to start.</p>`;
      }
      const notOwned = ps.filter((p) => !ctx.squad.has(p.id));
      if (notOwned.length) h += `<p class="mut">Not in your team: ${notOwned.map((p) => esc(p.name)).join(", ")}.</p>`;
      const pc = ctx.me.plan && ctx.me.plan.captain;
      if (pc && best.xp[0] != null && pc !== best.name && ps.some((p) => p.name === pc))
        h += `<p class="mut">The plan on this page picks ${esc(pc)}. It also uses betting-market clean-sheet odds and who's likely to start, so trust the page when the two are close.</p>`;
      return h + xpTable(ctx, ranked, 1, "Player") + ambiguity(found);
    }
    const ranked = ps.slice().sort((a, b) => (total(b, n) ?? -1e9) - (total(a, n) ?? -1e9));
    const a = ranked[0], b = ranked[1];
    const ta = total(a, n), tb = total(b, n);
    let h;
    if (ta == null || tb == null) h = `<p>The model is missing a number for one of these over ${gwLabel(ctx, n)}, so no verdict.</p>`;
    else {
      const gap = ta - tb;
      h = `<p><b>${esc(a.name)}</b> over ${gwLabel(ctx, n)}: ${pts(ta)} xP vs ${esc(b.name)} ${pts(tb)} (${pts(gap, true)}).` +
        (Math.abs(gap) < 1 ? " Too close to call." : "") + "</p>";
      if (a.price !== b.price) h += `<p class="mut">${esc(a.name)} costs ${money(a.price)}, ${esc(b.name)} ${money(b.price)}.</p>`;
    }
    return h + ranked.map(statusLine).join("") + xpTable(ctx, ranked, n) + ambiguity(found);
  }

  function clubCount(ctx, without) {
    const c = {};
    for (const id of ctx.squad.keys()) {
      if (id === without) continue;
      const p = ctx.byId.get(id);
      if (p) c[p.team] = (c[p.team] || 0) + 1;
    }
    return c;
  }

  function checkTransfer(ctx, fo, fi, n) {
    let out = fo.p, inn = fi.p;
    if (!ctx.squad.has(out.id) && ctx.squad.has(inn.id)) [out, inn] = [inn, out];
    const me = ctx.me;
    if (!ctx.squad.has(out.id)) return `<p>${esc(out.name)} isn't in your team, so you can't sell him. Try “${esc(out.name)}” on its own to see his numbers.</p>` + ambiguity([fo, fi]);
    if (ctx.squad.has(inn.id)) return `<p>You already have ${esc(inn.name)}.</p>`;
    if (out.pos !== inn.pos) return `<p>${esc(out.name)} is a ${POS_NAME[out.pos]} and ${esc(inn.name)} is a ${POS_NAME[inn.pos]}. A transfer has to swap players in the same position.</p>`;
    const sell = ctx.squad.get(out.id);
    const avail = me.bank + sell;
    const lines = [];
    let blocked = false;
    if (!inn.can_select) { blocked = true; lines.push(`<p class="bad">${esc(inn.name)} can't be picked in FPL right now.</p>`); }
    if (inn.price > avail) { blocked = true; lines.push(`<p class="bad">Can't afford it: ${esc(inn.name)} costs ${money(inn.price)}, you'd have ${money(avail)} (bank ${money(me.bank)} + ${esc(out.name)} sells for ${money(sell)}). Short by ${money(inn.price - avail)}.</p>`); }
    const clubs = clubCount(ctx, out.id);
    if ((clubs[inn.team] || 0) >= ctx.P.team_limit) { blocked = true; lines.push(`<p class="bad">You'd have ${clubs[inn.team] + 1} ${esc(inn.team)} players; the limit is ${ctx.P.team_limit}.</p>`); }
    const hit = me.free_transfers >= 1 ? 0 : me.hit_cost;
    const to = total(out, n), ti = total(inn, n);
    let h = "";
    if (to == null || ti == null) {
      h += `<p>The model is missing a number for one of them over ${gwLabel(ctx, n)}, so I can't score this move.</p>`;
    } else {
      const gain = ti - to, net = gain - hit;
      const verdict = blocked ? "Not possible as it stands." : net >= 2 ? "Worth it on these numbers." :
        net >= 0 ? "Marginal: only a small edge, and rolling the transfer has value too." : "Not worth it on these numbers.";
      h += `<p><b>${esc(out.name)} → ${esc(inn.name)}</b>: ${pts(gain, true)} xP over ${gwLabel(ctx, n)}` +
        (hit ? `, minus the ${hit}-point hit = <b>${pts(net, true)}</b>` : "") + `. ${verdict}</p>`;
    }
    h += lines.join("");
    if (!blocked) h += `<p class="mut">${hit ? `No free transfers left, so this costs −${hit}.` : `Uses 1 of your ${me.free_transfers} free transfer${me.free_transfers > 1 ? "s" : ""}.`} Bank after: ${money(avail - inn.price)}.</p>`;
    h += statusLine(inn) + xpTable(ctx, [out, inn], n);
    const plan = me.plan || {};
    const pt = (plan.transfers || []).map((m) => `${esc(m.out)} → ${esc(m.in)}`).join(", ");
    h += `<p class="mut">This assumes ${esc(inn.name)} simply takes ${esc(out.name)}'s place. ` +
      (me.decision === "LINEUP_ONLY" ? "" : pt ? `The full plan on this page suggests ${pt}.` : "The full plan on this page suggests rolling this week.") + "</p>";
    if (me.estimated_prices) h += `<p class="mut">Some of your sale prices are estimates (you joined after GW1). Check the FPL app for tight budgets.</p>`;
    return h + ambiguity([fo, fi]);
  }

  function parsePrice(t) {
    const m = t.match(/(?:under|below|max|maximum|upto|up to|less than|cheaper than|<=?|within|for)\s*£?\s*(\d{1,2}(?:\.\d)?)\s*m?\b/) ||
      t.match(/£\s*(\d{1,2}(?:\.\d)?)\s*m?\b/) || t.match(/\b(\d{1,2}\.\d)\s*m?\b/) || t.match(/\b(\d{1,2})\s*m\b/);
    return m ? Math.round(parseFloat(m[1]) * 10) : null;
  }

  function bestOptions(ctx, t, pos, replace, n) {
    let max = parsePrice(t);
    const notes = [];
    if (replace) {
      pos = replace.p.pos;
      if (ctx.squad.has(replace.p.id) && max == null) {
        max = ctx.me.bank + ctx.squad.get(replace.p.id);
        notes.push(`Budget ${money(max)} = your bank ${money(ctx.me.bank)} + ${esc(replace.p.name)}'s sale price.`);
      }
    }
    if (!pos) return `<p>Which position? Try “best mid under 7” or “best def under 5”.</p>`;
    if (max == null && /\b(cheap|cheapest|budget|enabler)\b/.test(t)) {
      max = { GKP: 45, DEF: 45, MID: 55, FWD: 60 }[pos];
      notes.push(`“Cheap” read as ${money(max)} or less.`);
    }
    const clubs = clubCount(ctx, replace && ctx.squad.has(replace.p.id) ? replace.p.id : null);
    let unknown = 0, full = 0;
    const list = [];
    for (const p of ctx.P.players) {
      if (p.pos !== pos || !p.can_select || ctx.squad.has(p.id)) continue;
      if (max != null && p.price > max) continue;
      if (p.status === "u" || p.status === "n") continue;
      const s = total(p, n);
      if (s == null) { unknown++; continue; }
      if ((clubs[p.team] || 0) >= ctx.P.team_limit) { full++; continue; }
      list.push([p, s]);
    }
    list.sort((a, b) => b[1] - a[1]);
    const top = list.slice(0, 5).map((x) => x[0]);
    if (unknown) notes.push(`${unknown} skipped because the model has no number for them yet.`);
    if (full) notes.push(`${full} skipped because you already have ${ctx.P.team_limit} from their club.`);
    if (!top.length) return `<p>Nobody fits that (${POS_NAME[pos]}s${max != null ? " up to " + money(max) : ""}, not already in your team).</p>` +
      (notes.length ? `<p class="mut">${notes.join(" ")}</p>` : "");
    let h = `<p>Best ${POS_NAME[pos]}s${max != null ? " up to " + money(max) : ""} by xP over ${gwLabel(ctx, n)}` +
      ` (not already in your team): <b>${esc(top[0].name)}</b> leads with ${pts(total(top[0], n))}.</p>`;
    if (replace && ctx.squad.has(replace.p.id)) {
      const r = total(replace.p, n);
      if (r != null) h += `<p class="mut">${esc(replace.p.name)} is on ${pts(r)} over the same weeks, so the top pick is ${pts(total(top[0], n) - r, true)}.` +
        ` Type “${esc(replace.p.name)} to ${esc(top[0].name)}” for the full check.</p>`;
    }
    h += top.map(statusLine).join("") + xpTable(ctx, top, n);
    if (notes.length) h += `<p class="mut">${notes.join(" ")}</p>`;
    return h + (replace ? ambiguity([replace]) : "");
  }

  function chipWeeks(ctx, which) {
    const me = ctx.me, g0 = me.gameweek;
    const rem = me.chips_remaining || {};
    const want = which.length ? which : Object.keys(rem);
    if (!want.length) return "<p>You've no chips left.</p>";
    const scanned = [...new Set(me.chip_table.map((r) => r.gw))].sort((a, b) => a - b);
    const last = scanned.length ? scanned[scanned.length - 1] : g0;
    let h = "";
    for (const chip of want) {
      const name = CHIPS[chip];
      if (!rem[chip]) { h += `<p><b>${name}</b>: you've already used it (or it isn't available now).</p>`; continue; }
      const win = rem[chip].find((w) => w[1] >= g0) || rem[chip][0];
      const rows = me.chip_table.filter((r) => r.chip === chip && r.delta != null && r.gw >= win[0] && r.gw <= win[1]);
      if (!rows.length) { h += `<p><b>${name}</b>: available GW${win[0]}–${win[1]}. The model only looks ahead to GW${last}, so it isn't planned yet.</p>`; continue; }
      const best = rows.reduce((a, b) => (b.delta > a.delta ? b : a));
      const adv = (me.chip_advice || {})[chip];
      h += `<p><b>${name}: ${adv ? (adv.action === "PLAY" ? "PLAY this week" : "hold") : "opens GW" + win[0]}</b>. Best week: <b>GW${best.gw}</b> (${pts(best.delta, true)} pts). Use by GW${win[1]}.</p>`;
      h += `<p class="mut">${rows.map((r) => `GW${r.gw} ${pts(r.delta, true)}`).join(" · ")}${win[1] > last ? ` · GW${last + 1}+ not checked yet` : ""}</p>`;
    }
    return h + `<p class="mut">Gain = extra expected points over the next 4 GWs from playing the chip that week, worked out on your own team. The Chips card on this page has the reasons.</p>`;
  }

  function rating(ctx) {
    const r = ctx.me.team_rating;
    if (!r || r.pct_current == null) return "<p>No rating this week (it's only worked out on full plan runs, not the final lineup check).</p>";
    let h = `<p>Your team is at <b>${r.pct_current.toFixed(0)}%</b> of the best team your money could buy, over GW${r.gws[0]}–${r.gws[1]} ` +
      `(${pts(r.current)} vs ${pts(r.best)} expected pts).` + (r.pct_with_plan > r.pct_current ? ` With this week's plan: ${r.pct_with_plan.toFixed(0)}%.` : "") + "</p>";
    if (r.best_not_owned.length) h += `<p class="mut">The best team would have ${r.best_not_owned.map(esc).join(", ")}; you have ${r.owned_not_in_best.map(esc).join(", ")} instead.</p>`;
    return h;
  }

  function captainPick(ctx) {
    const plan = ctx.me.plan || {};
    const xi = ctx.me.xi.map((i) => ctx.byId.get(i)).filter(Boolean).sort((a, b) => (b.xp[0] ?? -1) - (a.xp[0] ?? -1));
    return `<p>The plan says captain <b>${esc(plan.captain)}</b>, vice ${esc(plan.vice)}.</p>` +
      `<p class="mut">Your top three for GW${ctx.gws[0]} by xP:</p>` + xpTable(ctx, xi.slice(0, 3), 1) +
      `<p class="mut">Thinking of someone else? Ask “${esc(xi[0] ? xi[0].name : "Salah")} or ${esc(xi[1] ? xi[1].name : "Haaland")} captain”.</p>`;
  }

  function help(ctx, sorry) {
    const ex = suggestions(ctx).map((s) => `<li>${esc(s)}</li>`).join("");
    const top = ctx.P.players.filter((p) => p.pos !== "GKP").sort((a, b) => b.owned_pct - a.owned_pct).map((p) => p.name);
    return (sorry ? "<p>Sorry, I didn't get that. I only understand a few kinds of question:</p>" : "<p>Things you can ask:</p>") +
      `<ul>${ex}<li>${esc(top[0])} (any player's name)</li><li>${esc(top[0])} vs ${esc(top[1])} next 2 GWs</li></ul>`;
  }

  // ------------------------------------------------------------------ router
  function answer(ctx, raw) {
    const t = " " + norm(String(raw).replace(/→|->|=>|>/g, " to ").replace(/£/g, " £")) + " ";
    const tl = " " + String(raw).toLowerCase().replace(/£/g, " £") + " ";
    if (!ctx.me.ok) return { kind: "error", html: `<p>The model couldn't build a plan for this team this time, so the bot is off until the next update.</p>` };
    if (/^\s*(help|\?|hi|hello|hey|what can you do)\s*$/.test(t)) return { kind: "help", html: help(ctx) };
    if (/\b(rate|rating|rated)\b/.test(t) && !/\bcapt/.test(t)) return { kind: "rating", html: rating(ctx) };
    const chips = CHIP_WORDS.filter(([re]) => re.test(t)).map(([, c]) => c);
    if (chips.length || /\bchips?\b/.test(t)) return { kind: "chips", html: chipWeeks(ctx, chips) };
    const found = findPlayers(ctx, raw.replace(/→|->|=>|>/g, " to "));
    const unk = unknownWords(ctx, raw, found);
    const r = route(ctx, t, tl, found);
    if (unk.length && r.kind !== "unknown")
      r.html = `<p class="warn">I don't know “${unk.map(esc).join("”, “")}”. It isn't a player in FPL this season (or I can't match it), so I left it out.</p>` + r.html;
    if (unk.length && found.length === 0 && r.kind === "unknown")
      r.html = `<p>I couldn't find a player called “${unk.map(esc).join("”, “")}”. Check the spelling as FPL shows it.</p>` + r.html;
    return r;
  }

  function route(ctx, t, tl, found) {
    const cap = /\b(capt|captain|captaincy|cap|armband)\b/.test(t);
    if (cap) return found.length >= 2 ? { kind: "captain", html: compare(ctx, found, 1, true) }
      : found.length === 1 ? { kind: "player", html: playerCard(ctx, found[0], 1) } : { kind: "captain_pick", html: captainPick(ctx) };
    const pos = (POS_WORDS.find(([re]) => re.test(t)) || [])[1];
    const bestWords = /\b(best|top|who|options?|cheap|cheapest|budget|enabler|recommend|suggest|good|replacements?|alternatives?)\b/.test(t);
    const sellWords = /\b(replace|replacement|sell|swap|instead of|get rid|upgrade|downgrade)\b/.test(t);
    if (found.length === 1 && sellWords) return { kind: "best", html: bestOptions(ctx, tl, null, found[0], horizon(ctx, t, ctx.H)) };
    if (pos && bestWords && found.length < 2) return { kind: "best", html: bestOptions(ctx, tl, pos, null, horizon(ctx, t, ctx.H)) };
    if (found.length === 2 && /\b(to|for|out|in|sell|buy|replace|swap|transfer|with|bring)\b/.test(t) && !/\b(or|vs|versus|compare|better)\b/.test(t))
      return { kind: "transfer", html: checkTransfer(ctx, found[0], found[1], horizon(ctx, t, ctx.H)) };
    if (found.length >= 2) return { kind: "compare", html: compare(ctx, found.slice(0, 5), horizon(ctx, t, ctx.H), false) };
    if (found.length === 1) return { kind: "player", html: playerCard(ctx, found[0], horizon(ctx, t, ctx.H)) };
    if (pos) return { kind: "best", html: bestOptions(ctx, tl, pos, null, horizon(ctx, t, ctx.H)) };
    if (/\b(rate|rating|rated|how good)\b/.test(t)) return { kind: "rating", html: rating(ctx) };
    if (/\b(my )?(team|squad|plan|bank|money|free transfers?|ft|fts)\b/.test(t)) return { kind: "team", html: myTeam(ctx) };
    return { kind: "unknown", html: help(ctx, true) };
  }

  function suggestions(ctx) {
    const s = ["Who should I captain?"];
    const xi = ctx.me.xi.map((i) => ctx.byId.get(i)).filter(Boolean).sort((a, b) => (b.xp[0] ?? -1) - (a.xp[0] ?? -1));
    if (xi.length >= 2) s.push(`${xi[0].name} or ${xi[1].name} captain`);
    const tr = ((ctx.me.plan || {}).transfers || [])[0];
    if (tr) s.push(`${tr.out} to ${tr.in}`);
    else {
      const outf = [...ctx.squad.keys()].map((i) => ctx.byId.get(i)).filter((p) => p && p.pos !== "GKP" && total(p, ctx.H) != null)
        .sort((a, b) => total(a, ctx.H) - total(b, ctx.H))[0];
      if (outf) s.push(`Replace ${outf.name}`);
    }
    s.push("Best mid under 7", "When should I use my chips?", "My team");
    return s;
  }

  // ------------------------------------------------------------------ UI
  function mount(opts) {
    const box = document.getElementById("bot");
    if (!box) return;
    const log = box.querySelector(".bot-log"), form = box.querySelector("form"), input = box.querySelector("input"),
      sug = box.querySelector(".bot-sug");
    let ctx = null;
    const say = (who, html, isText) => {
      const d = document.createElement("div");
      d.className = "msg " + who;
      if (isText) d.textContent = html; else d.innerHTML = html;
      log.appendChild(d);
      d.scrollIntoView({ block: "nearest" });
    };
    const ask = (q) => {
      q = q.trim();
      if (!q) return;
      say("me", q, true);
      if (!ctx) { say("bot", "<p>Still loading the numbers, try again in a second.</p>"); return; }
      let a;
      try { a = answer(ctx, q); } catch (e) { a = { html: "<p>Something went wrong answering that. Try wording it like one of the examples.</p>" }; }
      say("bot", a.html);
    };
    form.addEventListener("submit", (e) => { e.preventDefault(); ask(input.value); input.value = ""; });
    const v = encodeURIComponent(opts.v || "");
    Promise.all([fetch(`data/players.json?v=${v}`), fetch(`data/${opts.slug}.json?v=${v}`)])
      .then((rs) => Promise.all(rs.map((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })))
      .then(([P, me]) => {
        ctx = makeCtx(P, me);
        say("bot", `<p>Hi ${esc(me.name)}. Ask me about your team, a player, a transfer, the captain or your chips. Numbers are from the update at the top of this page.</p>`);
        for (const q of suggestions(ctx)) {
          const b = document.createElement("button");
          b.type = "button"; b.textContent = q;
          b.addEventListener("click", () => ask(q));
          sug.appendChild(b);
        }
      })
      .catch(() => say("bot", '<p class="bad">Couldn\'t load the bot\'s data. Refresh the page to try again.</p>'));
  }

  const api = { makeCtx, answer, findPlayers, suggestions, mount, norm };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FPLBot = api;
})(typeof self !== "undefined" ? self : this);
