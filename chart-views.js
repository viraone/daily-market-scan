(function () {
  const MODES = [["Candles", "candles"], ["Volume", "volume"], ["vs market", "market"], ["1 month", "month"]];

  function has(mode) {
    return MODES.some(function (m) { return m[1] === mode; });
  }

  function bucket(pts, step) {
    const groups = new Map();
    for (const p of pts) {
      const t = p[0];
      const bt = t - (t % step);
      if (!groups.has(bt)) {
        groups.set(bt, { open: p[1], high: p[2], low: p[3], close: p[4], volSum: null });
      }
      const g = groups.get(bt);
      if (p[2] > g.high) g.high = p[2];
      if (p[3] < g.low) g.low = p[3];
      g.close = p[4];
      const v = p[5];
      if (v !== null && v !== undefined) {
        if (g.volSum === null) g.volSum = 0;
        g.volSum += v;
      }
    }
    const result = [];
    for (const [bt, g] of groups) {
      result.push([bt, g.open, g.high, g.low, g.close, g.volSum]);
    }
    result.sort(function (a, b) { return a[0] - b[0]; });
    return result;
  }

  function padDomain(lo, hi) {
    const pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.01 || 1;
    return { ymin: lo - pad, ymax: hi + pad };
  }

  function view(j, mode, kit) {
    if (mode === "candles" || mode === "volume" || mode === "market") {
      if (!j.chart || !j.chart.pts || j.chart.pts.length < 2) return null;
      const dayStart = kit.etTime(j.day, 4, 0);
      const dayEnd = kit.etTime(j.day, 20, 0);
      const pts = j.chart.pts.filter(function (p) { return p[0] >= dayStart && p[0] < dayEnd; });
      if (pts.length < 2) return null;
      const t0 = dayStart;
      const t1 = j.chart.final ? dayEnd : pts[pts.length - 1][0] + 300;
      const l = 56, r = 584, t = 44, b = 258;
      const x = function (ts) { return l + (ts - t0) / (t1 - t0) * (r - l); };
      const tAt = function (sx) { return t0 + (sx - l) / (r - l) * (t1 - t0); };

      if (mode === "candles") {
        const bars = bucket(pts, 900);
        let lo = j.ref;
        let hi = j.ref;
        for (const bar of bars) {
          if (bar[3] < lo) lo = bar[3];
          if (bar[2] > hi) hi = bar[2];
        }
        const dom = padDomain(lo, hi);
        const ymin = dom.ymin;
        const ymax = dom.ymax;
        const y = function (v) { return b - (v - ymin) / (ymax - ymin) * (b - t); };
        return { mode: mode, W: 640, H: 292, l: l, r: r, t: t, b: b, x: x, y: y, tAt: tAt, bars: bars, t0: t0, t1: t1, ymin: ymin, ymax: ymax };
      }

      if (mode === "volume") {
        const bars = pts;
        const vols = bucket(pts, 900);
        let hasVol = false;
        let vmax = 0;
        for (const v of vols) {
          if (v[5] !== null && v[5] !== undefined) {
            hasVol = true;
            if (v[5] > vmax) vmax = v[5];
          }
        }
        if (!hasVol) return null;
        if (vmax < 1) vmax = 1;
        let lo = j.ref;
        let hi = j.ref;
        for (const bar of bars) {
          if (bar[3] < lo) lo = bar[3];
          if (bar[2] > hi) hi = bar[2];
        }
        const dom = padDomain(lo, hi);
        const ymin = dom.ymin;
        const ymax = dom.ymax;
        const pb = 188;
        const vt = 204;
        const y = function (v) { return pb - (v - ymin) / (ymax - ymin) * (pb - t); };
        const vy = function (v) { return b - (v / vmax) * (b - vt); };
        return { mode: mode, W: 640, H: 292, l: l, r: r, t: t, b: b, x: x, y: y, tAt: tAt, bars: bars, t0: t0, t1: t1, ymin: ymin, ymax: ymax, pb: pb, vt: vt, vmax: vmax, vols: vols, vy: vy };
      }

      if (mode === "market") {
        if (!j.market || !j.market.pts || j.market.pts.length < 2 || !(j.market.ref > 0)) return null;
        const mpts = j.market.pts.filter(function (p) { return p[0] >= t0 && p[0] < t1; });
        if (mpts.length < 2) return null;
        const bars = pts;
        const stock = pts.map(function (p) { return [p[0], p[4] / j.ref - 1]; });
        const mkt = mpts.map(function (p) { return [p[0], p[1] / j.market.ref - 1]; });
        let lo = 0;
        let hi = 0;
        for (const s of stock) {
          if (s[1] < lo) lo = s[1];
          if (s[1] > hi) hi = s[1];
        }
        for (const m of mkt) {
          if (m[1] < lo) lo = m[1];
          if (m[1] > hi) hi = m[1];
        }
        const dom = padDomain(lo, hi);
        const ymin = dom.ymin;
        const ymax = dom.ymax;
        const y = function (v) { return b - (v - ymin) / (ymax - ymin) * (b - t); };
        return { mode: mode, W: 640, H: 292, l: l, r: r, t: t, b: b, x: x, y: y, tAt: tAt, bars: bars, t0: t0, t1: t1, ymin: ymin, ymax: ymax, stock: stock, mkt: mkt };
      }
    }

    if (mode === "month") {
      if (!j.month || j.month.length < 2) return null;
      const n = j.month.length;
      const l = 56, r = 584, t = 44, b = 258;
      const sw = (r - l) / n;
      const x = function (i) { return l + (i + 0.5) * sw; };
      const tAt = function (sx) { return Math.max(0, Math.min(n - 1, Math.floor((sx - l) / sw))); };
      const bars = j.month;
      const t0 = 0;
      const t1 = n - 1;
      let alertIndex = -1;
      for (let i = 0; i < n; i++) {
        if (bars[i][0] === j.day) { alertIndex = i; break; }
      }
      let lo = Infinity;
      let hi = -Infinity;
      for (const row of bars) {
        if (row[3] < lo) lo = row[3];
        if (row[2] > hi) hi = row[2];
      }
      if (alertIndex >= 0) {
        if (j.price < lo) lo = j.price;
        if (j.price > hi) hi = j.price;
      }
      const dom = padDomain(lo, hi);
      const ymin = dom.ymin;
      const ymax = dom.ymax;
      const y = function (v) { return b - (v - ymin) / (ymax - ymin) * (b - t); };
      return { mode: mode, W: 640, H: 292, l: l, r: r, t: t, b: b, x: x, y: y, tAt: tAt, bars: bars, t0: t0, t1: t1, ymin: ymin, ymax: ymax, n: n, sw: sw, alertIndex: alertIndex };
    }

    return null;
  }

  function clockText(ts) {
    const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    return fmt.format(new Date(ts * 1000)) + " PT";
  }

  function dateText(day) {
    const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
    return fmt.format(new Date(day + "T12:00:00Z"));
  }

  function tip(j, v, at, kit) {
    if (v.mode === "candles") {
      let bar = v.bars[0];
      for (const b of v.bars) {
        if (b[0] <= at) bar = b;
        else break;
      }
      const x = v.x(bar[0] + 450);
      const y = v.y(bar[4]);
      const rows = [];
      rows.push({ text: clockText(bar[0]) + " · 15 minutes", bold: true });
      rows.push({ text: "Open " + kit.money(bar[1]) + " · Close " + kit.money(bar[4]) });
      rows.push({ text: "High " + kit.money(bar[2]) + " · Low " + kit.money(bar[3]) });
      if (bar[4] > bar[1]) rows.push({ text: "Closed higher", cls: "up" });
      else if (bar[4] < bar[1]) rows.push({ text: "Closed lower", cls: "down" });
      else rows.push({ text: "No change" });
      return { x: x, y: y, rows: rows };
    }

    if (v.mode === "volume") {
      let bar = v.bars[0];
      for (const p of v.bars) {
        if (p[0] <= at) bar = p;
        else break;
      }
      const x = v.x(bar[0] + 150);
      const y = v.y(bar[4]);
      const bt = bar[0] - (bar[0] % 900);
      let vol = null;
      for (const vb of v.vols) {
        if (vb[0] === bt) { vol = vb[5]; break; }
      }
      const rows = [];
      rows.push({ text: clockText(bar[0]), bold: true });
      rows.push({ text: "Price " + kit.money(bar[4]) });
      if (vol !== null && vol !== undefined) {
        rows.push({ text: vol.toLocaleString("en-US") + " shares in these 15 minutes" });
      } else {
        rows.push({ text: "Shares traded: not counted yet" });
      }
      return { x: x, y: y, rows: rows };
    }

    if (v.mode === "market") {
      let sp = v.stock[0];
      for (const s of v.stock) {
        if (s[0] <= at) sp = s;
        else break;
      }
      const x = v.x(sp[0] + 150);
      const y = v.y(sp[1]);
      let mp = null;
      for (const m of v.mkt) {
        if (m[0] <= sp[0]) mp = m;
        else break;
      }
      const rows = [];
      rows.push({ text: clockText(sp[0]), bold: true });
      const close = sp[0] !== undefined ? (function () {
        for (const p of v.bars) { if (p[0] === sp[0]) return p[4]; }
        return null;
      })() : null;
      rows.push({ text: "Stock " + kit.pct(sp[1]) + (close !== null ? " (" + kit.money(close) + ")" : "") });
      if (mp !== null) {
        rows.push({ text: "S&P 500 " + kit.pct(mp[1]) });
      } else {
        rows.push({ text: "S&P 500: no price yet" });
      }
      return { x: x, y: y, rows: rows };
    }

    if (v.mode === "month") {
      const i = at;
      const row = v.bars[i];
      const x = v.x(i);
      const y = v.y(row[4]);
      const rows = [];
      rows.push({ text: dateText(row[0]), bold: true });
      rows.push({ text: "Closed " + kit.money(row[4]) });
      rows.push({ text: "High " + kit.money(row[2]) + " · Low " + kit.money(row[3]) });
      if (row[5] !== null && row[5] !== undefined) {
        rows.push({ text: row[5].toLocaleString("en-US") + " shares" });
      }
      if (i === v.alertIndex) {
        rows.push({ text: "Alert at " + kit.money(j.price) + " (" + kit.pct(j.move) + ")" });
      }
      return { x: x, y: y, rows: rows };
    }

    return null;
  }

  function legend(mode) {
    if (mode === "candles") {
      return [["nm-sw-cup", "Closed higher (hollow)"], ["nm-sw-cdown", "Closed lower (filled)"], ["nm-sw-ref", "Previous close"], ["nm-sw-alert", "Alert"]];
    }
    if (mode === "volume") {
      return [["nm-sw-line", "Price"], ["nm-sw-vol", "Shares traded"], ["nm-sw-ref", "Previous close"], ["nm-sw-alert", "Alert"]];
    }
    if (mode === "market") {
      return [["nm-sw-line", "This stock"], ["nm-sw-mkt", "S&P 500"], ["nm-sw-alert", "Alert"]];
    }
    if (mode === "month") {
      return [["nm-sw-line", "Daily close"], ["nm-sw-alert", "Alert price"]];
    }
    return [];
  }

  function note(mode) {
    if (mode === "candles") {
      return "Each candle is 15 minutes: the body runs from the opening to the closing price, the thin line from the lowest to the highest.";
    }
    if (mode === "volume") {
      return "The bars are shares traded in each 15 minutes. A jump on very few shares can fade fast. The newest 16 minutes are not counted yet.";
    }
    if (mode === "market") {
      return "Both lines show the change from the day before. S&P 500 is the SPY fund; it updates about every 10 minutes.";
    }
    if (mode === "month") {
      return "One point per day is the closing price of regular hours, so a jump after 1 PM Seattle time shows as the green dot, not the line.";
    }
    return "";
  }

  function paint(svg, j, v, kit) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    if (v.mode === "month") {
      paintMonth(svg, j, v, kit);
      return;
    }
    const bottom = v.mode === "volume" ? v.pb : v.b;
    const t0 = v.t0;
    const t1 = v.t1;
    const preEnd = Math.min(kit.etTime(j.day, 9, 30), t1);
    if (preEnd > t0) {
      const w = v.x(preEnd) - v.x(t0);
      if (w > 0) {
        svg.appendChild(kit.svgEl("rect", { x: v.x(t0), y: v.t, width: w, height: v.b - v.t, class: "nm-band nm-band-pre" }));
      }
    }
    const postStart = kit.etTime(j.day, 16, 0);
    if (t1 > postStart) {
      const w = v.x(t1) - v.x(postStart);
      if (w > 0) {
        svg.appendChild(kit.svgEl("rect", { x: v.x(postStart), y: v.t, width: w, height: v.b - v.t, class: "nm-band nm-band-post" }));
      }
    }
    const ticks = kit.niceTicks(v.ymin, v.ymax, v.mode === "volume" ? 4 : 5);
    for (const val of ticks) {
      const yy = v.y(val);
      svg.appendChild(kit.svgEl("line", { x1: v.l, x2: v.r, y1: yy, y2: yy, class: "nm-grid" }));
      const lbl = kit.svgEl("text", { x: v.l - 6, y: yy + 3, class: "nm-lbl", "text-anchor": "end" });
      lbl.textContent = v.mode === "market" ? kit.pct(val, 0) : kit.money(val);
      svg.appendChild(lbl);
      if (v.mode === "candles" || v.mode === "volume") {
        const rl = kit.svgEl("text", { x: v.r + 6, y: yy + 3, class: "nm-lbl", "text-anchor": "start" });
        rl.textContent = kit.pct((val - j.ref) / j.ref, 0);
        svg.appendChild(rl);
      }
    }
    const xts = kit.timeTicks(v.t0, v.t1);
    for (const ts of xts) {
      const xx = v.x(ts);
      svg.appendChild(kit.svgEl("line", { x1: xx, x2: xx, y1: v.t, y2: v.b, class: "nm-grid nm-vgrid" }));
      const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
      const txt = fmt.format(new Date(ts * 1000)).replace(":00", "");
      const tl = kit.svgEl("text", { x: xx, y: v.b + 14, class: "nm-lbl", "text-anchor": "middle" });
      tl.textContent = txt;
      svg.appendChild(tl);
    }
    const dFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" });
    const dTxt = dFmt.format(new Date(v.t0 * 1000)) + " \u00b7 Seattle time";
    const dt = kit.svgEl("text", { x: v.l, y: v.H - 4, class: "nm-lbl" });
    dt.textContent = dTxt;
    svg.appendChild(dt);
    const refY = v.mode === "market" ? v.y(0) : v.y(j.ref);
    svg.appendChild(kit.svgEl("line", { x1: v.l, x2: v.r, y1: refY, y2: refY, class: "nm-ref" }));
    const rlbl = kit.svgEl("text", { x: v.r - 4, y: refY - 4, class: "nm-lbl nm-reflbl", "text-anchor": "end" });
    rlbl.textContent = v.mode === "market" ? "Previous close" : "Previous close " + kit.money(j.ref);
    svg.appendChild(rlbl);
    if (v.mode === "candles") {
      const w = Math.max(1.5, (v.x(v.t0 + 900) - v.x(v.t0)) * 0.7);
      for (const bar of v.bars) {
        const t = bar[0], o = bar[1], h = bar[2], l = bar[3], c = bar[4];
        const cx = v.x(t + 450);
        const cls = c >= o ? "nm-c-up" : "nm-c-down";
        svg.appendChild(kit.svgEl("line", { x1: cx, x2: cx, y1: v.y(h), y2: v.y(l), class: cls }));
        svg.appendChild(kit.svgEl("rect", { x: cx - w / 2, y: v.y(Math.max(o, c)), width: w, height: Math.max(1, Math.abs(v.y(o) - v.y(c))), class: cls }));
      }
    } else if (v.mode === "volume") {
      const pts = v.bars.map(function (p) { return v.x(p[0] + 150) + "," + v.y(p[4]); }).join(" ");
      svg.appendChild(kit.svgEl("polyline", { points: pts, class: "nm-line", fill: "none" }));
      svg.appendChild(kit.svgEl("line", { x1: v.l, x2: v.r, y1: v.b, y2: v.b, class: "nm-grid" }));
      for (const vb of v.vols) {
        const vol = vb[5];
        if (vol === null || vol === undefined) continue;
        const t = vb[0];
        const x = v.x(t) + 0.5;
        const y = v.vy(vol);
        const w = Math.max(1, v.x(t + 900) - v.x(t) - 1);
        const h = v.b - y;
        svg.appendChild(kit.svgEl("rect", { x: x, y: y, width: w, height: h, class: "nm-vol" }));
      }
      const vl = kit.svgEl("text", { x: v.l - 6, y: v.vt + 8, class: "nm-lbl", "text-anchor": "end" });
      vl.textContent = "Vol";
      svg.appendChild(vl);
      const ml = kit.svgEl("text", { x: v.r + 6, y: v.vt + 8, class: "nm-lbl", "text-anchor": "start" });
      ml.textContent = shortVol(v.vmax);
      svg.appendChild(ml);
    } else if (v.mode === "market") {
      const mpts = v.mkt.map(function (p) { return v.x(p[0] + 150) + "," + v.y(p[1]); }).join(" ");
      svg.appendChild(kit.svgEl("polyline", { points: mpts, class: "nm-mline", fill: "none" }));
      const spts = v.stock.map(function (p) { return v.x(p[0] + 150) + "," + v.y(p[1]); }).join(" ");
      svg.appendChild(kit.svgEl("polyline", { points: spts, class: "nm-line", fill: "none" }));
      const lastM = v.mkt[v.mkt.length - 1];
      const lastS = v.stock[v.stock.length - 1];
      const my = v.y(lastM[1]);
      const sy = v.y(lastS[1]);
      const mtxt = kit.svgEl("text", { x: v.r - 4, y: my - 6, class: "nm-lbl", "text-anchor": "end" });
      mtxt.textContent = "S&P 500 " + kit.pct(lastM[1], 1);
      const stxt = kit.svgEl("text", { x: v.r - 4, y: sy - 6, class: "nm-lbl", "text-anchor": "end" });
      stxt.textContent = "This stock " + kit.pct(lastS[1], 1);
      if (Math.abs(my - sy) < 12) {
        mtxt.setAttribute("y", sy + 24);
      }
      svg.appendChild(mtxt);
      svg.appendChild(stxt);
    }
    for (const step of (j.steps || [])) {
      if (v.t0 <= step.at && step.at <= v.t1) {
        const yy = v.mode === "market" ? v.y(step.price / j.ref - 1) : v.y(step.price);
        svg.appendChild(kit.svgEl("circle", { cx: v.x(step.at), cy: yy, r: 4.5, class: "nm-alert" }));
      }
    }
    (j.others || []).forEach(function (o, i) {
      if (v.t0 <= o.ts && o.ts <= v.t1) {
        const g = kit.svgEl("g", { class: "nm-hmark" + (o.main ? " nm-hmain" : "") });
        g.appendChild(kit.svgEl("line", { x1: v.x(o.ts), x2: v.x(o.ts), y1: 38, y2: bottom, class: "nm-head" }));
        g.appendChild(kit.svgEl("circle", { cx: v.x(o.ts), cy: 30, r: 8, class: "nm-hdot" }));
        const t = kit.svgEl("text", { x: v.x(o.ts), y: 33.5, class: "nm-lbl nm-hnum", "text-anchor": "middle" });
        t.textContent = String(i + 1);
        g.appendChild(t);
        const title = kit.svgEl("title", {});
        title.textContent = o.title;
        g.appendChild(title);
        svg.appendChild(g);
      }
    });
  }

  function shortVol(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1000) return (n / 1000).toFixed(0) + "K";
    return String(n);
  }

  function paintMonth(svg, j, v, kit) {
    const ticks = kit.niceTicks(v.ymin, v.ymax, 5);
    for (const val of ticks) {
      const yy = v.y(val);
      svg.appendChild(kit.svgEl("line", { x1: v.l, x2: v.r, y1: yy, y2: yy, class: "nm-grid" }));
      const lbl = kit.svgEl("text", { x: v.l - 6, y: yy + 3, class: "nm-lbl", "text-anchor": "end" });
      lbl.textContent = kit.money(val);
      svg.appendChild(lbl);
    }
    const highs = v.bars.map(function (r, i) { return v.x(i) + "," + v.y(r[2]); });
    const lows = v.bars.map(function (r, i) { return v.x(i) + "," + v.y(r[3]); }).reverse();
    svg.appendChild(kit.svgEl("polygon", { points: highs.concat(lows).join(" "), class: "nm-area" }));
    const closes = v.bars.map(function (r, i) { return v.x(i) + "," + v.y(r[4]); }).join(" ");
    svg.appendChild(kit.svgEl("polyline", { points: closes, class: "nm-line", fill: "none" }));
    const step = Math.max(1, Math.ceil(v.n / 6));
    for (let i = v.n - 1; i >= 0; i -= step) {
      const row = v.bars[i];
      const d = new Date(row[0] + "T12:00:00Z");
      const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
      const txt = fmt.format(d);
      const tl = kit.svgEl("text", { x: v.x(i), y: v.b + 14, class: "nm-lbl", "text-anchor": "middle" });
      tl.textContent = txt;
      svg.appendChild(tl);
    }
    const dt = kit.svgEl("text", { x: v.l, y: v.H - 4, class: "nm-lbl" });
    dt.textContent = "Daily closing prices \u00b7 last month";
    svg.appendChild(dt);
    if (v.alertIndex >= 0) {
      const ax = v.x(v.alertIndex);
      const ay = v.y(j.price);
      svg.appendChild(kit.svgEl("circle", { cx: ax, cy: ay, r: 5, class: "nm-alert" }));
      const al = kit.svgEl("text", { x: ax - 8, y: ay - 8, class: "nm-lbl", "text-anchor": "end" });
      al.textContent = "Alert " + kit.money(j.price);
      svg.appendChild(al);
    }
  }

  const api = { MODES, has, bucket, view, tip, legend, note, paint };
  if (typeof window !== "undefined") window.NewsViews = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
