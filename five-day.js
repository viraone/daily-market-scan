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

    function dayName(s) {
        const d = new Date(s + "T12:00:00Z");
        const f = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", day: "numeric" });
        const parts = f.formatToParts(d);
        const wd = parts.find(p => p.type === "weekday").value;
        const dy = parts.find(p => p.type === "day").value;
        return wd + " " + dy;
    }

    function view(q, points, six, width, ref, onTimeline) {
        ensureCss();
        if (!q.week) {
            q.week = { mode: "line", span: 5, vwap: true, a20: false, a50: false, compare: false, selected: null, openId: null, picks: [] };
        }
        const sig = points.length + "|" + points[points.length - 1][0] + "|" + points[points.length - 1][1];
        const needBuild = !q.weekEl || q.weekWidth !== width || q.weekSix !== six || (sig !== q.weekSig && Date.now() - q.weekAt >= 30000 && !q.weekHover);
        if (!needBuild) return q.weekEl;
        {
            q.weekEl = el("div", { class: "fk-six" });
            q.weekWidth = width;
            q.weekSix = six;
            q.weekSig = sig;
            q.weekAt = Date.now();
            q.weekHover = false;
        }
        const root = q.weekEl;

        function render() {
            root.innerHTML = "";
            const all = FiveMath.rows(points);
            const controls = el("div", { style: { display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "12px" } });
            const group = () => controls.appendChild(el("div", { class: "fk-seg", style: { display: "flex", gap: "4px" } }));
            const modeBox = group(), spanBox = group(), toggleBox = group(), compareBox = group();
            const modes = ["Line", "Candles"];
            const spans = [["5 days", 5], ["2 days", 2], ["1 day", 1]];
            const toggles = [["Day's average", "vwap"]];
            if (six && six.days) {
                toggles.push(["20-day average", "a20"]);
                toggles.push(["50-day average", "a50"]);
            }
            if (six && six.week && six.week.compare && (six.week.compare.SPY || six.week.compare.SCHG)) {
                toggles.push(["Compare with market", "compare"]);
            }
            modes.forEach(m => {
                const b = el("button", { type: "button", "aria-pressed": q.week.mode === m.toLowerCase(), text: m, onclick: () => { q.week.mode = m.toLowerCase(); render(); } });
                modeBox.appendChild(b);
            });
            spans.forEach(([label, val]) => {
                const b = el("button", { type: "button", "aria-pressed": q.week.span === val, text: label, onclick: () => { q.week.span = val; render(); } });
                spanBox.appendChild(b);
            });
            toggles.forEach(([label, key]) => {
                const b = el("button", { type: "button", "aria-pressed": !!q.week[key], text: label, onclick: () => { q.week[key] = !q.week[key]; render(); } });
                (key === "compare" ? compareBox : toggleBox).appendChild(b);
            });
            group().appendChild(el("button", { type: "button", text: "24/7 timeline", onclick: () => onTimeline() }));
            if (!compareBox.childNodes.length) compareBox.remove();
            root.appendChild(controls);

            if (all.length < 2) {
                root.appendChild(el("p", { text: "No trades to show yet." }));
                return;
            }

            const { base, shown } = FiveParts.shownRows(all, q.week);
            const chartInput = FiveParts.chartInput(shown, q.week, six);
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
                    readout.appendChild(el("button", { type: "button", text: "Clear", style: { minHeight: "44px", marginLeft: "8px" }, onclick: () => { q.week.picks = []; render(); } }));
                }
            }
            updateReadout();

            const chartDiv = el("div", { style: { marginTop: "12px" } });
            root.appendChild(chartDiv);
            chartDiv.appendChild(SixChart.draw({
                days: shown,
                width: Math.max(280, width || 600),
                mode: q.week.mode,
                lines: chartInput.lines,
                percent: chartInput.percent,
                markers: chartInput.markers,
                picks: chartInput.picks,
                shade: chartInput.shade,
                labels: chartInput.labels,
                lineColor: chartInput.lineColor,
                selected: q.week.selected,
                ref: (q.week.span > 1 && q.week.mode === "line" && !chartInput.percent) ? ref : null,
                ariaLabel: q.sym + " price, last " + q.week.span + " trading days",
                onMarker: (n) => { q.week.selected = q.week.selected === n ? null : n; q.week.openId = null; render(); },
                onPick: (i) => {
                    if (q.week.picks.length === 2) {
                        q.week.picks = [shown[i][0]];
                    } else if (!q.week.picks.includes(shown[i][0])) {
                        q.week.picks.push(shown[i][0]);
                    }
                    render();
                },
                onHover: (i) => {
                    q.weekHover = i !== null;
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

            const stats = FiveParts.stats(base);
            const statsGrid = el("div", { class: "fk-cstats", style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px,1fr))", gap: "8px", marginTop: "12px" } });
            function statBox(label, value, color) {
                const b = el("b", { text: value, style: color ? { color: color } : {} });
                return el("div", { children: [el("small", { text: label, style: { display: "block", fontSize: "11.5px", color: "var(--muted)" } }), b] });
            }
            statsGrid.appendChild(statBox("High in view", "$" + stats.high.toFixed(2)));
            statsGrid.appendChild(statBox("Low in view", "$" + stats.low.toFixed(2)));
            const changeColor = stats.change >= 0 ? "var(--up,#178a3a)" : "var(--down,#c0392b)";
            statsGrid.appendChild(statBox("Change in view", (stats.change >= 0 ? "+" : "") + stats.change.toFixed(1) + "%", changeColor));
            statsGrid.appendChild(statBox("Shares traded in view", fmtVol(stats.volume)));
            root.appendChild(statsGrid);

            if (six && six.week && six.week.days.length) {
                const todayKey = FiveMath.dayKey(Date.now() / 1000);
                const bigDays = six.week.days.map(d => d.date === todayKey ? { ...d, note: "today" } : d);
                root.appendChild(el("div", { style: { marginTop: "12px" }, children: [SixPanels.bigDays({ sym: q.sym, title: "Day by day", big: bigDays, selected: q.week.selected, openId: q.week.openId, dayName: dayName, onSelect: (n) => { q.week.selected = q.week.selected === n ? null : n; q.week.openId = null; render(); }, onOpen: (id) => { q.week.openId = id; render(); } })] }));
            } else {
                root.appendChild(el("div", { text: "Day by day details load in a moment.", style: { fontSize: "12px", color: "var(--muted)", marginTop: "12px" } }));
            }

            root.appendChild(el("div", { class: "fk-note", text: "Trades from all sessions, with nights and weekends closed up. Grey bands are before and after hours. Day by day uses official closing prices.", style: { fontSize: "12px", color: "var(--muted)", marginTop: "12px" } }));
        }

        render();
        return root;
    }

    window.FiveDay = { view };
})();
