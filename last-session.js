(function () {
    "use strict";

    function el(tag, attrs, children) {
        const node = document.createElement(tag);
        if (attrs && attrs.children) { children = attrs.children; }
        if (attrs) {
            for (const key in attrs) {
                if (key === "children") continue;
                if (key === "class") node.className = attrs[key];
                else if (key === "text") node.textContent = attrs[key];
                else if (key.startsWith("on") && typeof attrs[key] === "function") {
                    node.addEventListener(key.slice(2).toLowerCase(), attrs[key]);
                } else if (key === "style" && typeof attrs[key] === "object") {
                    Object.assign(node.style, attrs[key]);
                } else if (key === "aria-pressed") {
                    node.setAttribute("aria-pressed", String(attrs[key]));
                } else {
                    node.setAttribute(key, attrs[key]);
                }
            }
        }
        if (children) {
            for (const child of children) {
                if (child) node.appendChild(child);
            }
        }
        return node;
    }

    function ensureCss() {
        if (document.getElementById("six-css")) return;
        const style = document.createElement("style");
        style.id = "six-css";
        style.textContent = ".fk-six .fk-seg{flex-wrap:wrap}.fk-six .fk-seg button{min-height:44px}.fk-six svg{width:100%}";
        document.head.appendChild(style);
    }

    function fmtVol(v) {
        if (v >= 1e9) return (v / 1e9).toFixed(1) + "B";
        if (v >= 1e6) return (v / 1e6).toFixed(1) + "M";
        if (v >= 1e3) return (v / 1e3).toFixed(1) + "K";
        return String(v);
    }

    function view(q, points, prevClose, six, width, onTimeline) {
        ensureCss();
        if (!q.day) {
            q.day = { mode: "line", span: "all", vwap: true, a20: false, a50: false, compare: false, selected: null, openId: null, picks: [] };
        }
        const sig = points.length + "|" + points[points.length - 1][0] + "|" + points[points.length - 1][1];
        const needBuild = !q.dayEl || q.dayWidth !== width || q.daySix !== six || (sig !== q.daySig && Date.now() - q.dayAt >= 10000 && !q.dayHover);
        if (!needBuild) return q.dayEl;
        {
            q.dayEl = el("div", { class: "fk-six" });
            q.dayWidth = width;
            q.daySix = six;
            q.daySig = sig;
            q.dayAt = Date.now();
            q.dayHover = false;
        }
        const root = q.dayEl;

        function render() {
            root.innerHTML = "";
            const all = FiveMath.rows(points);
            const controls = el("div", { style: { display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "12px" } });
            const group = () => controls.appendChild(el("div", { class: "fk-seg", style: { display: "flex", gap: "4px" } }));
            const modeBox = group(), spanBox = group(), toggleBox = group(), compareBox = group();
            const modes = ["Line", "Candles"];
            const spans = [["Whole session", "all"], ["Market hours", "market"]];
            const toggles = [["Day's average", "vwap"]];
            if (six && six.days) {
                toggles.push(["20-day average", "a20"]);
                toggles.push(["50-day average", "a50"]);
            }
            if (prevClose && six && six.compare && six.week && six.week.compare && (six.week.compare.SPY || six.week.compare.SCHG)) {
                toggles.push(["Compare with market", "compare"]);
            }
            modes.forEach(m => {
                const b = el("button", { type: "button", "aria-pressed": q.day.mode === m.toLowerCase(), text: m, onclick: () => { q.day.mode = m.toLowerCase(); render(); } });
                modeBox.appendChild(b);
            });
            spans.forEach(([label, val]) => {
                const b = el("button", { type: "button", "aria-pressed": q.day.span === val, text: label, onclick: () => { q.day.span = val; render(); } });
                spanBox.appendChild(b);
            });
            toggles.forEach(([label, key]) => {
                const b = el("button", { type: "button", "aria-pressed": !!q.day[key], text: label, onclick: () => { q.day[key] = !q.day[key]; render(); } });
                (key === "compare" ? compareBox : toggleBox).appendChild(b);
            });
            group().appendChild(el("button", { type: "button", text: "24/7 timeline", onclick: () => onTimeline() }));
            if (!compareBox.childNodes.length) compareBox.remove();
            root.appendChild(controls);

            if (all.length < 2) {
                root.appendChild(el("p", { text: "No trades to show yet." }));
                return;
            }

            const { base, shown } = LastParts.viewRows(all, q.day);
            if (shown.length < 2) { root.appendChild(el("p", { text: "No trades in market hours yet." })); return; }
            const date = FiveMath.dayKey(all[all.length - 1][0]);
            const day = six && six.week && six.week.days ? six.week.days.find(d => d.date === date) : undefined;
            const heads = day ? day.heads : [];
            const items = LastParts.moves(all, prevClose, heads);
            if (prevClose) { const p = (all[all.length - 1][4] / prevClose - 1) * 100; items.push({ date: "Whole day", pct: p, t: Infinity, line: "Everything since the last close: " + (p >= 0 ? "up " : "down ") + Math.abs(p).toFixed(1) + "%", heads: heads }); }
            const chartInput = LastParts.chartInput(shown, q.day, six, prevClose, items);
            const legend = chartInput.legend || [];
            const legendDiv = el("div", { style: { fontSize: "12px", color: "var(--ink2)", marginTop: "12px", display: "flex", flexWrap: "wrap", gap: "8px" } });
            legend.forEach(item => {
                const swatch = el("span", { style: { display: "inline-block", width: "14px", height: "0", borderTop: "2px " + (item.dash === "" ? "solid" : item.dash === "7 4" || item.dash === "6 4" ? "dashed" : "dotted") + " " + item.color, marginRight: "4px" } });
                legendDiv.appendChild(el("span", { style: { display: "inline-flex", alignItems: "center" }, children: [swatch, el("span", { text: item.text })] }));
            });
            root.appendChild(legendDiv);

            const readout = el("div", { "aria-live": "polite", style: { fontSize: "13px", color: "var(--ink)", minHeight: "20px", marginTop: "12px" } });
            function updateReadout() {
                readout.innerHTML = "";
                const at = chartInput.picks;
                if (at.length === 0) {
                    readout.textContent = "Tap two points on the chart to compare them.";
                } else if (at.length === 1) {
                    const row = shown[at[0]];
                    readout.textContent = FiveMath.timeLabel(row[0]) + " picked at $" + row[4].toFixed(2) + ". Tap another point.";
                } else {
                    const r1 = shown[at[0]];
                    const r2 = shown[at[1]];
                    const from = r1[0] < r2[0] ? r1 : r2;
                    const to = r1[0] < r2[0] ? r2 : r1;
                    const diff = to[4] - from[4];
                    const pct = (diff / from[4]) * 100;
                    const dir = diff >= 0 ? "up" : "down";
                    const sign = diff >= 0 ? "+" : "-";
                    readout.textContent = FiveMath.timeLabel(from[0]) + " to " + FiveMath.timeLabel(to[0]) + ": " + dir + " " + Math.abs(pct).toFixed(1) + "% (" + sign + "$" + Math.abs(diff).toFixed(2) + ")";
                    readout.appendChild(el("button", { type: "button", text: "Clear", style: { minHeight: "44px", marginLeft: "8px" }, onclick: () => { q.day.picks = []; render(); } }));
                }
            }
            updateReadout();

            const chartDiv = el("div", { style: { marginTop: "12px" } });
            root.appendChild(chartDiv);
            chartDiv.appendChild(SixChart.draw({
                days: shown,
                width: Math.max(280, width || 600),
                mode: q.day.mode,
                lines: chartInput.lines,
                percent: chartInput.percent,
                markers: chartInput.markers,
                picks: chartInput.picks,
                shade: chartInput.shade,
                labels: chartInput.labels,
                lineColor: chartInput.lineColor,
                selected: q.day.selected,
                ref: (q.day.mode === "line" && !chartInput.percent && prevClose) ? { value: prevClose, label: "prev close $" + prevClose.toFixed(2) } : null,
                ariaLabel: q.sym + " price, last session",
                onMarker: (n) => { q.day.selected = q.day.selected === n ? null : n; q.day.openId = null; render(); },
                onPick: (i) => {
                    if (q.day.picks.length === 2) {
                        q.day.picks = [shown[i][0]];
                    } else if (!q.day.picks.includes(shown[i][0])) {
                        q.day.picks.push(shown[i][0]);
                    }
                    render();
                },
                onHover: (i) => {
                    q.dayHover = i !== null;
                    if (i !== null) {
                        const row = shown[i];
                        let txt = FiveMath.timeLabel(row[0]) + ": $" + row[4].toFixed(2) + ", " + fmtVol(row[5]) + " shares";
                        if (row[6]) txt += " (before or after hours)";
                        readout.textContent = txt;
                    } else {
                        updateReadout();
                    }
                }
            }));
            root.appendChild(readout);

            const stats = LastParts.stats(base, prevClose);
            const statsGrid = el("div", { class: "fk-cstats", style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px,1fr))", gap: "8px", marginTop: "12px" } });
            function statBox(label, value, color) {
                const b = el("b", { text: value, style: color ? { color: color } : {} });
                return el("div", { children: [el("small", { text: label, style: { display: "block", fontSize: "11.5px", color: "var(--muted)" } }), b] });
            }
            statsGrid.appendChild(statBox("Open", stats.open === null ? "not yet" : "$" + stats.open.toFixed(2)));
            statsGrid.appendChild(statBox("High", "$" + stats.high.toFixed(2)));
            statsGrid.appendChild(statBox("Low", "$" + stats.low.toFixed(2)));
            const changeColor = stats.change >= 0 ? "var(--up,#178a3a)" : "var(--down,#c0392b)";
            statsGrid.appendChild(statBox("Change from last close", stats.change === null ? "-" : (stats.change >= 0 ? "+" : "") + stats.change.toFixed(1) + "%", changeColor));
            statsGrid.appendChild(statBox("Shares traded", fmtVol(stats.volume)));
            root.appendChild(statsGrid);

            const hours = LastParts.hours(all);
            if (hours.length) root.appendChild(el("div", { style: { marginTop: "12px" }, children: [SixPanels.months(hours, { title: "Hour by hour", name: h => h.name, soFar: false })] }));
            if (items.length) root.appendChild(el("div", { style: { marginTop: "12px" }, children: [SixPanels.bigDays({ sym: q.sym, title: "Biggest moves this session", big: items, selected: q.day.selected, openId: q.day.openId, dayName: s => s, describe: it => it.line, emptyText: "No headline found around that time.", onSelect: (n) => { q.day.selected = q.day.selected === n ? null : n; q.day.openId = null; render(); }, onOpen: (id) => { q.day.openId = id; render(); } })] }));

            root.appendChild(el("div", { class: "fk-note", text: "The newest session, with trades from all hours. Grey bands are before and after hours. 20 and 50-day averages use official closing prices.", style: { fontSize: "12px", color: "var(--muted)", marginTop: "12px" } }));
        }

        render();
        return root;
    }

    window.LastSession = { view };
})();
