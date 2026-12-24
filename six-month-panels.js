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

  function monthName(str) {
    var m = parseInt(str.slice(5, 7), 10);
    return MONTHS[m - 1] || str;
  }

  function dayLabel(str) {
    return monthName(str) + " " + parseInt(str.slice(8, 10), 10);
  }

  function pctText(pct) {
    var v = Math.abs(pct).toFixed(1);
    return (pct >= 0 ? "▲ " : "▼ ") + v + "%";
  }

  function pctColor(pct) {
    return pct >= 0 ? "var(--up,#178a3a)" : "var(--down,#c0392b)";
  }

  function months(list, opts) {
    var wrap = el("div");
    var h = el("h3", { fontSize: "12px", color: "var(--ink2)", margin: "0 0 6px" });
    txt(h, (opts && opts.title) || "Month by month");
    wrap.appendChild(h);
    var grid = el("div", {
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit, minmax(64px, 1fr))",
      gap: "6px"
    });
    var last = list.length - 1;
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var chip = el("div", {
        background: "var(--wash)",
        borderRadius: "8px",
        textAlign: "center",
        fontSize: "12px",
        padding: "6px 4px",
        color: "var(--ink)"
      });
      var name = el("div");
      var label;
      if (opts && opts.name) {
        label = opts.name(item);
      } else {
        label = monthName(item.month);
      }
      if (i === last && (!opts || opts.soFar !== false)) {
        label += " so far";
      }
      txt(name, label);
      chip.appendChild(name);
      var val = el("div", { color: pctColor(item.pct) });
      txt(val, pctText(item.pct));
      chip.appendChild(val);
      grid.appendChild(chip);
    }
    wrap.appendChild(grid);
    return wrap;
  }

  function bigDays(o) {
    var wrap = el("div");
    var h = el("h3", { fontSize: "12px", color: "var(--ink2)", margin: "0 0 6px" });
    txt(h, o.title || "Biggest days");
    wrap.appendChild(h);
    var dayNameFn = o.dayName || dayLabel;
    var grid = el("div", {
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit, minmax(80px, 1fr))",
      gap: "6px"
    });
    for (var i = 0; i < o.big.length; i++) {
      var d = o.big[i];
      var n = i + 1;
      var sel = o.selected === n;
      var btn = el("button", {
        minHeight: "44px",
        background: "var(--wash)",
        borderRadius: "8px",
        textAlign: "center",
        fontSize: "12px",
        padding: "6px 4px",
        color: "var(--ink)",
        cursor: "pointer",
        border: sel ? "2px solid var(--ink2)" : "1px solid var(--border)"
      }, { type: "button", "aria-pressed": sel ? "true" : "false" });
      var top = el("div");
      txt(top, n + " · " + dayNameFn(d.date));
      btn.appendChild(top);
      var val = el("div", { color: pctColor(d.pct) });
      txt(val, pctText(d.pct));
      btn.appendChild(val);
      btn.addEventListener("click", (function (num) {
        return function () { o.onSelect(num); };
      })(n));
      grid.appendChild(btn);
    }
    wrap.appendChild(grid);
    if (o.selected === null || o.selected === undefined) {
      return wrap;
    }
    var day = o.big[o.selected - 1];
    if (!day) {
      return wrap;
    }
    var box = el("div", {
      border: "1px solid var(--border)",
      borderRadius: "10px",
      padding: "12px",
      marginTop: "8px",
      color: "var(--ink)"
    });
    var first = el("div", { fontSize: "13px", margin: "0" });
    if (typeof o.describe === "function") {
      txt(first, o.describe(day));
    } else {
      var line = dayNameFn(day.date) + ": " + (day.pct >= 0 ? "up " : "down ") + Math.abs(day.pct).toFixed(1) + "%";
      if (day.volx !== null && day.volx !== undefined) {
        line += ", with " + day.volx + " times the usual shares traded";
      }
      if (typeof day.note === "string") {
        line += " (" + day.note + ")";
      }
      txt(first, line);
    }
    box.appendChild(first);
    var heads = day.heads || [];
    if (heads.length === 0) {
      var none = el("p", { fontSize: "13px", margin: "8px 0 0", lineHeight: "1.5" });
      txt(none, o.emptyText || "No headline naming " + o.sym + " was found around that day.");
      box.appendChild(none);
    }
    for (var j = 0; j < heads.length; j++) {
      var head = heads[j];
      var title = el("div", { fontWeight: "bold", fontSize: "13px", margin: "8px 0 0" });
      txt(title, head.title);
      box.appendChild(title);
      var src = el("div", { fontSize: "12px", color: "var(--muted)" });
      txt(src, head.source);
      box.appendChild(src);
      if (head.url && head.url.indexOf("https://") === 0) {
        var link = el("a", { fontSize: "12px", color: "var(--ink2)" }, {
          href: head.url,
          target: "_blank",
          rel: "noopener noreferrer"
        });
        txt(link, "Read it");
        box.appendChild(link);
      }
      if (head.explain) {
        var open = o.openId === head.id;
        var eb = el("button", {
          minHeight: "44px",
          background: "var(--wash)",
          border: "1px solid var(--border)",
          borderRadius: "8px",
          fontSize: "12px",
          color: "var(--ink)",
          cursor: "pointer",
          marginTop: "6px"
        }, { type: "button", "aria-expanded": open ? "true" : "false" });
        txt(eb, open ? "Hide explanation" : "Explain");
        eb.addEventListener("click", (function (id) {
          return function () { o.onOpen(o.openId === id ? null : id); };
        })(head.id));
        box.appendChild(eb);
        if (open) {
          var ex = head.explain;
          if (ex.kid) {
            box.appendChild(h4("In simple words"));
            box.appendChild(p(ex.kid));
          }
          box.appendChild(h4("What this headline says"));
          box.appendChild(p(ex.says));
          box.appendChild(h4("Why it can matter"));
          box.appendChild(p(ex.why));
          var terms = ex.terms || [];
          if (terms.length > 0) {
            var ul = el("ul", { fontSize: "13px", margin: "0", lineHeight: "1.5", paddingLeft: "18px" });
            for (var t = 0; t < terms.length; t++) {
              var li = el("li");
              txt(li, terms[t].term + ": " + terms[t].meaning);
              ul.appendChild(li);
            }
            box.appendChild(ul);
          }
          var ai = el("div", { fontSize: "12px", color: "var(--muted)", marginTop: "6px" });
          txt(ai, "Written by AI (DeepSeek). It can be wrong. An explanation, not advice.");
          box.appendChild(ai);
        }
      }
    }
    var timed = typeof o.describe === "function";   // the last-session list is by time of day
    if (!timed || heads.length) {
      var note = el("div", { fontSize: "12px", color: "var(--muted)", marginTop: "8px" });
      txt(note, "News from around that " + (timed ? "time" : "day") + ". It is not proof that it caused the move.");
      box.appendChild(note);
    }
    wrap.appendChild(box);
    return wrap;
  }

  function h4(s) {
    var n = el("h4", { fontSize: "12px", color: "var(--ink2)", margin: "10px 0 2px" });
    txt(n, s);
    return n;
  }

  function p(s) {
    var n = el("p", { fontSize: "13px", margin: "0", lineHeight: "1.5" });
    txt(n, s);
    return n;
  }

  window.SixPanels = { months: months, bigDays: bigDays };
})();
