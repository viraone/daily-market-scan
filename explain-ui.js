(function () {
  "use strict";

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const key of Object.keys(attrs)) {
        const val = attrs[key];
        if (key === "class") {
          node.className = val;
        } else if (key === "text") {
          node.textContent = val;
        } else if (key.startsWith("on")) {
          node.addEventListener(key.slice(2), val);
        } else {
          node.setAttribute(key, val);
        }
      }
    }
    for (const kid of kids) {
      if (kid === null || kid === false) continue;
      if (typeof kid === "string") {
        node.appendChild(document.createTextNode(kid));
      } else {
        node.appendChild(kid);
      }
    }
    return node;
  }

  function splitFacts(says, sources) {
    if (!sources || !sources.length) return [says];
    const taken = [];
    const found = [];
    const used = new Set();
    for (const src of sources) {
      if (!src || !src.fact || used.has(src.fact)) continue;
      used.add(src.fact);
      let idx = says.indexOf(src.fact);
      let placed = false;
      while (idx !== -1) {
        const end = idx + src.fact.length;
        let overlaps = false;
        for (const t of taken) {
          if (idx < t.end && end > t.start) {
            overlaps = true;
            break;
          }
        }
        if (!overlaps) {
          taken.push({ start: idx, end: end });
          found.push({ start: idx, end: end, fact: src.fact, quote: src.quote });
          placed = true;
          break;
        }
        idx = says.indexOf(src.fact, idx + 1);
      }
      if (!placed) continue;
    }
    found.sort((a, b) => a.start - b.start);
    const pieces = [];
    let pos = 0;
    for (const f of found) {
      if (f.start > pos) {
        pieces.push(says.slice(pos, f.start));
      }
      pieces.push({ fact: f.fact, quote: f.quote });
      pos = f.end;
    }
    if (pos < says.length) {
      pieces.push(says.slice(pos));
    }
    return pieces;
  }

  function sentenceGroups(pieces) {
    if (!pieces || !pieces.length) return [];
    let full = "";
    const ranges = [];
    for (const p of pieces) {
      if (typeof p === "string") {
        full += p;
      } else {
        ranges.push({ start: full.length, end: full.length + p.fact.length });
        full += p.fact;
      }
    }
    const boundaries = [];
    const re = /[.!?]["\u201D\u2019)]?\s+/g;
    let m;
    while ((m = re.exec(full)) !== null) {
      const e = m.index + m[0].length;
      if (e >= full.length) continue;
      const nextChar = full[e];
      if (!/[A-Z0-9"\u201C\u2018(]/.test(nextChar)) continue;
      const word = full.slice(0, m.index + 1).match(/\S+$/);
      const w = word ? word[0] : "";
      if (/^\(?(?:[A-Za-z]\.){2,}$/.test(w)) continue;
      if (/^\(?[A-Z]\.$/.test(w)) continue;
      const abbrevs = ["Inc.", "Co.", "Corp.", "Ltd.", "No.", "Mr.", "Mrs.", "Ms.", "Dr.", "St.", "Jr.", "Sr.", "vs.", "approx."];
      if (abbrevs.includes(w)) continue;
      let inside = false;
      for (const r of ranges) {
        if (e > r.start && e < r.end) {
          inside = true;
          break;
        }
      }
      if (inside) continue;
      boundaries.push(e);
    }
    const sentences = [];
    let cur = [];
    let curStart = 0;
    let bi = 0;
    for (const p of pieces) {
      if (typeof p === "string") {
        let s = p;
        let sStart = curStart;
        while (bi < boundaries.length && boundaries[bi] <= sStart + s.length) {
          const cut = boundaries[bi] - sStart;
          const left = s.slice(0, cut);
          const right = s.slice(cut);
          if (left.length > 0) cur.push(left);
          sentences.push(cur);
          cur = [];
          s = right;
          sStart = curStart + cut;
          bi++;
        }
        if (s.length > 0) cur.push(s);
        curStart += p.length;
      } else {
        cur.push(p);
        curStart += p.fact.length;
      }
    }
    if (cur.length > 0) sentences.push(cur);
    const out = [];
    for (const sent of sentences) {
      const cleaned = [];
      for (let i = 0; i < sent.length; i++) {
        const p = sent[i];
        if (typeof p === "string") {
          let s = p;
          if (i === sent.length - 1) s = s.replace(/\s+$/, "");
          if (s.length > 0) cleaned.push(s);
        } else {
          cleaned.push(p);
        }
      }
      if (cleaned.length > 0) out.push(cleaned);
    }
    return out;
  }

  function levelText(x, level) {
    if (!x) return "";
    if (level === "kid") return x.kid || "";
    if (level === "expert") return x.expert || "";
    return [x.what, x.says, x.why].filter(Boolean).join(" ");
  }

  const EXTRA = [];

  function askError(status, why) {
    if (status === 429 && why === "day") {
      return "Today's question limit is used up. Try again tomorrow.";
    }
    if (status === 429) {
      return "Too many questions just now. Try again in a few minutes.";
    }
    if (status === 503) {
      return "Questions are not switched on right now.";
    }
    return "That did not work. Please try again.";
  }

  let readyPromise = null;

  function askReady(askUrl) {
    if (!readyPromise) {
      readyPromise = fetch(askUrl + "/?ask=status", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => !!(d && d.ready))
        .catch(() => {
          readyPromise = null;
          return false;
        });
    }
    return readyPromise;
  }

  function askSection(o, ctx) {
    if (!o || !o.explain || !o.explain.ask || !ctx || !ctx.askUrl) return null;
    const box = el("div", { class: "nx-sec nx-ask" });
    box.hidden = true;
    askReady(ctx.askUrl).then((ok) => {
      if (ok) box.hidden = false;
    });
    box.appendChild(el("h4", { class: "nx-h", text: "Ask your own question" }));
    const input = el("input", {
      type: "text",
      class: "nx-q",
      maxlength: "200",
      autocomplete: "off",
      "aria-label": "Your question about this notice",
      placeholder: "For example: when does this happen?",
    });
    const button = el("button", { type: "submit", class: "nx-go", text: "Ask" });
    const answer = el("div", { class: "nx-answer", "aria-live": "polite" });
    const form = el("form", { class: "nx-form" }, input, button);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const q = input.value.trim();
      if (q.length < 3) return;
      button.disabled = true;
      answer.textContent = "Reading the notice\u2026";
      fetch(ctx.askUrl + "/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: o.id, q }),
      })
        .then((response) =>
          response.json().catch(() => ({})).then((d) => ({ response, d }))
        )
        .then(({ response, d }) => {
          if (response.ok && d.ok && typeof d.answer === "string") {
            answer.textContent = d.answer;
          } else {
            answer.textContent = askError(response.status, d.why);
          }
        })
        .catch(() => {
          answer.textContent = askError(0);
        })
        .finally(() => {
          button.disabled = false;
        });
    });
    box.appendChild(form);
    box.appendChild(answer);
    box.appendChild(
      el("p", {
        class: "sub",
        text:
          "DeepSeek answers from facts in the notice. It can be wrong. Do not type anything private.",
      })
    );
    return box;
  }

  function todayKey(now) {
    if (now === undefined) now = new Date();
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  }

  function sortNext(next, today) {
    if (!next || !next.length) return [];
    const dated = [];
    const undated = [];
    for (const item of next) {
      if (item && item.date) {
        dated.push(item);
      } else {
        undated.push(item);
      }
    }
    dated.sort((a, b) => {
      if (a.date < b.date) return -1;
      if (a.date > b.date) return 1;
      return 0;
    });
    const out = [];
    for (const item of dated) {
      out.push({
        when: item.when,
        date: item.date,
        what: item.what,
        past: item.date < today,
      });
    }
    for (const item of undated) {
      out.push({
        when: item.when,
        date: item.date,
        what: item.what,
        past: false,
      });
    }
    return out;
  }

  function nextSection(o, ctx) {
    const items = sortNext(o && o.explain && o.explain.next, todayKey());
    if (!items.length) return null;
    const sec = el("div", { class: "nx-sec" });
    sec.appendChild(el("h4", { class: "nx-h", text: "What happens next" }));
    const ol = el("ol", { class: "nx-next" });
    for (const item of items) {
      const li = el("li", item.past ? { class: "nx-past" } : null);
      li.appendChild(el("div", { class: "nx-when", text: item.when || item.date }));
      li.appendChild(el("div", { class: "nx-what", text: item.what + (item.past ? " (this date has passed)" : "") }));
      ol.appendChild(li);
    }
    sec.appendChild(ol);
    sec.appendChild(
      el("p", { class: "sub", text: "Dates named in the notice. Plans can change." })
    );
    return sec;
  }

  function goodRisksSection(o, ctx) {
    const good = (o && o.explain && o.explain.good) || [];
    const risks = (o && o.explain && o.explain.risks) || [];
    if (!good.length && !risks.length) return null;
    const sec = el("div", { class: "nx-sec" });
    sec.appendChild(
      el("h4", {
        class: "nx-h",
        text: "Good and risks",
      })
    );
    const two = el("div", { class: "nx-two" });
    const col1 = el("div", { class: "nx-card nx-card-good" });
    col1.appendChild(
      el("div", {
        class: "nx-colh nx-good",
        text: "Good, as the notice tells it",
      })
    );
    if (good.length) {
      const ul = el("ul");
      for (const g of good) {
        ul.appendChild(el("li", null, g));
      }
      col1.appendChild(ul);
    } else {
      col1.appendChild(el("p", { class: "sub", text: "None named." }));
    }
    const col2 = el("div", { class: "nx-card nx-card-risk" });
    col2.appendChild(
      el("div", {
        class: "nx-colh nx-risk",
        text: "Risks the notice names",
      })
    );
    if (risks.length) {
      const ul = el("ul");
      for (const r of risks) {
        ul.appendChild(el("li", null, r));
      }
      col2.appendChild(ul);
    } else {
      col2.appendChild(el("p", { class: "sub", text: "None named." }));
    }
    two.appendChild(col1);
    two.appendChild(col2);
    sec.appendChild(two);
    return sec;
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function shortDay(day) {
    if (!day) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
    const parts = day.split("-");
    const monthIdx = parseInt(parts[1], 10) - 1;
    const dayNum = parseInt(parts[2], 10);
    return MONTHS[monthIdx] + " " + dayNum;
  }

  function tone(v) {
    const r = Math.round(v * 1000);
    return r > 0 ? "up" : r < 0 ? "down" : "flat";
  }

  function similarCases(rows, o, limit) {
    if (!rows || !o) return null;
    const matches = [];
    for (const row of rows) {
      if (row.event === o.event && row.id !== o.id && typeof row.end === "number") {
        matches.push(row);
      }
    }
    if (matches.length < 3) return null;
    let movedN = 0;
    let upN = 0;
    let downN = 0;
    const ends = [];
    for (const row of matches) {
      if (row.moved === true) movedN++;
      if (row.end > 0) upN++;
      if (row.end < 0) downN++;
      ends.push(row.end);
    }
    const sorted = ends.slice().sort((a, b) => a - b);
    let median;
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) {
      median = sorted[mid];
    } else {
      median = (sorted[mid - 1] + sorted[mid]) / 2;
    }
    const byTs = matches.slice().sort((a, b) => {
      if (a.ts > b.ts) return -1;
      if (a.ts < b.ts) return 1;
      return 0;
    });
    const cases = byTs.slice(0, limit);
    return {
      n: matches.length,
      movedN: movedN,
      upN: upN,
      downN: downN,
      median: median,
      ends: ends,
      cases: cases,
    };
  }

  function xOf(v) {
    let c = v;
    if (c < -0.2) c = -0.2;
    if (c > 0.2) c = 0.2;
    return 20 + ((c + 0.2) / 0.4) * 360;
  }

  function bins(ends) {
    const counts = new Array(20).fill(0);
    let flat = 0;
    for (const v of ends) {
      if (v === 0) {
        flat++;
        continue;
      }
      if (v > 0) {
        const idx = 10 + Math.min(9, Math.floor(v / 0.02));
        counts[idx]++;
      } else {
        const idx = 9 - Math.min(9, Math.floor(-v / 0.02));
        counts[idx]++;
      }
    }
    return { counts: counts, flat: flat };
  }

  function similarSection(o, ctx) {
    const rows = (ctx && ctx.rows) || [];
    const eventName = (ctx && ctx.eventName) || ((k) => k);
    const pct =
      (ctx && ctx.pct) ||
      ((n) => (n >= 0 ? "+" : "") + (n * 100).toFixed(1) + "%");
    const s = similarCases(rows, o, 6);
    if (!s) return null;
    const span = rows.filter((r) => r.event === o.event && r.day).map((r) => r.day).sort();
    const sec = el("div", { class: "nx-sec" });
    sec.appendChild(
      el("h4", { class: "nx-h", text: "What happened after news like this" })
    );
    sec.appendChild(
      el("p", {
        class: "sub",
        text:
          s.n.toLocaleString("en-US") +
          " earlier headlines of this kind (" +
          eventName(o.event) +
          "), " +
          shortDay(span[0]) +
          " to " +
          shortDay(span[span.length - 1]) +
          ". Each one measured over the next 4 trading hours.",
      })
    );
    sec.appendChild(
      el("div", { class: "nx-stats" },
        el("div", { class: "nx-stat" },
          el("b", { text: Math.round(s.movedN / s.n * 100) + "%" }),
          el("span", { text: "moved 5% or more" })
        ),
        el("div", { class: "nx-stat" },
          el("b", { text: Math.round(s.upN / s.n * 100) + "%" }),
          el("span", { text: "ended higher" })
        ),
        el("div", { class: "nx-stat" },
          el("b", { text: Math.round(s.downN / s.n * 100) + "%" }),
          el("span", { text: "ended lower" })
        ),
        el("div", { class: "nx-stat" },
          el("b", { text: tone(s.median) === "flat" ? "0.0%" : pct(s.median) }),
          el("span", { text: "middle result" })
        )
      )
    );
    const svgNS = "http://www.w3.org/2000/svg";
    if (s.n > 80) {
      const b = bins(s.ends);
      const counts = b.counts;
      const flat = b.flat;
      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("class", "nx-dots nx-hist");
      svg.setAttribute("viewBox", "0 0 400 100");
      svg.setAttribute("width", "100%");
      svg.setAttribute("role", "img");
      svg.setAttribute(
        "aria-label",
        "How many of the " +
          s.n +
          " earlier cases ended in each 2% step after 4 trading hours, from minus 20% to plus 20%"
      );
      const max = Math.max(1, ...counts);
      let maxIdx = 0;
      let maxCount = counts[0];
      for (let i = 1; i < 20; i++) {
        if (counts[i] > maxCount) {
          maxCount = counts[i];
          maxIdx = i;
        }
      }
      for (let i = 0; i < 20; i++) {
        if (counts[i] <= 0) continue;
        const h = Math.max(1.5, (counts[i] / max) * 66);
        const x = 20 + i * 18 + 1;
        const r = Math.min(3, h);
        const path = document.createElementNS(svgNS, "path");
        const d =
          "M " +
          x +
          " 80 V " +
          (80 - h + r) +
          " Q " +
          x +
          " " +
          (80 - h) +
          " " +
          (x + r) +
          " " +
          (80 - h) +
          " H " +
          (x + 16 - r) +
          " Q " +
          (x + 16) +
          " " +
          (80 - h) +
          " " +
          (x + 16) +
          " " +
          (80 - h + r) +
          " V 80 Z";
        path.setAttribute("d", d);
        path.setAttribute("class", i >= 10 ? "nx-up" : "nx-down");
        const title = document.createElementNS(svgNS, "title");
        let label;
        if (i === 0) {
          label = "-18% or lower: " + counts[i] + (counts[i] === 1 ? " case" : " cases");
        } else if (i === 19) {
          label = "+18% or higher: " + counts[i] + (counts[i] === 1 ? " case" : " cases");
        } else {
          const lower = -20 + 2 * i;
          const upper = lower + 2;
          const lowerStr = (lower > 0 ? "+" : "") + lower + "%";
          const upperStr = (upper > 0 ? "+" : "") + upper + "%";
          label =
            lowerStr +
            " to " +
            upperStr +
            ": " +
            counts[i] +
            (counts[i] === 1 ? " case" : " cases");
        }
        title.textContent = label;
        path.appendChild(title);
        svg.appendChild(path);
      }
      const baseline = document.createElementNS(svgNS, "line");
      baseline.setAttribute("x1", "20");
      baseline.setAttribute("y1", "80");
      baseline.setAttribute("x2", "380");
      baseline.setAttribute("y2", "80");
      baseline.setAttribute("class", "nx-axis");
      svg.appendChild(baseline);
      const tickXs = [20, 110, 200, 290, 380];
      const tickLabels = ["-20%", "-10%", "0", "+10%", "+20%"];
      for (let i = 0; i < tickXs.length; i++) {
        const txt = document.createElementNS(svgNS, "text");
        txt.setAttribute("x", String(tickXs[i]));
        txt.setAttribute("y", "95");
        txt.setAttribute("text-anchor", "middle");
        txt.setAttribute("class", "nx-tick");
        txt.textContent = tickLabels[i];
        svg.appendChild(txt);
      }
      if (maxCount > 0) {
        const tallestX = 20 + maxIdx * 18 + 1 + 8;
        const countTxt = document.createElementNS(svgNS, "text");
        countTxt.setAttribute("x", String(tallestX));
        countTxt.setAttribute("y", String(80 - 66 - 4));
        countTxt.setAttribute("text-anchor", "middle");
        countTxt.setAttribute("class", "nx-tick");
        countTxt.textContent = String(maxCount);
        svg.appendChild(countTxt);
      }
      sec.appendChild(svg);
      let subText =
        "Taller bar = more cases ended there.";
      if (flat > 0) {
        subText +=
          " " + flat.toLocaleString("en-US") + " ended unchanged and are not drawn.";
      }
      sec.appendChild(el("p", { class: "sub", text: subText }));
    } else {
      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("class", "nx-dots");
      svg.setAttribute("viewBox", "0 0 400 52");
      svg.setAttribute("width", "100%");
      svg.setAttribute("role", "img");
      svg.setAttribute(
        "aria-label",
        "Where each of the " +
          s.n +
          " earlier cases ended after 4 trading hours, from minus 20% to plus 20%"
      );
      const axis = document.createElementNS(svgNS, "line");
      axis.setAttribute("x1", "20");
      axis.setAttribute("y1", "30");
      axis.setAttribute("x2", "380");
      axis.setAttribute("y2", "30");
      axis.setAttribute("class", "nx-axis");
      svg.appendChild(axis);
      const ticks = [
        { v: -0.2, label: "-20%" },
        { v: -0.1, label: "-10%" },
        { v: 0, label: "0" },
        { v: 0.1, label: "+10%" },
        { v: 0.2, label: "+20%" },
      ];
      for (const t of ticks) {
        const x = xOf(t.v);
        const tick = document.createElementNS(svgNS, "line");
        tick.setAttribute("x1", String(x));
        tick.setAttribute("y1", "26");
        tick.setAttribute("x2", String(x));
        tick.setAttribute("y2", "34");
        tick.setAttribute("class", "nx-axis");
        svg.appendChild(tick);
        const txt = document.createElementNS(svgNS, "text");
        txt.setAttribute("x", String(x));
        txt.setAttribute("y", "47");
        txt.setAttribute("text-anchor", "middle");
        txt.setAttribute("class", "nx-tick");
        txt.textContent = t.label;
        svg.appendChild(txt);
      }
      for (const end of s.ends) {
        const circle = document.createElementNS(svgNS, "circle");
        circle.setAttribute("r", "3.5");
        circle.setAttribute("cy", "16");
        circle.setAttribute("cx", String(xOf(end)));
        let cls = "nx-flat";
        if (end > 0) cls = "nx-up";
        else if (end < 0) cls = "nx-down";
        circle.setAttribute("class", cls);
        svg.appendChild(circle);
      }
      sec.appendChild(svg);
      sec.appendChild(
        el("p", {
          class: "sub",
          text: "Each dot is one earlier case.",
        })
      );
    }
    const table = el("table", { class: "nx-cases" });
    const thead = el("thead");
    const hrow = el("tr");
    hrow.appendChild(el("th", null, "Day"));
    hrow.appendChild(el("th", null, "Stock"));
    hrow.appendChild(el("th", null, "Headline"));
    hrow.appendChild(el("th", { class: "n" }, "High"));
    hrow.appendChild(el("th", { class: "n" }, "Low"));
    hrow.appendChild(el("th", { class: "n" }, "4 hrs later"));
    thead.appendChild(hrow);
    table.appendChild(thead);
    const tbody = el("tbody");
    for (const c of s.cases) {
      const tr = el("tr");
      tr.appendChild(el("td", { class: "nx-day" }, shortDay(c.day)));
      tr.appendChild(el("td", { class: "nx-sym" }, c.sym));
      const title = c.title || "";
      tr.appendChild(
        el(
          "td",
          { class: "nx-title" },
          el("a", {
            class: "link",
            href: c.url,
            target: "_blank",
            rel: "noopener",
            title: title,
            text: title,
          })
        )
      );
      const upTone = tone(c.up);
      const downTone = tone(c.down);
      const endTone = tone(c.end);
      tr.appendChild(
        el("td", { class: "n " + upTone, "data-label": "High" }, upTone === "flat" ? "0.0%" : pct(c.up))
      );
      tr.appendChild(
        el("td", { class: "n " + downTone, "data-label": "Low" }, downTone === "flat" ? "0.0%" : pct(c.down))
      );
      tr.appendChild(
        el("td", { class: "n " + endTone, "data-label": "4 hrs later" }, endTone === "flat" ? "0.0%" : pct(c.end))
      );
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    sec.appendChild(
      el("details", { class: "nx-more" },
        el("summary", { text: "Show the " + s.cases.length + " latest cases" }),
        table
      )
    );
    sec.appendChild(
      el("p", {
        class: "sub",
        text: "Past cases only. Not a forecast.",
      })
    );
    return sec;
  }

  EXTRA.push(nextSection);
  EXTRA.push(goodRisksSection);
  EXTRA.push(similarSection);
  EXTRA.push(askSection);

  let level = "beginner";
  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem("nmExplainLevel");
      if (saved === "kid" || saved === "beginner" || saved === "expert") {
        level = saved;
      }
    } catch (e) {
      // ignore
    }
  }

  function ensureStyle() {
    if (typeof document === "undefined") return;
    if (document.getElementById("nx-style")) return;
    const style = document.createElement("style");
    style.id = "nx-style";
    style.textContent = `#tab-news .nm-ex.nx { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px 20px; max-width: 720px; min-width: 0; font-size: 14px; line-height: 1.55; }
#tab-news .nm-ex.nx[hidden] { display: none; }
#tab-news .nm-ex.nx p { margin: 0 0 6px; }
#tab-news .nm-ex.nx p.sub { margin: 6px 0 0; font-size: 12px; line-height: 1.45; color: var(--muted); }
#tab-news .nx-bar { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; align-items: center; margin-bottom: 16px; }
#tab-news .nx-sec { margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--grid); min-width: 0; }
#tab-news .nx-body > .nx-sec:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
#tab-news .nm-ex.nx h4.nx-h { margin: 0 0 8px; font-size: 14px; font-weight: 700; color: var(--ink); }
#tab-news .nm-ex.nx ul.nx-points { margin: 0; padding-left: 18px; }
#tab-news .nm-ex.nx ul.nx-points li { margin: 0 0 6px; }
#tab-news .nm-ex.nx ul.nx-points li::marker { color: var(--muted); }
#tab-news .nm-ex.nx ul.nx-big { font-size: 16px; }
#tab-news .nx-src { margin: 8px 0 4px; padding: 8px 12px; background: var(--wash); border-left: 3px solid var(--s1); border-radius: 0 8px 8px 0; font-size: 12.5px; line-height: 1.5; }
#tab-news .nx-src[hidden] { display: none; }
#tab-news .nx-src blockquote { margin: 4px 0 0; font-style: italic; }
#tab-news .nx-srch { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
#tab-news .nx-words { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 16px; margin: 0; }
#tab-news .nx-words dt { font-weight: 700; }
#tab-news .nx-words dd { margin: 0; color: var(--ink2); }
#tab-news .nm-ex.nx ol.nx-next { list-style: none; margin: 0; padding: 0; }
#tab-news .nx-next li { position: relative; padding: 0 0 12px 22px; }
#tab-news .nx-next li::before { content: ""; position: absolute; left: 4px; top: 6px; width: 9px; height: 9px; box-sizing: border-box; border: 2px solid var(--s1); border-radius: 50%; }
#tab-news .nx-next li::after { content: ""; position: absolute; left: 8px; top: 18px; bottom: 0; width: 1px; background: var(--grid); }
#tab-news .nx-next li:last-child { padding-bottom: 0; }
#tab-news .nx-next li:last-child::after { display: none; }
#tab-news .nx-next li.nx-past { color: var(--muted); }
#tab-news .nx-next li.nx-past::before { border-color: var(--muted); background: var(--muted); }
#tab-news .nx-when { font-weight: 700; }
#tab-news .nx-two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
#tab-news .nx-card { min-width: 0; padding: 10px 12px; background: var(--wash); border-top: 3px solid var(--up); border-radius: 10px; }
#tab-news .nx-card-risk { border-top-color: var(--down); }
#tab-news .nx-colh { margin: 0 0 6px; font-size: 13px; font-weight: 700; }
#tab-news .nx-good { color: var(--up); }
#tab-news .nx-risk { color: var(--down); }
#tab-news .nm-ex.nx .nx-card ul { margin: 0; padding-left: 16px; }
#tab-news .nm-ex.nx .nx-card li { margin: 0 0 5px; font-size: 13.5px; }
#tab-news .nx-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 10px 0 12px; }
#tab-news .nx-stat { min-width: 0; padding: 8px 10px; background: var(--wash); border-radius: 10px; }
#tab-news .nx-stat b { display: block; font-size: 20px; line-height: 1.25; }
#tab-news .nx-stat span { display: block; font-size: 11.5px; line-height: 1.3; color: var(--muted); }
#tab-news .nx-more { margin-top: 10px; }
#tab-news .nx-more summary { cursor: pointer; padding: 6px 0; font-size: 13px; font-weight: 600; color: var(--s1); }
#tab-news .nm-ex.nx p.nx-foot { margin-top: 18px; padding-top: 10px; border-top: 1px solid var(--grid); }
@media (max-width: 760px) {
  #tab-news .nm-ex.nx { padding: 12px; }
  #tab-news .nx-two { grid-template-columns: 1fr; }
  #tab-news .nx-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  #tab-news .nx-words { grid-template-columns: minmax(0, 1fr); gap: 0; }
  #tab-news .nx-words dd { margin-bottom: 8px; }
  #tab-news .nx-more summary { padding: 12px 0; }
}
#tab-news .nx-listen { min-height: 32px; padding: 4px 12px; border: 1px solid var(--muted); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
#tab-news .nx-fact { font: inherit; color: inherit; background: none; border: 0; border-bottom: 2px dotted var(--s1); padding: 0; margin: 0; cursor: pointer; }
#tab-news .nx-fact[aria-expanded="true"] { background: var(--surface); border-bottom-style: solid; }
#tab-news .nx-fact:focus-visible, #tab-news .nx-listen:focus-visible { outline: 2px solid var(--s1); outline-offset: 2px; }
#tab-news .nx-dots { display: block; max-width: 460px; margin: 4px 0; }
#tab-news .nx-dots .nx-axis { stroke: var(--muted); stroke-width: 1; }
#tab-news .nx-dots .nx-tick { fill: var(--ink2); font-size: 10px; }
#tab-news .nx-dots circle { fill-opacity: .4; }
#tab-news .nx-dots .nx-up { fill: var(--up); }
#tab-news .nx-dots .nx-down { fill: var(--down); }
#tab-news .nx-dots .nx-flat { fill: var(--muted); }
#tab-news .nx-hist path.nx-up { fill: var(--up); }
#tab-news .nx-hist path.nx-down { fill: var(--down); }
#tab-news .nx-cases { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 12.5px; margin: 8px 0 6px; }
#tab-news .nx-cases th, #tab-news .nx-cases td { padding: 7px 8px 7px 0; border-bottom: 1px solid var(--grid); text-align: left; vertical-align: baseline; white-space: nowrap; }
#tab-news .nx-cases th { position: static; background: transparent; color: var(--muted); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
#tab-news .nx-cases tbody tr:last-child td { border-bottom: 0; }
#tab-news .nx-cases .n { text-align: right; font-variant-numeric: tabular-nums; padding-right: 0; padding-left: 8px; }
#tab-news .nx-cases th:nth-child(1) { width: 54px; }
#tab-news .nx-cases th:nth-child(2) { width: 52px; }
#tab-news .nx-cases th:nth-child(4), #tab-news .nx-cases th:nth-child(5) { width: 60px; }
#tab-news .nx-cases th:nth-child(6) { width: 92px; }
#tab-news .nx-cases .nx-day { color: var(--ink2); }
#tab-news .nx-cases .nx-sym { font-weight: 700; }
#tab-news .nx-cases .nx-title a { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 760px) {
  #tab-news .nx-cases, #tab-news .nx-cases tbody { display: block; }
  #tab-news .nx-cases thead { display: none; }
  #tab-news .nx-cases tr { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); column-gap: 8px; padding: 10px 0; border-bottom: 1px solid var(--grid); }
  #tab-news .nx-cases tbody tr:last-child { border-bottom: 0; }
  #tab-news .nx-cases td { display: block; border: 0; padding: 0; }
  #tab-news .nx-cases .nx-sym { grid-column: 1; grid-row: 1; }
  #tab-news .nx-cases .nx-day { grid-column: 2 / 4; grid-row: 1; text-align: right; }
  #tab-news .nx-cases .nx-title { grid-column: 1 / -1; grid-row: 2; white-space: normal; }
  #tab-news .nx-cases .nx-title a { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; white-space: normal; padding: 6px 0; line-height: 1.35; }
  #tab-news .nx-cases .n { grid-row: 3; text-align: left; padding: 0; font-weight: 600; }
  #tab-news .nx-cases .n::before { content: attr(data-label); display: block; color: var(--muted); font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
}
@media (max-width: 760px) { #tab-news .nx-listen, #tab-news .nx-levels button { min-height: 44px; } }
#tab-news .nx-ask[hidden] { display: none; }
#tab-news .nx-form { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0; }
#tab-news .nx-q { flex: 1 1 240px; min-height: 36px; padding: 6px 10px; border: 1px solid var(--muted); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; font-size: 16px; }
#tab-news .nx-go { min-height: 36px; padding: 6px 16px; border: 1px solid var(--muted); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
#tab-news .nx-go[disabled] { opacity: .5; cursor: default; }
#tab-news .nx-answer { margin: 6px 0; line-height: 1.45; }
@media (max-width: 760px) { #tab-news .nx-q, #tab-news .nx-go { min-height: 44px; } }`;
    document.head.appendChild(style);
  }

  function panel(o, ctx) {
    ensureStyle();
    const root = el("div", { class: "nm-ex nx" });
    const x = o && o.explain;
    if (!x) {
      root.appendChild(
        el("p", {
          class: "sub",
          text:
            "No explanation yet. One is written within about 10 minutes of a headline arriving, while the market is open.",
        })
      );
      return root;
    }

    let shownLevel = level;
    if (levelText(x, shownLevel) === "") shownLevel = "beginner";

    const body = el("div", { class: "nx-body" });
    const footnote = el("p", { class: "sub nx-foot" });
    const extraNodes = [];

    function renderBody() {
      body.textContent = "";
      const lvl = levelText(x, level) === "" ? "beginner" : level;
      if (lvl === "kid") {
        const sec = el("div", { class: "nx-sec" });
        sec.appendChild(el("h4", { class: "nx-h", text: "In simple words" }));
        const ul = el("ul", { class: "nx-points nx-big" });
        for (const sent of sentenceGroups([x.kid])) {
          const li = el("li");
          for (const p of sent) {
            if (typeof p === "string") {
              li.appendChild(document.createTextNode(p));
            } else {
              li.appendChild(el("button", {
                type: "button",
                class: "nx-fact",
                "aria-expanded": "false",
                text: p.fact,
              }));
            }
          }
          ul.appendChild(li);
        }
        sec.appendChild(ul);
        body.appendChild(sec);
      } else if (lvl === "expert") {
        const sec = el("div", { class: "nx-sec" });
        sec.appendChild(el("h4", { class: "nx-h", text: "For experienced readers" }));
        const ul = el("ul", { class: "nx-points" });
        for (const sent of sentenceGroups([x.expert])) {
          const li = el("li");
          for (const p of sent) {
            if (typeof p === "string") {
              li.appendChild(document.createTextNode(p));
            } else {
              li.appendChild(el("button", {
                type: "button",
                class: "nx-fact",
                "aria-expanded": "false",
                text: p.fact,
              }));
            }
          }
          ul.appendChild(li);
        }
        sec.appendChild(ul);
        body.appendChild(sec);
      } else {
        const sec1 = el("div", { class: "nx-sec" });
        sec1.appendChild(el("h4", { class: "nx-h", text: "What this one says" }));
        const pieces = splitFacts(x.says, x.sources);
        const factButtons = [];
        const srcBox = el("div", { class: "nx-src", hidden: true });
        const ul = el("ul", { class: "nx-points" });
        for (const sent of sentenceGroups(pieces)) {
          const li = el("li");
          for (const piece of sent) {
            if (typeof piece === "string") {
              li.appendChild(document.createTextNode(piece));
            } else {
              const btn = el("button", {
                type: "button",
                class: "nx-fact",
                "aria-expanded": "false",
                text: piece.fact,
              });
              btn.addEventListener("click", () => {
                const isExpanded = btn.getAttribute("aria-expanded") === "true";
                if (isExpanded) {
                  srcBox.hidden = true;
                  srcBox.textContent = "";
                  btn.setAttribute("aria-expanded", "false");
                } else {
                  srcBox.textContent = "";
                  srcBox.appendChild(el("div", { class: "nx-srch", text: "From the notice, checked word for word" }));
                  srcBox.appendChild(el("blockquote", { text: piece.quote }));
                  const parentLi = btn.closest("li");
                  if (parentLi) parentLi.appendChild(srcBox);
                  srcBox.hidden = false;
                  for (const b of factButtons) {
                    b.setAttribute("aria-expanded", "false");
                  }
                  btn.setAttribute("aria-expanded", "true");
                }
              });
              factButtons.push(btn);
              li.appendChild(btn);
            }
          }
          ul.appendChild(li);
        }
        sec1.appendChild(ul);
        if (factButtons.length > 0) {
          sec1.appendChild(
            el("p", {
              class: "sub nx-hint",
              text: "Tap an underlined fact to check it in the notice.",
            })
          );
        }
        body.appendChild(sec1);
        const sec2 = el("div", { class: "nx-sec" });
        sec2.appendChild(el("h4", { class: "nx-h", text: "Why it can matter for the share price" }));
        sec2.appendChild(el("p", { text: x.why }));
        body.appendChild(sec2);
        const sec3 = el("div", { class: "nx-sec" });
        sec3.appendChild(el("h4", { class: "nx-h", text: "What this kind of notice is" }));
        sec3.appendChild(el("p", { text: x.what }));
        body.appendChild(sec3);
        if (x.terms && x.terms.length) {
          const sec4 = el("div", { class: "nx-sec" });
          sec4.appendChild(el("h4", { class: "nx-h", text: "Words to know" }));
          const dl = el("dl", { class: "nx-words" });
          for (const t of x.terms) {
            dl.appendChild(el("dt", null, t.term));
            dl.appendChild(el("dd", null, t.meaning));
          }
          sec4.appendChild(dl);
          body.appendChild(sec4);
        }
      }
    }

    renderBody();

    const bar = el("div", { class: "nx-bar" });
    const seg = el("div", {
      class: "seg nx-levels",
      role: "group",
      "aria-label": "Reading level",
    });
    const levels = [
      { lvl: "kid", label: "Like I'm 12" },
      { lvl: "beginner", label: "Beginner" },
      { lvl: "expert", label: "Expert" },
    ];
    for (const item of levels) {
      const btn = el("button", {
        type: "button",
        "aria-pressed": level === item.lvl ? "true" : "false",
        text: item.label,
      });
      if (levelText(x, item.lvl) === "") {
        btn.setAttribute("disabled", "");
      }
      btn.addEventListener("click", () => {
        level = item.lvl;
        try {
          localStorage.setItem("nmExplainLevel", level);
        } catch (e) {
          // ignore
        }
        if (typeof speechSynthesis !== "undefined") {
          speechSynthesis.cancel();
        }
        for (const b of seg.querySelectorAll("button")) {
          b.setAttribute("aria-pressed", "false");
        }
        btn.setAttribute("aria-pressed", "true");
        renderBody();
      });
      seg.appendChild(btn);
    }
    bar.appendChild(seg);

    if (typeof speechSynthesis !== "undefined") {
      let speaking = false;
      const listenBtn = el("button", {
        class: "nx-listen",
        type: "button",
        text: "\u25B6 Listen",
      });
      listenBtn.addEventListener("click", () => {
        if (speaking) {
          speechSynthesis.cancel();
          listenBtn.textContent = "\u25B6 Listen";
          speaking = false;
        } else {
          speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(levelText(x, level) || levelText(x, "beginner"));
          utter.rate = 0.95;
          utter.addEventListener("end", () => {
            listenBtn.textContent = "\u25B6 Listen";
            speaking = false;
          });
          utter.addEventListener("error", () => {
            listenBtn.textContent = "\u25B6 Listen";
            speaking = false;
          });
          speechSynthesis.speak(utter);
          listenBtn.textContent = "\u25A0 Stop";
          speaking = true;
        }
      });
      bar.appendChild(listenBtn);
    }

    root.appendChild(bar);
    root.appendChild(body);

    for (const fn of EXTRA) {
      try {
        const node = fn(o, ctx);
        if (node) extraNodes.push(node);
      } catch (e) {
        // ignore
      }
    }
    for (const node of extraNodes) {
      root.appendChild(node);
    }

    const src = x.src;
    if (src === "full" || src === "filing") {
      footnote.textContent =
        "Written by AI (DeepSeek) from the whole notice and its attachments. It can be wrong. An explanation, not advice.";
    } else {
      footnote.textContent =
        "Written by AI (DeepSeek) from the headline alone, because the full notice could not be read. It can be wrong. An explanation, not advice.";
    }
    root.appendChild(footnote);

    return root;
  }

  const api = { panel, splitFacts, sentenceGroups, levelText, EXTRA, todayKey, sortNext, similarCases, xOf, askError, bins, shortDay, tone };
  if (typeof window !== "undefined") window.NewsExplain = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
