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

  const WHEN = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });

  function when(ts) {
    return WHEN.format(new Date(ts * 1000)) + " ET";
  }

  const DAY = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric"
  });

  function dayText(ts) {
    return DAY.format(new Date(ts * 1000));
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
#tab-news .nm-heads { margin-top: 12px; }
#tab-news .nm-hl { padding: 8px 0; border-top: 1px solid var(--grid); font-size: 13.5px; }
#tab-news .nm-hl .pill { margin: 3px 6px 0 0; display: inline-block; }
#tab-news .nm-hl.nm-main { border-left: 3px solid var(--s1); padding-left: 9px; }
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
@media (max-width: 760px) { #tab-news .nm-jbody { grid-template-columns: 1fr; } }`;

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
      h("th", { text: "Headline (ET)" }),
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
      h("th", { text: "Alert (ET)" }),
      h("th", { text: "Stock" }),
      h("th", { class: "n", text: "Move" }),
      h("th", { class: "n", text: "Price" }),
      h("th", { class: "n", text: "After the headline" }),
      h("th", { text: "Headline (ET)" }),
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
      if (!j || !j.chart || !j.chart.pts || j.chart.pts.length < 2) {
        return noChart;
      }
      const pts = j.chart.pts;
      const x0 = j.chart.start;
      const x1 = j.chart.final ? j.chart.end : pts[pts.length - 1][0] + 300;
      const span = x1 - x0;
      const x = t => 6 + (t - x0) / span * 348;

      let ymin = j.ref;
      let ymax = j.ref;
      for (const p of pts) {
        if (p[1] < ymin) ymin = p[1];
        if (p[1] > ymax) ymax = p[1];
      }
      if (j.dayHigh !== null && j.dayHigh !== undefined && j.dayHigh > ymax) {
        ymax = j.dayHigh;
      }
      if (ymax === ymin) {
        const pad = ymax * 0.01;
        ymin -= pad;
        ymax += pad;
      } else {
        const pad = (ymax - ymin) * 0.08;
        ymin -= pad;
        ymax += pad;
      }
      const y = v => 112 - (v - ymin) / (ymax - ymin) * 104;

      const svg = svgEl("svg", {
        width: "100%",
        viewBox: "0 0 360 130",
        class: "nm-svg",
        role: "img",
        "aria-label": "Price of " + j.sym + " from yesterday's close, with the headline and the alerts marked"
      });

      svg.appendChild(svgEl("line", {
        class: "nm-ref",
        x1: 6,
        y1: y(j.ref),
        x2: 354,
        y2: y(j.ref)
      }));
      svg.appendChild(svgEl("text", {
        class: "nm-lbl",
        x: 8,
        y: y(j.ref) - 3
      }));
      svg.lastChild.textContent = "Yesterday's close " + money(j.ref);

      const points = pts.map(p => x(p[0]).toFixed(1) + "," + y(p[1]).toFixed(1)).join(" ");
      svg.appendChild(svgEl("polyline", {
        class: "nm-line",
        fill: "none",
        points: points
      }));

      const headlineInRange = j.ts >= x0 && j.ts <= x1;
      if (headlineInRange) {
        const hx = x(j.ts);
        svg.appendChild(svgEl("line", {
          class: "nm-head",
          x1: hx,
          y1: 8,
          x2: hx,
          y2: 112
        }));
        const lbl = svgEl("text", {
          class: "nm-lbl",
          x: hx > 280 ? hx - 3 : hx + 3,
          y: 18
        });
        if (hx > 280) {
          lbl.setAttribute("text-anchor", "end");
        }
        lbl.textContent = "Headline";
        svg.appendChild(lbl);
      }

      for (const step of j.steps) {
        if (step.at < x0 || step.at > x1) continue;
        let best = pts[0];
        for (const p of pts) {
          if (p[0] <= step.at) best = p;
          else break;
        }
        const c = svgEl("circle", {
          class: "nm-alert",
          r: 3.5,
          cx: x(step.at),
          cy: y(best[1])
        });
        const title = svgEl("title", {});
        title.textContent = pct(step.move) + " at " + when(step.at);
        c.appendChild(title);
        svg.appendChild(c);
      }

      const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "numeric",
        minute: "2-digit"
      });
      const leftLbl = svgEl("text", { class: "nm-lbl", x: 6, y: 125 });
      leftLbl.textContent = fmt.format(new Date(x0 * 1000));
      svg.appendChild(leftLbl);
      const rightLbl = svgEl("text", { class: "nm-lbl", x: 354, y: 125, "text-anchor": "end" });
      rightLbl.textContent = fmt.format(new Date(pts[pts.length - 1][0] * 1000));
      svg.appendChild(rightLbl);

      const caption = h("div", {
        class: "sub",
        text: "5-minute prices, Eastern Time. Dashed line: yesterday's close. Dots: alerts." +
          (j.chart.final ? "" : " The day is not over; the chart stops at the latest price.") +
          (headlineInRange ? " The vertical line is the headline." : " The headline came before this chart starts.")
      });

      return h("div", { class: "nm-chart" }, svg, caption);
    } catch (e) {
      return noChart;
    }
  }

  const CLOCK = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit"
  });

  function clock(ts) {
    return CLOCK.format(new Date(ts * 1000)) + " ET";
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
      j.before === null ? "No price from before the headline on the same day was found." : "Already up this much from yesterday's close when the headline came out (" + money(j.headPrice) + (j.headFrom === "close" ? ", yesterday's close" : ", last 5-minute price before it") + ")."
    ));

    rows.push(factRow(
      "After the headline",
      j.since === null ? "Not known" : h("span", { class: cls(j.since), text: pct(j.since) }),
      j.since === null ? null : "From " + money(j.headPrice) + " at the headline to " + money(j.price) + " at the alert."
    ));

    rows.push(factRow(
      "Day's high",
      j.dayHigh === null ? "No prices" : money(j.dayHigh) + " (" + pct(j.highMove) + ")",
      j.dayHighAt ? "At " + clock(j.dayHighAt) + "." : null
    ));

    rows.push(factRow(
      "Day's low",
      j.dayLow === null ? "No prices" : money(j.dayLow),
      null
    ));

    rows.push(factRow(
      "Last price",
      j.dayLast === null ? "No prices" : money(j.dayLast) + " (" + pct(j.lastMove) + ")",
      j.dayLastAt ? "At " + clock(j.dayLastAt) + "." : null
    ));

    let finishNote = null;
    if (j.kept !== null && j.finish !== "open" && j.finish !== "lost") {
      finishNote = "Kept " + Math.round(j.kept * 100) + "% of the high's gain by the last price.";
    } else if (j.finish === "lost") {
      finishNote = "The last price was at or below yesterday's close.";
    }
    rows.push(factRow(
      "How the day ended",
      FINISH[j.finish] || "Not known",
      finishNote
    ));

    rows.push(factRow(
      "Trades and shares at the alert",
      j.trades === null || j.trades === undefined ? "Not saved" : j.trades.toLocaleString("en-US") + " trades, " + (j.shares === null || j.shares === undefined ? "–" : j.shares.toLocaleString("en-US")) + " shares",
      j.trades === null || j.trades === undefined ? "Only alerts made after the newsfeed was updated to save them have these." : "Today's totals on IEX, one exchange; the whole market trades more."
    ));

    rows.push(factRow(
      "Alerts that day",
      h("div", { class: "nm-steps" }, ...(j.steps || []).map(s => h("span", { class: "nm-step", text: pct(s.move) + " at " + clock(s.at) + " (" + money(s.price) + ")" }))),
      null
    ));

    return h("div", { class: "nm-facts" }, ...rows);
  }

  function jumpHeadlines(j) {
    if (!j.others || !j.others.length) {
      return h("div", { class: "nm-heads" }, h("div", { class: "sub", text: "No headline details." }));
    }
    const items = j.others.map(o => h("div", { class: "nm-hl" + (o.main ? " nm-main" : "") },
      h("div", { class: "sub", text: when(o.ts) + (o.main ? " · the one the alert was matched to" : "") }),
      h("a", { class: "link", href: o.url, target: "_blank", rel: "noopener", text: o.title }),
      h("div", {},
        h("span", { class: "pill", text: o.source }),
        h("span", { class: "pill", text: eventName(o.event) }),
        h("span", { class: "pill", text: dirWord(o.dir) + " · " + o.strength + "/5" })
      ),
      h("div", { class: "sub", text: o.why })
    ));
    return h("div", { class: "nm-heads" },
      h("div", { class: "nm-fl", text: j.others.length > 1 ? "All " + j.others.length + " headlines about it in the 36 hours before" : "The headline" }),
      ...items
    );
  }

  function usualLine(j, byEvent) {
    const g = byEvent.find(x => x.key === j.event);
    if (!g || g.n < 5) {
      return "Not enough measured headlines of this kind yet to say what usually follows.";
    }
    return eventName(j.event) + ": " + Math.round(g.rate * 100) + "% of " + g.n + " measured headlines of this kind were followed by a move of 5% or more in the next 4 trading hours (" + g.up + " up, " + g.down + " down).";
  }

  function linkTag(j) {
    return h("span", {
      class: "nm-link nm-link-" + j.link,
      title: (j.linkWhy || []).join(" "),
      text: ({ strong: "Strong link", possible: "Possible link", weak: "Weak link" })[j.link] || "Link unknown"
    });
  }

  function jumpCard(j, byEvent) {
    const head = h("header", { class: "nm-jhead" },
      h("div", { class: "nm-jstock" }, stockLink(j.sym), h("span", { class: "nm-jmove " + cls(j.move), text: pct(j.move) })),
      h("div", { class: "sub", text: money(j.ref) + " yesterday's close to " + money(j.price) + " at its highest alert · " + when(j.at) }),
      h("div", { class: "nm-jtag" }, linkTag(j), h("span", { class: "sub", text: (j.linkWhy || []).join(" ") + " (This is a rule-of-thumb guess, not proof.)" }))
    );
    const body = h("div", { class: "nm-jbody" }, h("div", { class: "nm-jleft" }, jumpChart(j), h("p", { class: "sub nm-usual", text: usualLine(j, byEvent) })), h("div", { class: "nm-jright" }, jumpFacts(j)));
    return h("article", { class: "nm-jump" }, head, body, jumpHeadlines(j));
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
    const note = h("p", { class: "sub", text: "Strong, possible and weak is a rule of thumb: strong = the model scored the headline 4 or 5, the stock rose 5% or more after it, and little of the jump came before it. Weak = a low score, bad news, or most of the jump already done before the headline. Hover a tag for the reasons." });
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
    return h("div", {}, filters, note, list);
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

  function render(data) {
    const root = $("#tab-news");
    root.replaceChildren();

    root.appendChild(h("p", {
      class: "lede",
      text: "Stocks that moved after a news headline. A newsfeed program reads press releases, SEC filings and market news, a language model reads each headline, and the stock's price is then measured for the next 4 trading hours."
    }));

    root.appendChild(h("p", {
      class: "sub",
      text: "A move after a headline is not proof that the headline caused it. This is a record, not advice."
    }));

    root.appendChild(h("p", {
      class: "asof",
      text: "Updated " + when(data.builtTs) + " · headlines from " + dayText(data.from) + " to " + dayText(data.to)
    }));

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

    root.appendChild(h("div", { class: "kpis" }, ...tiles));

    root.appendChild(section("Caught while it was moving", "A headline the model scored 2 or more, then the price moved 5% or more away from where it was (10% for stocks under $1). Newest first; the 4-hour measurement is still running or waiting.", alertTable(data.live, "Move and price are at the moment the alert fired, measured from the last price before the headline.")));
    root.appendChild(section("Jumped 10% or more, and a headline was found", fmt(data.counts.jumpsWithNews) + " of " + fmt(data.counts.jumpsAll) + " stocks that jumped 10% or more over yesterday's close in the last few days had a headline about them in the 36 hours before. Each card shows the price day, what happened before and after the headline, and every headline found.", jumpList(data)));
    root.appendChild(explorer(data));
    const full = (title, sub, kid) => { const s = section(title, sub, kid); s.classList.add("full"); return s; };
    root.appendChild(h("div", { class: "grid" },
      full("What followed each kind of news", "For every measured headline of that kind: how often the stock moved 5% or more in the next 4 trading hours.", recordTable(data.byEvent, eventName)),
      full("By the model's score", "The model scores each headline from 1 (routine) to 5 (very strong).", recordTable(data.byStrength, k => k + " of 5")),
      full("By time of day", "When the headline came out, Eastern time.", recordTable(data.bySession, sessionName)),
      full("By share price", "The price just before the headline.", recordTable(data.byPrice, k => k)),
      full("By source", "", recordTable(data.bySource, k => k)),
      section("Day by day", "Measured headlines per day (Eastern time), newest first.", dayChart(data.byDay)),
      section("Stocks that keep showing up", "Stocks with the most headlines followed by a 5% move.", symbolTable(data.bySymbol))
    ));

    const items = [
      h("li", { text: "Price before: the last 5-minute price before the headline that day, or the previous close if nothing had traded yet." }),
      h("li", { text: "After: the next 4 trading hours, counting 4:00 AM to 8:00 PM Eastern on weekdays. High and low are the furthest the price went from the price before; the biggest move is whichever is further." }),
      h("li", { text: "A headline counts as moved when the biggest move is 5% or more." }),
      h("li", { text: "Headlines: PR Newswire, Business Wire, SEC 8-K filings and Nasdaq.com. Prices: Alpaca's market data. Many small-company moves have a cause these feeds never show." }),
      h("li", { text: "The reading (direction, score from 1 to 5, and the reason) is a language model's guess from the headline and its first lines. It can be wrong." })
    ];
    for (const x of data.noPriceReasons) {
      items.push(h("li", { text: fmt(x.n) + " headlines could not be measured: " + x.reason + "." }));
    }
    root.appendChild(section("How this is measured", "", h("ul", { class: "nm-notes" }, ...items)));
  }

  let started = false;

  function show() {
    if (started) return;
    started = true;
    if (!document.getElementById("nm-style")) {
      document.head.appendChild(h("style", { id: "nm-style", text: CSS }));
    }
    $("#tab-news").replaceChildren(h("p", { class: "empty", text: "Loading…" }));
    fetch("news-moves.json", { cache: "no-store" })
      .then(r => {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      })
      .then(render)
      .catch(() => {
        $("#tab-news").replaceChildren(h("p", { class: "empty", text: "The news record could not be loaded." }));
      });
  }

  window.NewsMoves = { show, render, pct, money, filterRows, jumpChart, jumpFacts, jumpHeadlines, usualLine, linkTag };
})();
