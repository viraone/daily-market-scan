"use strict";
(function () {
  function pct(x, digits = 1) {
    if (x === null || x === undefined) return "–";
    return (x > 0 ? "+" : "") + (x * 100).toFixed(digits) + "%";
  }

  function money(x) {
    if (x === null || x === undefined) return "–";
    if (x < 1) return "$" + x.toFixed(4);
    return "$" + x.toFixed(2);
  }

  function strengthWord(x) {
    return ({ 1: "Routine", 2: "Minor", 3: "Could move", 4: "Likely mover", 5: "Rare/large" })[x] || "";
  }

  const WHEN = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });

  function when(ts) {
    return WHEN.format(new Date(ts * 1000)) + " PT";
  }

  const DAY = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    year: "numeric"
  });

  function dayText(ts) {
    return DAY.format(new Date(ts * 1000));
  }

  const DAYNAME = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" });
  function dayLabel(day) { return DAYNAME.format(new Date(etTime(day, 12, 0) * 1000)); }
  const LONGDAYNAME = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" });
  function longDayLabel(day) { return LONGDAYNAME.format(new Date(day + "T12:00:00Z")); }

  const LIVE_URL = "https://daily-scan-live.viraone.workers.dev";
  // On the local preview, tools/preview.py proxies the worker at /live to avoid the public site's CORS rule.
  const LIVE_REQ = (typeof window !== "undefined" && window.DS_PREVIEW) ? "/live?" : LIVE_URL + "/?";
  const LIVE_CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit", second: "2-digit" });
  const LIVE_ET = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" });
  let liveTrades = {};
  let liveBusy = false;
  let liveLast = 0;
  let liveGot = false;     // true once the price service has answered
  let liveActive = Date.now();   // ms time of the reader's last mouse, key, touch or scroll
  let liveFails = 0;   // requests in a row that failed
  let liveCharts = [];   // {j, svg, redraw, dirty}: charts of a day that is still running
  let barsLast = 0;
  let barsBusy = false;
  let tailLast = 0;
  const explainOpen = new Set();
  let lastRows = [];

  function liveOpen(date) {
    const parts = LIVE_ET.formatToParts(date);
    const get = type => parts.find(p => p.type === type).value;
    const wd = get("weekday");
    if (wd === "Sat" || wd === "Sun") return false;
    const h = Number(get("hour"));
    const m = Number(get("minute"));
    const minutes = h * 60 + m;
    return minutes >= 240 && minutes < 1200;
  }

  function liveIdle() { return Date.now() - liveActive; }

  function liveGap(date) {
    if (!liveOpen(date)) return 30000;
    const parts = LIVE_ET.formatToParts(date);
    const num = type => Number(parts.find(p => p.type === type).value);
    const minutes = num("hour") * 60 + num("minute");
    const base = minutes >= 570 && minutes < 960 ? 900 : 5000;     // every second in regular hours, every 5 seconds before and after
    const idle = liveIdle();
    let gap = base;
    if (idle > 20 * 60 * 1000) gap = Math.max(gap, 60000); else if (idle > 3 * 60 * 1000) gap = Math.max(gap, 15000);
    if (liveFails >= 5) gap = Math.max(gap, 30000);
    return gap;
  }

  function liveLine(j) {
    return h("div", { class: "nm-live", "data-sym": j.sym, "data-alert": String(j.price), "data-ref": String(j.ref) },
      h("span", { class: "pill", text: "Live" }),
      " waiting for a price…"
    );
  }

  function paintLive() {
    const els = document.querySelectorAll("#tab-news .nm-live");
    for (const el of els) {
      el.classList.toggle("nm-stale", liveFails >= 5);
      el.classList.toggle("nm-slow", liveFails < 5 && liveIdle() > 3 * 60 * 1000);
      const t = liveTrades[el.dataset.sym];
      if (!t) {
        if (liveGot && !el.dataset.none) {
          el.dataset.none = "1";
          el.replaceChildren(h("span", { class: "pill", text: "Live" }), " no trade on IEX in the last 6 hours");
        }
        continue;
      }
      const key = t.t + "|" + t.p + "|" + (t.src || "");
      if (el.dataset.seen === key) continue;
      const old = parseFloat(el.dataset.p);
      el.dataset.seen = key;
      el.dataset.p = String(t.p);
      const alert = parseFloat(el.dataset.alert);
      const ref = parseFloat(el.dataset.ref);
      const ms = Date.parse(t.t);
      const at = (Date.now() - ms > 12 * 3600 * 1000) ? when(Math.floor(ms / 1000)) : LIVE_CLOCK.format(new Date(ms)) + " PT";
      const delayed = t.src === "sip";
      el.replaceChildren(
        h("span", { class: "pill", text: delayed ? "15 min behind" : "Live" }),
        " ",
        h("b", { text: money(t.p) }),
        " ",
        h("span", { class: cls(t.p - alert), text: pct((t.p - alert) / alert) }),
        " vs the " + money(alert) + " alert price · ",
        h("span", { class: cls(t.p - ref), text: pct((t.p - ref) / ref) }),
        " vs the " + money(ref) + " close before the jump",
        h("span", { class: "sub", text: " · last trade " + at + " · " + t.session + (delayed ? " · all exchanges, 15 minutes behind" : " · IEX, real time") })
      );
      if (Number.isFinite(old) && old !== t.p) {
        const tickClass = t.p > old ? "nm-tick-up" : "nm-tick-down";
        el.classList.add(tickClass);
        setTimeout(() => {
          el.classList.remove("nm-tick-up");
          el.classList.remove("nm-tick-down");
        }, 700);
      }
    }
    paintEntryWatch();
  }

  function lastAtOf(sym, pts) {
    const last = pts[pts.length - 1];
    const t = liveTrades[sym];
    if (t) {
      const ts = Math.floor(Date.parse(t.t) / 1000);
      if (Math.floor(ts / 300) * 300 === last[0] && t.p === last[4]) return ts;
    }
    return last[0];
  }

  function liveStats(j) {
    const start = etTime(j.day, 4, 0);
    const end = etTime(j.day, 20, 0);
    const pts = j.chart.pts.filter(p => p[0] >= start && p[0] < end);
    if (!pts.length) return;
    let hi = -Infinity;
    let at = null;
    let lo = Infinity;
    for (const p of pts) {
      if (p[2] > hi) { hi = p[2]; at = p[0]; }
      if (p[3] < lo) lo = p[3];
    }
    const last = pts[pts.length - 1][4];
    j.dayHigh = hi;
    j.dayHighAt = at;
    j.dayLow = lo;
    j.dayLast = last;
    j.dayLastAt = lastAtOf(j.sym, pts);
    j.highMove = (hi - j.ref) / j.ref;
    j.lastMove = (last - j.ref) / j.ref;
    j.kept = j.highMove > 0 ? Math.round(j.lastMove / j.highMove * 100) / 100 : null;
  }

  function nextStats(j) {
    const n = j.next;
    const pts = n.chart.pts;
    if (!pts.length) return;
    const reg = pts.filter(p => p[0] >= etTime(n.day, 9, 30) && p[0] < etTime(n.day, 16, 0));
    n.open = reg.length ? reg[0][1] : null;
    n.gap = n.open === null ? null : (n.open - n.prev) / n.prev;
    let hi = -Infinity;
    let at = null;
    let lo = Infinity;
    for (const p of pts) {
      if (p[2] > hi) { hi = p[2]; at = p[0]; }
      if (p[3] < lo) lo = p[3];
    }
    n.high = hi;
    n.highAt = at;
    n.low = lo;
    n.last = pts[pts.length - 1][4];
    n.lastAt = lastAtOf(j.sym, pts);
    n.highMove = (n.high - n.prev) / n.prev;
    n.lowMove = (n.low - n.prev) / n.prev;
    n.lastMove = (n.last - n.prev) / n.prev;
    n.sinceAlert = (n.last - j.price) / j.price;
  }

  function setHigh(j) {
    const start = etTime(j.day, 4, 0);
    const end = etTime(j.day, 20, 0);
    let hi = -Infinity;
    let at = null;
    for (const p of j.chart.pts) {
      if (p[0] >= start && p[0] < end && p[2] > hi) {
        hi = p[2];
        at = p[0];
      }
    }
    if (at !== null) {
      j.dayHigh = hi;
      j.dayHighAt = at;
    }
  }

  function mergeBars(j, bars) {
    const start = etTime(j.day, 4, 0);
    const end = etTime(j.day, 20, 0);
    const add = (bars || []).filter(b => b[0] >= start && b[0] < end);
    if (!add.length) return false;
    const old = j.chart.pts;
    const next = old.filter(p => p[0] < add[0][0]).concat(add);
    const a = old[old.length - 1];
    const b = next[next.length - 1];
    if (a && next.length === old.length && a[0] === b[0] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4]) return false;
    j.chart.pts = next;
    setHigh(j);
    return true;
  }

  function tailTrade(j) {
    const t = liveTrades[j.sym];
    if (!t) return false;
    const ts = Math.floor(Date.parse(t.t) / 1000);
    if (!(ts >= etTime(j.day, 4, 0) && ts < etTime(j.day, 20, 0))) return false;
    const slot = Math.floor(ts / 300) * 300;
    const pts = j.chart.pts;
    const last = pts[pts.length - 1];
    if (!last || slot > last[0]) {
      pts.push([slot, t.p, t.p, t.p, t.p]);
    } else if (slot === last[0]) {
      if (last[4] === t.p) return false;
      last[4] = t.p;
      last[2] = Math.max(last[2], t.p);
      last[3] = Math.min(last[3], t.p);
    } else {
      return false;
    }
    setHigh(j);
    return true;
  }

  function chartTick() {
    liveCharts = liveCharts.filter(c => c.svg.isConnected);
    if (!liveCharts.length) return;
    const now = Date.now();
    if (now - tailLast >= 5000) {
      tailLast = now;
      for (const c of liveCharts) {
        if (tailTrade(c.j)) { c.dirty = true; c.fresh = true; }
      }
    }
    for (const c of liveCharts) {
      if (c.fresh) { c.fresh = false; try { if (c.j.onLive) c.j.onLive(); } catch (e) {} }
      if (c.dirty && !c.svg.matches(":hover")) {
        c.dirty = false;
        try { c.redraw(); } catch (e) {}
      }
    }
    const gap = liveIdle() > 3 * 60 * 1000 ? 120000 : 30000;
    if (barsBusy || now - barsLast < gap || !liveOpen(new Date(now))) return;
    barsBusy = true;
    barsLast = now;
    const syms = [...new Set(liveCharts.map(c => c.j.sym))].filter(s => /^[A-Z]{1,5}$/.test(s)).slice(0, 40);
    if (!syms.length) { barsBusy = false; return; }
    const since = Math.min(...liveCharts.map(c => {
      const p = c.j.chart.pts;
      return p.length ? p[p.length - 1][0] : etTime(c.j.day, 4, 0);
    })) - 1800;
    fetch(LIVE_REQ + "bars=" + syms.join(",") + "&since=" + since, { cache: "no-store", signal: AbortSignal.timeout(8000) })
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (!d || !d.bars) return;
        for (const c of liveCharts) {
          if (mergeBars(c.j, d.bars[c.j.sym])) {
            tailTrade(c.j);
            c.dirty = true;
            c.fresh = true;
          }
        }
      })
      .catch(() => {})
      .finally(() => { barsBusy = false; });
  }

  function liveTick() {
    if (document.hidden) return;
    const tab = $("#tab-news");
    if (!tab || tab.offsetParent === null) return;
    const syms = [...new Set([...document.querySelectorAll("#tab-news .nm-live, #tab-news .nm-mwatch-now")].map(el => el.dataset.sym))].filter(s => /^[A-Z]{1,5}$/.test(s)).slice(0, 40);
    if (syms.length === 0) return;
    paintLive();
    chartTick();
    const now = Date.now();
    const gap = liveGap(new Date(now));
    if (liveBusy || now - liveLast < gap) return;
    liveBusy = true;
    liveLast = now;
    fetch(LIVE_REQ + "symbols=" + syms.join(","), { cache: "no-store", signal: AbortSignal.timeout(5000) })
      .then(r => { if (!r.ok) { if (r.status !== 400) liveFails++; return null; } return r.json(); })
      .then(d => { if (d && d.trades) { liveFails = 0; liveTrades = Object.assign({}, liveTrades, d.trades); liveGot = true; } paintLive(); })
      .catch(() => { liveFails++; paintLive(); })
      .finally(() => { liveBusy = false; });
  }

  function cls(x) {
    return x > 0 ? "up" : x < 0 ? "down" : "flat";
  }

  const EVENTS = {
    earnings_beat: "Earnings beat",
    earnings_miss: "Earnings miss",
    earnings_mixed: "Earnings (mixed)",
    guidance_raise: "Raised outlook",
    guidance_cut: "Cut outlook",
    fda_approval: "FDA approval",
    fda_setback: "FDA setback",
    trial_positive: "Trial result (good)",
    trial_negative: "Trial result (bad)",
    offering: "Share sale",
    merger_target: "Being bought",
    merger_acquirer: "Buying a company",
    contract_win: "Contract win",
    buyback_dividend: "Buyback or dividend",
    management_change: "Management change",
    legal: "Legal",
    analyst_note: "Analyst note",
    product_news: "Product news",
    commentary: "Commentary",
    routine: "Routine notice",
    other: "Other"
  };

  function eventName(code) {
    return EVENTS[code] || String(code);
  }

  const SESSIONS = {
    pre: "Before the open",
    regular: "Regular hours",
    after: "After the close",
    closed: "Overnight or weekend"
  };

  function sessionName(code) {
    return SESSIONS[code] || String(code);
  }

  function dirWord(dir) {
    return dir === "up" ? "Up" : dir === "down" ? "Down" : "Unclear";
  }

  function stockLink(sym) {
    return h("a", {
      class: "link",
      href: "https://finviz.com/quote.ashx?t=" + encodeURIComponent(sym),
      target: "_blank",
      rel: "noopener",
      text: sym
    });
  }

  function headlineCell(r) {
    return h("td", { class: "nm-head" },
      h("a", { class: "link", href: r.url, target: "_blank", rel: "noopener", title: r.title, text: r.title }),
      h("div", {},
        h("span", { class: "pill", text: r.source }),
        h("span", { class: "pill", text: eventName(r.event) })
      )
    );
  }

  function readCell(r) {
    return h("td", { class: "nm-read" },
      dirWord(r.dir) + " · " + r.strength + "/5",
      h("div", { class: "sub", title: r.why, text: r.why })
    );
  }

  function rangeBar(r) {
    const w = v => (Math.min(Math.abs(v), 0.5) / 0.5 * 50).toFixed(1) + "%";
    const end = Math.max(-0.5, Math.min(0.5, r.end));
    return h("span", {
      class: "nm-range",
      title: "Low " + pct(r.down) + ", high " + pct(r.up) + ", end " + pct(r.end)
    },
      h("i", { class: "nm-dn", style: "right:50%;width:" + w(r.down) }),
      h("i", { class: "nm-up", style: "left:50%;width:" + w(r.up) }),
      h("i", { class: "nm-zero" }),
      h("b", { class: "nm-end", style: "left:" + (50 + end / 0.5 * 50).toFixed(1) + "%" })
    );
  }

  function section(title, sub, ...kids) {
    return h("section", { class: "card nm-card" },
      h("header", {},
        h("div", {},
          h("h2", { text: title }),
          sub ? h("div", { class: "sub", text: sub }) : null
        )
      ),
      ...kids
    );
  }

  function kpi(label, value, note) {
    return h("div", { class: "kpi" },
      h("div", { class: "lbl", text: label }),
      h("div", { class: "val", text: value }),
      h("div", { class: "note", text: note })
    );
  }

  const CSS = `#tab-news .nm-card { margin-bottom: 16px; }
#tab-news .nm-filters { display: flex; flex-wrap: wrap; gap: 10px 12px; align-items: flex-end; margin-bottom: 12px; }
#tab-news .nm-filters label { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; color: var(--ink2); }
#tab-news .nm-filters select, #tab-news .nm-filters input { font: inherit; font-size: 13px; color: var(--ink); background: var(--surface); border: 1px solid var(--border); border-radius: 7px; padding: 6px 9px; height: 32px; }
#tab-news .nm-range { position: relative; display: inline-block; width: 120px; height: 12px; background: var(--wash); border-radius: 3px; vertical-align: middle; }
#tab-news .nm-range i { position: absolute; top: 2px; height: 8px; }
#tab-news .nm-range .nm-dn { background: var(--down); border-radius: 3px 0 0 3px; }
#tab-news .nm-range .nm-up { background: var(--up); border-radius: 0 3px 3px 0; }
#tab-news .nm-range .nm-zero { left: 50%; top: 0; height: 12px; width: 1px; background: var(--ink2); }
#tab-news .nm-range .nm-end { position: absolute; top: -1px; width: 2px; height: 14px; margin-left: -1px; background: var(--ink); }
#tab-news td.nm-head { white-space: normal; min-width: 280px; max-width: 460px; }
#tab-news td.nm-head .pill { margin: 3px 6px 0 0; display: inline-block; }
#tab-news td.nm-read { white-space: normal; min-width: 180px; max-width: 300px; }
#tab-news .nm-bar { display: inline-block; height: 10px; background: var(--s1); border-radius: 0 3px 3px 0; vertical-align: middle; margin-right: 6px; min-width: 2px; }
#tab-news .nm-legend { display: flex; gap: 14px; font-size: 12px; color: var(--ink2); margin: 0 0 8px; }
#tab-news .nm-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 5px; vertical-align: middle; }
#tab-news ul.nm-notes { margin: 0; padding-left: 18px; color: var(--ink2); font-size: 13px; line-height: 1.5; }
#tab-news .nm-chart { min-width: 0; }
#tab-news .nm-svg { display: block; width: 100%; height: auto; max-height: 190px; }
#tab-news .nm-svg .nm-line { fill: none; stroke: var(--s1); stroke-width: 2; stroke-linejoin: round; }
#tab-news .nm-svg .nm-ref { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 4 3; }
#tab-news .nm-svg .nm-head { stroke: var(--ink2); stroke-width: 1.5; }
#tab-news .nm-svg .nm-alert { fill: var(--up); stroke: var(--surface); stroke-width: 2; }
#tab-news .nm-svg .nm-lbl { fill: var(--ink2); font-size: 10px; }
#tab-news .nm-nochart { color: var(--muted); font-size: 12.5px; padding: 14px 0; }
#tab-news .nm-facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px 16px; }
#tab-news .nm-fl { font-size: 11.5px; color: var(--muted); text-transform: uppercase; letter-spacing: .03em; margin-bottom: 2px; }
#tab-news .nm-fv { font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
#tab-news .nm-steps { display: flex; flex-direction: column; gap: 2px; font-size: 13px; font-weight: 400; }
#tab-news .nm-heads { margin-top: 18px; }
#tab-news .nm-heads h4.nm-h { margin: 0 0 8px; font-size: 14px; font-weight: 700; color: var(--ink); }
#tab-news .nm-hl { padding: 12px 0 14px; border-top: 1px solid var(--grid); font-size: 13.5px; }
#tab-news .nm-hl:last-child { padding-bottom: 2px; }
#tab-news .nm-hrow { display: grid; grid-template-columns: 22px minmax(0, 1fr); gap: 0 10px; }
#tab-news .nm-hn { width: 22px; height: 22px; border-radius: 50%; background: var(--ink); color: var(--page); font-size: 12px; font-weight: 700; display: flex; align-items: center; justify-content: center; font-variant-numeric: tabular-nums; }
#tab-news .nm-hmeta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-height: 22px; color: var(--muted); font-size: 12.5px; }
#tab-news .nm-hmeta > span + span:not(.nm-hbadge)::before { content: "·"; margin-right: 8px; color: var(--muted); }
#tab-news .nm-hmeta .nm-hbadge { color: var(--ink); font-weight: 600; font-size: 11.5px; border: 1px solid var(--muted); border-radius: 999px; padding: 1px 8px; }
#tab-news a.nm-htitle { display: block; margin: 4px 0 8px; font-size: 15px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
#tab-news .nm-htags { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
#tab-news .nm-htags .pill { margin: 0; padding: 2px 9px; font-size: 11.5px; }
#tab-news .nm-meter { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; color: var(--ink2); }
#tab-news .nm-meter .nm-pip { width: 7px; height: 7px; border-radius: 50%; border: 1px solid var(--muted); box-sizing: border-box; }
#tab-news .nm-meter .nm-pip.on { background: var(--ink); border-color: var(--ink); }
#tab-news .nm-meter > span { margin-left: 4px; }
#tab-news .nm-hwhy { margin-top: 8px; color: var(--ink2); line-height: 1.45; max-width: 720px; }
#tab-news .nm-hwhy .nm-hlab { color: var(--muted); }
#tab-news .nm-hact { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; margin-top: 10px; }
#tab-news .nm-hact .nm-exbtn { margin-top: 0; }
#tab-news a.nm-hopen { color: var(--ink2); font-size: 13px; text-decoration: none; padding: 8px 0; }
#tab-news a.nm-hopen:hover { text-decoration: underline; }
#tab-news .nm-hl > .nm-ex { margin: 12px 0 0 32px; }
@media (max-width: 760px) { #tab-news .nm-hl > .nm-ex { margin-left: 0; } #tab-news a.nm-hopen { padding: 13px 0; } }
#tab-news .nm-exbtn { display: inline-block; margin-top: 8px; min-height: 36px; padding: 6px 14px; border: 1px solid var(--muted); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
#tab-news .nm-exbtn:hover { background: var(--wash); }
#tab-news .nm-exbtn:focus-visible { outline: 2px solid var(--s1); outline-offset: 2px; }
#tab-news .nm-ex { margin-top: 8px; padding: 10px 14px; background: var(--wash); border-radius: 8px; max-width: 720px; }
#tab-news .nm-ex[hidden] { display: none; }
#tab-news .nm-ex p { margin: 2px 0 10px; line-height: 1.45; }
#tab-news .nm-ex p:last-child { margin-bottom: 0; }
#tab-news .nm-ex ul { margin: 2px 0 10px; padding-left: 18px; }
@media (max-width: 760px) { #tab-news .nm-exbtn { min-height: 44px; } }
#tab-news .nm-link { display: inline-block; border-radius: 999px; padding: 2px 9px; font-size: 11.5px; font-weight: 600; border: 1px solid var(--border); }
#tab-news .nm-link-strong { background: var(--ink); color: var(--page); border-color: var(--ink); }
#tab-news .nm-link-possible { background: var(--wash); color: var(--ink); }
#tab-news .nm-link-weak { background: transparent; color: var(--muted); border-style: dashed; }
#tab-news .nm-jlist { display: flex; flex-direction: column; gap: 14px; margin-top: 12px; }
#tab-news .nm-jump { border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; background: var(--surface); }
#tab-news .nm-jhead { margin-bottom: 10px; }
#tab-news .nm-jstock { display: flex; align-items: baseline; gap: 10px; font-size: 20px; font-weight: 700; }
#tab-news .nm-jmove { font-size: 20px; font-variant-numeric: tabular-nums; }
#tab-news .nm-jtag { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-top: 6px; }
#tab-news .nm-jbody { display: grid; grid-template-columns: minmax(260px, 380px) 1fr; gap: 14px 22px; align-items: start; }
#tab-news .nm-usual { margin: 8px 0 0; }
#tab-news .nm-facts { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
#tab-news .nm-fact { min-width: 0; padding: 8px 10px; background: var(--wash); border-radius: 10px; }
#tab-news .nm-fact .nm-fl { font-size: 11.5px; text-transform: none; letter-spacing: 0; }
#tab-news .nm-fact .nm-fv { font-size: 17px; line-height: 1.3; }
#tab-news .nm-fact .nm-fv .nm-step { display: block; font-size: 12.5px; font-weight: 500; }
#tab-news .nm-fact .sub { margin: 2px 0 0; font-size: 11.5px; line-height: 1.35; }
#tab-news .nm-jbody .nm-usual { margin: 10px 0 0; padding: 8px 12px; border-left: 3px solid var(--s1); background: var(--wash); border-radius: 0 8px 8px 0; color: var(--ink2); }
#tab-news .nm-next h4.nm-h { margin: 0 0 6px; font-size: 14px; font-weight: 700; color: var(--ink); }
@media (max-width: 760px) { #tab-news .nm-facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
#tab-news .nm-svg .nm-band-pre, #tab-news .nm-svg .nm-band-post { fill: var(--wash); }
#tab-news .nm-svg .nm-band-reg { fill: transparent; }
#tab-news .nm-svg .nm-daysep { stroke: var(--muted); stroke-width: 1; opacity: .55; }
#tab-news .nm-svg .nm-dayon { fill: var(--ink); font-weight: 700; }
#tab-news .nm-svg .nm-noday { fill: var(--muted); font-size: 10.5px; }
#tab-news .nm-svg .nm-bandlbl { fill: var(--muted); font-size: 9.5px; }
#tab-news .nm-svg .nm-grid { stroke: var(--grid); stroke-width: 1; }
#tab-news .nm-svg .nm-area { fill: var(--s1); fill-opacity: .16; stroke: none; }
#tab-news .nm-svg .nm-hi { fill: var(--ink); }
#tab-news .nm-svg .nm-hdot { fill: var(--ink2); stroke: var(--surface); stroke-width: 1.5; }
#tab-news .nm-svg .nm-hmain .nm-hdot { fill: var(--ink); }
#tab-news .nm-svg .nm-hnum { fill: var(--surface); font-size: 10px; font-weight: 700; }
#tab-news .nm-svg .nm-hmark { cursor: help; }
#tab-news .nm-svg .nm-alertlbl { fill: var(--ink); font-weight: 600; }
#tab-news .nm-svg .nm-reflbl { fill: var(--muted); }
@media (max-width: 760px) { #tab-news .nm-jbody { grid-template-columns: 1fr; } }
#tab-news .nm-jbody { grid-template-columns: minmax(0, 1fr); }
#tab-news .nm-jleft, #tab-news .nm-jright { min-width: 0; }
#tab-news .nm-svg { max-height: none; }
#tab-news .nm-cwrap { position: relative; max-width: 560px; }
#tab-news .nm-chart .seg { margin-bottom: 8px; }
#tab-news .nm-tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
#tab-news .nm-tools .seg { margin-bottom: 0; }
#tab-news .nm-playbtn { min-height: 30px; padding: 4px 12px; border: 1px solid var(--border); border-radius: 7px; background: var(--surface); color: var(--ink2); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
#tab-news .nm-playbtn:hover { background: var(--wash); }
#tab-news .nm-playbtn:focus-visible { outline: 2px solid var(--s1); outline-offset: 2px; }
#tab-news .nm-playline { margin-top: 6px; }
#tab-news .nm-playline:empty { display: none; }
#tab-news .nm-clegend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 6px; font-size: 12px; color: var(--ink2); }
#tab-news .nm-key { display: inline-flex; align-items: center; gap: 5px; }
#tab-news .nm-sw { display: inline-block; width: 10px; height: 10px; border-radius: 50%; }
#tab-news .nm-sw-line { width: 14px; height: 3px; border-radius: 2px; background: var(--s1); }
#tab-news .nm-sw-ref { width: 14px; height: 0; border-radius: 0; border-top: 2px dashed var(--muted); }
#tab-news .nm-sw-alert { background: var(--up); }
#tab-news .nm-sw-head { background: var(--ink); }
#tab-news .nm-sw-off { border-radius: 2px; background: var(--wash); border: 1px solid var(--border); }
#tab-news .nm-sw-cup { border-radius: 2px; background: var(--surface); border: 2px solid var(--up); box-sizing: border-box; }
#tab-news .nm-sw-cdown { border-radius: 2px; background: var(--down); }
#tab-news .nm-sw-vol { border-radius: 2px; background: var(--muted); }
#tab-news .nm-sw.nm-sw-mkt { width: 16px; height: 0; border-radius: 0; background: none; border-top: 2px dashed var(--ink2); }
#tab-news .nm-svg .nm-c-up { fill: var(--surface); stroke: var(--up); stroke-width: 1.4; }
#tab-news .nm-svg .nm-c-down { fill: var(--down); stroke: var(--down); stroke-width: 1.4; }
#tab-news .nm-svg .nm-vol { fill: var(--muted); }
#tab-news .nm-svg .nm-mline { fill: none; stroke: var(--ink2); stroke-width: 2; stroke-dasharray: 5 4; stroke-linejoin: round; }
#tab-news .nm-tools .seg.nm-zoom { flex-wrap: wrap; }
@media (max-width: 760px) { #tab-news .nm-tools .seg.nm-zoom button { min-height: 44px; flex: 1 0 auto; } #tab-news .nm-tools .seg.nm-zoom { display: flex; width: 100%; } }
#tab-news .nm-svg .nm-zero0 { stroke: var(--muted); stroke-width: 1; }
#tab-news .nm-svg .nm-vsme { font-weight: 700; fill: var(--ink); }
#tab-news .nm-tools .nm-playbtn[hidden] { display: none; }
#tab-news .nm-vnote { margin: 6px 0 0; max-width: 560px; }
#tab-news .nm-vnote:empty { display: none; }
#tab-news .nm-how { margin-top: 4px; }
#tab-news .nm-how summary { cursor: pointer; padding: 4px 0; font-size: 12px; font-weight: 600; color: var(--s1); }
#tab-news .nm-how p { margin: 2px 0 0; }
@media (max-width: 760px) { #tab-news .nm-how summary { padding: 14px 0; } }
#tab-news .nm-svg .nm-cover { fill: var(--surface); }
#tab-news .nm-svg .nm-edge { stroke: var(--ink); stroke-width: 1.5; }
@media (max-width: 760px) { #tab-news .nm-playbtn { min-height: 44px; } }
#tab-news .nm-capt { margin-top: 6px; }
#tab-news .nm-next { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); }
#tab-news .nm-nsum { margin: 4px 0 10px; }
#tab-news .nm-live { margin-top: 8px; font-size: 13px; }
#tab-news .nm-live b { font-size: 15px; padding: 0 3px; border-radius: 4px; transition: background-color .6s; }
#tab-news .nm-live.nm-tick-up b { background-color: rgba(0, 160, 80, .28); }
#tab-news .nm-live.nm-tick-down b { background-color: rgba(220, 50, 50, .28); }
#tab-news .nm-live.nm-stale::after { content: " · live prices paused: the price service is not answering"; color: var(--muted, #888); }
#tab-news .nm-live.nm-slow::after { content: " · slowed down while nobody is using the page; move the mouse to speed up"; color: var(--muted, #888); }
#tab-news .nm-tip { display: none; position: absolute; top: 28px; z-index: 3; pointer-events: none; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 7px 10px; font-size: 12px; line-height: 1.45; box-shadow: 0 4px 14px rgba(0,0,0,.2); max-width: 270px; }
#tab-news .nm-tip.nm-tip-left { transform: translateX(-100%); }
#tab-news .nm-tip .nm-tiph { margin-top: 4px; font-weight: 600; }
#tab-news .nm-tip .nm-tipa { margin-top: 2px; color: var(--up); font-weight: 600; }
#tab-news .nm-svg .nm-xline { stroke: var(--ink2); stroke-width: 1; stroke-dasharray: 3 3; pointer-events: none; }
#tab-news .nm-svg .nm-xdot { fill: var(--s1); stroke: var(--surface); stroke-width: 2; pointer-events: none; }
#tab-news .nm-svg { touch-action: pan-y; }
@media (max-width: 760px) { #tab-news .nm-cwrap { overflow-x: auto; } #tab-news .nm-cwrap .nm-svg { width: 560px; max-width: none; } }
#tab-news .nm-dayof { border: 1px solid var(--ink); border-radius: 12px; padding: 14px 16px; margin: 0 0 14px; background: var(--wash); }
#tab-news .nm-dayof h3 { margin: 0 0 2px; font-size: 19px; }
#tab-news .nm-dayof-days { margin: 12px 0 10px; }
#tab-news .nm-dayof-days button { min-height: 44px; }
#tab-news .nm-dayof-rule { margin: 0 0 4px; }
#tab-news .nm-dayof-evidence { margin: 0 0 4px; color: var(--ink); font-weight: 600; }
#tab-news .nm-dayof-pastnote { margin: 0 0 4px; color: var(--ink2); font-weight: 600; }
#tab-news .nm-dayof-count { margin: 0 0 10px; font-weight: 600; color: var(--ink); }
#tab-news .nm-dayof-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
#tab-news .nm-dayof-row { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; }
#tab-news .nm-dayof-row.nm-dayof-buy { border: 2px solid var(--up); }
#tab-news .nm-dayof-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
#tab-news .nm-dayof-sym { font-size: 21px; font-weight: 700; }
#tab-news .nm-dayof-call { display: inline-block; border-radius: 5px; padding: 2px 8px; font-size: 12px; font-weight: 700; letter-spacing: .02em; }
#tab-news .nm-dayof-buy .nm-dayof-call { color: var(--surface); background: var(--up); }
#tab-news .nm-dayof-watch .nm-dayof-call { color: var(--ink); background: var(--wash); border: 1px solid var(--muted); }
#tab-news .nm-dayof-pass .nm-dayof-call { color: var(--muted); border: 1px dashed var(--muted); }
#tab-news .nm-dayof-score { font-size: 13px; color: var(--ink2); font-weight: 600; }
#tab-news .nm-dayof-move { margin-left: auto; font-size: 15px; font-weight: 700; }
#tab-news .nm-dayof-miss { margin-top: 6px; font-size: 12.5px; color: var(--ink2); }
#tab-news .nm-dayof-plan { margin: 10px 0 0; padding: 8px 12px; border-left: 3px solid var(--up); background: var(--wash); border-radius: 0 8px 8px 0; font-size: 13px; line-height: 1.5; }
#tab-news .nm-dayof-checks { list-style: none; margin: 8px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(235px, 1fr)); gap: 2px 14px; font-size: 12.5px; color: var(--ink2); }
#tab-news .nm-dayof-checks li { line-height: 1.45; }
#tab-news .nm-dayof-checks .nm-dayof-tick { display: inline-block; width: 16px; font-weight: 700; }
#tab-news .nm-dayof-checks .ok .nm-dayof-tick { color: var(--up); }
#tab-news .nm-dayof-checks .no { color: var(--muted); }
#tab-news .nm-dayof-checksbox { margin-top: 6px; }
#tab-news .nm-dayof-checkssum { min-height: 44px; display: inline-flex; align-items: center; cursor: pointer; font-size: 12.5px; font-weight: 600; color: var(--ink2); }
#tab-news .nm-dayof-checkssum:focus-visible { outline: 2px solid var(--s1); outline-offset: 2px; }
#tab-news .nm-dayof-checksbox .nm-dayof-checks { margin-top: 0; }
#tab-news .nm-dayof-tag { display: inline-block; border-radius: 999px; padding: 2px 9px; font-size: 11.5px; font-weight: 700; border: 1px solid currentColor; }
#tab-news .nm-dayof-tag-buy { color: var(--up); }
#tab-news .nm-dayof-tag-watch { color: var(--ink2); }
#tab-news .nm-dayof-tag-pass { color: var(--muted); }
#tab-news .nm-dayof-odds { margin-top: 5px; font-size: 12.5px; color: var(--ink2); }
#tab-news .nm-dayof-allcheck { margin: 10px 0 14px; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; background: var(--surface); }
#tab-news .nm-dayof-allhead { padding: 12px 14px 4px; }
#tab-news .nm-dayof-allhead h4 { margin: 0 0 3px; font-size: 16px; }
#tab-news .nm-dayof-allhead p { margin: 2px 0; }
#tab-news .nm-dof-stamp { margin-top: 4px; color: var(--ink); font-weight: 600; }
#tab-news .nm-dof-legend { color: var(--muted); }
#tab-news .nm-dof-local { display: block; margin-top: 3px; color: var(--ink2); font-size: 11.5px; font-weight: 600; line-height: 1.35; white-space: normal; }
#tab-news .nm-dof-local-agrees { color: var(--ink2); }
#tab-news .nm-dof-local-disagrees { color: var(--down); }
#tab-news .nm-dof-local-differs { color: var(--ink); }
#tab-news .nm-dof-localwhy { display: block; color: var(--muted); font-weight: 400; font-size: 11px; }
#tab-news .nm-forwardblock { margin: 10px 0 14px; padding: 12px 14px 8px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
#tab-news .nm-forwardblock h4 { margin: 0 0 3px; font-size: 18px; }
#tab-news .nm-forwardtable { width: 100%; border-collapse: collapse; font-size: 12.5px; }
#tab-news .nm-forwardtable th { text-align: left; padding: 6px 7px; border-bottom: 1px solid var(--ink); color: var(--muted); font-size: 10.5px; text-transform: uppercase; letter-spacing: .045em; white-space: nowrap; }
#tab-news .nm-forwardtable td { padding: 7px; border-bottom: 1px solid var(--border); white-space: normal; vertical-align: top; }
#tab-news .nm-forwardtable .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
#tab-news .nm-forward-held { color: var(--up); font-weight: 700; }
#tab-news .nm-forward-lost { color: var(--down); font-weight: 700; }
#tab-news .nm-dof-links { margin-top: 3px; }
#tab-news .nm-dof-links a { color: var(--s1); font-weight: 600; text-underline-offset: 2px; }
#tab-news .nm-dof-scroll { overflow-x: auto; padding: 0 14px 6px; }
#tab-news .nm-dof-table { width: 100%; min-width: 1030px; border-collapse: collapse; font-size: 12.5px; }
#tab-news .nm-dof-table th { text-align: left; padding: 9px 7px; border-bottom: 1px solid var(--ink); font-size: 10.5px; text-transform: uppercase; letter-spacing: .045em; color: var(--muted); white-space: nowrap; vertical-align: bottom; }
#tab-news .nm-dof-table td { padding: 9px 7px; border-bottom: 1px solid var(--border); vertical-align: top; line-height: 1.35; }
#tab-news .nm-dof-row:last-child td { border-bottom: 0; }
#tab-news .nm-dof-row:hover td { background: var(--wash); }
#tab-news .nm-dof-symcell { white-space: nowrap; }
#tab-news .nm-dof-sym { font-size: 16px; font-weight: 700; margin-right: 5px; }
#tab-news .nm-dof-move { font-size: 11.5px; font-weight: 600; }
#tab-news .nm-dof-mark { font-size: 13px; font-weight: 800; }
#tab-news .nm-dof-ok .nm-dof-mark { color: var(--up); }
#tab-news .nm-dof-no .nm-dof-mark { color: var(--down); }
#tab-news .nm-dof-no { color: var(--ink2); font-weight: 600; }
#tab-news .nm-dof-sub { display: block; color: var(--muted); font-size: 10.5px; font-weight: 400; white-space: nowrap; }
#tab-news .nm-dof-table .nm-dayof-tag { white-space: nowrap; }
#tab-news .nm-dof-linkcell { width: 250px; min-width: 180px; max-width: 300px; white-space: normal; overflow-wrap: anywhere; }
#tab-news .nm-dof-linkwhy { color: var(--ink2); font-size: 12.5px; font-weight: 500; line-height: 1.4; }
#tab-news .nm-dof-result { margin: 0 14px 12px !important; padding: 8px 10px; border-left: 3px solid var(--up); background: var(--wash); }
#tab-news .nm-dof-article td { padding: 0 7px 9px 18px; border-bottom: 1px solid var(--border); color: var(--ink2); font-size: 11.5px; line-height: 1.45; white-space: normal; overflow-wrap: anywhere; }
#tab-news .nm-dof-article:last-child td { border-bottom: 0; }
#tab-news .nm-dof-article a { color: var(--s1); text-decoration: underline; text-underline-offset: 2px; font-weight: 600; }
#tab-news .nm-dof-source { color: var(--ink); font-weight: 700; }
#tab-news .nm-dof-published { white-space: normal; }
#tab-news .nm-dof-alerttime { color: var(--muted); }
#tab-news .nm-scoreboard { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border); }
#tab-news .nm-scoreboard h4 { margin: 0 0 4px; font-size: 16px; }
#tab-news .nm-scoreboard-top { margin: 6px 0 3px; font-weight: 600; font-size: 13px; }
#tab-news .nm-scorewrap { overflow-x: auto; }
#tab-news .nm-scoretable { width: 100%; border-collapse: collapse; font-size: 12.5px; }
#tab-news .nm-scoretable th, #tab-news .nm-scoretable td { padding: 4px 7px; border-bottom: 1px solid var(--border); text-align: left; }
#tab-news .nm-scoretable .n { text-align: right; font-variant-numeric: tabular-nums; }
#tab-news .nm-scorenote { margin-top: 6px; }
#tab-news .nm-watchjump { margin: 4px 0 6px; }
#tab-news .nm-watchjump a { color: var(--s1); font-weight: 700; text-underline-offset: 2px; }
#tab-news .nm-watchfollow { margin: 10px 0 14px; padding: 12px 14px 8px; border: 2px solid var(--s1); border-radius: 12px; background: var(--surface); scroll-margin-top: 14px; }
#tab-news .nm-watchfollow h4 { margin: 0 0 3px; font-size: 18px; }
#tab-news .nm-watchfollow.nm-watchflash { outline: 3px solid var(--s1); outline-offset: 2px; }
#tab-news .nm-watchlead { margin: 4px 0; font-weight: 700; font-size: 14px; color: var(--ink); }
#tab-news .nm-watchbest { margin: 4px 0 8px; color: var(--ink2); }
#tab-news .nm-watchtable { width: 100%; border-collapse: collapse; font-size: 12.5px; }
#tab-news .nm-watchtable { table-layout: fixed; }
#tab-news .nm-watchtable th:nth-child(1) { width: 8%; }
#tab-news .nm-watchtable th:nth-child(2) { width: 6%; }
#tab-news .nm-watchtable th:nth-child(3) { width: 12%; }
#tab-news .nm-watchtable th:nth-child(4) { width: 28%; }
#tab-news .nm-watchtable th:nth-child(5) { width: 15%; }
#tab-news .nm-watchtable th:nth-child(6) { width: 14%; }
#tab-news .nm-watchtable th:nth-child(7) { width: 17%; }
#tab-news .nm-watchtable td { white-space: normal; overflow-wrap: anywhere; }
#tab-news .nm-watchtable th { text-align: left; padding: 7px; border-bottom: 1px solid var(--ink); font-size: 10.5px; text-transform: uppercase; letter-spacing: .045em; color: var(--muted); white-space: nowrap; vertical-align: bottom; }
#tab-news .nm-watchtable td { padding: 8px 7px; border-bottom: 1px solid var(--border); vertical-align: top; line-height: 1.35; }
#tab-news .nm-watchtable tr:last-child td { border-bottom: 0; }
#tab-news .nm-watchtag { display: inline-block; border: 1px solid var(--muted); border-radius: 999px; padding: 1px 8px; font-size: 11.5px; font-weight: 700; white-space: nowrap; }
#tab-news .nm-watchtable .nm-watchsub { margin-top: 2px; font-size: 11.5px; color: var(--ink2); }
#tab-news .nm-watchdayline { font-weight: 700; }
#tab-news .nm-watchnote { margin: 6px 0 0; color: var(--muted); }
#tab-news .nm-watchdetailrow > td { padding: 0 7px 8px !important; background: var(--wash); }
#tab-news .nm-watchfullday > summary { min-height: 40px; display: flex; align-items: center; cursor: pointer; font-weight: 600; color: var(--s1); font-size: 12.5px; }
#tab-news .nm-watchfacts { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 4px 18px; margin: 4px 0 8px; }
#tab-news .nm-watchfact { padding: 3px 0; border-top: 1px solid var(--border); font-size: 12.5px; }
#tab-news .nm-watchfactk { display: block; color: var(--muted); font-size: 10.5px; text-transform: uppercase; letter-spacing: .04em; }
#tab-news .nm-watchwhy { margin: 4px 0; color: var(--ink); font-weight: 600; }
#tab-news .nm-watchheadline { margin: 5px 0; }
#tab-news .nm-watchheadline a { color: var(--s1); font-weight: 600; text-underline-offset: 2px; }
#tab-news .nm-watchh { margin: 12px 0 3px; font-size: 14px; }
#tab-news .nm-watchtimeline { width: 100%; border-collapse: collapse; font-size: 12.5px; }
#tab-news .nm-watchtimeline th { text-align: left; padding: 4px 6px; border-bottom: 1px solid var(--ink); color: var(--muted); font-size: 10.5px; text-transform: uppercase; letter-spacing: .04em; }
#tab-news .nm-watchtimeline td { padding: 4px 6px; border-bottom: 1px solid var(--border); white-space: normal; }
#tab-news .nm-watchtimeline .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
#tab-news .nm-watchbars { margin: 8px 0; }
#tab-news .nm-watchbars > summary { min-height: 40px; display: flex; align-items: center; cursor: pointer; color: var(--s1); font-weight: 600; font-size: 12.5px; }
#tab-news .nm-watchbarswrap { max-height: 340px; overflow: auto; border: 1px solid var(--border); border-radius: 6px; }
#tab-news .nm-watchbarstable { width: 100%; border-collapse: collapse; font-size: 11.5px; }
#tab-news .nm-watchbarstable th { position: sticky; top: 0; z-index: 1; text-align: left; padding: 4px 7px; background: var(--surface); border-bottom: 1px solid var(--border); color: var(--muted); font-size: 10.5px; text-transform: uppercase; }
#tab-news .nm-watchbarstable td { padding: 3px 7px; border-bottom: 1px solid var(--border); white-space: nowrap; }
#tab-news .nm-watchbarstable .n { text-align: right; font-variant-numeric: tabular-nums; }
#tab-news .nm-alertcenter, #tab-news .nm-sizer { margin: 10px 0 12px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
#tab-news .nm-alertcenter h4, #tab-news .nm-sizer-h { margin: 0 0 4px; font-size: 15px; }
#tab-news .nm-sizer-in, #tab-news .nm-alert-row, #tab-news .nm-journal-ctl, #tab-news .nm-digest-ctl { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; font-size: 13px; }
#tab-news .nm-sizer-in label { display: inline-flex; align-items: center; gap: 5px; }
#tab-news .nm-sizer-in input, #tab-news .nm-alertcenter input[type=number], #tab-news .nm-replay-ctl select,
#tab-news .nm-journal-ctl input, #tab-news .nm-digest-ctl input { font: inherit; font-size: 13px; color: var(--ink); background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: 4px 6px; height: 44px; width: 85px; }
#tab-news .nm-journal-ctl input[type=text] { width: 180px; }
#tab-news .nm-sizer-out, #tab-news .nm-alert-status, #tab-news .nm-replay-out, #tab-news .nm-journal-status { margin-top: 5px; font-size: 13px; font-weight: 600; line-height: 1.5; }
#tab-news .nm-alert-btn { min-height: 44px; display: inline-flex; align-items: center; font: inherit; font-size: 12.5px; color: var(--ink); background: var(--wash); border: 1px solid var(--border); border-radius: 7px; padding: 6px 10px; cursor: pointer; text-decoration: none; }
#tab-news .nm-alert-row label { display: inline-flex; align-items: center; gap: 4px; min-height: 44px; font-size: 12.5px; }
#tab-news .nm-alert-quiet input { width: 55px; }
#tab-news .nm-replaybox, #tab-news .nm-digestbox, #tab-news .nm-journalbox { margin-top: 12px; }
#tab-news .nm-replaybox > summary, #tab-news .nm-digestbox > summary, #tab-news .nm-journalbox > summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; font-weight: 600; font-size: 13px; }
#tab-news .nm-replay-ctl { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
#tab-news .nm-replay-ctl select { width: auto; max-width: 100%; }
#tab-news .nm-replay-ctl input[type=range] { flex: 1 1 180px; min-height: 44px; }
#tab-news .nm-replay-chart svg { display: block; width: 100%; max-width: 560px; height: auto; margin-top: 4px; }
#tab-news .nm-digest-text { width: 100%; min-height: 120px; margin-top: 6px; font: inherit; font-size: 12.5px; line-height: 1.45; color: var(--ink); background: var(--wash); border: 1px solid var(--border); border-radius: 7px; padding: 8px; white-space: pre-wrap; }
#tab-news .nm-journal-row { font-size: 13px; line-height: 1.5; padding: 4px 0; border-bottom: 1px solid var(--border); }
#tab-news .nm-riskstrip { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 8px 0 4px; font-size: 12px; color: var(--ink2); }
#tab-news .nm-riskitem b { color: var(--ink); }
#tab-news .nm-riskmissing { color: var(--muted); }
#tab-news .nm-mwatch { margin: 0 0 12px; padding: 10px 12px; border: 1px dashed var(--ink); border-radius: 10px; background: var(--surface); }
#tab-news .nm-mwatch-h { margin: 0 0 3px; font-size: 15px; }
#tab-news .nm-mwatch-plan { margin: 0 0 5px; font-size: 13px; line-height: 1.45; }
#tab-news .nm-mwatch-now { font-size: 13px; font-weight: 600; line-height: 1.5; }
#tab-news .nm-mwatch-now b { font-size: 17px; }
#tab-news .nm-mwatch-zone, #tab-news .nm-mwatch-breakout, #tab-news .nm-mwatch-target { color: var(--up); }
#tab-news .nm-mwatch-stop, #tab-news .nm-mwatch-chase { color: var(--down); }
/* Day-of section readability: a ~15% bump, scoped to this section only. */
#tab-news .nm-dayof { font-size: 15px; }
#tab-news .nm-dayof .sub { font-size: 14px; line-height: 1.5; }
#tab-news .nm-dayof-head h3 { font-size: 23px; }
#tab-news .nm-dayof-days button { font-size: 14px; }
#tab-news .nm-dayof-count { font-size: 15px; }
#tab-news .nm-dayof-sym { font-size: 24px; }
#tab-news .nm-dayof-call { font-size: 13px; }
#tab-news .nm-dayof-score { font-size: 14.5px; }
#tab-news .nm-dayof-move { font-size: 17px; }
#tab-news .nm-dayof-miss, #tab-news .nm-dayof-checks, #tab-news .nm-dayof-odds { font-size: 14px; }
#tab-news .nm-dayof-plan { font-size: 14.5px; }
#tab-news .nm-dayof-checkssum { font-size: 14px; }
#tab-news .nm-dayof-tag { font-size: 13px; }
#tab-news .nm-dayof-allhead { padding: 14px 16px 5px; }
#tab-news .nm-dayof-allhead h4 { font-size: 18px; }
#tab-news .nm-dof-table { font-size: 14px; }
#tab-news .nm-dof-table th { font-size: 11.5px; padding: 10px 8px; }
#tab-news .nm-dof-table td { padding: 10px 8px; }
#tab-news .nm-dof-sym { font-size: 18px; }
#tab-news .nm-dof-move { font-size: 12.5px; }
#tab-news .nm-dof-sub { font-size: 11.5px; }
#tab-news .nm-dof-article td { font-size: 13px; padding: 0 8px 10px 20px; }
#tab-news .nm-dof-mark { font-size: 14px; }
#tab-news .nm-scoreboard h4 { font-size: 18px; }
#tab-news .nm-scoreboard-top { font-size: 14.5px; }
#tab-news .nm-scoretable { font-size: 14px; }
#tab-news .nm-scoretable th, #tab-news .nm-scoretable td { padding: 6px 8px; }
#tab-news .nm-alertcenter h4, #tab-news .nm-sizer-h { font-size: 17px; }
#tab-news .nm-sizer-in, #tab-news .nm-alert-row, #tab-news .nm-journal-ctl, #tab-news .nm-digest-ctl { font-size: 14px; }
#tab-news .nm-sizer-out, #tab-news .nm-alert-status, #tab-news .nm-replay-out, #tab-news .nm-journal-status { font-size: 14px; }
#tab-news .nm-replaybox > summary, #tab-news .nm-digestbox > summary, #tab-news .nm-journalbox > summary { font-size: 14.5px; }
#tab-news .nm-digest-text { font-size: 13.5px; }
#tab-news .nm-journal-row { font-size: 14px; }
#tab-news .nm-riskstrip { font-size: 13.5px; }
#tab-news .nm-mwatch-h { font-size: 17px; }
#tab-news .nm-mwatch-plan, #tab-news .nm-mwatch-now { font-size: 14px; }
#tab-news .nm-postmortems { margin: 22px 0 26px; padding: 24px 26px 22px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
#tab-news .nm-postmortems > h3 { margin: 0 0 8px; font-size: 27px; line-height: 1.2; letter-spacing: -.015em; }
#tab-news .nm-postmortems .nm-dayof-allhead > .sub { max-width: 86ch; font-size: 14.5px; line-height: 1.55; }
#tab-news .nm-pm-jump { margin: 4px 0 12px; }
#tab-news .nm-pm-jump a { font-weight: 700; font-size: 14.5px; }
#tab-news .nm-pm-list { display: grid; gap: 22px; margin-top: 18px; }
#tab-news .nm-pm-card { border: 1px solid var(--border); border-radius: 14px; padding: 22px 24px 20px; background: var(--surface); }
#tab-news .nm-pm-top { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; justify-content: space-between; }
#tab-news .nm-pm-num { font-size: 11.5px; letter-spacing: .08em; color: var(--muted); font-weight: 750; margin-right: 10px; }
#tab-news .nm-pm-ticker { font-size: 30px; font-weight: 750; letter-spacing: -.01em; }
#tab-news .nm-pm-date { font-size: 14px; color: var(--ink2); margin-left: 10px; }
#tab-news .nm-pm-badges { display: flex; gap: 7px; flex-wrap: wrap; }
#tab-news .nm-pm-verdict, #tab-news .nm-pm-outcome { border-radius: 99px; padding: 5px 11px; font-size: 13px; font-weight: 700; white-space: nowrap; }
#tab-news .nm-pm-verdict-buy { background: rgba(38, 140, 84, .13); color: var(--up); }
#tab-news .nm-pm-verdict-watch { background: rgba(170, 120, 20, .14); color: #9a6d12; }
#tab-news .nm-pm-verdict-none { background: var(--wash); color: var(--ink2); }
#tab-news .nm-pm-outcome-win { background: rgba(38, 140, 84, .09); color: var(--up); }
#tab-news .nm-pm-outcome-miss { background: rgba(170, 120, 20, .10); color: #9a6d12; }
#tab-news .nm-pm-outcome-outside { background: var(--wash); color: var(--ink2); }
#tab-news .nm-pm-headline { margin: 14px 0 2px; font-size: 20px; font-weight: 650; line-height: 1.35; }
#tab-news .nm-pm-meta { margin: 0 0 13px; color: var(--muted); font-size: 13px; }
#tab-news .nm-pm-takeaway { margin: 0 0 18px; padding: 11px 15px 12px; border-left: 4px solid var(--ink); background: var(--wash); border-radius: 0 8px 8px 0; font-size: 17px; line-height: 1.4; font-weight: 650; max-width: 88ch; }
#tab-news .nm-pm-fields { border-top: 1px solid var(--border); }
#tab-news .nm-pm-field { display: grid; grid-template-columns: 190px minmax(0, 1fr); gap: 22px; align-items: start; padding: 16px 0; border-bottom: 1px solid var(--border); min-width: 0; }
#tab-news .nm-pm-field:last-child { border-bottom: 0; padding-bottom: 4px; }
#tab-news .nm-pm-label { display: flex; align-items: flex-start; gap: 10px; }
#tab-news .nm-pm-step { flex: 0 0 auto; width: 25px; height: 25px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; background: var(--ink); color: var(--surface); font-size: 12px; font-weight: 750; line-height: 1; }
#tab-news .nm-pm-field h5 { margin: 3px 0 0; font-size: 14.5px; line-height: 1.3; letter-spacing: 0; text-transform: none; color: var(--ink); font-weight: 750; }
#tab-news .nm-pm-field p { margin: 0; }
#tab-news .nm-pm-prose { font-size: 15.5px; line-height: 1.6; max-width: 78ch; }
#tab-news .nm-pm-points { margin: 0; padding-left: 19px; font-size: 15.5px; line-height: 1.58; max-width: 80ch; }
#tab-news .nm-pm-points li + li { margin-top: 7px; }
#tab-news .nm-pm-near, #tab-news .nm-pm-lesson { background: var(--wash); }
#tab-news .nm-pm-near { border-left: 3px solid var(--axis); padding-left: 14px; }
#tab-news .nm-pm-lesson { border-left: 3px solid var(--up); padding-left: 14px; }
#tab-news .nm-pm-sources { margin: 12px 0 0; font-size: 12.5px; color: var(--muted); }
#tab-news .nm-pm-sources a { color: var(--ink2); }
#tab-news .nm-pm-note { margin-top: 12px; font-size: 13px; line-height: 1.55; max-width: 88ch; }
@media (max-width: 720px) {
  #tab-news .nm-postmortems { padding: 17px 14px 16px; }
  #tab-news .nm-pm-card { padding: 16px 15px 16px; }
  #tab-news .nm-pm-ticker { font-size: 26px; }
  #tab-news .nm-pm-date { display: block; margin: 2px 0 0; }
  #tab-news .nm-pm-field { grid-template-columns: minmax(0, 1fr); gap: 7px; padding: 14px 0; }
  #tab-news .nm-pm-label { align-items: center; }
  #tab-news .nm-pm-field h5 { margin: 0; }
  #tab-news .nm-pm-near, #tab-news .nm-pm-lesson { padding: 12px 12px 13px; }
  #tab-news .nm-pm-takeaway { font-size: 16px; }
}
#tab-news .nm-decision { margin: 0 0 14px; padding: 18px 20px 14px; border: 1px solid var(--ink); border-radius: 12px; background: var(--surface); }
#tab-news .nm-decision-kicker { font-size: 12.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); font-weight: 750; }
#tab-news .nm-dayof .nm-decision-title { margin: 4px 0 2px; font-size: 28px; line-height: 1.2; letter-spacing: -.025em; font-weight: 750; }
#tab-news .nm-decision-buy .nm-decision-title { color: var(--up); }
#tab-news .nm-decision-when { margin: 0 0 7px; color: var(--ink2); font-size: 15px; line-height: 1.5; }
#tab-news .nm-decision-counts { margin: 0 0 4px; font-size: 15px; line-height: 1.5; font-weight: 700; }
#tab-news .nm-decision-action { margin: 0 0 2px; font-size: 15px; line-height: 1.5; }
#tab-news .nm-decision-closest { margin: 0; color: var(--ink2); font-size: 15px; line-height: 1.5; }
#tab-news .nm-decision-days { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 12px 0 10px; }
#tab-news .nm-decision-daylabel { font-size: 13px; color: var(--muted); font-weight: 650; margin-right: 2px; }
#tab-news .nm-decision-days button { font-size: 14px; }
#tab-news .nm-decision-nextsteps { border-top: 1px solid var(--border); padding-top: 9px; display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; font-size: 14px; line-height: 1.5; }
#tab-news .nm-decision-nextlabel { color: var(--muted); }
#tab-news .nm-decision-nextsteps a { font-weight: 650; text-decoration: none; border-bottom: 1px solid var(--axis); }
#tab-news .nm-decision-nextsteps a:hover { text-decoration: underline; }
#tab-news .nm-dayof-detailfold, #tab-news .nm-recordfold { border: 1px solid var(--border); border-radius: 12px; background: var(--surface); margin: 12px 0; }
#tab-news .nm-dayof-detailfold > summary, #tab-news .nm-recordfold > summary { cursor: pointer; padding: 13px 16px; font-weight: 700; font-size: 15px; display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; }
#tab-news summary::-webkit-details-marker { display: none; }
#tab-news .nm-dayof-detailfold > summary::before, #tab-news .nm-recordfold > summary::before { content: "+"; font-weight: 750; color: var(--ink2); }
#tab-news details[open] > summary::before { content: "−"; }
#tab-news .nm-dayof-detailfold .nm-dayof-list { padding: 0 16px 14px; }
#tab-news .nm-recordbody { padding: 0 14px 16px; border-top: 1px solid var(--border); }
#tab-news .nm-recordlead { margin: 12px 0 10px; }
#tab-news .nm-recordstep { display: inline-flex; width: 25px; height: 25px; align-items: center; justify-content: center; border-radius: 50%; background: var(--ink); color: var(--surface); font-size: 12px; font-weight: 750; line-height: 1; }
#tab-news .nm-recordhint { color: var(--muted); font-weight: 500; font-size: 12.5px; }
#tab-news .nm-dayof-allhead h4, #tab-news .nm-forwardblock h4, #tab-news .nm-watchfollow h4,
#tab-news .nm-postmortems h3, #tab-news .nm-recordfold > summary { font-size: 20px; line-height: 1.3; }
#tab-news > .lede { font-size: 16px; line-height: 1.5; }
#tab-news > .sub { font-size: 14px; line-height: 1.55; }
/* Post-mortem case files — editorial pass, same cream / forest palette. */
#tab-news .nm-postmortems { padding: 30px; border-color: rgba(55, 73, 42, .16); border-radius: 20px;
  background: radial-gradient(circle at 100% 0%, rgba(114, 143, 88, .13), transparent 35%), linear-gradient(180deg, #fcfaf2, #f5f0e3); }
#tab-news .nm-postmortems .nm-dayof-allhead { padding: 0 0 20px; border-bottom: 1px solid rgba(55, 73, 42, .16); }
#tab-news .nm-postmortems h3 { font-family: Georgia, "Iowan Old Style", "Times New Roman", serif; font-weight: 600; letter-spacing: -.02em; }
#tab-news .nm-postmortems .nm-dayof-allhead > .sub { max-width: 84ch; font-size: 15px; line-height: 1.55; }
#tab-news .nm-postmortems .nm-dayof-allhead .nm-pm-num { display: block; color: #4f6c42; letter-spacing: .16em; font-size: 11px; margin-bottom: 5px; }
#tab-news .nm-postmortems .nm-pm-list { gap: 24px; margin-top: 22px; }
#tab-news .nm-pm-card { padding: 22px 26px 20px; border: 1px solid rgba(55, 73, 42, .16); border-top: 3px solid #7b9a66; border-radius: 18px; background: #fffdf8; box-shadow: 0 16px 38px rgba(45, 56, 32, .055); }
#tab-news .nm-pm-card.nm-pm-miss { border-top-color: #bd994f; }
#tab-news .nm-pm-card.nm-pm-outside { border-top-color: #aaa794; }
#tab-news .nm-pm-top { align-items: flex-start; gap: 8px 18px; }
#tab-news .nm-pm-num { display: block; color: #526d45; font-size: 11.5px; letter-spacing: .16em; margin: 0 0 3px; }
#tab-news .nm-pm-ticker { font-family: Georgia, "Iowan Old Style", "Times New Roman", serif; font-size: 42px; font-weight: 700; line-height: .95; letter-spacing: -.045em; }
#tab-news .nm-pm-date { color: var(--muted); font-size: 13px; margin-left: 12px; }
#tab-news .nm-pm-badges { gap: 7px; padding-top: 4px; }
#tab-news .nm-pm-verdict, #tab-news .nm-pm-outcome { padding: 6px 12px; font-size: 12.5px; letter-spacing: .03em; }
#tab-news .nm-pm-headline { margin: 16px 0 3px; font-family: Georgia, "Iowan Old Style", "Times New Roman", serif; font-size: 22px; font-weight: 600; line-height: 1.32; letter-spacing: -.008em; text-wrap: balance; }
#tab-news .nm-pm-headline a { color: var(--ink); text-decoration-color: rgba(32, 37, 28, .35); text-decoration-thickness: 1px; text-underline-offset: 4px; }
#tab-news .nm-pm-headline a:hover { color: #3f6137; text-decoration-color: currentColor; }
#tab-news .nm-pm-meta { margin: 0 0 15px; font-size: 13px; }
#tab-news .nm-pm-takeaway { display: block; margin: 0 0 22px; padding: 13px 17px 14px; border: 0; border-radius: 12px; color: #f7f2e3;
  background: linear-gradient(125deg, #283b2e, #3d5734); box-shadow: 0 8px 20px rgba(34, 50, 30, .18);
  font-family: Georgia, "Iowan Old Style", "Times New Roman", serif; font-size: 20px; font-weight: 600; line-height: 1.38; letter-spacing: -.005em; max-width: none; }
#tab-news .nm-pm-takeaway-label { display: block; margin-bottom: 4px; color: #c9d7b7; font-family: ui-monospace, "SFMono-Regular", Menlo, monospace; font-size: 10px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }
#tab-news .nm-pm-fields { border-top-color: rgba(55, 73, 42, .14); }
#tab-news .nm-pm-field { grid-template-columns: 205px minmax(0, 1fr); gap: 30px; padding: 18px 0; border-bottom-color: rgba(55, 73, 42, .13); }
#tab-news .nm-pm-field:last-child { padding-bottom: 8px; }
#tab-news .nm-pm-label { align-items: flex-start; gap: 12px; }
#tab-news .nm-pm-step { flex: 0 0 auto; width: 27px; height: 27px; background: transparent; border: 1px solid rgba(69, 94, 50, .5); color: #496a3d;
  font-family: Georgia, "Iowan Old Style", "Times New Roman", serif; font-size: 18px; font-style: italic; font-weight: 600; line-height: 1; }
#tab-news .nm-pm-field h5 { margin: 4px 0 0; font-size: 14.5px; line-height: 1.25; letter-spacing: .01em; }
#tab-news .nm-pm-points { font-size: 15.5px; line-height: 1.58; }
#tab-news .nm-pm-prose { font-size: 15.5px; line-height: 1.58; }
#tab-news .nm-pm-near, #tab-news .nm-pm-lesson { border-radius: 11px; margin: 4px 0; padding: 16px 18px; }
#tab-news .nm-pm-near { border-left: 3px solid #b79a5c; background: rgba(186, 152, 85, .09); }
#tab-news .nm-pm-lesson { border-left: 3px solid #789a64; background: rgba(92, 120, 71, .085); }
#tab-news .nm-pm-sources { margin-top: 16px; padding-top: 12px; border-top: 1px dashed rgba(55, 73, 42, .18); font-size: 12.5px; }
#tab-news .nm-pm-note { margin-top: 15px; color: var(--muted); }
@media (max-width: 720px) {
  #tab-news .nm-postmortems { padding: 18px 14px 16px; }
  #tab-news .nm-pm-card { padding: 18px 16px 18px; }
  #tab-news .nm-pm-ticker { font-size: 34px; }
  #tab-news .nm-pm-headline { font-size: 20px; }
  #tab-news .nm-pm-takeaway { font-size: 18px; }
  #tab-news .nm-pm-field { grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 15px 0; }
  #tab-news .nm-pm-near, #tab-news .nm-pm-lesson { padding: 13px 13px 14px; }
}`;

  function filterRows(rows, state) {
    const q = state.q.trim().toLowerCase();
    const filtered = rows.filter(r => {
      if (Math.abs(r.max) < state.min) return false;
      if (state.dir !== "all") {
        if (state.dir === "up" && r.max <= 0) return false;
        if (state.dir === "down" && r.max >= 0) return false;
      }
      if (state.event && r.event !== state.event) return false;
      if (state.source && r.source !== state.source) return false;
      if (state.session && r.session !== state.session) return false;
      if (r.strength < state.strength) return false;
      if (q) {
        const matchSym = r.sym.toLowerCase() === q;
        const matchTitle = r.title.toLowerCase().includes(q);
        const matchWhy = (r.why || "").toLowerCase().includes(q);
        if (!matchSym && !matchTitle && !matchWhy) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    if (state.sort === "new") {
      sorted.sort((a, b) => b.ts - a.ts);
    } else if (state.sort === "abs") {
      sorted.sort((a, b) => Math.abs(b.max) - Math.abs(a.max));
    } else if (state.sort === "rise") {
      sorted.sort((a, b) => b.max - a.max);
    } else if (state.sort === "fall") {
      sorted.sort((a, b) => a.max - b.max);
    } else if (state.sort === "score") {
      sorted.sort((a, b) => {
        if (b.strength !== a.strength) return b.strength - a.strength;
        return Math.abs(b.max) - Math.abs(a.max);
      });
    }
    return sorted;
  }

  function explorer(data) {
    const rows = data.rows;
    const state = { q: "", min: 0.05, dir: "all", event: "", source: "", session: "", strength: 0, sort: "new", shown: 60 };

    function field(label, control) {
      return h("label", {}, label, control);
    }

    function seg(options, key) {
      const buttons = options.map(([text, value]) => {
        return h("button", {
          type: "button",
          "aria-pressed": String(state[key] === value),
          text: text,
          onclick: (e) => {
            state[key] = value;
            const btns = e.target.parentElement.children;
            for (let i = 0; i < btns.length; i++) {
              btns[i].setAttribute("aria-pressed", "false");
            }
            e.target.setAttribute("aria-pressed", "true");
            state.shown = 60;
            draw();
          }
        });
      });
      return h("div", { class: "seg" }, ...buttons);
    }

    function pick(options, key, numeric) {
      const opts = options.map(([text, value]) => {
        return h("option", { value: String(value), text: text });
      });
      const select = h("select", {}, ...opts);
      select.onchange = () => {
        state[key] = numeric ? Number(select.value) : select.value;
        state.shown = 60;
        draw();
      };
      return select;
    }

    const eventCodes = [...new Set(rows.map(r => r.event))];
    const eventOptions = eventCodes.map(code => [eventName(code), code]);
    eventOptions.sort((a, b) => a[0].localeCompare(b[0]));
    const eventPickOptions = [["All kinds", ""]].concat(eventOptions);

    const sourceCodes = [...new Set(rows.map(r => r.source))].sort();
    const sourcePickOptions = [["All sources", ""]].concat(sourceCodes.map(s => [s, s]));

    const count = h("span", { class: "count" });

    const filters = h("div", { class: "nm-filters" },
      field("Search", h("input", {
        type: "search",
        placeholder: "Symbol or words",
        oninput: e => {
          state.q = e.target.value;
          state.shown = 60;
          draw();
        }
      })),
      field("Biggest move", seg([["5%+", 0.05], ["10%+", 0.1], ["20%+", 0.2], ["All measured", 0]], "min")),
      field("Direction", seg([["All", "all"], ["Up", "up"], ["Down", "down"]], "dir")),
      field("Kind of news", pick(eventPickOptions, "event")),
      field("Source", pick(sourcePickOptions, "source")),
      field("Time of day", pick([["Any time", ""], ["Before the open", "pre"], ["Regular hours", "regular"], ["After the close", "after"], ["Overnight or weekend", "closed"]], "session")),
      field("Model's score", pick([["Any", 0], ["2 or more", 2], ["3 or more", 3], ["4 or more", 4]], "strength", true)),
      field("Sort", pick([["Newest first", "new"], ["Biggest move", "abs"], ["Biggest rise", "rise"], ["Biggest fall", "fall"], ["Highest score", "score"]], "sort")),
      count
    );

    const ths = [
      h("th", { text: "Headline (PT)" }),
      h("th", { text: "Stock" }),
      h("th", { class: "n", text: "Biggest move" }),
      h("th", { text: "Low to high" }),
      h("th", { class: "n", text: "High" }),
      h("th", { class: "n", text: "Low" }),
      h("th", { class: "n", text: "After 4 h" }),
      h("th", { class: "n", text: "Price before" }),
      h("th", { text: "Headline" }),
      h("th", { text: "Model's read" }),
      h("th", { text: "Call" }),
      h("th", { text: "Time of day" })
    ];

    const tbody = h("tbody");
    const table = h("table", {}, h("thead", {}, h("tr", {}, ...ths)), tbody);
    const wrap = h("div", { class: "tablewrap tall" }, table);

    const more = h("button", {
      type: "button",
      class: "btn more",
      text: "Show 60 more",
      onclick: () => {
        state.shown += 60;
        draw();
      }
    });

    function rowOf(r) {
      return h("tr", {},
        h("td", { text: when(r.ts) }),
        h("td", {}, stockLink(r.sym)),
        h("td", { class: "n " + cls(r.max), text: pct(r.max) }),
        h("td", {}, rangeBar(r)),
        h("td", { class: "n", text: pct(r.up) }),
        h("td", { class: "n", text: pct(r.down) }),
        h("td", { class: "n " + cls(r.end), text: pct(r.end) }),
        h("td", { class: "n", text: money(r.ref) }),
        headlineCell(r),
        readCell(r),
        h("td", { text: r.call === "right" ? "Right" : r.call === "wrong" ? "Wrong" : "–" }),
        h("td", { text: sessionName(r.session) })
      );
    }

    function draw() {
      const list = filterRows(rows, state);
      const part = list.slice(0, state.shown);
      tbody.replaceChildren(...part.map(rowOf));
      if (!list.length) {
        tbody.replaceChildren(h("tr", {}, h("td", { colspan: "12", class: "empty", text: "No headline matches." })));
      }
      count.textContent = fmt(part.length) + " of " + fmt(list.length) + " headlines";
      more.hidden = part.length >= list.length;
    }

    draw();

    return section(
      "Every measured headline",
      "The stock's price in the 4 trading hours after the headline, against its last price before it.",
      filters,
      wrap,
      more
    );
  }

  function alertTable(list, sinceText) {
    function gap(mins) {
      if (mins < 0) return "before it";
      if (mins < 60) return mins + " min";
      if (mins < 1440) return (mins / 60).toFixed(1) + " h";
      return (mins / 1440).toFixed(1) + " days";
    }

    if (!list || !list.length) {
      return h("p", { class: "empty", text: "Nothing in the last few days." });
    }

    const ths = [
      h("th", { text: "Alert (PT)" }),
      h("th", { text: "Stock" }),
      h("th", { class: "n", text: "Move" }),
      h("th", { class: "n", text: "Price" }),
      h("th", { class: "n", text: "After the headline" }),
      h("th", { text: "Headline (PT)" }),
      h("th", { text: "Headline" }),
      h("th", { text: "Model's read" })
    ];

    const rows = list.map(a => h("tr", {},
      h("td", { text: when(a.at) }),
      h("td", {}, stockLink(a.sym)),
      h("td", { class: "n " + cls(a.move), text: pct(a.move) }),
      h("td", { class: "n", text: money(a.ref) + " to " + money(a.price) }),
      h("td", { class: "n", text: gap(a.mins) }),
      h("td", { text: when(a.ts) }),
      headlineCell(a),
      readCell(a)
    ));

    const table = h("table", {}, h("thead", {}, h("tr", {}, ...ths)), h("tbody", {}, ...rows));
    const tablewrap = h("div", { class: "tablewrap" }, table);

    if (sinceText) {
      const p = h("p", { class: "sub", text: sinceText });
      return h("div", {}, p, tablewrap);
    }

    return tablewrap;
  }

  const ET_PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });

  const PT_PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", hour: "numeric", minute: "numeric" });

  function ptClock(ts) {
    const parts = PT_PARTS.formatToParts(new Date(ts * 1000));
    const get = type => Number(parts.find(p => p.type === type).value);
    return { h: get("hour"), mi: get("minute") };
  }

  function etParts(ts) {
    const parts = ET_PARTS.formatToParts(new Date(ts * 1000));
    const get = type => Number(parts.find(p => p.type === type).value);
    return {
      y: get("year"),
      mo: get("month"),
      d: get("day"),
      h: get("hour"),
      mi: get("minute")
    };
  }

  function etTime(day, hh, mm) {
    const [Y, M, D] = day.split("-").map(Number);
    const wall = Date.UTC(Y, M - 1, D, hh, mm) / 1000;
    let t = wall + 5 * 3600;
    for (let i = 0; i < 2; i++) {
      const p = etParts(t);
      const w = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) / 1000;
      t += wall - w;
    }
    return t;
  }

  function niceTicks(min, max, n) {
    if (max <= min) return [];
    const raw = (max - min) / n;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
    const first = Math.ceil(min / step) * step;
    const out = [];
    for (let v = first; v <= max + step * 1e-9; v += step) {
      out.push(Number(v.toFixed(6)));
    }
    return out;
  }

  function timeTicks(t0, t1) {
    const span = t1 - t0;
    const step = span <= 3 * 3600 ? 1800 : span <= 8 * 3600 ? 3600 : 7200;
    const p = ptClock(t0);
    const sod = p.h * 3600 + p.mi * 60;
    const first = t0 + ((step - sod % step) % step);
    const out = [];
    for (let v = first; v <= t1; v += step) {
      out.push(v);
    }
    return out;
  }

  function weekBars(j) {
    if (!j || !j.week || !j.week.pts) return [];
    const fine = [];
    if (j.chart && j.chart.pts) fine.push({ from: etTime(j.day, 4, 0), to: etTime(j.day, 20, 0), pts: j.chart.pts });
    if (j.next && j.next.day && j.next.chart && j.next.chart.pts) fine.push({ from: etTime(j.next.day, 4, 0), to: etTime(j.next.day, 20, 0), pts: j.next.chart.pts });
    let out = j.week.pts.filter(p => !fine.some(f => f.pts.length && p[0] >= f.from && p[0] < f.to));
    for (const f of fine) out = out.concat(f.pts.filter(p => p[0] >= f.from && p[0] < f.to));
    out.sort((a, b) => a[0] - b[0]);
    return out;
  }

  function weekView(j) {
    if (!j || !j.week || !j.week.days || j.week.days.length !== 5 || typeof j.ref !== "number") return null;
    const slots = j.week.days.map(d => ({ day: d, from: etTime(d, 4, 0), to: etTime(d, 20, 0) }));
    const bars = weekBars(j).filter(p => slots.some(s => p[0] >= s.from && p[0] < s.to));
    if (bars.length < 2) return null;
    let ymin = Math.min(j.ref, ...bars.map(b => b[3]));
    let ymax = Math.max(j.ref, ...bars.map(b => b[2]));
    const pad = (ymax - ymin) * 0.06 || ymax * 0.01;
    ymin -= pad;
    ymax += pad;
    const W = 640;
    const H = 292;
    const l = 56;
    const r = 584;
    const t = 44;
    const b = 258;
    const sw = (r - l) / 5;
    function slotOf(ts) {
      for (let i = 0; i < 5; i++) {
        if (ts < slots[i].to) return i;
      }
      return 4;
    }
    const x = ts => {
      const i = slotOf(ts);
      const s = slots[i];
      const f = Math.max(0, Math.min(1, (ts - s.from) / (s.to - s.from)));
      return l + (i + f) * sw;
    };
    const tAt = sx => {
      const u = Math.max(0, Math.min(4.999999, (sx - l) / sw));
      const i = Math.floor(u);
      return slots[i].from + (u - i) * (slots[i].to - slots[i].from);
    };
    const y = v => b - (v - ymin) / (ymax - ymin) * (b - t);
    return {
      mode: "week",
      t0: slots[0].from,
      t1: slots[4].to,
      bars,
      ymin,
      ymax,
      W,
      H,
      l,
      r,
      t,
      b,
      headlineIn: true,
      dayStart: slots[0].from,
      dayEnd: slots[4].to,
      slots,
      slotOf,
      sw,
      x,
      y,
      tAt
    };
  }

  function viewKit() { return { etTime, niceTicks, timeTicks, money, pct, svgEl }; }
  function extraView(mode) { return !!(typeof window !== "undefined" && window.NewsViews && window.NewsViews.has(mode)); }

  function chartView(j, mode) {
    if (!j || !j.chart || !j.chart.pts) return null;
    if (extraView(mode)) { const e = window.NewsViews.view(j, mode, viewKit()); if (e) return e; mode = "day"; }
    if (mode === "week") { const w = weekView(j); if (w) return w; mode = "day"; }
    const dayStart = etTime(j.day, 4, 0);
    const dayEnd = etTime(j.day, 20, 0);
    const pts = j.chart.pts.filter(p => p[0] >= dayStart && p[0] < dayEnd);
    if (pts.length < 2) return null;
    const lastEnd = pts[pts.length - 1][0] + 300;
    const headlineIn = j.ts >= dayStart && j.ts <= dayEnd;
    let t0 = dayStart;
    let t1 = j.chart.final ? dayEnd : lastEnd;
    let outMode = "day";
    if (mode === "regular") {
      t0 = etTime(j.day, 9, 30);
      t1 = Math.min(etTime(j.day, 16, 0), j.chart.final ? Infinity : lastEnd);
      outMode = "regular";
    } else if (mode === "headline" && headlineIn) {
      const ats = (j.steps || []).map(s => s.at);
      t0 = Math.max(dayStart, Math.floor((Math.min(j.ts, ...ats) - 3600) / 300) * 300);
      t1 = Math.min(dayEnd, lastEnd, Math.max(j.ts, ...ats) + 7200);
      outMode = "headline";
    }
    let bars = pts.filter(p => p[0] >= t0 && p[0] < t1);
    if (bars.length < 2 && outMode !== "day") {
      return chartView(j, "day");
    }
    if (bars.length < 2) return null;
    let ymin = Math.min(j.ref, ...bars.map(b => b[3]));
    let ymax = Math.max(j.ref, ...bars.map(b => b[2]));
    const pad = (ymax - ymin) * 0.06 || ymax * 0.01;
    ymin -= pad;
    ymax += pad;
    const W = 640;
    const H = 292;
    const l = 56;
    const r = 584;
    const t = 44;
    const b = 258;
    return {
      mode: outMode,
      t0,
      t1,
      bars,
      ymin,
      ymax,
      W,
      H,
      l,
      r,
      t,
      b,
      headlineIn,
      dayStart,
      dayEnd,
      x: ts => l + (ts - t0) / (t1 - t0) * (r - l),
      y: v => b - (v - ymin) / (ymax - ymin) * (b - t),
      tAt: sx => t0 + (sx - l) / (r - l) * (t1 - t0)
    };
  }

  function paintChart(svg, j, v) {
    if (extraView(v.mode)) { window.NewsViews.paint(svg, j, v, viewKit()); return; }
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    function add(tag, attrs, text) {
      const el = svgEl(tag, attrs);
      if (text !== undefined && text !== null) {
        el.textContent = text;
      }
      svg.appendChild(el);
      return el;
    }

    const week = v.mode === "week";

    const clockFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      hour: "numeric",
      minute: "2-digit"
    });

    function formatClock(ts) {
      let s = clockFmt.format(new Date(ts * 1000));
      return s.replace(":00", "");
    }

    // 1. Session bands
    if (!week) {
      const sessions = [
        { from: etTime(j.day, 4, 0), to: etTime(j.day, 9, 30), cls: "nm-band nm-band-pre", label: "Pre-market" },
        { from: etTime(j.day, 9, 30), to: etTime(j.day, 16, 0), cls: "nm-band nm-band-reg", label: "Regular hours" },
        { from: etTime(j.day, 16, 0), to: etTime(j.day, 20, 0), cls: "nm-band nm-band-post", label: "After hours" }
      ];

      for (const s of sessions) {
        const from = Math.max(s.from, v.t0);
        const to = Math.min(s.to, v.t1);
        if (from >= to) continue;

        const x = v.x(from);
        const w = v.x(to) - x;
        if (w <= 0) continue;

        add("rect", {
          class: s.cls,
          x: x,
          y: v.t,
          width: w,
          height: v.b - v.t
        });

        if (w > 70) {
          add("text", {
            class: "nm-lbl nm-bandlbl",
            x: x + w / 2,
            y: 12,
            "text-anchor": "middle"
          }, s.label);
        }
      }
    } else {
      for (let i = 0; i < v.slots.length; i++) {
        const s = v.slots[i];
        const x = v.l + i * v.sw;
        const preW = v.x(etTime(s.day, 9, 30)) - x;
        if (preW > 0) {
          add("rect", {
            class: "nm-band nm-band-pre",
            x: x,
            y: v.t,
            width: preW,
            height: v.b - v.t
          });
        }
        const x2 = v.x(etTime(s.day, 16, 0));
        const postW = v.l + (i + 1) * v.sw - x2;
        if (postW > 0) {
          add("rect", {
            class: "nm-band nm-band-post",
            x: x2,
            y: v.t,
            width: postW,
            height: v.b - v.t
          });
        }
        if (i > 0) {
          add("line", {
            class: "nm-grid nm-daysep",
            x1: v.l + i * v.sw,
            y1: v.t,
            x2: v.l + i * v.sw,
            y2: v.b
          });
        }
        const hasBars = v.bars.some(p => p[0] >= s.from && p[0] < s.to);
        if (!hasBars && Date.now() / 1000 > s.to) {
          add("text", {
            class: "nm-lbl nm-noday",
            x: v.l + (i + 0.5) * v.sw,
            y: (v.t + v.b) / 2,
            "text-anchor": "middle"
          }, "No trading");
        }
      }
    }

    // 2. Price grid
    const ticks = niceTicks(v.ymin, v.ymax, 5);
    for (const val of ticks) {
      const y = v.y(val);
      add("line", {
        class: "nm-grid",
        x1: v.l,
        y1: y,
        x2: v.r,
        y2: y
      });
      add("text", {
        class: "nm-lbl",
        x: v.l - 6,
        y: y + 3,
        "text-anchor": "end"
      }, money(val));
      add("text", {
        class: "nm-lbl",
        x: v.r + 6,
        y: y + 3,
        "text-anchor": "start"
      }, pct((val - j.ref) / j.ref, 0));
    }

    // 3. Time axis
    const dayFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      weekday: "short",
      month: "short",
      day: "numeric"
    });
    if (!week) {
      const timeTicksList = timeTicks(v.t0, v.t1);
      for (const ts of timeTicksList) {
        const x = v.x(ts);
        add("line", {
          class: "nm-grid nm-vgrid",
          x1: x,
          y1: v.t,
          x2: x,
          y2: v.b
        });
        add("text", {
          class: "nm-lbl",
          x: x,
          y: v.b + 14,
          "text-anchor": "middle"
        }, formatClock(ts));
      }
    } else {
      for (let i = 0; i < v.slots.length; i++) {
        const s = v.slots[i];
        add("text", {
          class: "nm-lbl" + (s.day === j.day ? " nm-dayon" : ""),
          x: v.l + (i + 0.5) * v.sw,
          y: v.b + 14,
          "text-anchor": "middle"
        }, dayFmt.format(new Date(s.from * 1000)));
      }
    }

    const dayStr = week
      ? "Each day runs 1 AM to 5 PM \u00b7 Seattle time"
      : dayFmt.format(new Date(v.t0 * 1000)) + " · Seattle time";
    add("text", {
      class: "nm-lbl",
      x: v.l,
      y: v.H - 4
    }, dayStr);

    // 4. Previous close
    const refY = v.y(j.ref);
    add("line", {
      class: "nm-ref",
      x1: v.l,
      y1: refY,
      x2: v.r,
      y2: refY
    });
    add("text", {
      class: "nm-lbl nm-reflbl",
      x: v.r - 4,
      y: refY - 4,
      "text-anchor": "end"
    }, (week ? "Close before the jump " : "Previous close ") + money(j.ref));

    // 5. Range band
    function drawBars(bars) {
      if (!bars.length) return;
      const highPoints = bars.map(b => {
        const cx = v.x(b[0] + 150);
        const cy = v.y(b[2]);
        return cx.toFixed(1) + "," + cy.toFixed(1);
      });
      const lowPoints = bars.slice().reverse().map(b => {
        const cx = v.x(b[0] + 150);
        const cy = v.y(b[3]);
        return cx.toFixed(1) + "," + cy.toFixed(1);
      });
      const pointsStr = highPoints.concat(lowPoints).join(" ");
      add("polygon", {
        class: "nm-area",
        points: pointsStr
      });

      // 6. Close line
      const closePoints = bars.map(b => {
        const cx = v.x(b[0] + 150);
        const cy = v.y(b[4]);
        return cx.toFixed(1) + "," + cy.toFixed(1);
      });
      add("polyline", {
        class: "nm-line",
        fill: "none",
        points: closePoints.join(" ")
      });
    }

    if (week) {
      for (const s of v.slots) {
        drawBars(v.bars.filter(p => p[0] >= s.from && p[0] < s.to));
      }
    } else {
      drawBars(v.bars);
    }

    // 7. Day high
    if (typeof j.dayHighAt === "number" && j.dayHighAt >= v.t0 && j.dayHighAt <= v.t1 && typeof j.dayHigh === "number") {
      const cx = v.x(j.dayHighAt + 150);
      const cy = v.y(j.dayHigh);
      add("circle", {
        class: "nm-hi",
        r: 3,
        cx: cx,
        cy: cy
      });
      const anchor = cx > v.r - 60 ? "end" : "middle";
      add("text", {
        class: "nm-lbl",
        x: cx,
        y: cy - 7,
        "text-anchor": anchor
      }, "High " + money(j.dayHigh));
    }

    // 8. Headline markers
    let earlierCount = 0;
    if (j.others) {
      let prevX = -1e9;
      let lane = 0;
      for (let i = 0; i < j.others.length; i++) {
        const o = j.others[i];
        if (o.ts < v.t0) {
          earlierCount++;
          continue;
        }
        if (o.ts > v.t1) continue;

        const x = v.x(o.ts);
        lane = (Math.abs(x - prevX) < 22) ? (lane + 1) % 3 : 0;
        prevX = x;
        const dotY = 30 + lane * 17;
        const g = svgEl("g", {
          class: "nm-hmark" + (o.main ? " nm-hmain" : "")
        });
        
        const line = svgEl("line", {
          class: "nm-head",
          x1: x,
          y1: dotY + 8,
          x2: x,
          y2: v.b
        });
        g.appendChild(line);

        const circle = svgEl("circle", {
          class: "nm-hdot",
          r: 8,
          cx: x,
          cy: dotY
        });
        g.appendChild(circle);

        const text = svgEl("text", {
          class: "nm-lbl nm-hnum",
          x: x,
          y: dotY + 3.5,
          "text-anchor": "middle"
        });
        text.textContent = String(i + 1);
        g.appendChild(text);

        const title = svgEl("title", {});
        title.textContent = (i + 1) + ". " + o.title + " (" + when(o.ts) + ")";
        g.appendChild(title);

        svg.appendChild(g);
      }
    }

    if (earlierCount > 0) {
      add("text", {
        class: "nm-lbl",
        x: v.l + 4,
        y: 34
      }, "◀ " + earlierCount + " earlier headline" + (earlierCount === 1 ? "" : "s"));
    }

    // 9. Alert dots
    if (j.steps) {
      for (const step of j.steps) {
        if (step.at < v.t0 || step.at > v.t1) continue;
        
        let bar = v.bars[0];
        for (const b of v.bars) {
          if (b[0] <= step.at) {
            bar = b;
          } else {
            break;
          }
        }

        const x = v.x(step.at);
        const y = v.y(step.price);

        const circle = svgEl("circle", {
          class: "nm-alert",
          r: 4.5,
          cx: x,
          cy: y
        });
        const title = svgEl("title", {});
        title.textContent = "Alert " + pct(step.move) + " at " + clock(step.at) + " (" + money(step.price) + ")";
        circle.appendChild(title);
        svg.appendChild(circle);
      }
    }
  }

  function svgEl(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs) {
      el.setAttribute(k, attrs[k]);
    }
    return el;
  }

  function jumpChart(j) {
    const noChart = h("div", { class: "nm-nochart", text: "No price chart (the price service had no 5-minute prices for this stock)." });
    try {
      if (!chartView(j, "day")) return noChart;
      const state = { mode: "day" };
      let v = null;
      let cross = null;
      const svg = svgEl("svg", {
        width: "100%",
        viewBox: "0 0 640 292",
        class: "nm-svg",
        role: "img",
        "aria-label": "Price of " + j.sym + " through the day, from 1 AM to 5 PM Pacific (Seattle time), with the headlines and alerts marked"
      });
      const tip = h("div", { class: "nm-tip" });
      const wrap = h("div", { class: "nm-cwrap" }, svg, tip);
      const btnDefs = [
        ["Whole day", "day"],
        ["Regular hours", "regular"]
      ];
      if (chartView(j, "headline") && chartView(j, "headline").mode === "headline") {
        btnDefs.push(["Around the headline", "headline"]);
      }
      const wk = chartView(j, "week");
      if (wk && wk.mode === "week") {
        btnDefs.push(["Mon \u2013 Fri", "week"]);
      }
      if (window.NewsViews) {
        for (const [label, mode] of window.NewsViews.MODES) {
          const ev = chartView(j, mode);
          if (ev && ev.mode === mode) btnDefs.push([label, mode]);
        }
      }
      const btnPairs = [];
      const buttons = btnDefs.map(([label, mode]) => {
        const btn = h("button", {
          type: "button",
          "aria-pressed": String(state.mode === mode),
          text: label,
          onclick: () => {
            state.mode = mode;
            for (const [m, el] of btnPairs) {
              el.setAttribute("aria-pressed", String(m === state.mode));
            }
            stopPlay();
            draw();
          }
        });
        btnPairs.push([mode, btn]);
        return btn;
      });
      const toolbar = h("div", { class: "seg nm-zoom", role: "group", "aria-label": "Chart time range" }, ...buttons);

      let play = null;
      let playBtn = null;
      const playLine = h("div", { class: "sub nm-playline", "aria-live": "off" });
      let legend = null;
      let baseKeys = [];
      const viewNote = h("div", { class: "sub nm-vnote" });

      function stopPlay() {
        if (play) {
          cancelAnimationFrame(play.raf);
          if (play.cover && play.cover.parentNode === svg) svg.removeChild(play.cover);
          if (play.edge && play.edge.parentNode === svg) svg.removeChild(play.edge);
          play = null;
          if (playBtn) playBtn.textContent = "\u25B6 Replay";
          playLine.textContent = "";
        }
      }

      function frame(now) {
        if (!play || !v || !v.bars.length) return stopPlay();
        const DUR = 9000;
        const first = v.bars[0][0];
        const last = v.bars[v.bars.length - 1][0] + 300;
        const p = Math.min(1, (now - play.start) / DUR);
        const tm = v.mode === "week" ? v.tAt(v.x(first) + (v.x(last) - v.x(first)) * p) : first + (last - first) * p;   // week view: move evenly across the chart, not through the nights
        const x = Math.max(v.l, Math.min(v.r, v.x(tm)));
        play.cover.setAttribute("x", x);
        play.cover.setAttribute("y", 0);
        play.cover.setAttribute("width", Math.max(0, v.r - x + 1));
        play.cover.setAttribute("height", v.b + 1);
        play.edge.setAttribute("x1", x);
        play.edge.setAttribute("x2", x);
        play.edge.setAttribute("y1", v.t);
        play.edge.setAttribute("y2", v.b);
        if (svg.lastChild !== play.edge) {
          if (play.cover.parentNode === svg) svg.removeChild(play.cover);
          if (play.edge.parentNode === svg) svg.removeChild(play.edge);
          svg.appendChild(play.cover);
          svg.appendChild(play.edge);
        }
        let bar = v.bars[0];
        for (const b of v.bars) {
          if (b[0] <= tm) bar = b;
        }
        let text = (v.mode === "week" ? when(Math.min(tm, last)) : clock(Math.min(tm, last))) + " \u00b7 " + money(bar[4]) + " (" + pct((bar[4] - j.ref) / j.ref) + ")";
        let lastHead = null;
        for (let i = 0; i < (j.others || []).length; i++) {
          const o = j.others[i];
          if (o.ts <= tm && o.ts >= v.t0) lastHead = { i, o };
        }
        if (lastHead) {
          const o = lastHead.o;
          const title = o.title.length > 80 ? o.title.slice(0, 80) : o.title;
          text += " \u00b7 Headline " + (lastHead.i + 1) + " published " + clock(o.ts) + ": " + title;
        }
        playLine.textContent = text;
        if (p >= 1) {
          stopPlay();
          playLine.textContent = "Replay finished \u00b7 " + text;
        } else {
          play.raf = requestAnimationFrame(frame);
        }
      }

      if (!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
        playBtn = h("button", {
          type: "button",
          class: "nm-playbtn",
          text: "\u25B6 Replay",
          onclick: () => {
            if (play) {
              stopPlay();
              return;
            }
            hideTip();
            const cover = svgEl("rect", { class: "nm-cover" });
            const edge = svgEl("line", { class: "nm-edge" });
            svg.appendChild(cover);
            svg.appendChild(edge);
            play = { raf: 0, start: performance.now(), cover, edge };
            playBtn.textContent = "\u25A0 Stop";
            play.raf = requestAnimationFrame(frame);
          }
        });
      }

      function draw() {
        v = chartView(j, state.mode) || chartView(j, "day");
        paintChart(svg, j, v);
        cross = svgEl("g", { class: "nm-cross", style: "display:none" });
        const line = svgEl("line", { class: "nm-xline", y1: v.t, y2: v.b, x1: 0, x2: 0 });
        const dot = svgEl("circle", { class: "nm-xdot", r: 4.5, cx: 0, cy: 0 });
        cross.appendChild(line);
        cross.appendChild(dot);
        svg.appendChild(cross);
        tip.style.display = "none";
        dress();
      }

      function hideTip() {
        tip.style.display = "none";
        if (cross) cross.style.display = "none";
      }

      function placeTip(cx, box) {
        tip.style.display = "block";
        const px = cx / v.W * box.width;
        if (cx > v.W * 0.6) {
          tip.classList.add("nm-tip-left");
          tip.style.left = (px - 12) + "px";
        } else {
          tip.classList.remove("nm-tip-left");
          tip.style.left = (px + 12) + "px";
        }
      }

      function show(evt) {
        if (play) return;
        if (!v) return;
        const box = svg.getBoundingClientRect();
        const sx = (evt.clientX - box.left) / box.width * v.W;
        if (sx < v.l || sx > v.r) {
          hideTip();
          return;
        }
        if (extraView(v.mode)) {
          const info = window.NewsViews.tip(j, v, v.tAt(sx), viewKit());
          if (!info) { hideTip(); return; }
          const line = cross.querySelector(".nm-xline");
          const dot = cross.querySelector(".nm-xdot");
          line.setAttribute("x1", info.x); line.setAttribute("x2", info.x);
          dot.setAttribute("cx", info.x); dot.setAttribute("cy", info.y);
          cross.style.display = "";
          tip.replaceChildren(...info.rows.map(r => h("div", { class: r.cls || "" }, r.bold ? h("b", { text: r.text }) : r.text)));
          placeTip(info.x, box);
          return;
        }
        const tm = v.tAt(sx);
        let bar = v.bars[0];
        for (const b of v.bars) {
          if (b[0] <= tm) bar = b;
        }
        const week = v.mode === "week";
        if (week && (bar[0] > tm || v.slotOf(bar[0]) !== v.slotOf(tm))) {   // an empty day, or a day that has not happened yet
          hideTip();
          return;
        }
        const cx = v.x(bar[0] + 150);
        const close = bar[4];
        const line = cross.querySelector(".nm-xline");
        const dot = cross.querySelector(".nm-xdot");
        line.setAttribute("x1", cx);
        line.setAttribute("x2", cx);
        dot.setAttribute("cx", cx);
        dot.setAttribute("cy", v.y(close));
        cross.style.display = "";
        const sDay = week ? v.slots[v.slotOf(bar[0])].day : j.day;
        const session = bar[0] < etTime(sDay, 9, 30) ? "Pre-market" : bar[0] < etTime(sDay, 16, 0) ? "Regular hours" : "After hours";
        const barLen = week && !(bar[0] >= etTime(j.day, 4, 0) && bar[0] < etTime(j.day, 20, 0)) ? 900 : 300;
        const rows = [];
        rows.push(h("div", { class: "nm-tipt" }, h("b", { text: when(bar[0]) }), " · " + session));
        rows.push(h("div", {}, "Close " + money(close) + " ", h("span", { class: cls(close - j.ref), text: "(" + pct((close - j.ref) / j.ref) + (week ? " vs the close before the jump)" : " vs previous close)") })));
        rows.push(h("div", { class: "sub", text: "Open " + money(bar[1]) + " · High " + money(bar[2]) + " · Low " + money(bar[3]) }));
        for (let i = 0; i < (j.others || []).length; i++) {
          const o = j.others[i];
          if (Math.abs(o.ts - (bar[0] + barLen / 2)) <= barLen) {
            rows.push(h("div", { class: "nm-tiph", text: "Headline " + (i + 1) + ": " + o.title }));
          }
        }
        for (const step of (j.steps || [])) {
          if (step.at >= bar[0] && step.at < bar[0] + barLen) {
            rows.push(h("div", { class: "nm-tipa", text: "Alert " + pct(step.move) + " at " + clock(step.at) + " (" + money(step.price) + ")" }));
          }
        }
        tip.replaceChildren(...rows);
        placeTip(cx, box);
      }

      svg.addEventListener("pointermove", show);
      svg.addEventListener("pointerdown", show);
      svg.addEventListener("pointerleave", hideTip);

      draw();

      if (!j.chart.final) { liveCharts.push({ j, svg, redraw: draw, dirty: false }); barsLast = 0; }

      const legendItems = [];
      legendItems.push(h("span", { class: "nm-key" }, h("i", { class: "nm-sw nm-sw-line", "aria-hidden": "true" }), "Price"));
      legendItems.push(h("span", { class: "nm-key" }, h("i", { class: "nm-sw nm-sw-ref", "aria-hidden": "true" }), "Previous close"));
      if ((j.steps || []).length) {
        legendItems.push(h("span", { class: "nm-key" }, h("i", { class: "nm-sw nm-sw-alert", "aria-hidden": "true" }), "Alert"));
      }
      if ((j.others || []).length) {
        legendItems.push(h("span", { class: "nm-key" }, h("i", { class: "nm-sw nm-sw-head", "aria-hidden": "true" }), "Headline"));
      }
      legendItems.push(h("span", { class: "nm-key" }, h("i", { class: "nm-sw nm-sw-off", "aria-hidden": "true" }), "Outside regular hours"));
      baseKeys = [...legendItems];
      legend = h("div", { class: "nm-clegend" }, ...legendItems);
      dress();

      function dress() {
        if (!legend) return;
        const extra = extraView(v.mode);
        legend.replaceChildren(...(extra ? window.NewsViews.legend(v.mode).map(([cls, label]) => h("span", { class: "nm-key" }, h("i", { class: "nm-sw " + cls, "aria-hidden": "true" }), label)) : baseKeys));
        viewNote.textContent = extra ? window.NewsViews.note(v.mode) : "";
        if (playBtn) playBtn.hidden = v.mode === "month";
      }

      const how = h("details", { class: "nm-how" },
        h("summary", { text: "How to read this chart" }),
        h("p", { class: "sub", text: (j.capt || "Hover or touch the chart to read each 5-minute price. Shaded stretches are pre-market and after-hours trading, which is thinner and jumpier. The pale band behind the line is each 5-minute bar's low-to-high range. Numbered circles are headlines (the numbers match the list below; hover a circle for its title). Dots are alerts.") +
          (j.chart.final ? "" : " The day is not over: the line keeps growing while this page is open. Its newest 15 minutes come from one exchange (IEX), and the last point is the latest trade.") +
          (wk && wk.mode === "week" ? " Mon \u2013 Fri shows the whole week side by side: each day runs 1 AM to 5 PM Seattle time, nights are left out, and days other than the alert day are in 15-minute steps." : "") })
      );

      const toolKids = [toolbar];
      if (playBtn) toolKids.push(playBtn);
      const tools = h("div", { class: "nm-tools" }, ...toolKids);
      return h("div", { class: "nm-chart" }, tools, wrap, playLine, viewNote, legend, how);
    } catch (e) {
      return noChart;
    }
  }

  const CLOCK = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit"
  });

  function clock(ts) {
    return CLOCK.format(new Date(ts * 1000)) + " PT";
  }

  const FINISH = {
    held: "Held the gain",
    part: "Gave back part of it",
    faded: "Faded",
    lost: "Lost it",
    open: "Day still running"
  };

  function factRow(label, valueNode, noteText) {
    return h("div", { class: "nm-fact" },
      h("div", { class: "nm-fl", text: label }),
      h("div", { class: "nm-fv" }, valueNode),
      noteText ? h("div", { class: "sub", text: noteText }) : null
    );
  }

  function jumpFacts(j) {
    const rows = [];

    rows.push(factRow(
      "Before the headline",
      j.before === null ? "Not known" : h("span", { class: cls(j.before), text: pct(j.before) }),
      j.before === null ? "no price found before it" : (j.headFrom === "close" ? "price was still the previous close, " : "price when it came out: ") + money(j.headPrice)
    ));

    rows.push(factRow(
      "After the headline",
      j.since === null ? "Not known" : h("span", { class: cls(j.since), text: pct(j.since) }),
      j.since === null ? null : money(j.headPrice) + " → " + money(j.price) + " at the alert"
    ));

    rows.push(factRow(
      "Day's high",
      j.dayHigh === null ? "No prices" : money(j.dayHigh),
      j.dayHighAt ? pct(j.highMove) + " · " + clock(j.dayHighAt) : null
    ));

    rows.push(factRow(
      "Day's low",
      j.dayLow === null ? "No prices" : money(j.dayLow),
      null
    ));

    rows.push(factRow(
      "Last price",
      j.dayLast === null ? "No prices" : money(j.dayLast),
      j.dayLastAt ? pct(j.lastMove) + " · " + clock(j.dayLastAt) : null
    ));

    let finishNote = null;
    if (j.kept !== null && j.finish !== "open" && j.finish !== "lost") {
      finishNote = "kept " + Math.round(j.kept * 100) + "% of the gain";
    } else if (j.finish === "lost") {
      finishNote = "at or below the previous close";
    }
    rows.push(factRow(
      "Day ended",
      FINISH[j.finish] || "Not known",
      finishNote
    ));

    rows.push(factRow(
      "Trades at the alert",
      j.trades === null || j.trades === undefined ? "Not saved" : j.trades.toLocaleString("en-US"),
      j.trades === null || j.trades === undefined ? "older alert" : (j.shares === null || j.shares === undefined ? "–" : j.shares.toLocaleString("en-US")) + " shares, one exchange only"
    ));

    if (j.steps && j.steps.length === 1) {
      const s = j.steps[0];
      rows.push(factRow(
        "Alerts",
        pct(s.move),
        clock(s.at) + " · " + money(s.price)
      ));
    } else {
      rows.push(factRow(
        "Alerts",
        h("div", { class: "nm-steps" }, ...(j.steps || []).map(s => h("span", { class: "nm-step", text: pct(s.move) + " at " + clock(s.at) + " (" + money(s.price) + ")" }))),
        null
      ));
    }

    return h("div", { class: "nm-facts" }, ...rows);
  }

  function nextSummary(j) {
    const n = j.next;
    const prevWord = n.prevFrom === "close" ? "close" : n.prevFrom === "last" ? "last price" : "alert price";
    return h("p", { class: "nm-nsum" },
      "Last price " + money(n.last) + " at " + clock(n.lastAt) + ": ",
      h("span", { class: cls(n.lastMove), text: pct(n.lastMove) }),
      " from the " + dayLabel(j.day) + " " + prevWord + " of " + money(n.prev) + ", and ",
      h("span", { class: cls(n.sinceAlert), text: pct(n.sinceAlert) }),
      " from the " + money(j.price) + " alert price."
    );
  }

  function nextFacts(j) {
    const n = j.next;
    const prevWord = n.prevFrom === "close" ? "close" : n.prevFrom === "last" ? "last price" : "alert price";
    const trend = (n.lastMove >= 0.02 ? "Up again" : n.lastMove <= -0.02 ? "Falling back" : "About flat") + (n.final ? "" : " so far");
    return h("div", { class: "nm-facts" },
      factRow("Open", n.open === null ? "Not open yet" : money(n.open), n.open === null ? "only pre-market prices so far" : pct(n.gap) + " · 6:30 AM PT"),
      factRow("High", money(n.high), pct(n.highMove) + " · " + clock(n.highAt)),
      factRow("Low", money(n.low), pct(n.lowMove)),
      factRow("Last price", money(n.last), pct(n.lastMove) + " · " + clock(n.lastAt)),
      factRow("Since the alert", h("span", { class: cls(n.sinceAlert), text: pct(n.sinceAlert) }), "from " + money(j.price)),
      factRow("Follow-through", trend, n.final ? "within 2% counts as flat" : "day not over")
    );
  }

  function nextDay(j) {
    const n = j.next;
    if (!n || !n.chart || !n.chart.pts || !n.chart.pts.length) return null;
    const fake = {
      sym: j.sym,
      day: n.day,
      ts: 0,
      ref: n.prev,
      chart: n.chart,
      steps: [],
      others: [],
      dayHigh: n.high,
      dayHighAt: n.highAt,
      capt: "Hover or touch the chart to read each 5-minute price. The dashed line is the price the day before ended at. Shaded stretches are pre-market and after-hours trading."
    };
    const title = h("h4", { class: "nm-h", text: "The next trading day · " + dayLabel(n.day) + (n.final ? "" : " · today, still trading · the chart updates live") });
    let summary = nextSummary(j);
    let facts = nextFacts(j);
    fake.onLive = n.final ? null : () => {
      nextStats(j);
      const s = nextSummary(j);
      const f = nextFacts(j);
      summary.replaceWith(s);
      facts.replaceWith(f);
      summary = s;
      facts = f;
    };
    return h("section", { class: "nm-next" }, title, summary, h("div", { class: "nm-jbody" }, h("div", { class: "nm-jleft" }, jumpChart(fake)), h("div", { class: "nm-jright" }, facts)));
  }

  function explainPanel(o) {
    if (window.NewsExplain) {                 // explain-ui.js: reading levels, sources, timeline, past cases, questions
      try { return window.NewsExplain.panel(o, { rows: lastRows, eventName, pct, money, askUrl: LIVE_URL }); } catch (e) {}
    }
    if (!o.explain) {
      return h("div", { class: "nm-ex" },
        h("p", { class: "sub", text: "No explanation yet. One is written within about 10 minutes of a headline arriving, while the market is open." })
      );
    }
    const kids = [
      h("div", { class: "nm-fl", text: "What this kind of notice is" }),
      h("p", { text: o.explain.what }),
      h("div", { class: "nm-fl", text: "What this one says" }),
      h("p", { text: o.explain.says }),
      h("div", { class: "nm-fl", text: "Why it can matter for the share price" }),
      h("p", { text: o.explain.why })
    ];
    if (o.explain.terms && o.explain.terms.length) {
      kids.push(h("div", { class: "nm-fl", text: "Words to know" }));
      kids.push(h("ul", {}, ...o.explain.terms.map(t => h("li", {}, h("b", { text: t.term }), " \u2014 " + t.meaning))));
    }
    kids.push(h("p", { class: "sub", text: (o.explain.src === "full" || o.explain.src === "filing")
      ? "Written by an AI model (DeepSeek) after reading the whole notice, including its attachments. It can still be wrong. An explanation, not advice. Open the headline link above for the full notice."
      : "Written by an AI model (DeepSeek) from the headline alone, because the full notice could not be read. It can be wrong. An explanation, not advice." }));
    return h("div", { class: "nm-ex" }, ...kids);
  }

  function explainButton(o) {
    const btn = h("button", {
      type: "button",
      class: "nm-exbtn",
      text: "Explain",
      "aria-expanded": "false"
    });
    let panel = h("div", { class: "nm-ex" });   // filled the first time it is opened: 32 full panels up front would slow the page
    let built = false;
    panel.hidden = true;

    function set(open) {
      if (open && !built) {
        built = true;
        const real = explainPanel(o);
        panel.replaceWith(real);
        panel = real;
      }
      panel.hidden = !open;
      btn.textContent = open ? "Hide explanation" : "Explain";
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        explainOpen.add(o.id);
      } else {
        explainOpen.delete(o.id);
      }
    }

    btn.onclick = () => {
      set(panel.hidden);
    };

    if (explainOpen.has(o.id)) {
      set(true);
    }

    return [btn, panel];
  }

  function jumpHeadlines(j) {
    if (!j.others || !j.others.length) {
      return h("div", { class: "nm-heads" }, h("div", { class: "sub", text: "No headline details." }));
    }
    const items = j.others.map((o, i) => {
      const s = Math.max(0, Math.min(5, Math.round(Number(o.strength) || 0)));
      const [btn, panel] = explainButton(o);
      const meta = [
        h("span", { text: when(o.ts) }),
        o.source ? h("span", { text: o.source }) : null,
        o.main ? h("span", { class: "nm-hbadge", text: "Matched to the alert" }) : null
      ].filter(Boolean);
      const pips = [];
      for (let k = 0; k < 5; k++) {
        pips.push(h("i", { class: k < s ? "nm-pip on" : "nm-pip" }));
      }
      const whyKids = o.why ? [
        h("span", { class: "nm-hlab", text: "Why that score: " }),
        o.why
      ] : [];
      const row = h("div", { class: "nm-hrow" },
        h("span", { class: "nm-hn", "aria-hidden": "true", text: String(i + 1) }),
        h("div", { class: "nm-hbody" },
          h("div", { class: "nm-hmeta" }, ...meta),
          h("a", { class: "link nm-htitle", href: o.url, target: "_blank", rel: "noopener", text: o.title }),
          h("div", { class: "nm-htags" },
            h("span", { class: "pill", text: eventName(o.event) }),
            h("span", { class: "pill", text: o.dir === "up" ? "Direction: up" : o.dir === "down" ? "Direction: down" : "Direction: unclear" }),
            h("span", { class: "nm-meter", title: "The model scored this headline " + s + " of 5" },
              ...pips,
              h("span", { text: "Strength " + s + " of 5" })
            )
          ),
          whyKids.length ? h("div", { class: "nm-hwhy" }, ...whyKids) : null,
          h("div", { class: "nm-hact" },
            btn,
            h("a", { class: "nm-hopen", href: o.url, target: "_blank", rel: "noopener", text: "Read the notice \u2197" })
          )
        )
      );
      return h("div", { class: "nm-hl" + (o.main ? " nm-main" : "") }, row, panel);
    });
    return h("div", { class: "nm-heads" },
      h("h4", { class: "nm-h", text: j.others.length > 1 ? j.others.length + " headlines in the 36 hours before" : "The headline" }),
      ...items
    );
  }

  function usualLine(j, byEvent) {
    const g = byEvent.find(x => x.key === j.event);
    if (!g || g.n < 5) {
      return "Not enough measured headlines of this kind yet to say what usually follows.";
    }
    return eventName(j.event) + ": " + Math.round(g.rate * 100) + "% of " + g.n.toLocaleString("en-US") + " past headlines like this moved 5% or more within 4 trading hours (" + g.up.toLocaleString("en-US") + " up, " + g.down.toLocaleString("en-US") + " down).";
  }

  function linkTag(j) {
    return h("span", {
      class: "nm-link nm-link-" + j.link,
      title: (j.linkWhy || []).join(" "),
      text: ({ strong: "Strong link", possible: "Possible link", weak: "Weak link" })[j.link] || "Link unknown"
    });
  }

  const DAYOF_CHECKS = [
    { key: "link", label: "Headline fit is strong or possible (not weak).", miss: "the headline fit is weak" },
    { key: "score", label: "Headline strength is 3 or more out of 5.", miss: "the headline strength is under 3 of 5" },
    { key: "after", label: "At least 5% came after the headline, and less than 30% of the jump came before it.", miss: "the move did not come after the headline" },
    { key: "held", label: "The stock kept two-thirds or more of its gain by the close.", miss: "it did not hold its gain to the close" },
    { key: "fresh", label: "The headline was less than 24 hours before the alert.", miss: "the headline is over a day old" },
    { key: "liquid", label: "At least 100 trades and 20,000 shares on one exchange (IEX) at the alert, with no trading halt then.", miss: "too few trades or shares on IEX at the alert, or the stock was halted then" },
    { key: "price", label: "The price was $1 or more at the close.", miss: "the price is under $1" }
  ];

  function localSecondReadNode(l) {
    if (!l) return null;
    const word = l.agrees ? "agrees" : (l.gateAgrees === false ? "disagrees" : "differs");
    return h("span", { class: "nm-dof-local nm-dof-local-" + word,
      title: "Qwen3.8 local shadow read; direction " + (l.dir || "unclear") + ". " + (l.why || "") +
        " Not part of the seven checks and never changes the verdict." },
      "Local second read: " + l.strength + "/5 — " + word,
      h("span", { class: "nm-dof-localwhy", text: " · Qwen3.8 · " + (l.why || "") })
    );
  }

  function paintLocalSecondReads(ledger, data) {
    const by = new Map((ledger.candidates || []).map(c => [c.day + ":" + c.symbol, c]));
    for (const j of data.jumps || []) {
      const c = by.get(j.day + ":" + j.sym);
      if (c && c.localSecondOpinion) j.localSecondOpinion = c.localSecondOpinion;
    }
    if (typeof document === "undefined") return;
    for (const el of document.querySelectorAll("#tab-news .nm-dof-local[data-local-cid]")) {
      const c = by.get(el.getAttribute("data-local-cid"));
      if (c && c.localSecondOpinion) el.replaceWith(localSecondReadNode(c.localSecondOpinion));
    }
  }

  function dayOfChecks(j) {
    const price = j.officialClose != null ? j.officialClose :
      (j.dayLast === null || j.dayLast === undefined ? j.price : j.dayLast);
    const before = j.before === null || j.before === undefined ? -Infinity : j.before;
    return {
      link: j.link === "strong" || j.link === "possible",
      score: (j.strength || 0) >= 3,
      after: j.since !== null && j.since !== undefined && j.since >= 0.05 && before < 0.3 * (j.move || 0),
      held: j.officialKept != null ? j.officialKept >= 0.67 : j.finish === "held",
      fresh: j.mins !== null && j.mins !== undefined && j.mins <= 1440,
      liquid: (j.trades || 0) >= 100 && (j.shares || 0) >= 20000 && !j.haltedAtAlert,
      price: price !== null && price !== undefined && price >= 1
    };
  }

  function dayOfVerdict(j) {
    const checks = dayOfChecks(j);
    const missing = DAYOF_CHECKS.filter(c => !checks[c.key]).map(c => c.miss);
    const score = DAYOF_CHECKS.length - missing.length;
    return {
      call: score === DAYOF_CHECKS.length ? "buy" : score >= 5 ? "watch" : "pass",
      score: score,
      total: DAYOF_CHECKS.length,
      checks: checks,
      missing: missing
    };
  }

  function dayOfCalendarLine(j) {
    const cal = j.catalystCalendar || {};
    const day = j.day || "";
    const bits = [];
    for (const e of (cal.earnings || []).slice(0, 3)) {
      if (e.date && e.date >= day) bits.push("earnings " + e.date + (e.hour === "amc" ? " after close" : e.hour === "bmo" ? " before open" : ""));
    }
    for (const a of (cal.corporateActions || []).slice(0, 3)) {
      if (!a.exDate || a.exDate >= day) bits.push((a.typeLabel || a.kind || "corporate action") + (a.exDate ? " · " + a.exDate : ""));
    }
    for (const x of (cal.indexChanges || []).slice(0, 2)) bits.push("index change: " + (x.title || ""));
    for (const f of (j.offeringFilings || []).slice(0, 2)) bits.push("offering filing " + (f.form_type || "") + (f.date_filed ? " · " + f.date_filed : ""));
    if (!bits.length) return null;
    return h("div", { class: "sub nm-dayof-calendar", text: "Calendar: " + bits.join(" · ") });
  }

  function dayOfRanking(jumps) {
    return (jumps || []).slice().sort((a, b) => {
      const va = dayOfVerdict(a), vb = dayOfVerdict(b);
      return vb.score - va.score
        || (b.strength || 0) - (a.strength || 0)
        || (b.kept === null || b.kept === undefined ? -9 : b.kept) - (a.kept === null || a.kept === undefined ? -9 : a.kept)
        || (b.at || 0) - (a.at || 0);
    });
  }

  function dayOfAllChecklist(onDay, shownDay, builtTs, toTs) {
    if (!onDay || !onDay.length) return null;
    const counts = { buy: 0, watch: 0, pass: 0 };
    for (const j of onDay) counts[dayOfVerdict(j).call]++;
    const th = text => h("th", { scope: "col", text: text });
    const tick = ok => h("span", { class: "nm-dof-mark", "aria-label": ok ? "passed" : "failed", text: ok ? "✓" : "✗" });
    const cell = (ok, text, sub) => h("td", { class: "nm-dof-cell " + (ok ? "nm-dof-ok" : "nm-dof-no") },
      tick(ok), " ", text, sub ? h("span", { class: "nm-dof-sub", text: sub }) : null);
    const keptText = j => j.kept === null || j.kept === undefined ? "—" : Math.round(j.kept * 100) + "%";
    const freshText = j => j.mins === null || j.mins === undefined ? "—" : Number(j.mins).toLocaleString("en-US") + "m";
    const liquidText = j => (j.trades || 0).toLocaleString("en-US") + " / " + (j.shares || 0).toLocaleString("en-US");
    const priceText = j => {
      const n = Number(j.officialClose != null ? j.officialClose :
        (j.dayLast === null || j.dayLast === undefined ? j.price : j.dayLast));
      return Number.isFinite(n) ? "$" + n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "") : "—";
    };
    const linkText = j => j.link ? j.link[0].toUpperCase() + j.link.slice(1) : "—";
    const rows = [];
    for (const j of onDay) {
      const v = dayOfVerdict(j), c = v.checks;
      const word = v.call === "buy" ? "BUY" : v.call === "watch" ? "WATCH" : "PASS";
      const fitCell = cell(c.link, linkText(j));
      fitCell.className += " nm-dof-linkcell";
      const fitReasons = Array.isArray(j.linkWhy) ? j.linkWhy : [];
      if (j.link === "weak") {
        const beforePrice = Number(j.headPrice), alertPrice = Number(j.price);
        const priceLed = Number.isFinite(beforePrice) && Number.isFinite(alertPrice)
          ? money(beforePrice) + " before headline → " + money(alertPrice) + " at alert" +
            (j.since == null ? "" : " (" + pct(j.since, 2) + ")") + ". "
          : "";
        const why = priceLed + fitReasons.join(" ");
        if (why) fitCell.append(h("span", { class: "nm-dof-linkwhy", text: " — " + why }));
      }
      const strengthMargin = c.score && j.strength === 3 ? "minimum pass" : "";
      const liqRatio = c.liquid ? Math.min((j.trades || 0) / 100, (j.shares || 0) / 20000) : null;
      const liquidMargin = c.liquid && liqRatio != null && liqRatio < 1.5
        ? liqRatio.toFixed(2) + "× the minimum" : "";
      const liquidNote = j.haltedAtAlert ? "halted at alert" : liquidMargin;
      rows.push(h("tr", { class: "nm-dof-row nm-dof-" + v.call, title: v.missing.length ? "Missed: " + v.missing.join("; ") : "All seven checks passed" },
        h("td", { class: "nm-dof-symcell" },
          h("b", { class: "nm-dof-sym", text: j.sym }),
          h("span", { class: "nm-dof-move " + cls(j.move), text: pct(j.move) })),
        fitCell,
        (() => {
          const scoreCell = cell(c.score, (j.strength || 0) + "/5" +
            (strengthWord(j.strength) ? " · " + strengthWord(j.strength) : ""), strengthMargin);
          scoreCell.append(j.localSecondOpinion ? localSecondReadNode(j.localSecondOpinion) :
            h("span", { class: "nm-dof-local", "data-local-cid": j.day + ":" + j.sym }));
          return scoreCell;
        })(),
        cell(c.after, pct(j.since, 2), j.before === null || j.before === undefined ? "" : "before " + pct(j.before, 2)),
        cell(c.held, keptText(j)),
        cell(c.fresh, freshText(j)),
        cell(c.liquid, liquidText(j), liquidNote),
        cell(c.price, priceText(j)),
        h("td", {}, h("span", { class: "nm-dayof-tag nm-dayof-tag-" + v.call, text: word + " · " + v.score + "/7" }))
      ));
      const headline = j.title || j.sym || "Source document";
      const pub = j.ts ? when(j.ts) : "publication time unavailable";
      const alertAt = j.at ? when(j.at) : null;
      rows.push(h("tr", { class: "nm-dof-article" },
        h("td", { colSpan: 9 },
          h("span", { class: "nm-dof-source", text: (j.source || "Source") + ": " }), " ",
          j.url ? h("a", { href: j.url, target: "_blank", rel: "noopener noreferrer", text: headline }) : h("span", { text: headline }),
          h("span", { class: "nm-dof-published", text: " — published " + pub }),
          alertAt ? h("span", { class: "nm-dof-alerttime", text: " · alert " + alertAt +
            (j.mins === null || j.mins === undefined ? "" : " (" + Number(j.mins).toLocaleString("en-US") + " min later)") }) : null
        )
      ));
    }
    const countText = ["buy", "watch", "pass"].map(k => counts[k] + " " + k.toUpperCase()).join(" · ");
    const stampText = builtTs
      ? "Report run: " + when(builtTs) + (toTs ? " · data through " + when(toTs) : "")
      : "Report run: timestamp unavailable";
    const infra = window.DS_PREVIEW ? h("p", { class: "sub nm-dof-links" },
      "Rule v1 frozen Dec 28 · next 30 scored candidates · 1% risk cap · ",
      h("a", { href: "logs/dayof-ledger.json", target: "_blank", rel: "noopener", text: "candidate ledger" }), " · ",
      h("a", { href: "logs/dayof-enrichment.json", target: "_blank", rel: "noopener", text: "enrichment" }), " · ",
      h("a", { href: "logs/dayof-calibration.json", target: "_blank", rel: "noopener", text: "score calibration" }), " · ",
      h("a", { href: "logs/dayof-replay.json", target: "_blank", rel: "noopener", text: "replay" }), " · ",
      h("a", { href: "logs/catalyst-scan.json", target: "_blank", rel: "noopener", text: "watchlist catalysts" })
    ) : null;
    return h("section", { class: "nm-dayof-allcheck", id: "nm-all-candidates" },
      h("div", { class: "nm-dayof-allhead" },
        h("h4", { text: "2 · All candidates — seven-check scorecard" }),
        h("p", { class: "sub", text: dayLabel(shownDay) + ": " + countText + ". Every jump on this board, ordered by checklist score." }),
        h("p", { class: "sub nm-dof-stamp", text: stampText }),
        infra,
        h("p", { class: "sub nm-dof-legend", text: "✓ passed this gate · ✗ failed · Headline fit = whether the headline plausibly explains the move (Strong / Possible / Weak); it is not a URL. Headline strength = the AI model's 1–5 estimate of whether the news alone moves the stock 5%+ in a few trading hours: 1 routine · 2 minor · 3 could move · 4 likely mover · 5 rare/large. Gate: 3 or more. After-headline is measured from the publication time shown under each row. The optional Local second read is Qwen3.8's blind shadow opinion — not one of the seven checks and never part of the verdict. Hover a row for the missed gates; the fuller checks are in the cards below." })
      ),
      h("div", { class: "nm-dof-scroll" }, h("table", { class: "nm-dof-table", "aria-label": "All Day-of candidates and seven-check scorecard" },
        h("thead", {}, h("tr", {}, th("Ticker"), th("Headline fit"), th("Headline strength"), th("After-headline"), th("Held"),
          th("Fresh"), th("Liquid · trades / shares"), th("Price"), th("Verdict"))),
        h("tbody", {}, ...rows)
      )),
      counts.buy ? null : h("p", { class: "sub nm-dof-result", text: "No candidate passed all seven → no qualified BUY for the next session." })
    );
  }

  function nextTradingDay(day) {
    const d = new Date(day + "T12:00:00Z");
    if (!Number.isFinite(d.getTime())) return null;
    const holidays = (typeof window !== "undefined" && window.SCAN_HOLIDAYS) || new Set();
    for (let i = 0; i < 14; i++) {
      d.setUTCDate(d.getUTCDate() + 1);
      const s = d.toISOString().slice(0, 10);
      const wd = d.getUTCDay();
      if (wd !== 0 && wd !== 6 && !holidays.has(s)) return s;
    }
    return null;
  }

  function sessionEndMs(day) {
    const early = typeof window !== "undefined" && window.SCAN_EARLY_CLOSES;
    return etTime(day, early && early.has(day) ? 13 : 16, 0) * 1000;
  }

  function sessionOpenMs(day) {
    return etTime(day, 9, 30) * 1000;
  }

  function dayOfEvidence(jumps) {
    const list = jumps || [];
    const bought = list.filter(j => dayOfVerdict(j).call === "buy").length;
    return bought + " of " + list.length + " jumps passed all " + DAYOF_CHECKS.length + " checks — a new rule, with its walk-forward record below.";
  }

  function dayOfForward(j) {
    const pts = ((j.chart || {}).pts || []).slice().sort((a, b) => a[0] - b[0]);
    const alert = Number(j.price), at = Number(j.at);
    const close = Number(j.officialClose != null ? j.officialClose :
      (j.dayLast != null ? j.dayLast : j.price));
    if (!pts.length || !(alert > 0) || !Number.isFinite(at) || !(close > 0)) return null;
    const closeAt = etTime(j.day, 16, 0);
    const after = pts.filter(p => p[0] >= at && p[0] < closeAt);
    if (!after.length) return null;
    const high = Math.max(...after.map(p => p[2]));
    const low = Math.min(...after.map(p => p[3]));
    const target = at + 3600;
    let one = null;
    for (const p of pts) {
      if (p[0] >= at && p[0] <= target) one = p[4];
    }
    if (one == null && target < closeAt) {
      const n = pts.find(p => p[0] >= at && p[0] >= target && p[0] < closeAt);
      one = n ? n[4] : null;
    }
    const pctFrom = x => (x / alert - 1) * 100;
    return {
      alert, at, close, high, low, one,
      onePct: one == null ? null : pctFrom(one),
      highPct: pctFrom(high), lowPct: pctFrom(low), closePct: (close / alert - 1) * 100,
      drawdownPct: high > 0 ? (low / high - 1) * 100 : null,
      heldAboveAlert: close >= alert,
    };
  }

  function dayOfForwardBlock(jumps) {
    const list = (jumps || []).map(j => ({ j: j, f: dayOfForward(j) })).filter(x => x.f);
    if (!list.length) return null;
    const signed = (v, d = 1) => v == null ? "—" : pct(v / 100, d);
    return h("section", { class: "nm-forwardblock", id: "nm-after-alert" },
      h("h4", { text: "3 · After the alert — did the move hold?" }),
      h("p", { class: "sub", text: "Measured from the alert price to the regular-session close. High and low are 5-minute bar extremes after the alert; the 1-hour price is the last close at or before alert + 60 min. Drawdown is the post-alert high-to-low move (wick-based). Alerts after the regular close are omitted — there is no same-session window. Informational only — none of this changes the seven-check verdict." }),
      h("div", { class: "nm-dof-scroll" },
        h("table", { class: "nm-forwardtable" },
          h("thead", {}, h("tr", {},
            h("th", { text: "Ticker" }), h("th", { text: "Alert" }), h("th", { class: "n", text: "1h after" }),
            h("th", { class: "n", text: "Post-alert high" }), h("th", { class: "n", text: "Post-alert low" }),
            h("th", { class: "n", text: "Close" }), h("th", { class: "n", text: "High → low" }),
            h("th", { text: "Held above alert?" })
          )),
          h("tbody", {}, ...list.map(({ j, f }) => h("tr", {},
            h("td", {}, h("b", { text: j.sym })),
            h("td", { text: when(f.at) + " · " + money(f.alert) }),
            h("td", { class: "n", text: signed(f.onePct, 2) }),
            h("td", { class: "n", text: money(f.high) + " · " + signed(f.highPct, 1) }),
            h("td", { class: "n", text: money(f.low) + " · " + signed(f.lowPct, 1) }),
            h("td", { class: "n", text: money(f.close) + " · " + signed(f.closePct, 1) }),
            h("td", { class: "n", text: signed(f.drawdownPct, 1) }),
            h("td", { class: f.heldAboveAlert ? "nm-forward-held" : "nm-forward-lost",
              text: f.heldAboveAlert ? "Yes" : "No" })
          )))
        ))
      );
  }

  // Score a past call forward: enter at the next session's open, then exit at the first touch of
  // that day's stop or target (same levels the plan used), otherwise at the next session's close.
  // If a single 5-minute bar touches both, it is counted as a stop (the conservative reading).
  function dayOfOutcome(j) {
    const e = dayOfEntry(j);
    const n = j && j.next;
    if (!e || !n || !n.chart || !Array.isArray(n.chart.pts)) return null;
    const start = etTime(n.day, 9, 30), end = etTime(n.day, 16, 0);
    const bars = n.chart.pts.filter(p => p[0] >= start && p[0] < end);
    if (!bars.length) return null;
    const entry = n.open != null ? n.open : bars[0][1];
    if (!(entry > 0)) return null;
    const risk = entry - e.stop;
    if (!(risk > 0)) return { status: "stop", entry: entry, exit: entry, r: null, pct: 0 };
    let status = "time", exit = bars[bars.length - 1][4];
    if (entry <= e.stop) {
      status = "stop"; exit = entry;
    } else if (entry >= e.target) {
      status = "target"; exit = entry;
    } else {
      for (const b of bars) {
        const hitStop = b[3] <= e.stop, hitTarget = b[2] >= e.target;
        if (hitStop) { status = "stop"; exit = Math.min(e.stop, b[1]); break; }
        if (hitTarget) { status = "target"; exit = e.target; break; }
      }
    }
    return {
      status: status, entry: entry, exit: exit,
      r: (exit - entry) / risk,
      pct: exit / entry - 1
    };
  }

  function dayOfScorecard(jumps) {
    const list = jumps || [];
    const groups = new Map();
    let resolved = 0, targetHits = 0, stopHits = 0, timeStops = 0, wins = 0, sumR = 0, nR = 0, worstR = null;
    for (const j of list) {
      const score = dayOfVerdict(j).score;
      let g = groups.get(score);
      if (!g) {
        g = { score: score, calls: 0, resolved: 0, targetHits: 0, stopHits: 0, timeStops: 0, wins: 0, sumR: 0, nR: 0, worstR: null };
        groups.set(score, g);
      }
      g.calls++;
      const o = dayOfOutcome(j);
      if (!o) continue;
      resolved++; g.resolved++;
      if (o.status === "target") { targetHits++; g.targetHits++; }
      else if (o.status === "stop") { stopHits++; g.stopHits++; }
      else { timeStops++; g.timeStops++; }
      if (o.r > 0) { wins++; g.wins++; }
      if (o.r != null) {
        sumR += o.r; nR++; g.sumR += o.r; g.nR++;
        if (worstR == null || o.r < worstR) worstR = o.r;
        if (g.worstR == null || o.r < g.worstR) g.worstR = o.r;
      }
    }
    const byScore = Array.from(groups.values()).sort((a, b) => b.score - a.score).map(g => ({
      score: g.score, calls: g.calls, resolved: g.resolved,
      targetHits: g.targetHits, stopHits: g.stopHits, timeStops: g.timeStops,
      wins: g.wins, winRate: g.resolved ? g.wins / g.resolved : null,
      avgR: g.nR ? g.sumR / g.nR : null, worstR: g.worstR
    }));
    return {
      calls: list.length, resolved: resolved, waiting: list.length - resolved,
      targetHits: targetHits, stopHits: stopHits, timeStops: timeStops,
      wins: wins, winRate: resolved ? wins / resolved : null,
      avgR: nR ? sumR / nR : null, worstR: worstR, byScore: byScore
    };
  }

  function wilsonInterval(k, n) {
    if (!n) return [0, 1];
    const z = 1.96, p = k / n, z2 = z * z, den = 1 + z2 / n;
    const centre = (p + z2 / (2 * n)) / den;
    const half = z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / den;
    return [Math.max(0, centre - half), Math.min(1, centre + half)];
  }

  // Historical base rate for "a similar headline moved 5% or more in 4 hours". Only rows from
  // earlier days are used (date split); the interval is a Wilson 95% interval.
  function dayOfOdds(j, rows) {
    const prior = (rows || []).filter(r => r && r.day && r.day < j.day);
    if (!prior.length || j.strength == null) return null;
    let pool = prior.filter(r => r.strength === j.strength && r.event === j.event);
    let basis = "same headline strength and news type";
    if (pool.length < 30) {
      pool = prior.filter(r => r.strength === j.strength);
      basis = "same headline strength";
    }
    if (!pool.length) return null;
    const n = pool.length, k = pool.filter(r => r.moved).length;
    const ci = wilsonInterval(k, n);
    return { n: n, k: k, rate: k / n, lo: ci[0], hi: ci[1], basis: basis };
  }

  // Whole shares whose *planned* loss at the stop is within riskPct; a stop can fill lower.
  function dayOfSize(account, riskPct, entry, stop, target) {
    const a = Number(account), r = Number(riskPct), e = Number(entry), s = Number(stop);
    if (!(a > 0) || !(r > 0) || !(e > 0) || !(s > 0) || s >= e) return null;
    const budget = a * r / 100;
    const riskPerShare = e - s;
    const shares = Math.max(0, Math.min(Math.floor(budget / riskPerShare), Math.floor(a / e)));
    const atRisk = shares * riskPerShare;
    return {
      shares: shares, budget: budget, cost: shares * e, atRisk: atRisk,
      riskPerShare: riskPerShare, rMultiple: target != null ? (target - e) / riskPerShare : null,
      reward: target != null ? shares * (target - e) : null
    };
  }

  const DAYOF_ALERT_KEY = "nm-dayof-alerts";
  function dayOfAlertPrefs() {
    const p = { on: false, quietStart: 22, quietEnd: 7,
      states: { zone: true, breakout: true, stop: true, target: true, chase: false } };
    try {
      const saved = JSON.parse(window.localStorage.getItem(DAYOF_ALERT_KEY) || "null");
      if (saved && typeof saved === "object") {
        p.on = !!saved.on;
        if (Number.isFinite(Number(saved.quietStart))) p.quietStart = Number(saved.quietStart);
        if (Number.isFinite(Number(saved.quietEnd))) p.quietEnd = Number(saved.quietEnd);
        for (const key of Object.keys(p.states)) if (saved.states && typeof saved.states[key] === "boolean") p.states[key] = saved.states[key];
      }
    } catch (err) {}
    return p;
  }
  function dayOfSaveAlerts(p) {
    try { window.localStorage.setItem(DAYOF_ALERT_KEY, JSON.stringify(p)); } catch (err) {}
  }
  function dayOfQuiet(p, now) {
    if (p.quietStart === p.quietEnd) return false;
    const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(now || new Date()));
    return p.quietStart < p.quietEnd ? hour >= p.quietStart && hour < p.quietEnd : hour >= p.quietStart || hour < p.quietEnd;
  }
  function dayOfAlertAllowed(key) {
    const p = dayOfAlertPrefs();
    if (!p.on || !p.states[key]) return false;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
    return !dayOfQuiet(p, new Date());
  }
  function dayOfMaybeAlert(sym, st, t) {
    if (!dayOfAlertAllowed(st.key)) return;
    try {
      new Notification(sym + " — " + st.label, { body: "Live price " + money(t.p) + " · " + (t.session || ""), tag: "nm-dayof-" + sym });
    } catch (err) {}
  }

  function dayOfRelative(j) {
    const m = j.market;
    if (!m || !(m.ref > 0) || !Array.isArray(m.pts) || !m.pts.length) return null;
    const last = m.pts[m.pts.length - 1][1];
    if (!(last > 0) || j.ref == null || j.dayLast == null || !(j.ref > 0)) return null;
    const stock = j.dayLast / j.ref - 1, sp = last / m.ref - 1;
    return { stock: stock, sp: sp, rel: stock - sp };
  }

  function dayOfRiskStrip(j) {
    const rel = dayOfRelative(j);
    const e = dayOfEntry(j);
    const gap = j.next && j.next.gap != null ? pct(j.next.gap) : "not known yet";
    const relText = rel ? "stock " + pct(rel.stock) + " vs S&P 500 " + pct(rel.sp) + " that day" : "not in this feed";
    const invalid = e ? "a close below " + money(e.stop) + " ends the setup" : "no valid stop in this data";
    return h("div", { class: "nm-riskstrip" },
      h("span", { class: "nm-riskitem" }, h("b", { text: "Catalyst: " }), eventName(j.event)),
      h("span", { class: "nm-riskitem" }, h("b", { text: "Relative strength: " }), relText),
      h("span", { class: "nm-riskitem" }, h("b", { text: "Next-session gap: " }), gap),
      h("span", { class: "nm-riskitem" }, h("b", { text: "Share-sale headline: " }), j.event === "offering" ? "yes" : "no"),
      h("span", { class: "nm-riskitem" }, h("b", { text: "Invalidation: " }), invalid),
      h("span", { class: "nm-riskitem nm-riskmissing", text: "Earnings date, float and short interest are not in this feed." })
    );
  }

  function dayOfTag(j) {
    const v = dayOfVerdict(j);
    const word = v.call === "buy" ? "BUY" : v.call === "watch" ? "WATCH" : "PASS";
    return h("span", { class: "nm-dayof-tag nm-dayof-tag-" + v.call, text: "Day-of " + word + " · checklist " + v.score + "/" + v.total });
  }

  // Price levels for the next session, all taken from the jump day. The good entry zone runs from the
  // day's volume-weighted average price to its close; the rest are the alert, high, low and a 2:1 target.
  function dayOfEntry(j) {
    const close = j.dayLast, trigger = j.price, chase = j.dayHigh, stop = j.dayLow;
    if (![close, trigger, chase, stop].every(n => typeof n === "number" && isFinite(n) && n > 0)) return null;
    let vwap = null;
    const pts = (j.chart && j.chart.pts) || [];
    if (j.day) {
      const start = etTime(j.day, 9, 30), end = etTime(j.day, 16, 0);
      let pv = 0, vol = 0;
      for (const p of pts) {
        if (p[0] >= start && p[0] < end && p[5]) {
          pv += (p[2] + p[3] + p[4]) / 3 * p[5];
          vol += p[5];
        }
      }
      if (vol > 0) vwap = pv / vol;
    }
    const zoneLow = vwap === null ? close : Math.min(close, vwap);
    const zoneHigh = vwap === null ? close : Math.max(close, vwap);
    return { zoneLow, zoneHigh, vwap, trigger, chase, stop, target: trigger + 2 * (trigger - stop) };
  }

  function dayOfWatchState(e, price) {
    if (price === null || price === undefined || !Number.isFinite(price)) return { key: "wait", label: "Waiting for a live price." };
    if (price >= e.target) return { key: "target", label: "Target hit — take the profit." };
    if (price <= e.stop) return { key: "stop", label: "At or below the stop — the idea is off." };
    if (price >= e.chase) return { key: "chase", label: "At or above the day's high — do not chase." };
    if (price >= e.trigger) return { key: "breakout", label: "Breakout — above the entry trigger." };
    if (price >= e.zoneLow && price <= e.zoneHigh) return { key: "zone", label: "In the good entry zone." };
    if (price > e.zoneHigh) return { key: "above", label: "Above the zone — wait for the trigger." };
    return { key: "below", label: "Below the zone — wait for a reclaim." };
  }

  function dayOfPlan(j) {
    const e = dayOfEntry(j);
    if (!e) return null;
    const risk = e.trigger - e.stop;
    const pctRisk = (risk / e.trigger * 100).toFixed(1);
    return h("p", { class: "nm-dayof-plan" },
      h("b", { text: "Day-of plan. " }),
      "Good entry " + money(e.zoneLow) + "–" + money(e.zoneHigh) + " (the day's average price, weighted by shares traded, to its close). " +
        "Breakout trigger " + money(e.trigger) + " (the alert price). Do not chase above " + money(e.chase) + " (the day's high). " +
        "Stop " + money(e.stop) + " (the day's low) — " + pctRisk + "% below the trigger. " +
        "First target " + money(e.target) + " (twice the risk from the trigger). " +
        "If you enter at " + money(e.trigger) + " and the stop is hit, you lose " + pctRisk + "% of what you put in. Keep the position small."
    );
  }

  function paintEntryWatch(trades, got) {
    const source = trades || liveTrades;
    const hasGot = got === undefined ? liveGot : got;
    for (const el of document.querySelectorAll("#tab-news .nm-mwatch-now")) {
      const e = {
        zoneLow: Number(el.dataset.zoneLow), zoneHigh: Number(el.dataset.zoneHigh),
        trigger: Number(el.dataset.trigger), chase: Number(el.dataset.chase),
        stop: Number(el.dataset.stop), target: Number(el.dataset.target)
      };
      const t = source[el.dataset.sym];
      if (!t) {
        const day = el.dataset.sessionDay;
        const text = day && Date.now() < sessionOpenMs(day)
          ? "Market closed — live watch resumes " + longDayLabel(day) + " at 6:30 AM PT."
          : hasGot
            ? "No live price on IEX in the last 6 hours."
            : "Waiting for the next session's live price. This line updates itself while this tab is open and the market is open.";
        if (el.dataset.msg !== text) {
          el.dataset.msg = text;
          el.className = "nm-mwatch-now";
          el.textContent = text;
        }
        continue;
      }
      const st = dayOfWatchState(e, t.p);
      const key = t.t + "|" + t.p + "|" + (t.src || "") + "|" + st.key;
      if (el.dataset.seen === key) continue;
      el.dataset.seen = key;
      if (el.dataset.alertState && el.dataset.alertState !== st.key) dayOfMaybeAlert(el.dataset.sym, st, t);
      el.dataset.alertState = st.key;
      el.className = "nm-mwatch-now nm-mwatch-" + st.key;
      const ms = Date.parse(t.t);
      const at = (Date.now() - ms > 12 * 3600 * 1000) ? when(Math.floor(ms / 1000)) : LIVE_CLOCK.format(new Date(ms)) + " PT";
      el.replaceChildren(
        "Live " + (t.src === "sip" ? "15 min behind" : "IEX") + ": ",
        h("b", { text: money(t.p) }),
        " ",
        h("span", { text: st.label }),
        h("span", { class: "sub", text: " · last trade " + at + " · " + t.session })
      );
    }
  }

  function dayOfWatchBox(j, sessionDay) {
    const e = dayOfEntry(j);
    if (!e) return null;
    const sessionLook = longDayLabel(sessionDay);
    return h("div", { class: "nm-mwatch" },
      h("h4", { class: "nm-mwatch-h", text: "Next-session watch · " + sessionLook + " · " + j.sym }),
      h("p", { class: "nm-mwatch-plan" },
        h("b", { text: "Good entry " + money(e.zoneLow) + "–" + money(e.zoneHigh) + ". " }),
        "Breakout above " + money(e.trigger) + " · don't chase above " + money(e.chase) + " · stop " + money(e.stop) + " · first target " + money(e.target) + "."
      ),
      h("div", {
        class: "nm-mwatch-now", "data-sym": j.sym,
        "data-zone-low": e.zoneLow, "data-zone-high": e.zoneHigh,
        "data-trigger": e.trigger, "data-chase": e.chase,
        "data-stop": e.stop, "data-target": e.target, "data-session-day": sessionDay
      }, "Waiting for the next session's live price…"),
      h("div", { class: "sub", text: "It checks the live price by itself while this tab is open on " + sessionLook + ", about every second while you are using the page." })
    );
  }

  function dayOfRow(j, actionable, rows) {
    const v = dayOfVerdict(j);
    const word = v.call === "buy" ? "BUY" : v.call === "watch" ? "WATCH" : "PASS";
    const odds = dayOfOdds(j, rows);
    const checks = h("ul", { class: "nm-dayof-checks" }, ...DAYOF_CHECKS.map(c => {
      const ok = v.checks[c.key];
      return h("li", { class: ok ? "ok" : "no", "aria-label": (ok ? "Passed: " : "Not passed: ") + c.label },
        h("span", { class: "nm-dayof-tick", text: ok ? "✓" : "✗", "aria-hidden": "true" }),
        c.label);
    }));
    const facts = [];
    if (j.dayLast != null) facts.push("closed " + money(j.dayLast));
    if (j.kept != null) facts.push("kept " + Math.round(j.kept * 100) + "% of the gain");
    if (j.trades != null) facts.push(j.trades.toLocaleString("en-US") + " IEX trades at the alert");
    if (j.haltedAtAlert) facts.push("halted at the alert");
    return h("li", { class: "nm-dayof-row nm-dayof-" + v.call + (actionable ? "" : " nm-dayof-past") },
      h("div", { class: "nm-dayof-line" },
        h("span", { class: "nm-dayof-sym", text: j.sym }),
        h("span", { class: "nm-dayof-call", text: word }),
        h("span", { class: "nm-dayof-score", text: "checklist " + v.score + "/" + v.total }),
        h("span", { class: "nm-dayof-move " + cls(j.move), text: pct(j.move) })
      ),
      h("div", { class: "sub", text: facts.join(" · ") }),
      dayOfCalendarLine(j),
      v.missing.length ? h("div", { class: "nm-dayof-miss", text: "Missing: " + v.missing.join("; ") + "." }) : null,
      odds ? h("div", { class: "nm-dayof-odds",
        text: "Similar setups: " + Math.round(odds.rate * 100) + "% moved 5% or more within 4 hours (n=" +
          odds.n.toLocaleString("en-US") + "; 95% CI " + Math.round(odds.lo * 100) + "–" + Math.round(odds.hi * 100) +
          "%). Earlier days only, matched on " + odds.basis + " — a base rate, not a forecast." }) : null,
      v.call === "buy" && actionable ? dayOfPlan(j) : null,
      h("details", { class: "nm-dayof-checksbox" },
        h("summary", { class: "nm-dayof-checkssum", text: "See all checks" }),
        checks
      )
    );
  }

  let dayOfChosen = null;
  try { dayOfChosen = window.sessionStorage.getItem("nm-dayof-day") || null; } catch (e) {}
  function rememberDay(day) {
    dayOfChosen = day;
    try { window.sessionStorage.setItem("nm-dayof-day", day); } catch (e) {}
  }

  function dayOfDecisionBlock(onDay, shownDay, isNewest, dayButtons, sessionDay) {
    const counts = { buy: 0, watch: 0, pass: 0 };
    for (const j of onDay) counts[dayOfVerdict(j).call]++;
    const top = onDay[0] || null;
    const tv = top ? dayOfVerdict(top) : null;
    const missing = tv ? DAYOF_CHECKS.filter(c => !tv.checks[c.key]).map(c => ({
      link: "headline fit", score: "headline strength", after: "after-headline", held: "held",
      fresh: "freshness", liquid: "liquidity", price: "price"
    })[c.key]) : [];
    const buyNames = onDay.filter(j => dayOfVerdict(j).call === "buy").map(j => j.sym).join(", ");
    const nextLabel = isNewest && sessionDay ? dayLabel(sessionDay) : null;
    const when = "After " + dayLabel(shownDay) + " close" +
      (nextLabel ? " → next session " + nextLabel : (isNewest ? "" : " · historical only"));
    const headline = counts.buy
      ? (counts.buy + " qualified BUY" + (counts.buy > 1 ? "s" : "") + ": " + buyNames)
      : "No qualified BUY";
    const action = counts.buy
      ? (isNewest ? "All seven checks met. Read the plan and the checklist before doing anything." : "Historical board — not an instruction.")
      : (isNewest ? "No candidate passed all seven checks. No new investment." : "Historical board — no live action.");
    const goto = id => ev => {
      ev.preventDefault();
      const el = document.getElementById(id);
      if (!el) return;
      if (el.tagName === "DETAILS") el.open = true;
      el.scrollIntoView({ block: "start" });
      el.classList.add("nm-watchflash");
      setTimeout(() => el.classList.remove("nm-watchflash"), 1500);
    };
    const nav = (id, text) => h("a", { href: "#" + id, text: text, onclick: goto(id) });
    return h("section", { class: "nm-decision " + (counts.buy ? "nm-decision-buy" : "nm-decision-pass"),
      "aria-label": "Today's decision" },
      h("div", { class: "nm-decision-kicker", text: "1 · The decision" }),
      h("h3", { class: "nm-decision-title", text: headline }),
      h("p", { class: "nm-decision-when", text: when }),
      h("p", { class: "nm-decision-counts", text: counts.buy + " BUY · " + counts.watch + " WATCH · " +
        counts.pass + " PASS · " + onDay.length + (onDay.length === 1 ? " candidate" : " candidates") }),
      h("p", { class: "nm-decision-action", text: action }),
      tv && !counts.buy ? h("p", { class: "nm-decision-closest",
        text: "Closest: " + top.sym + " — " + tv.score + "/7; missed " + missing.join(", ") + "." }) : null,
      h("div", { class: "seg nm-decision-days" },
        h("span", { class: "nm-decision-daylabel", text: "Close date" }), ...dayButtons),
      h("div", { class: "nm-decision-nextsteps" },
        h("span", { class: "nm-decision-nextlabel", text: "Read in this order:" }),
        nav("nm-all-candidates", "2 All candidates ↓"),
        nav("nm-after-alert", "3 After the alert ↓"),
        nav("nm-watch-followup", "4 WATCH follow-up ↓"),
        nav("nm-postmortems", "5 Post-mortems ↓"),
        nav("nm-full-record", "6 Full record ↓"))
    );
  }

  function dayOfBoard(data) {
    const jumps = data.jumps || [];
    const rows = data.rows || [];
    if (!jumps.length) return null;
    const days = Array.from(new Set(jumps.map(j => j.day))).sort().reverse();
    let shownDay = dayOfChosen && days.indexOf(dayOfChosen) >= 0 ? dayOfChosen : days[0];
    const box = h("div", { class: "nm-dayof" });
    let watchTimer = null;
    function draw() {
      const onDay = dayOfRanking(jumps.filter(j => j.day === shownDay));
      const groups = { buy: [], watch: [], pass: [] };
      for (const j of onDay) groups[dayOfVerdict(j).call].push(j.sym);
      const summary = ["buy", "watch", "pass"].map(call => {
        const word = call === "buy" ? "BUY" : call === "watch" ? "WATCH" : "PASS";
        return word + ": " + (groups[call].length ? groups[call].join(", ") : "none");
      }).join(" · ");
      const isNewest = shownDay === days[0];
      const sessionDay = isNewest ? nextTradingDay(days[0]) : null;
      const watchOpen = !!sessionDay && Date.now() < sessionEndMs(sessionDay);
      const dayButtons = days.map(d => h("button", {
        type: "button",
        "aria-pressed": String(d === shownDay),
        text: dayLabel(d),
        onclick: () => { rememberDay(d); shownDay = d; draw(); }
      }));
      const watches = isNewest && watchOpen
        ? onDay.filter(j => dayOfVerdict(j).call === "buy").map(j => dayOfWatchBox(j, sessionDay)).filter(Boolean)
        : [];
      const topBuy = isNewest ? onDay.find(j => dayOfVerdict(j).call === "buy") : null;
      const linkNote = topBuy && topBuy.link === "possible"
        ? " " + topBuy.sym + "'s BUY tag comes from this page's seven-check rule, not from the page's headline-fit badge: its headline fit is only Possible."
        : "";
      const actionBlocks = [
        ...watches,
        topBuy && watchOpen ? dayOfAlertCenter(topBuy, sessionDay) : null,
        topBuy ? dayOfSizer(topBuy) : null,
        topBuy ? dayOfJournalBlock(topBuy) : null
      ];
      const parts = [
        dayOfDecisionBlock(onDay, shownDay, isNewest, dayButtons, sessionDay),
        h("p", { class: "sub nm-dayof-rule", text: "A BUY is a rule-based idea: it passes all seven checks. WATCH misses one or two; PASS misses more. The rule uses what the page recorded by the close, not a promise about what a stock will do. A price can gap through a stop, and you can lose money." + linkNote }),
        ...actionBlocks,
        h("p", { class: "sub nm-dayof-evidence", text: dayOfEvidence(jumps) }),
        isNewest ? null : h("p", { class: "sub nm-dayof-pastnote", text: "Past day — historical only. Entry levels are not shown." }),
        isNewest && sessionDay && !watchOpen ? h("p", { class: "sub nm-dayof-pastnote", text: "The live watch for " + longDayLabel(sessionDay) + " has ended." }) : null,
        dayOfAllChecklist(onDay, shownDay, data.builtTs, data.to),
        dayOfForwardBlock(onDay),
        watchFollowUpBlock(data),
        h("details", { class: "nm-dayof-detailfold", id: "nm-candidate-details" },
          h("summary", { class: "nm-dayof-detailsum", text: "Optional detail — open the per-candidate check cards and outcome math" }),
          h("ol", { class: "nm-dayof-list" }, ...onDay.map(j => dayOfRow(j, isNewest, rows)))),
        dayOfScoreboardBlock(jumps),
        dayOfReplayBlock(jumps),
        dayOfDigestBlock(jumps)
      ];
      box.replaceChildren(...parts.filter(Boolean));
      if (watchTimer) clearTimeout(watchTimer);
      watchTimer = null;
      if (isNewest && sessionDay) {
        const left = sessionEndMs(sessionDay) - Date.now();
        if (left > 0) watchTimer = setTimeout(draw, left + 1000);
      }
    }
    draw();
    return box;
  }

  function dayOfAlertCenter(j, sessionDay) {
    const p = dayOfAlertPrefs();
    const status = h("div", { class: "sub nm-alert-status" });
    const btn = h("button", {
      type: "button", class: "nm-alert-btn", text: "Turn on browser alerts",
      onclick: () => {
        if (typeof Notification === "undefined") { status.textContent = "This browser does not support notifications."; return; }
        if (Notification.permission === "denied") { status.textContent = "Browser notifications are blocked in this browser."; return; }
        const apply = permission => {
          p.on = permission === "granted";
          dayOfSaveAlerts(p);
          status.textContent = p.on ? "Browser alerts are ON for " + j.sym + " while this tab is open." :
            "Notification permission was not granted.";
        };
        if (Notification.permission === "granted") apply("granted");
        else Notification.requestPermission().then(apply);
      }
    });
    const boxes = Object.keys(p.states).map(key => {
      const cb = h("input", { type: "checkbox", "aria-label": "Alert: " + key });
      cb.checked = !!p.states[key];
      cb.addEventListener("change", () => { p.states[key] = cb.checked; dayOfSaveAlerts(p); });
      return h("label", {}, cb, key === "zone" ? " Entry zone" : key === "breakout" ? " Breakout" : key === "stop" ? " Stop" : key === "target" ? " Target" : " Chase warning");
    });
    const qs = h("input", { type: "number", min: "0", max: "23", step: "1", value: String(p.quietStart), "aria-label": "Quiet hours start (Seattle hour)" });
    const qe = h("input", { type: "number", min: "0", max: "23", step: "1", value: String(p.quietEnd), "aria-label": "Quiet hours end (Seattle hour)" });
    qs.addEventListener("change", () => { p.quietStart = Number(qs.value) || 0; dayOfSaveAlerts(p); });
    qe.addEventListener("change", () => { p.quietEnd = Number(qe.value) || 0; dayOfSaveAlerts(p); });
    if (typeof Notification !== "undefined" && Notification.permission === "granted" && p.on) status.textContent = "Browser alerts are ON for " + j.sym + " while this tab is open.";
    return h("div", { class: "nm-alertcenter" },
      h("h4", { text: "Alert center" }),
      h("p", { class: "sub", text: "Watch list: " + j.sym + " · " + longDayLabel(sessionDay) + ". Browser alerts work while this tab is open." }),
      h("div", { class: "nm-alert-row" }, btn, ...boxes),
      h("div", { class: "nm-alert-row nm-alert-quiet" },
        h("span", { class: "sub", text: "Quiet hours (Seattle):" }), qs, h("span", { class: "sub", text: "to" }), qe
      ),
      status
    );
  }

  function dayOfSizer(j) {
    const e = dayOfEntry(j);
    if (!e) return null;
    let account = 100, riskPct = 1;
    try {
      const a = Number(window.localStorage.getItem("nm-dayof-account"));
      const r = Number(window.localStorage.getItem("nm-dayof-risk"));
      if (a > 0) account = a;
      if (r > 0) riskPct = r;
    } catch (err) {}
    const out = h("div", { class: "nm-sizer-out", "aria-live": "polite" });
    const accountInput = h("input", {
      type: "number", min: "1", step: "1", value: String(account), "aria-label": "Account size in dollars",
      oninput: () => {
        account = Number(accountInput.value) || 0;
        try { window.localStorage.setItem("nm-dayof-account", String(account)); } catch (err) {}
        refresh();
      }
    });
    const riskInput = h("input", {
      type: "number", min: "0.1", max: "100", step: "0.1", value: String(riskPct), "aria-label": "Risk percent of the account",
      oninput: () => {
        riskPct = Number(riskInput.value) || 0;
        try { window.localStorage.setItem("nm-dayof-risk", String(riskPct)); } catch (err) {}
        refresh();
      }
    });
    function refresh() {
      const s = dayOfSize(account, riskPct, e.zoneHigh, e.stop, e.target);
      if (!s) { out.textContent = "Enter an account size and risk % greater than zero."; return; }
      if (!s.shares) { out.textContent = "0 shares — the risk budget is smaller than one share at this stop."; return; }
      out.textContent = "At " + money(e.zoneHigh) + " entry and " + money(e.stop) + " stop: up to " + s.shares + " shares · " +
        money(s.cost) + " cost · $" + s.atRisk.toFixed(2) + " at risk (" + (s.atRisk / account * 100).toFixed(1) + "% of the account) · " +
        (s.rMultiple == null ? "" : s.rMultiple.toFixed(1) + "R to " + money(e.target)) + ".";
    }
    refresh();
    return h("div", { class: "nm-sizer" },
      h("h4", { class: "nm-sizer-h", text: "Position-size calculator" }),
      h("div", { class: "nm-sizer-in" },
        h("label", {}, "Account $", accountInput),
        h("label", {}, "Risk %", riskInput)
      ),
      out,
      h("div", { class: "sub", text: "Whole shares only, sized so the planned loss if the stop fills at its price is no more than the chosen % of the account. A stop can fill lower; gaps or slippage can lose more. This is a calculator, not an order." })
    );
  }

  function dayOfScoreboardBlock(jumps) {
    const s = dayOfScorecard(jumps);
    if (!s.calls) return null;
    const fmtR = r => r == null ? "–" : (r > 0 ? "+" : "") + r.toFixed(2) + "R";
    const seven = s.byScore.find(g => g.score === 7);
    return h("div", { class: "nm-scoreboard" },
      h("h4", { text: "Track record — walk-forward" }),
      h("p", { class: "sub", text: "All calls (BUY, WATCH and PASS) are scored with the same simulated trade: enter at the next session's open, exit at the first touch of its stop or target, otherwise at the close. Fixed levels, no re-fitting." }),
      h("p", { class: "nm-scoreboard-top", text: "Resolved " + s.resolved + " of " + s.calls + " · win rate " + (s.winRate == null ? "–" : Math.round(s.winRate * 100) + "%") + " (" + s.wins + "/" + s.resolved + " positive exits) · avg " + fmtR(s.avgR) + " · worst " + fmtR(s.worstR) }),
      h("p", { class: "sub", text: "Target first " + s.targetHits + " · stop first " + s.stopHits + " · time-stop " + s.timeStops + " · waiting " + s.waiting + "." + (seven && seven.calls && !seven.resolved ? (seven.calls === 1 ? " The only 7/7 call is unresolved." : " " + seven.calls + " 7/7 calls are unresolved.") : "") }),
      h("div", { class: "tablewrap nm-scorewrap" },
        h("table", { class: "nm-scoretable" },
          h("thead", {}, h("tr", {},
            h("th", { text: "Checklist" }), h("th", { class: "n", text: "Calls" }), h("th", { class: "n", text: "Resolved" }),
            h("th", { class: "n", text: "Win rate" }), h("th", { class: "n", text: "Avg R" }), h("th", { class: "n", text: "T / S / Time" })
          )),
          h("tbody", {}, ...s.byScore.map(g => h("tr", {},
            h("td", { text: g.score + "/7" }),
            h("td", { class: "n", text: String(g.calls) }),
            h("td", { class: "n", text: String(g.resolved) }),
            h("td", { class: "n", text: g.resolved ? g.wins + "/" + g.resolved : "–" }),
            h("td", { class: "n", text: g.avgR == null ? "–" : fmtR(g.avgR) }),
            h("td", { class: "n", text: g.resolved ? g.targetHits + "/" + g.stopHits + "/" + g.timeStops : "–" })
          )))
        )
      ),
      h("p", { class: "sub nm-scorenote", text: "Win = exit above entry. Average R uses 1R = entry minus stop. A same-bar target-and-stop is counted as a stop. Sample too small to prove an edge." })
    );
  }

  let dayLedgerCache = null;
  let dayLedgerPromise = null;

  function weekStartDay(day) {
    const d = new Date(day + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  }

  function watchOutcomeText(c) {
    const o = c.outcome || {};
    const rr = o.r == null ? "" : " · " + (o.r > 0 ? "+" : "") + Number(o.r).toFixed(2) + "R";
    const pp = o.pct == null ? "" : " · " + (o.pct > 0 ? "+" : "") + Number(o.pct).toFixed(2) + "%";
    if (o.status === "time_stop") return "time-stop at " + money(o.exit) + pp + rr;
    if (o.status === "target") return "target hit at " + money(o.exit) + pp + rr;
    if (o.status === "stop") return "stopped at " + money(o.exit) + pp + rr;
    if (o.status === "no_trade_gap_above_chase") return "skipped — opened " + money(o.nextOpen) + " above " + money(o.chase) + " chase cap";
    if (o.status === "not_triggered") return "never triggered";
    if (o.status === "pending") return "waiting for next session";
    return o.status || "outcome unavailable";
  }

  function watchDayStats(j) {
    const pts = ((j.chart || {}).pts || []).slice().sort((a, b) => a[0] - b[0]);
    if (!pts.length) return null;
    const reg = pts.filter(p => p[0] >= etTime(j.day, 9, 30) && p[0] < etTime(j.day, 16, 0));
    if (!reg.length) return null;
    const pre = pts.filter(p => p[0] < etTime(j.day, 9, 30));
    const after = pts.filter(p => p[0] >= etTime(j.day, 16, 0));
    const hi = reg.reduce((a, b) => b[2] > a[2] ? b : a, reg[0]);
    const lo = reg.reduce((a, b) => b[3] < a[3] ? b : a, reg[0]);
    const allHi = pts.reduce((a, b) => b[2] > a[2] ? b : a, pts[0]);
    const allLo = pts.reduce((a, b) => b[3] < a[3] ? b : a, pts[0]);
    const volume = reg.reduce((n, b) => n + (Number(b[5]) || 0), 0);
    return {
      open: reg[0][1], openAt: reg[0][0], high: hi[2], highAt: hi[0], low: lo[3], lowAt: lo[0],
      close: reg[reg.length - 1][4],
      volume: volume,
      vwap: volume ? reg.reduce((n, b) => n + (Number(b[4]) || 0) * (Number(b[5]) || 0), 0) / volume : null,
      preVolume: pre.reduce((n, b) => n + (Number(b[5]) || 0), 0),
      afterVolume: after.reduce((n, b) => n + (Number(b[5]) || 0), 0),
      allHigh: allHi[2], allHighAt: allHi[0], allLow: allLo[3], allLowAt: allLo[0],
      start: pts[0][0], first: pts[0][4], end: pts[pts.length - 1][0], bars: pts,
    };
  }

  function watchMissText(c) {
    const names = { link: "headline fit", score: "headline strength", after: "after-headline",
      held: "held", fresh: "freshness", liquid: "liquidity", price: "price" };
    return (c.missing || []).map(k => k === "score"
      ? "headline strength " + (c.signals && c.signals.strength != null ? c.signals.strength + "/5" : "")
      : names[k] || k).join(" · ");
  }

  function watchFullDayDetail(c, j, openByDefault) {
    const ds = watchDayStats(j);
    if (!ds) return null;
    const fact = (k, v) => h("div", { class: "nm-watchfact" },
      h("span", { class: "nm-watchfactk", text: k }), h("b", { text: v }));
    const vol = Number(ds.volume).toLocaleString("en-US");
    const clock = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    const at = ts => ts == null ? "—" : clock.format(new Date(ts * 1000)) + " PT";
    const vsRef = v => pct(v / j.ref - 1, 2);
    const events = [
      { t: ds.start, label: "First premarket trade", price: ds.first },
      { t: j.ts, label: "Headline published", price: j.headPrice != null ? j.headPrice : j.price },
      { t: ds.allLowAt, label: "Session low", price: ds.allLow },
      { t: ds.openAt, label: "Regular open", price: ds.open },
      ...(j.steps || []).map((s, i) => {
        const mark = s.move >= 1 ? "+100%" : s.move >= 0.5 ? "+50%" : s.move >= 0.25 ? "+25%" : "+10%";
        return { t: s.at, label: i === 0 ? "Jump alert — first" : "Jump alert — crossed " + mark + " milestone",
          price: s.price, isAlert: true };
      }),
      { t: ds.allHighAt, label: "Session high", price: ds.allHigh },
      { t: etTime(j.day, 16, 0), label: "Regular close", price: ds.close },
      { t: j.dayLastAt, label: "After-hours last", price: j.dayLast },
    ].filter(e => e.t != null && e.price != null).sort((a, b) => a.t - b.t);
    const timeline = h("table", { class: "nm-watchtimeline" },
      h("thead", {}, h("tr", {},
        h("th", { text: "Time (PT)" }), h("th", { text: "What happened" }),
        h("th", { class: "n", text: "Price" }), h("th", { class: "n", text: "vs prior close" })
      )),
      h("tbody", {}, ...events.map(e => h("tr", { class: e.isAlert ? "nm-watchalertrow" : null },
        h("td", { text: at(e.t) }), h("td", { text: e.label }),
        h("td", { class: "n", text: money(e.price) }), h("td", { class: "n", text: vsRef(e.price) })
      )))
    );
    const barRows = ds.bars.map(b => h("tr", {},
      h("td", { text: at(b[0]) }), h("td", { class: "n", text: money(b[1]) }),
      h("td", { class: "n", text: money(b[2]) }), h("td", { class: "n", text: money(b[3]) }),
      h("td", { class: "n", text: money(b[4]) }), h("td", { class: "n", text: Number(b[5] || 0).toLocaleString("en-US") }),
      h("td", { class: "n", text: vsRef(b[4]) })
    ));
    const bars = h("details", { class: "nm-watchbars", open: openByDefault ? true : null },
      h("summary", { text: "All " + ds.bars.length + " five-minute bars — O/H/L/C and volume" }),
      h("div", { class: "nm-watchbarswrap" }, h("table", { class: "nm-watchbarstable" },
        h("thead", {}, h("tr", {},
          h("th", { text: "Time" }), h("th", { class: "n", text: "Open" }), h("th", { class: "n", text: "High" }),
          h("th", { class: "n", text: "Low" }), h("th", { class: "n", text: "Close" }),
          h("th", { class: "n", text: "Volume" }), h("th", { class: "n", text: "vs prior close" })
        )),
        h("tbody", {}, ...barRows)
      ))
    );
    return h("details", { class: "nm-watchfullday", open: openByDefault ? true : null },
      h("summary", { text: "Full trading day — " + c.symbol + " · chart, OHLC, volume and missed gate" }),
      h("div", { class: "nm-watchfacts" },
        fact("Previous close", money(j.ref)),
        fact("Headline published", c.headline && c.headline.publishedAt
          ? when(Date.parse(c.headline.publishedAt) / 1000) : when(j.ts)),
        fact("Alert time", when(j.at)),
        fact("Regular open", money(ds.open)),
        fact("Regular high", money(ds.high) + " · " + when(ds.highAt)),
        fact("Regular low", money(ds.low) + " · " + when(ds.lowAt)),
        fact("Regular close", money(ds.close)),
        fact("After-hours last", money(j.dayLast) + " · " + when(j.dayLastAt)),
        fact("Regular volume", vol),
        fact("Regular VWAP", ds.vwap == null ? "—" : money(ds.vwap)),
        fact("Alert price", money(j.price) + " · " + pct(j.move, 2) + " from prior close")
      ),
      h("p", { class: "sub", text: "Volume split — premarket " + Number(ds.preVolume || 0).toLocaleString("en-US") +
        " · regular " + vol + " · after-hours " + Number(ds.afterVolume || 0).toLocaleString("en-US") + "." }),
      h("p", { class: "sub nm-watchheadline" }, c.headline && c.headline.url
        ? h("a", { href: c.headline.url, target: "_blank", rel: "noopener noreferrer", text: c.headline.title || "Headline" })
        : (c.headline && c.headline.title || "")),
      h("h5", { class: "nm-watchh", text: "Trading-day timeline — Seattle time" }),
      timeline,
      h("p", { class: "sub nm-watchwhy", text: "Missed gate: " + watchMissText(c) + ". " +
        (c.outcome && c.outcome.status === "no_trade_gap_above_chase"
          ? "Next session opened " + money(c.outcome.nextOpen) + " above the " + money(c.outcome.chase) + " chase cap — the plan skipped it."
          : "") }),
      h("p", { class: "sub nm-watchalertnote", text: "What is an alert? A price-triggered jump alert from the newsfeed scanner — not a headline and not a BUY. It fires when a watched stock is at least 10% above yesterday’s close on two checks in a row, then again only when it passes +25%, +50% and +100%. It can arrive already above a milestone if price crossed several levels between checks. No alert places an order." }),
      h("p", { class: "sub", text: "Full session (extended) high " + money(ds.allHigh) + " at " + when(ds.allHighAt) +
        ", low " + money(ds.allLow) + " at " + when(ds.allLowAt) + ". The chart covers 1 AM–5 PM PT; headlines and the alert are marked. US premarket opens at 1 AM PT — “First premarket trade” is this stock’s first print, which can come later." }),
      jumpChart(j),
      bars
    );
  }

  function watchFollowUpBlock(data) {
    const slot = h("section", { class: "nm-watchfollow", id: "nm-watch-followup", "aria-label": "WATCH follow-up this week" });
    const days = Array.from(new Set((data.jumps || []).map(j => j.day).filter(Boolean))).sort();
    if (!days.length) return slot;
    const latest = days[days.length - 1];
    const begin = weekStartDay(latest);
    const jBy = new Map((data.jumps || []).map(j => [j.day + ":" + j.sym, j]));
    function paint(ledger) {
      paintLocalSecondReads(ledger, data);
      const week = (ledger.candidates || []).filter(c => c.verdict === "WATCH" && c.day >= begin && c.day <= latest)
        .sort((a, b) => a.day.localeCompare(b.day) || a.symbol.localeCompare(b.symbol));
      if (!week.length) {
        slot.replaceChildren(h("h4", { text: "4 · WATCH follow-up — week of " + dayLabel(begin) }),
          h("p", { class: "sub", text: "No WATCH candidates in the candidate ledger for this week so far." }));
        return;
      }
      const fives = week.filter(c => c.score === 5);
      const entered = fives.filter(c => c.outcome && c.outcome.r != null);
      const wins = entered.filter(c => c.outcome.r > 0);
      const pops = fives.filter(c => c.outcome && c.outcome.mfePct != null && c.outcome.mfePct >= 5);
      const lead = fives.length + " five-of-seven WATCH" + (fives.length === 1 ? "" : "es") + " this week · " +
        entered.length + " entered a simulated trade · " + wins.length + " finished positive. " +
        (pops.length
          ? "Reached +5% after the trigger: " + pops.map(c => c.symbol + " (+" + Number(c.outcome.mfePct).toFixed(2) + "%)").join(", ") + "."
          : "None reached +5% after the trigger.");
      const best = week.map(c => ({ c, n: ((jBy.get(c.day + ":" + c.symbol) || {}).next) || {} }))
        .filter(x => x.n.highMove != null).sort((a, b) => b.n.highMove - a.n.highMove)[0];
      let bestText = "";
      if (best) {
        bestText = "Biggest next-day move: " + best.c.symbol + " (" + best.c.score + "/7 WATCH) — high " +
          pct(best.n.highMove, 2) + ", close " + pct(best.n.lastMove, 2) + ".";
        if (best.c.outcome && best.c.outcome.status === "no_trade_gap_above_chase") {
          bestText += " The plan skipped it — opened " + money(best.c.outcome.nextOpen) + " above its " +
            money(best.c.outcome.chase) + " chase cap.";
        }
      }
      const tr = week.flatMap(c => {
        const j = jBy.get(c.day + ":" + c.symbol) || {};
        const n = j.next || {};
        const s = c.signals || {};
        const o = c.outcome || {};
        const ds = watchDayStats(j);
        const after = o.mfePct == null ? "—" : pct(o.mfePct / 100, 2) + " high · " + pct(o.maePct / 100, 2) + " low";
        const main = h("tr", {},
          h("td", { text: dayLabel(c.day) }),
          h("td", {}, h("b", { text: c.symbol })),
          h("td", {}, h("span", { class: "nm-watchtag", text: c.score + "/7 WATCH" }),
            h("div", { class: "sub nm-watchsub", text: "missed: " + watchMissText(c) })),
          h("td", {},
            h("div", { class: "nm-watchdayline", text: pct(s.move, 2) + " at alert · " + money(s.price) }),
            h("div", { class: "sub nm-watchsub", text: "headline " +
              (c.headline && c.headline.publishedAt ? when(Date.parse(c.headline.publishedAt) / 1000) : when(j.ts)) +
              " · alert " + when(j.at) }),
            h("div", { class: "sub nm-watchsub", text: ds ? "O " + money(ds.open) + " · H " + money(ds.high) +
              " · L " + money(ds.low) + " · C " + money(ds.close) : "OHLC unavailable" }),
            h("div", { class: "sub nm-watchsub", text: "after headline " + pct(s.since, 2) + " · held " +
              Math.round((s.kept || 0) * 100) + "% · after-hours last " + money(s.dayLast) })
          ),
          h("td", { text: "high " + pct(n.highMove, 2) + " · close " + pct(n.lastMove, 2) }),
          h("td", { text: after }),
          h("td", { text: watchOutcomeText(c) })
        );
        const detail = watchFullDayDetail(c, j, !!(best && best.c === c));
        return detail ? [main, h("tr", { class: "nm-watchdetailrow" },
          h("td", { colSpan: 7 }, detail))] : [main];
      });
      slot.replaceChildren(
        h("h4", { text: "4 · WATCH follow-up — week of " + dayLabel(begin) }),
        h("p", { class: "nm-watchlead", text: lead }),
        bestText ? h("p", { class: "sub nm-watchbest", text: bestText }) : null,
        h("div", { class: "nm-dof-scroll" }, h("table", { class: "nm-watchtable", "aria-label": "This week's WATCH candidates and next-day outcomes" },
          h("thead", {}, h("tr", {},
            h("th", { text: "Day" }), h("th", { text: "Ticker" }), h("th", { text: "Checklist" }),
            h("th", { text: "Day of WATCH — actual" }),
            h("th", { text: "Next day vs prior close" }), h("th", { text: "Best after entry" }),
            h("th", { text: "Simulated plan outcome" })
          )),
          h("tbody", {}, ...tr)
        )),
        h("p", { class: "sub nm-watchnote", text: "WATCH is recorded and followed next session for history — never traded. “Day of WATCH” shows the move at the alert, regular-session O/H/L/C, after-headline move at the alert, held share and extended-hours last. Full-day charts are below each row. The “missed” line is the gate that kept it out of BUY. Only a 7/7 BUY is actionable." })
      );
    }
    if (dayLedgerCache) {
      paint(dayLedgerCache);
    } else {
      if (!dayLedgerPromise) {
        dayLedgerPromise = fetch("logs/dayof-ledger.json", { cache: "no-store" })
          .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
          .catch(() => null);
      }
      dayLedgerPromise.then(l => {
        if (l) { dayLedgerCache = l; paint(l); }
      });
    }
    return slot;
  }

  function dayOfReplay(j) {
    const e = dayOfEntry(j), n = j.next;
    if (!e || !n || !n.chart || !Array.isArray(n.chart.pts)) return null;
    const start = etTime(n.day, 9, 30), end = etTime(n.day, 16, 0);
    const bars = n.chart.pts.filter(p => p[0] >= start && p[0] < end);
    if (!bars.length) return null;
    return { e: e, bars: bars, outcome: dayOfOutcome(j), day: n.day };
  }

  function dayOfSvg(tag, attrs = {}, ...kids) {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null) continue;
      if (k === "text") e.textContent = v;
      else e.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k) e.append(k);
    return e;
  }

  function dayOfReplayBlock(jumps) {
    const items = (jumps || []).filter(j => dayOfReplay(j));
    if (!items.length) return null;
    const sel = h("select", { "aria-label": "Past call to replay" });
    items.forEach((j, i) => sel.append(h("option", { value: String(i), text: j.sym + " · " + dayLabel(j.day) })));
    const range = h("input", { type: "range", min: "0", max: "0", value: "0", "aria-label": "Step through the next session" });
    const out = h("div", { class: "nm-replay-out", "aria-live": "polite" });
    const chart = h("div", { class: "nm-replay-chart" });
    const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
    function paint() {
      const j = items[Number(sel.value) || 0];
      const r = dayOfReplay(j);
      if (!r) return;
      range.max = String(r.bars.length - 1);
      const i = Math.max(0, Math.min(r.bars.length - 1, Number(range.value) || 0));
      range.value = String(i);
      const b = r.bars[i], st = dayOfWatchState(r.e, b[4]);
      const endWord = r.outcome.status === "target" ? "target hit" : r.outcome.status === "stop" ? "stop hit" : "time-stop at the close";
      out.textContent = fmt.format(new Date(b[0] * 1000)) + " ET · $" + b[4].toFixed(2) + " · " + st.label +
        " · that next session: " + endWord + ".";
      chart.replaceChildren();
      const W = 360, H = 150, pad = 8;
      const vals = r.bars.map(x => x[4]).concat([r.e.zoneLow, r.e.zoneHigh, r.e.trigger, r.e.stop, r.e.target]).filter(v => Number.isFinite(v));
      const lo = Math.min(...vals) * 0.99, hi = Math.max(...vals) * 1.01;
      const x = k => pad + k / Math.max(1, r.bars.length - 1) * (W - 2 * pad);
      const y = v => pad + (hi - v) / (hi - lo) * (H - 2 * pad);
      const svg = dayOfSvg("svg", { viewBox: "0 0 " + W + " " + H, width: "100%", "aria-label": "Replay of the next session against the entry zone, trigger, stop and target" });
      svg.append(dayOfSvg("rect", { x: pad, y: y(r.e.zoneHigh), width: W - 2 * pad, height: Math.max(1, y(r.e.zoneLow) - y(r.e.zoneHigh)), fill: "var(--up)", opacity: "0.12" }));
      svg.append(dayOfSvg("polyline", { points: r.bars.map((p, k) => x(k).toFixed(1) + "," + y(p[4]).toFixed(1)).join(" "), fill: "none", stroke: "var(--ink)", "stroke-width": "1.5" }));
      for (const [label, value, color] of [["stop", r.e.stop, "var(--down)"], ["trigger", r.e.trigger, "var(--ink2)"], ["target", r.e.target, "var(--up)"]]) {
        svg.append(dayOfSvg("line", { x1: pad, x2: W - pad, y1: y(value), y2: y(value), stroke: color, "stroke-width": "1", "stroke-dasharray": "4 3" }));
        svg.append(dayOfSvg("text", { x: W - pad, y: y(value) - 3, "font-size": "10", "text-anchor": "end", fill: color, text: label + " $" + value.toFixed(2) }));
      }
      svg.append(dayOfSvg("circle", { cx: x(i), cy: y(r.bars[i][4]), r: "4", fill: "var(--up)" }));
      chart.append(svg);
    }
    sel.addEventListener("change", () => { range.value = "0"; paint(); });
    range.addEventListener("input", paint);
    paint();
    return h("details", { class: "nm-replaybox" },
      h("summary", { text: "Replay a past call against the plan" }),
      h("p", { class: "sub", text: "Step through the next session 5 minutes at a time. Shaded band = good entry zone. Dashed lines = stop, trigger and first target." }),
      h("div", { class: "nm-replay-ctl" }, sel, range),
      chart, out
    );
  }

  function dayOfDigest(jumps) {
    const list = jumps || [];
    const days = Array.from(new Set(list.map(j => j.day))).sort().reverse();
    if (!days.length) return "";
    const latest = days[0], next = nextTradingDay(latest);
    const out = [
      "Daily Market Scan — Day-of buy list",
      "Newest day: " + dayLabel(latest) + (next ? " · next session: " + longDayLabel(next) : ""),
      dayOfEvidence(list)
    ];
    for (const j of dayOfRanking(list.filter(j => j.day === latest))) {
      const v = dayOfVerdict(j), e = dayOfEntry(j);
      let line = v.call.toUpperCase() + " " + j.sym + " — checklist " + v.score + "/" + v.total;
      if (v.call === "buy" && e) {
        line += " · good entry " + money(e.zoneLow) + "–" + money(e.zoneHigh) +
          " · trigger " + money(e.trigger) + " · stop " + money(e.stop) + " · target " + money(e.target);
      }
      out.push(line);
    }
    const s = dayOfScorecard(list);
    const rr = x => x == null ? "–" : (x > 0 ? "+" : "") + x.toFixed(2) + "R";
    out.push("Walk-forward record: " + s.resolved + " of " + s.calls + " resolved · win rate " + (s.winRate == null ? "–" : Math.round(s.winRate * 100) + "%") +
      " (" + s.wins + "/" + s.resolved + " positive exits)" +
      " · average " + rr(s.avgR) + " · worst " + rr(s.worstR) + ".");
    return out.join("\n");
  }

  function dayOfDigestBlock(jumps) {
    const text = dayOfDigest(jumps);
    if (!text) return null;
    const status = h("span", { class: "sub nm-digest-status" });
    const ta = h("textarea", { readonly: true, rows: 7, "aria-label": "Morning digest", class: "nm-digest-text" });
    ta.value = text;
    ta.textContent = text;
    const copy = h("button", {
      type: "button", class: "nm-alert-btn", text: "Copy digest",
      onclick: () => {
        const ok = () => { status.textContent = " Copied."; };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, () => { status.textContent = " Could not copy."; });
        else { ta.select(); status.textContent = " Selected."; }
      }
    });
    const mail = h("a", {
      class: "nm-alert-btn", href: "mailto:?subject=" + encodeURIComponent("Daily Market Scan — day-of list") + "&body=" + encodeURIComponent(text),
      text: "Email this digest"
    });
    return h("details", { class: "nm-digestbox" },
      h("summary", { text: "Morning digest & weekly scorecard" }),
      h("p", { class: "sub", text: "Copy or email the shortlist, levels and walk-forward record. This is a snapshot — nothing is sent automatically." }),
      h("div", { class: "nm-digest-ctl" }, copy, mail, status),
      ta
    );
  }

  const DAYOF_JOURNAL_KEY = "nm-dayof-journal";
  function dayOfJournalLoad() {
    try {
      const v = JSON.parse(window.localStorage.getItem(DAYOF_JOURNAL_KEY) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (err) { return []; }
  }
  function dayOfJournalSave(list) {
    try { window.localStorage.setItem(DAYOF_JOURNAL_KEY, JSON.stringify(list.slice(0, 60))); } catch (err) {}
  }
  function dayOfJournalBlock(j) {
    const e = dayOfEntry(j);
    if (!e) return null;
    const status = h("div", { class: "sub nm-journal-status" });
    const listBox = h("div", { class: "nm-journal-list" });
    const fillInput = h("input", { type: "number", min: "0.01", step: "0.01", value: e.zoneHigh.toFixed(2), "aria-label": "Your fill price" });
    const sharesInput = h("input", { type: "number", min: "1", step: "1", value: "1", "aria-label": "Your share count" });
    const noteInput = h("input", { type: "text", placeholder: "Note (optional)", "aria-label": "Trade note" });
    function draw() {
      const entries = dayOfJournalLoad().filter(x => x.sym === j.sym && x.day === j.day);
      listBox.replaceChildren(...(entries.length ? entries.map(x => h("div", { class: "nm-journal-row" },
        h("b", { text: x.sym }), " · " + x.shares + " shares at " + money(x.fill) +
          " · " + (x.note ? x.note : "no note") +
          (x.outcome ? " · outcome: " + x.outcome : "")
      )) : [h("p", { class: "sub", text: "No trades logged for " + j.sym + " on this day." })]));
    }
    const add = h("button", {
      type: "button", class: "nm-alert-btn", text: "I took this",
      onclick: () => {
        const fill = Number(fillInput.value), shares = Number(sharesInput.value);
        if (!(fill > 0) || !(shares > 0)) { status.textContent = "Enter a positive fill price and share count."; return; }
        const o = dayOfOutcome(j);
        const outcome = o ? (o.status === "target" ? "target hit" : o.status === "stop" ? "stop hit" : "time-stop at close") : "waiting for next session";
        const list = dayOfJournalLoad();
        list.unshift({ sym: j.sym, day: j.day, fill: fill, shares: shares, note: noteInput.value || "", outcome: outcome, at: Date.now() });
        dayOfJournalSave(list);
        noteInput.value = "";
        status.textContent = "Logged " + j.sym + " — " + shares + " shares at " + money(fill) + ".";
        draw();
      }
    });
    draw();
    return h("details", { class: "nm-journalbox" },
      h("summary", { text: "Trade journal — I took this" }),
      h("p", { class: "sub", text: "Saved only in this browser. Records your fill, note and the rule's measured outcome — not your actual account P&L." }),
      h("div", { class: "nm-journal-ctl" }, fillInput, sharesInput, noteInput, add),
      status, listBox
    );
  }

  function jumpCard(j, byEvent) {
    const head = h("header", { class: "nm-jhead" },
      h("div", { class: "nm-jstock" }, stockLink(j.sym), h("span", { class: "nm-jmove " + cls(j.move), text: pct(j.move) })),
      h("div", { class: "sub", text: "Previous close " + money(j.ref) + " → " + money(j.price) + " at its highest alert · " + when(j.at) }),
      h("div", { class: "nm-jtag" }, linkTag(j), dayOfTag(j), h("span", { class: "sub", text: (j.linkWhy || []).join(" ") + " A rule of thumb, not proof." })),
      liveLine(j)
    );
    let facts = jumpFacts(j);
    const body = h("div", { class: "nm-jbody" }, h("div", { class: "nm-jleft" }, jumpChart(j), h("p", { class: "sub nm-usual", text: usualLine(j, byEvent) })), h("div", { class: "nm-jright" }, facts));
    j.onLive = (j.chart && !j.chart.final) ? () => {
      liveStats(j);
      const f = jumpFacts(j);
      facts.replaceWith(f);
      facts = f;
    } : null;
    return h("article", { class: "nm-jump" }, head, dayOfRiskStrip(j), body, nextDay(j), jumpHeadlines(j));
  }

  function jumpList(data) {
    if (!data.jumps || !data.jumps.length) {
      return h("p", { class: "empty", text: "Nothing in the last few days." });
    }
    const state = { link: "all" };
    const counts = { strong: 0, possible: 0, weak: 0 };
    for (const j of data.jumps) {
      if (counts[j.link] !== undefined) counts[j.link]++;
    }
    const options = [
      ["All (" + data.jumps.length + ")", "all"],
      ["Strong (" + counts.strong + ")", "strong"],
      ["Possible (" + counts.possible + ")", "possible"],
      ["Weak (" + counts.weak + ")", "weak"]
    ];
    const buttons = options.map(([text, value]) => {
      return h("button", {
        type: "button",
        "aria-pressed": String(state.link === value),
        text: text,
        onclick: (e) => {
          state.link = value;
          const btns = e.target.parentElement.children;
          for (let i = 0; i < btns.length; i++) {
            btns[i].setAttribute("aria-pressed", "false");
          }
          e.target.setAttribute("aria-pressed", "true");
          draw();
        }
      });
    });
    const filters = h("div", { class: "nm-filters" }, h("div", { class: "seg", role: "group", "aria-label": "Strength of the link between headline and jump" }, ...buttons));
    const note = h("p", { class: "sub", text: "Strong, possible and weak is a rule of thumb: strong = headline strength 4 or 5, the stock rose 5% or more after it, and little of the jump came before it. Weak = low strength, bad news, or most of the jump already done before the headline. Hover a tag for the reasons." });
    const list = h("div", { class: "nm-jlist" });
    function draw() {
      const shown = data.jumps.filter(j => state.link === "all" || j.link === state.link);
      if (!shown.length) {
        list.replaceChildren(h("p", { class: "empty", text: "No jumps in this group." }));
      } else {
        list.replaceChildren(...shown.map(j => jumpCard(j, data.byEvent || [])));
      }
    }
    draw();
    const insiderSlot = h("div", { id: "nm-insider-slot" });
    if (window.InsiderPulse) window.InsiderPulse.attach(insiderSlot);
    return h("div", {}, insiderSlot, filters, note, list);
  }

  function recordTable(groups, nameFn) {
    const list = groups.filter(g => g.n > 0);
    if (!list.length) return h("p", { class: "empty", text: "Nothing measured yet." });

    const ths = [
      h("th", { text: "" }),
      h("th", { class: "n", text: "Measured" }),
      h("th", { class: "n", text: "Moved 5%+" }),
      h("th", { text: "Share that moved" }),
      h("th", { class: "n", text: "Rose" }),
      h("th", { class: "n", text: "Fell" }),
      h("th", { class: "n", text: "Typical biggest move" }),
      h("th", { class: "n", text: "Average high" }),
      h("th", { class: "n", text: "Average low" }),
      h("th", { class: "n", text: "Direction calls" })
    ];

    const rows = list.map(g => h("tr", {},
      h("td", { text: nameFn(g.key) }),
      h("td", { class: "n", text: fmt(g.n) }),
      h("td", { class: "n", text: fmt(g.moved) }),
      h("td", {}, h("span", { class: "nm-bar", style: "width:" + Math.round(g.rate * 90) + "px" }), Math.round(g.rate * 100) + "%"),
      h("td", { class: "n", text: fmt(g.up) }),
      h("td", { class: "n", text: fmt(g.down) }),
      h("td", { class: "n", text: (g.medAbs * 100).toFixed(1) + "%" }),
      h("td", { class: "n " + cls(g.avgUp), text: pct(g.avgUp) }),
      h("td", { class: "n " + cls(g.avgDown), text: pct(g.avgDown) }),
      h("td", { class: "n", text: g.right + g.wrong ? g.right + " right, " + g.wrong + " wrong" : "–" })
    ));

    const table = h("table", {}, h("thead", {}, h("tr", {}, ...ths)), h("tbody", {}, ...rows));
    return h("div", { class: "tablewrap" }, table);
  }

  function dayChart(byDay) {
    if (!byDay || !byDay.length) return h("p", { class: "empty", text: "Nothing measured yet." });

    const days = byDay.slice(-30).reverse();
    const top = Math.max(1, ...days.map(d => d.moved));

    const legend = h("div", { class: "nm-legend" },
      h("span", {}, h("i", { style: "background:var(--up)" }), "Rose 5% or more"),
      h("span", {}, h("i", { style: "background:var(--down)" }), "Fell 5% or more")
    );

    const ths = [
      h("th", { text: "Day" }),
      h("th", { class: "n", text: "Measured" }),
      h("th", { class: "n", text: "Moved 5%+" }),
      h("th", { text: "Rose and fell" }),
      h("th", { class: "n", text: "Rose" }),
      h("th", { class: "n", text: "Fell" })
    ];

    const rows = days.map(d => h("tr", {},
      h("td", { text: d.day }),
      h("td", { class: "n", text: fmt(d.n) }),
      h("td", { class: "n", text: fmt(d.moved) }),
      h("td", {},
        h("span", { class: "nm-bar", title: d.up + " rose", style: "background:var(--up);margin-right:2px;border-radius:3px;width:" + Math.round(d.up / top * 160) + "px" }),
        h("span", { class: "nm-bar", title: d.down + " fell", style: "background:var(--down);border-radius:3px;width:" + Math.round(d.down / top * 160) + "px" })
      ),
      h("td", { class: "n", text: fmt(d.up) }),
      h("td", { class: "n", text: fmt(d.down) })
    ));

    const table = h("table", {}, h("thead", {}, h("tr", {}, ...ths)), h("tbody", {}, ...rows));
    const tablewrap = h("div", { class: "tablewrap" }, table);

    return h("div", {}, legend, tablewrap);
  }

  function symbolTable(bySymbol) {
    if (!bySymbol || !bySymbol.length) return h("p", { class: "empty", text: "Nothing measured yet." });

    const ths = [
      h("th", { text: "Stock" }),
      h("th", { class: "n", text: "Headlines measured" }),
      h("th", { class: "n", text: "Moved 5%+" }),
      h("th", { class: "n", text: "Best" }),
      h("th", { class: "n", text: "Worst" })
    ];

    const rows = bySymbol.slice(0, 30).map(x => h("tr", {},
      h("td", {}, stockLink(x.sym)),
      h("td", { class: "n", text: fmt(x.n) }),
      h("td", { class: "n", text: fmt(x.moved) }),
      h("td", { class: "n " + cls(x.best), text: pct(x.best) }),
      h("td", { class: "n " + cls(x.worst), text: pct(x.worst) })
    ));

    const table = h("table", {}, h("thead", {}, h("tr", {}, ...ths)), h("tbody", {}, ...rows));
    return h("div", { class: "tablewrap" }, table);
  }

  let postmortemCache = null;
  let postmortemPromise = null;

  function postmortemBullets(value) {
    if (!Array.isArray(value)) return h("p", { class: "nm-pm-prose", text: value });
    return h("ul", { class: "nm-pm-points" }, ...value.filter(Boolean).map(t => h("li", { text: t })));
  }

  function postmortemField(label, value, cls, step) {
    return h("div", { class: "nm-pm-field " + cls },
      h("div", { class: "nm-pm-label" },
        h("span", { class: "nm-pm-step", text: String(step) }),
        h("h5", { text: label })),
      postmortemBullets(value));
  }

  function postmortemCard(c) {
    const headline = c.headlineUrl
      ? h("a", { href: c.headlineUrl, target: "_blank", rel: "noopener noreferrer", text: c.headline })
      : h("span", { text: c.headline });
    const sourceNodes = [];
    for (const [i, s] of (c.sources || []).entries()) {
      if (i) sourceNodes.push(" · ");
      sourceNodes.push(h("a", { href: s.url, target: "_blank", rel: "noopener noreferrer", text: s.label }));
    }
    return h("article", { class: "nm-pm-card nm-pm-" + c.outcomeKind, id: "pm-" + c.id },
      h("div", { class: "nm-pm-top" },
        h("div", {},
          h("span", { class: "nm-pm-num", text: "CASE " + c.num }),
          h("span", { class: "nm-pm-ticker", text: c.ticker }),
          h("span", { class: "nm-pm-date", text: dayLabel(c.date) + (c.resolved && c.resolved !== c.date ? " → " + dayLabel(c.resolved) : "") })),
        h("div", { class: "nm-pm-badges" },
          h("span", { class: "nm-pm-verdict nm-pm-verdict-" + c.verdictKind, text: c.verdict }),
          h("span", { class: "nm-pm-outcome nm-pm-outcome-" + c.outcomeKind, text: c.outcome }))),
      h("h4", { class: "nm-pm-headline" }, headline),
      h("p", { class: "sub nm-pm-meta", text: c.meta }),
      c.takeaway ? h("p", { class: "nm-pm-takeaway" },
        h("span", { class: "nm-pm-takeaway-label", text: "Bottom line" }),
        c.takeaway) : null,
      h("div", { class: "nm-pm-fields" },
        postmortemField("What the rule saw", c.ruleSaw, "nm-pm-saw", 1),
        postmortemField("What happened", c.whatHappened, "nm-pm-happened", 2),
        postmortemField("Was the near-miss warning right?", c.nearMiss, "nm-pm-near", 3),
        postmortemField("What we learned", c.lesson, "nm-pm-lesson", 4)),
      sourceNodes.length ? h("p", { class: "sub nm-pm-sources" }, "Sources: ", ...sourceNodes) : null
    );
  }

  function postmortemsBlock() {
    const list = h("div", { class: "nm-pm-list" }, h("p", { class: "empty", text: "Loading post-mortems…" }));
    const note = h("p", { class: "sub nm-pm-note" }, "");
    const paint = data => {
      postmortemCache = data;
      list.replaceChildren(...((data.cases || []).map(postmortemCard)));
      note.textContent = data.note || "";
    };
    if (postmortemCache) paint(postmortemCache);
    else if (postmortemPromise) postmortemPromise.then(paint).catch(() => {});
    else {
      postmortemPromise = fetch("postmortems.json", { cache: "no-store" })
        .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
      postmortemPromise.then(paint).catch(() => {
        postmortemPromise = null;
        list.replaceChildren(h("p", { class: "empty", text: "Post-mortems could not be loaded right now." }));
      });
    }
    return h("section", { class: "nm-postmortems", id: "nm-postmortems" },
      h("div", { class: "nm-dayof-allhead" },
        h("span", { class: "nm-pm-num", text: "ACCOUNTABILITY" }),
        h("h3", { text: "5 · Post-mortems — what the rule saw, then what happened" }),
        h("p", { class: "sub", text: "After a call resolves we answer the same four questions: what the rule saw, what happened, whether the near-miss warning was right, and what we learned. Written after the outcome; no retrospective score change." })),
      list, note);
  }

  function render(data) {
    lastRows = (data && data.rows) || [];
    for (const j of (data && data.jumps) || []) j.market = (data.market || {})[j.day] || null;   // the S&P 500 fund for that day, for the "vs market" view
    const root = $("#tab-news");
    root.replaceChildren();

    root.appendChild(h("p", {
      class: "lede",
      text: "Stocks that moved after a news headline. A newsfeed program reads press releases, SEC filings and market news, a language model reads each headline, and the stock's price is then measured for the next 4 trading hours."
    }));

    root.appendChild(h("p", {
      class: "sub",
      text: "A move after a headline is not proof that the headline caused it. The day-of buy list is a rule from this record, not a promise."
    }));

    root.appendChild(h("p", {
      class: "asof",
      text: "Updated " + when(data.builtTs) + " · headlines from " + dayText(data.from) + " to " + dayText(data.to) + " · this page checks for newer data every minute"
    }));
    root.appendChild(dayOfBoard(data));
    root.appendChild(postmortemsBlock());

    const c = data.counts;
    const rows = data.rows;
    const moved = rows.filter(r => r.moved);
    let top = null;
    let low = null;
    if (rows.length) {
      top = rows.reduce((a, b) => (b.max > a.max ? b : a), rows[0]);
      low = rows.reduce((a, b) => (b.max < a.max ? b : a), rows[0]);
    }
    const right = moved.filter(r => r.call === "right").length;
    const wrong = moved.filter(r => r.call === "wrong").length;

    const tiles = [
      kpi("Headlines read", fmt(c.read), "each names one stock"),
      kpi("Price measured afterwards", fmt(c.followed), fmt(c.waiting) + " still waiting, " + fmt(c.noPrice) + " had no price"),
      kpi("Moved 5% or more", fmt(c.moved), c.followed ? Math.round(c.moved / c.followed * 100) + "% of those measured" : ""),
      kpi("Moved up", fmt(c.up), "biggest move was a rise"),
      kpi("Moved down", fmt(c.down), "biggest move was a fall"),
      kpi("Biggest rise", top ? pct(top.max) : "–", top ? top.sym + ", " + top.day : ""),
      kpi("Biggest fall", low ? pct(low.max) : "–", low ? low.sym + ", " + low.day : ""),
      kpi("Model's direction call", right + wrong ? Math.round(right / (right + wrong) * 100) + "%" : "–", "right " + right + " of " + (right + wrong) + " times it named a direction"),
      kpi("Caught while moving", fmt(data.live.length), "alerts in the last few days"),
      kpi("10% jumps with a headline", fmt(c.jumpsWithNews), "of " + fmt(c.jumpsAll) + " jumps seen")
    ];

    const recordBody = h("div", { class: "nm-recordbody" });
    recordBody.appendChild(h("p", { class: "sub nm-recordlead",
      text: "Everything behind the decision: headline archive, distributions, source breakdowns and the measurement method." }));
    recordBody.appendChild(h("div", { class: "kpis" }, ...tiles));

    recordBody.appendChild(section("Jumped 10% or more, and a headline was found", fmt(data.counts.jumpsWithNews) + " of " + fmt(data.counts.jumpsAll) + " stocks that jumped 10% or more over the previous trading day's close in the last few days had a headline about them in the 36 hours before. Each card shows the price day, what happened before and after the headline, and every headline found.", jumpList(data)));
    recordBody.appendChild(explorer(data));
    const full = (title, sub, kid) => { const s = section(title, sub, kid); s.classList.add("full"); return s; };
    recordBody.appendChild(h("div", { class: "grid" },
      full("What followed each kind of news", "For every measured headline of that kind: how often the stock moved 5% or more in the next 4 trading hours.", recordTable(data.byEvent, eventName)),
      full("By headline strength", "The AI model's 1–5 estimate of whether the news alone moves the stock 5%+ in a few trading hours: 1 routine → 5 rare/large.", recordTable(data.byStrength, k => k + " of 5")),
      full("By time of day", "When the headline came out, Seattle time. The market opens at 6:30 AM and closes at 1:00 PM.", recordTable(data.bySession, sessionName)),
      full("By share price", "The price just before the headline.", recordTable(data.byPrice, k => k)),
      full("By source", "", recordTable(data.bySource, k => k)),
      section("Day by day", "Measured headlines per trading day, newest first.", dayChart(data.byDay)),
      section("Stocks that keep showing up", "Stocks with the most headlines followed by a 5% move.", symbolTable(data.bySymbol))
    ));

    const items = [
      h("li", { text: "Price before: the last 5-minute price before the headline that day, or the previous close if nothing had traded yet." }),
      h("li", { text: "After: the next 4 trading hours, counting 1:00 AM to 5:00 PM Seattle time on weekdays. High and low are the furthest the price went from the price before; the biggest move is whichever is further." }),
      h("li", { text: "A headline counts as moved when the biggest move is 5% or more." }),
      h("li", { text: "Headlines: PR Newswire, Business Wire, SEC 8-K filings and Nasdaq.com. Prices: Alpaca's market data. Many small-company moves have a cause these feeds never show." }),
      h("li", { text: "The reading (direction, score from 1 to 5, and the reason) is a language model's guess from the headline and its first lines. It can be wrong." })
    ];
    for (const x of data.noPriceReasons) {
      items.push(h("li", { text: fmt(x.n) + " headlines could not be measured: " + x.reason + "." }));
    }
    recordBody.appendChild(section("How this is measured", "", h("ul", { class: "nm-notes" }, ...items)));
    recordBody.appendChild(section("Caught while it was moving", "A headline the model scored 2 or more, then the price moved 5% or more away from where it was (10% for stocks under $1). Newest first; the 4-hour measurement is still running or waiting.", alertTable(data.live, "Move and price are at the moment the alert fired, measured from the last price before the headline.")));
    root.appendChild(h("details", { class: "nm-recordfold", id: "nm-full-record" },
      h("summary", { class: "nm-recordsummary" },
        h("span", { class: "nm-recordstep", text: "6" }),
        h("strong", { text: "Full research record" }),
        h("span", { class: "nm-recordhint", text: "headline archive · distributions · replay · method — open ↓" })),
      recordBody));
  }

  let started = false;
  let stamp = null;
  let timer = null;
  let retryTimer = null;

  function load(first) {
    fetch("news-moves.json", { cache: "no-store" })
      .then(r => {
        if (!r.ok) throw new Error(r.status);
        const s = r.headers.get("last-modified") || r.headers.get("etag");
        return r.json().then(data => ({ data, s }));
      })
      .then(({ data, s }) => {
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
        const y = window.scrollY;
        render(data);
        if (s) stamp = s;
        if (!first) window.scrollTo(0, y);
      })
      .catch(() => {
        if (first) $("#tab-news").replaceChildren(h("p", { class: "empty", text: "The news record could not be loaded. Retrying automatically…" }));
        if (!retryTimer) retryTimer = setTimeout(() => { retryTimer = null; load(false); }, 5000);
      });
  }

  function check() {
    if (document.hidden) return;
    const tab = $("#tab-news");
    if (!tab || tab.offsetParent === null) return;
    if (stamp === null) return;
    fetch("news-moves.json", { method: "HEAD", cache: "no-store" })
      .then(r => {
        if (!r.ok) return;
        const s = r.headers.get("last-modified") || r.headers.get("etag");
        if (s && s !== stamp) load(false);
      })
      .catch(() => {});
  }

  function show() {
    if (started) return;
    started = true;
    if (!document.getElementById("nm-style")) {
      document.head.appendChild(h("style", { id: "nm-style", text: CSS }));
    }
    $("#tab-news").replaceChildren(h("p", { class: "empty", text: "Loading…" }));
    load(true);
    if (!timer) {
      timer = setInterval(check, 60000);
      setInterval(liveTick, 1000);
      document.addEventListener("visibilitychange", check);
      for (const type of ["pointermove", "pointerdown", "keydown", "scroll", "touchstart"]) window.addEventListener(type, () => { liveActive = Date.now(); }, { passive: true, capture: true });
      document.addEventListener("visibilitychange", () => { if (!document.hidden) liveActive = Date.now(); });
    }
  }

  window.NewsMoves = { show, render, pct, money, filterRows, jumpChart, jumpFacts, jumpHeadlines, usualLine, linkTag, etTime, niceTicks, timeTicks, chartView, weekBars, weekView, nextDay, dayLabel, longDayLabel, check, load, liveTick, paintLive, paintEntryWatch, liveOpen, liveGap, liveIdle, chartTick, mergeBars, tailTrade, liveStats, nextStats, explainPanel, explainButton, DAYOF_CHECKS, dayOfChecks, dayOfVerdict, dayOfRanking, dayOfTag, dayOfBoard, dayOfEntry, dayOfWatchState, nextTradingDay, sessionEndMs, sessionOpenMs, dayOfEvidence, dayOfOutcome, dayOfScorecard, wilsonInterval, dayOfOdds, dayOfSize, dayOfRelative, dayOfReplay, dayOfDigest, dayOfAlertPrefs, dayOfAlertAllowed };
})();
