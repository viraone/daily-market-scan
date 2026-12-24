(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let clipCounter = 0;

  function el(tag, attrs) {
    const e = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) {
          e.setAttribute(k, attrs[k]);
        }
      }
    }
    return e;
  }

  function draw(o) {
    const days = o.days;
    const width = o.width;
    const H = 260;
    const gutter = 52;
    const top = 12;
    const plotBottom = 190;
    const volTop = 198;
    const volBottom = 240;
    const monthY = 256;

    const ariaLabel = o.ariaLabel || ("Daily prices for the last " + days.length + " trading days");
    const svg = el("svg", {
      width: width,
      height: H,
      viewBox: "0 0 " + width + " " + H,
      role: "img",
      "aria-label": ariaLabel,
      style: "display:block;max-width:100%;height:auto;touch-action:manipulation;cursor:crosshair"
    });

    function x(i) {
      return 4 + (i + 0.5) * (width - 56) / days.length;
    }

    const slot = (width - 56) / days.length;
    const percent = o.percent;
    const isPercent = percent !== null && percent !== undefined;

    let yMin, yMax;
    if (isPercent) {
      let mn = 0, mx = 0;
      for (const p of percent) {
        for (const v of p.values) {
          if (v !== null && v !== undefined) {
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
        }
      }
      yMin = mn;
      yMax = mx;
    } else {
      let mn = Infinity, mx = -Infinity;
      if (o.mode === "candles") {
        for (const d of days) {
          if (d[3] < mn) mn = d[3];
          if (d[2] > mx) mx = d[2];
        }
      } else {
        for (const d of days) {
          if (d[4] < mn) mn = d[4];
          if (d[4] > mx) mx = d[4];
        }
      }
      for (const ln of o.lines) {
        for (const v of ln.values) {
          if (v !== null && v !== undefined) {
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
        }
      }
      yMin = mn;
      yMax = mx;
    }

    if (!isPercent && o.ref) {
      if (o.ref.value < yMin) yMin = o.ref.value;
      if (o.ref.value > yMax) yMax = o.ref.value;
    }

    if (yMax === yMin) {
      yMin -= 1;
      yMax += 1;
    }
    const pad = (yMax - yMin) * 0.06;
    yMin -= pad;
    yMax += pad;

    function y(v) {
      return top + (1 - (v - yMin) / (yMax - yMin)) * (plotBottom - top);
    }

    // Gridlines
    const gridCount = 4;
    for (let g = 0; g <= gridCount; g++) {
      const val = yMin + (yMax - yMin) * (g / gridCount);
      const gy = y(val);
      svg.appendChild(el("line", {
        x1: 4, y1: gy, x2: width - gutter, y2: gy,
        stroke: "var(--grid)", "stroke-width": 1
      }));
      const label = el("text", {
        x: width - gutter + 4, y: gy + 4,
        "font-size": 11, fill: "var(--muted)"
      });
      if (isPercent) {
        const sign = val > 0 ? "+" : "";
        label.textContent = sign + Math.round(val) + "%";
      } else {
        label.textContent = "$" + val.toFixed(2);
      }
      svg.appendChild(label);
    }

    if (isPercent) {
      const zy = y(0);
      svg.appendChild(el("line", {
        x1: 4, y1: zy, x2: width - gutter, y2: zy,
        stroke: "var(--axis)", "stroke-width": 1.5
      }));
    }

    // Shade rects behind price
    if (o.shade) {
      let runStart = -1;
      for (let i = 0; i < days.length; i++) {
        if (o.shade[i]) {
          if (runStart === -1) runStart = i;
        } else {
          if (runStart !== -1) {
            const rx = x(runStart) - slot / 2;
            const rw = (i - runStart) * slot;
            svg.appendChild(el("rect", {
              x: rx, y: top, width: rw, height: volBottom - top,
              fill: "var(--wash)"
            }));
            runStart = -1;
          }
        }
      }
      if (runStart !== -1) {
        const rx = x(runStart) - slot / 2;
        const rw = (days.length - runStart) * slot;
        svg.appendChild(el("rect", {
          x: rx, y: top, width: rw, height: volBottom - top,
          fill: "var(--wash)"
        }));
      }
    }

    // Picks rect behind price
    const picks = o.picks || [];
    if (picks.length === 2) {
      const x1 = x(picks[0]);
      const x2 = x(picks[1]);
      const rx = Math.min(x1, x2);
      const rw = Math.abs(x2 - x1);
      svg.appendChild(el("rect", {
        x: rx, y: top, width: rw, height: volBottom - top,
        fill: "var(--wash)"
      }));
    }

    // Price drawing
    if (isPercent) {
      for (const p of percent) {
        let d = "";
        let started = false;
        for (let i = 0; i < days.length; i++) {
          const v = p.values[i];
          if (v === null || v === undefined) { started = false; continue; }   // leave a gap
          const px = x(i);
          const py = y(v);
          if (!started) {
            d += "M" + px + " " + py;
            started = true;
          } else {
            d += " L" + px + " " + py;
          }
        }
        if (d) {
          svg.appendChild(el("path", {
            d: d, stroke: p.color, "stroke-width": p.width || 1.8,
            fill: "none", "stroke-dasharray": p.dash || ""
          }));
        }
      }
    } else if (o.mode === "line") {
      let d = "";
      let started = false;
      for (let i = 0; i < days.length; i++) {
        const v = days[i][4];
        if (v === null || v === undefined) {
          started = false;
          continue;
        }
        const px = x(i);
        const py = y(v);
        if (!started) {
          d += "M" + px + " " + py;
          started = true;
        } else {
          d += " L" + px + " " + py;
        }
      }
      const lineColor = o.lineColor || "var(--ink)";
      if (o.ref) {
        const refY = y(o.ref.value);
        const idUp = "clip-up-" + (++clipCounter);
        const idDown = "clip-down-" + (++clipCounter);
        const defs = el("defs");
        const cpUp = el("clipPath", { id: idUp });
        cpUp.appendChild(el("rect", { x: 0, y: 0, width: width, height: refY }));
        defs.appendChild(cpUp);
        const cpDown = el("clipPath", { id: idDown });
        cpDown.appendChild(el("rect", { x: 0, y: refY, width: width, height: H - refY }));
        defs.appendChild(cpDown);
        svg.appendChild(defs);
        svg.appendChild(el("path", {
          d: d, stroke: "var(--up,#178a3a)", "stroke-width": 2, fill: "none",
          "clip-path": "url(#" + idUp + ")"
        }));
        svg.appendChild(el("path", {
          d: d, stroke: "var(--down,#c0392b)", "stroke-width": 2, fill: "none",
          "clip-path": "url(#" + idDown + ")"
        }));
      } else {
        svg.appendChild(el("path", {
          d: d, stroke: lineColor, "stroke-width": 2, fill: "none"
        }));
      }
    } else {
      // candles
      for (let i = 0; i < days.length; i++) {
        const d = days[i];
        const open = d[1], high = d[2], low = d[3], close = d[4];
        const up = close >= open;
        const color = up ? "var(--up,#178a3a)" : "var(--down,#c0392b)";
        const px = x(i);
        svg.appendChild(el("line", {
          x1: px, y1: y(high), x2: px, y2: y(low),
          stroke: color, "stroke-width": 1
        }));
        const bodyTop = y(Math.max(open, close));
        const bodyBot = y(Math.min(open, close));
        const bh = Math.max(1, bodyBot - bodyTop);
        const bw = Math.max(1, slot * 0.65);
        svg.appendChild(el("rect", {
          x: px - bw / 2, y: bodyTop, width: bw, height: bh,
          fill: color
        }));
      }
    }

    // Average lines
    if (!isPercent) {
      for (const ln of o.lines) {
        let ld = "";
        let started = false;
        for (let i = 0; i < days.length; i++) {
          const v = ln.values[i];
          if (v === null || v === undefined) { started = false; continue; }   // leave a gap
          const px = x(i);
          const py = y(v);
          if (!started) {
            ld += "M" + px + " " + py;
            started = true;
          } else {
            ld += " L" + px + " " + py;
          }
        }
        if (ld) {
          svg.appendChild(el("path", {
            d: ld, stroke: ln.color, "stroke-width": 1.8,
            fill: "none", "stroke-dasharray": ln.dash || ""
          }));
        }
      }
    }

    // Volume
    let maxVol = 0;
    for (const d of days) {
      if (d[5] > maxVol) maxVol = d[5];
    }
    if (maxVol === 0) maxVol = 1;
    for (let i = 0; i < days.length; i++) {
      const d = days[i];
      const up = d[4] >= d[1];
      const color = up ? "var(--up,#178a3a)" : "var(--down,#c0392b)";
      const vh = (d[5] / maxVol) * 42;
      const px = x(i);
      const bw = Math.max(1, slot * 0.65);
      svg.appendChild(el("rect", {
        x: px - bw / 2, y: volBottom - vh, width: bw, height: vh,
        fill: color, opacity: 0.45
      }));
    }

    // Labels
    if (o.labels) {
      for (const lbl of o.labels) {
        const px = x(lbl.i) - slot / 2;
        if (lbl.i !== 0) {
          svg.appendChild(el("line", {
            x1: px, y1: top, x2: px, y2: volBottom,
            stroke: "var(--grid)", "stroke-width": 1
          }));
        }
        const t = el("text", {
          x: px, y: monthY, "font-size": 11, fill: "var(--muted)",
          "text-anchor": "start"
        });
        t.textContent = lbl.text;
        svg.appendChild(t);
      }
    } else {
      let prevMonth = null;
      for (let i = 0; i < days.length; i++) {
        const dateStr = days[i][0];
        const month = dateStr.substring(5, 7);
        if (prevMonth !== null && month !== prevMonth) {
          const px = x(i);
          svg.appendChild(el("line", {
            x1: px, y1: top, x2: px, y2: volBottom,
            stroke: "var(--grid)", "stroke-width": 1
          }));
          const t = el("text", {
            x: px, y: monthY, "font-size": 11, fill: "var(--muted)",
            "text-anchor": "middle"
          });
          t.textContent = MONTHS[parseInt(month, 10) - 1];
          svg.appendChild(t);
        }
        prevMonth = month;
      }
    }

    // Ref line
    if (!isPercent && o.ref) {
      const refY = y(o.ref.value);
      svg.appendChild(el("line", {
        x1: 4, y1: refY, x2: width - gutter, y2: refY,
        stroke: "var(--muted)", "stroke-dasharray": "4 4", "stroke-width": 1
      }));
      const rt = el("text", {
        x: 4, y: refY - 4, "font-size": 11, fill: "var(--muted)"
      });
      rt.textContent = o.ref.label;
      svg.appendChild(rt);
    }

    // Picks lines
    for (const pi of picks) {
      const px = x(pi);
      svg.appendChild(el("line", {
        x1: px, y1: top, x2: px, y2: volBottom,
        stroke: "var(--ink)", "stroke-dasharray": "4 3", "stroke-width": 1
      }));
    }

    // Hover line
    const hoverLine = el("line", {
      x1: 0, y1: top, x2: 0, y2: volBottom,
      stroke: "var(--muted)", "stroke-width": 1, visibility: "hidden"
    });
    svg.appendChild(hoverLine);

    // Markers
    if (!isPercent && o.markers) {
      for (const m of o.markers) {
        const i = m.i;
        const d = days[i];
        const color = m.up ? "var(--up,#178a3a)" : "var(--down,#c0392b)";
        const px = x(i);
        const py = y(d[4]);
        const r = (m.n === o.selected) ? 11 : 8;
        const g = el("g", { cursor: "pointer" });
        g.appendChild(el("circle", {
          cx: px, cy: py, r: r, fill: color,
          stroke: "var(--surface)", "stroke-width": 2
        }));
        const txt = el("text", {
          x: px, y: py + 4, "font-size": 11, "font-weight": "bold",
          fill: "white", "text-anchor": "middle"
        });
        txt.textContent = m.n;
        g.appendChild(txt);
        g.addEventListener("click", function (ev) {
          ev.stopPropagation();
          if (o.onMarker) o.onMarker(m.n);
        });
        svg.appendChild(g);
      }
    }

    // Interaction
    function nearestIndex(clientX) {
      const rect = svg.getBoundingClientRect();
      const scale = width / rect.width;
      const sx = (clientX - rect.left) * scale;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < days.length; i++) {
        const dist = Math.abs(x(i) - sx);
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
        }
      }
      return best;
    }

    svg.addEventListener("pointermove", function (ev) {
      const i = nearestIndex(ev.clientX);
      const px = x(i);
      hoverLine.setAttribute("x1", px);
      hoverLine.setAttribute("x2", px);
      hoverLine.setAttribute("visibility", "visible");
      if (o.onHover) o.onHover(i);
    });

    svg.addEventListener("pointerleave", function () {
      hoverLine.setAttribute("visibility", "hidden");
      if (o.onHover) o.onHover(null);
    });

    svg.addEventListener("click", function (ev) {
      const i = nearestIndex(ev.clientX);
      if (o.onPick) o.onPick(i);
    });

    return svg;
  }

  window.SixChart = { draw };
})();
