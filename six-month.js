(function () {
  "use strict";

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function el(tag, styles, attrs) {
    var node = document.createElement(tag);
    if (styles) {
      for (var k in styles) {
        if (Object.prototype.hasOwnProperty.call(styles, k)) {
          node.style[k] = styles[k];
        }
      }
    }
    if (attrs) {
      for (var a in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, a)) {
          node.setAttribute(a, attrs[a]);
        }
      }
    }
    return node;
  }

  function txt(node, s) {
    node.textContent = s;
    return node;
  }

  function dayLabel(str) {
    var m = parseInt(str.slice(5, 7), 10);
    return MONTHS[m - 1] + " " + parseInt(str.slice(8, 10), 10);
  }

  function shares(v) {
    if (v >= 1e9) return (v / 1e9).toFixed(1) + "B";
    if (v >= 1e6) return (v / 1e6).toFixed(1) + "M";
    if (v >= 1e3) return (v / 1e3).toFixed(0) + "K";
    return String(v);
  }

  function signPct(p, dec) {
    return (p >= 0 ? "+" : "") + p.toFixed(dec) + "%";
  }

  function addCss() {
    if (document.getElementById("six-css")) return;
    var s = document.createElement("style");
    s.id = "six-css";
    s.textContent = ".fk-six .fk-seg{flex-wrap:wrap}.fk-six .fk-seg button{min-height:44px}.fk-six svg{width:100%}";
    document.head.appendChild(s);
  }

  function view(q, six, width, opts) {
    addCss();
    const key = opts && opts.month ? "one" : "six";
    if (!q[key]) {
      if (opts && opts.month) {
        q[key] = { mode: "line", span: "1m", a20: true, a50: false, compare: false, selected: null, openId: null, picks: [] };
      } else {
        q[key] = { mode: "line", span: "6m", a20: false, a50: true, compare: false, selected: null, openId: null, picks: [] };
      }
    }
    if (q[key + "El"] && q[key + "Data"] === six && q[key + "Width"] === width) return q[key + "El"];
    var root = el("div", null, { class: "fk-six" });
    var readout = el("div", { fontSize: "13px", minHeight: "20px", color: "var(--ink)" }, { "aria-live": "polite" });
    function defaultText() {
      var p = q[key].picks;
      if (p.length === 0) return "Tap two days on the chart to compare them.";
      if (p.length === 1) {
        var d = six.days.find(function (x) { return x[0] === p[0]; });
        return dayLabel(p[0]) + " picked at $" + (d ? d[4].toFixed(2) : "?") + ". Tap another day.";
      }
      return "";
    }
    function dayText(i) {
      var d = six.days[i];
      var t = dayLabel(d[0]) + ": closed $" + d[4].toFixed(2);
      if (i > 0) {
        var prev = six.days[i - 1][4];
        var pct = (d[4] / prev - 1) * 100;
        t += ", " + (pct >= 0 ? "up " : "down ") + Math.abs(pct).toFixed(1) + "% on the day";
      }
      t += ", " + shares(d[5]) + " shares";
      return t;
    }
    function render() {
      root.textContent = "";
      var all = six.days;
      var start = 0;
      if (opts && opts.month) {
        if (q[key].span === "1m") start = SixMath.startIndex(all, six.month.from);
        else if (q[key].span === "2w") start = all.length - 10;
      } else {
        if (q[key].span === "6m") start = SixMath.startIndex(all, six.from);
        else if (q[key].span === "3m") start = all.length - 63;
        else if (q[key].span === "1m") start = all.length - 21;
      }
      if (start < 0) start = 0;
      var days = all.slice(start);
      var dateSet = {};
      for (var di = 0; di < days.length; di++) dateSet[days[di][0]] = di;
      q[key].picks = q[key].picks.filter(function (p) { return dateSet[p] !== undefined; });
      var cw = Math.max(280, width || 600);
      var ctrl = el("div", { display: "flex", flexWrap: "wrap", gap: "8px" });
      function seg() { return el("div", { display: "flex", gap: "4px" }, { class: "fk-seg" }); }
      function btn(label, pressed, fn) {
        var b = el("button", null, { type: "button", "aria-pressed": pressed ? "true" : "false" });
        txt(b, label);
        b.addEventListener("click", fn);
        return b;
      }
      var g1 = seg();
      g1.appendChild(btn("Line", q[key].mode === "line", function () { q[key].mode = "line"; render(); }));
      g1.appendChild(btn("Candles", q[key].mode === "candles", function () { q[key].mode = "candles"; render(); }));
      ctrl.appendChild(g1);
      var g2 = seg();
      if (opts && opts.month) {
        g2.appendChild(btn("1 month", q[key].span === "1m", function () { q[key].span = "1m"; render(); }));
        g2.appendChild(btn("2 weeks", q[key].span === "2w", function () { q[key].span = "2w"; render(); }));
      } else {
        g2.appendChild(btn("6 months", q[key].span === "6m", function () { q[key].span = "6m"; render(); }));
        g2.appendChild(btn("3 months", q[key].span === "3m", function () { q[key].span = "3m"; render(); }));
        g2.appendChild(btn("1 month", q[key].span === "1m", function () { q[key].span = "1m"; render(); }));
      }
      ctrl.appendChild(g2);
      var g3 = seg();
      g3.appendChild(btn("20-day average", q[key].a20, function () { q[key].a20 = !q[key].a20; render(); }));
      g3.appendChild(btn("50-day average", q[key].a50, function () { q[key].a50 = !q[key].a50; render(); }));
      g3.appendChild(btn("Compare with market", q[key].compare, function () { q[key].compare = !q[key].compare; render(); }));
      ctrl.appendChild(g3);
      if (opts && opts.month) {
        var g4 = seg();
        g4.appendChild(btn("24/7 timeline", false, function () { opts.onTimeline(); }));
        ctrl.appendChild(g4);
      }
      root.appendChild(ctrl);
      var legend = el("div", { fontSize: "12px", color: "var(--ink2)", marginTop: "12px" });
      function swatch(color, dash) {
        return el("span", { display: "inline-block", width: "14px", borderTop: "2px " + (dash ? "dashed" : "dotted") + " " + color, marginRight: "4px" });
      }
      function latest(arr) {
        for (var i = arr.length - 1; i >= 0; i--) if (arr[i] !== null && arr[i] !== undefined) return arr[i];
        return null;
      }
      if (q[key].compare) {
        var pairs = all.map(function (d) { return [d[0], d[4]]; });
        var dates = days.map(function (d) { return d[0]; });
        var selfPct = SixMath.percentFrom(pairs, dates);
        var sp = latest(selfPct);
        var l1 = el("span", { color: "var(--ink)", marginRight: "8px" });
        txt(l1, q.sym + " " + (sp === null ? "" : signPct(sp, 1)));
        legend.appendChild(l1);
        var cmp = six.compare || {};
        if (cmp.SPY) {
          var s1 = latest(SixMath.percentFrom(cmp.SPY, dates));
          var l2 = el("span", { color: "var(--s1)", marginRight: "8px" });
          txt(l2, "S&P 500 " + (s1 === null ? "" : signPct(s1, 1)));
          legend.appendChild(l2);
        }
        if (cmp.SCHG) {
          var s2 = latest(SixMath.percentFrom(cmp.SCHG, dates));
          var l3 = el("span", { color: "var(--s2)" });
          txt(l3, "SCHG (large growth stocks) " + (s2 === null ? "" : signPct(s2, 1)));
          legend.appendChild(l3);
        }
      } else {
        if (q[key].a20) {
          var v20 = latest(SixMath.average(all, 20).slice(start));
          legend.appendChild(swatch("var(--s1)", false));
          var t20 = el("span", { marginRight: "8px" });
          txt(t20, "20-day average " + (v20 === null ? "" : "$" + v20.toFixed(2)));
          legend.appendChild(t20);
        }
        if (q[key].a50) {
          var v50 = latest(SixMath.average(all, 50).slice(start));
          legend.appendChild(swatch("var(--s2)", true));
          var t50 = el("span");
          txt(t50, "50-day average " + (v50 === null ? "" : "$" + v50.toFixed(2)));
          legend.appendChild(t50);
        }
      }
      root.appendChild(legend);
      var lines = [];
      if (!q[key].compare) {
        if (q[key].a20) lines.push({ values: SixMath.average(all, 20).slice(start), color: "var(--s1)", dash: "2 3" });
        if (q[key].a50) lines.push({ values: SixMath.average(all, 50).slice(start), color: "var(--s2)", dash: "7 4" });
      }
      var percent = null;
      if (q[key].compare) {
        var pairs2 = all.map(function (d) { return [d[0], d[4]]; });
        var dates2 = days.map(function (d) { return d[0]; });
        percent = [{ values: SixMath.percentFrom(pairs2, dates2), color: "var(--ink)", dash: "", width: 2.5 }];
        var cmp2 = six.compare || {};
        if (cmp2.SPY) percent.push({ values: SixMath.percentFrom(cmp2.SPY, dates2), color: "var(--s1)", dash: "", width: 1.8 });
        if (cmp2.SCHG) percent.push({ values: SixMath.percentFrom(cmp2.SCHG, dates2), color: "var(--s2)", dash: "6 4", width: 1.8 });
      }
      var markers = [];
      var bigData = (opts && opts.month) ? six.month.big : six.big;
      for (var bi = 0; bi < bigData.length; bi++) {
        var bd = bigData[bi];
        if (dateSet[bd.date] !== undefined) markers.push({ i: dateSet[bd.date], n: bi + 1, up: bd.pct >= 0 });
      }
      var pickIdx = q[key].picks.map(function (p) { return dateSet[p]; });
      var labels = null;   // the month version dates each week along the bottom
      if (opts && opts.month) {
        labels = [];
        for (var li = 0; li < days.length; li++) {
          var weekday = new Date(days[li][0] + "T12:00:00Z").getUTCDay();
          var prevDay = li ? new Date(days[li - 1][0] + "T12:00:00Z").getUTCDay() : 6;
          if (weekday < prevDay) labels.push({ i: li, text: dayLabel(days[li][0]) });
        }
      }
      var chart = SixChart.draw({
        days: days, width: cw, mode: q[key].mode, lines: lines, percent: percent,
        markers: markers, picks: pickIdx, selected: q[key].selected, labels: labels,
        onMarker: function (n) { q[key].selected = q[key].selected === n ? null : n; q[key].openId = null; render(); },
        onPick: function (i) {
          var date = days[i][0];
          if (q[key].picks.length >= 2) q[key].picks = [date];
          else if (q[key].picks.indexOf(date) === -1) q[key].picks.push(date);
          render();
        },
        onHover: function (i) { readout.textContent = i === null ? defaultText() : dayText(start + i); }
      });
      var chartWrap = el("div", { marginTop: "12px" });
      chartWrap.appendChild(chart);
      root.appendChild(chartWrap);
      readout.textContent = defaultText();
      if (q[key].picks.length === 2) {
        var ia = dateSet[q[key].picks[0]];
        var ib = dateSet[q[key].picks[1]];
        var b = SixMath.between(days, ia, ib);
        txt(readout, dayLabel(b.from) + " to " + dayLabel(b.to) + ": " + (b.pct >= 0 ? "up " : "down ") + Math.abs(b.pct).toFixed(1) + "% (" + (b.amount >= 0 ? "+" : "") + "$" + Math.abs(b.amount).toFixed(2) + ") over " + b.sessions + " trading days");
        var clr = el("button", { minHeight: "44px" }, { type: "button" });
        txt(clr, "Clear");
        clr.addEventListener("click", function () { q[key].picks = []; render(); });
        readout.appendChild(clr);
      }
      root.appendChild(readout);
      var hi = -Infinity, lo = Infinity, vol = 0;
      for (var si = 0; si < days.length; si++) {
        if (days[si][2] > hi) hi = days[si][2];
        if (days[si][3] < lo) lo = days[si][3];
        vol += days[si][5];
      }
      var chg = days.length ? (days[days.length - 1][4] / days[0][4] - 1) * 100 : 0;
      var stats = el("div", { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "8px", marginTop: "12px" }, { class: "fk-cstats" });
      function stat(label, value, color) {
        var box = el("div");
        var sm = el("small", { display: "block", fontSize: "11.5px", color: "var(--muted)" });
        txt(sm, label);
        box.appendChild(sm);
        var b = el("b", color ? { color: color } : null);
        txt(b, value);
        box.appendChild(b);
        return box;
      }
      stats.appendChild(stat("High in view", "$" + hi.toFixed(2)));
      stats.appendChild(stat("Low in view", "$" + lo.toFixed(2)));
      stats.appendChild(stat("Change in view", signPct(chg, 1), chg >= 0 ? "var(--up,#178a3a)" : "var(--down,#c0392b)"));
      stats.appendChild(stat("Shares traded in view", shares(vol)));
      root.appendChild(stats);
      var monthsWrap = el("div", { marginTop: "12px" });
      if (opts && opts.month) {
        monthsWrap.appendChild(SixPanels.months(SixMath.weekChanges(all, 5), {
          title: "Week by week (week starting)",
          name: function (item) { return dayLabel(item.week); }
        }));
      } else {
        monthsWrap.appendChild(SixPanels.months(SixMath.monthChanges(all, 6)));
      }
      root.appendChild(monthsWrap);
      var bigWrap = el("div", { marginTop: "12px" });
      var bigDaysOpts = {
        sym: q.sym, big: bigData, selected: q[key].selected, openId: q[key].openId,
        onSelect: function (n) { q[key].selected = q[key].selected === n ? null : n; q[key].openId = null; render(); },
        onOpen: function (id) { q[key].openId = id; render(); }
      };
      if (opts && opts.month) {
        bigDaysOpts.title = "Biggest days this month";
      }
      bigWrap.appendChild(SixPanels.bigDays(bigDaysOpts));
      root.appendChild(bigWrap);
      var note = el("div", { fontSize: "12px", color: "var(--muted)", marginTop: "12px" }, { class: "fk-note" });
      txt(note, "Daily prices for regular trading hours, about 15 minutes behind, so the last day can differ a little from the price at the top. Averages use closing prices.");
      root.appendChild(note);
      q[key + "El"] = root;
      q[key + "Data"] = six;
      q[key + "Width"] = width;
      return root;
    }
    render();
    return root;
  }

  window.SixMonth = { view: view };
})();
