(function () {
    "use strict";
    const M = typeof window !== "undefined" && window.FiveMath ? window.FiveMath : require("./five-day-math.js");
    const F = typeof window !== "undefined" && window.FiveParts ? window.FiveParts : require("./five-day-parts.js");

    const pacificTimeFormatter = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        hour: "numeric",
        minute: "numeric",
        hour12: true
    });

    function clockName(t) {
        const parts = pacificTimeFormatter.formatToParts(new Date(t * 1000));
        let hour = "";
        let minute = "";
        let dayPeriod = "";
        for (const p of parts) {
            if (p.type === "hour") hour = p.value;
            if (p.type === "minute") minute = p.value;
            if (p.type === "dayPeriod") dayPeriod = p.value;
        }
        if (minute === "00") {
            return hour + " " + dayPeriod;
        }
        return hour + ":" + minute + " " + dayPeriod;
    }

    function pctText(pct) {
        const dir = pct >= 0 ? "up" : "down";
        return dir + " " + Math.abs(pct).toFixed(1) + "%";
    }

    function volText(v) {
        if (v >= 1e9) return (v / 1e9).toFixed(1) + "B";
        if (v >= 1e6) return (v / 1e6).toFixed(1) + "M";
        if (v >= 1e3) return (v / 1e3).toFixed(0) + "K";
        return String(v);
    }

    function viewRows(all, state) {
        const base = state.span === "market" ? all.filter(r => r[6] === 0) : all;
        const shown = state.mode === "candles" ? M.bucket(base, 900) : base;
        return { base: base, shown: shown };
    }

    function hours(all) {
        const reg = all.filter(r => r[6] === 0);
        if (reg.length === 0) return [];
        const groups = [];
        let cur = null;
        let curKey = null;
        for (const r of reg) {
            const key = Math.floor(r[0] / 3600);
            if (cur === null || key !== curKey) {
                if (cur !== null) groups.push(cur);
                cur = { first: r, last: r };
                curKey = key;
            } else {
                cur.last = r;
            }
        }
        if (cur !== null) groups.push(cur);
        const result = [];
        for (let i = 0; i < groups.length; i++) {
            const g = groups[i];
            let pct;
            if (i === 0) {
                pct = (g.last[4] / g.first[1] - 1) * 100;
            } else {
                pct = (g.last[4] / groups[i - 1].last[4] - 1) * 100;
            }
            result.push({ name: clockName(g.first[0]), pct: pct });
        }
        return result;
    }

    function moves(all, prevClose, heads) {
        const reg = all.filter(r => r[6] === 0);
        if (reg.length === 0 || !prevClose) return [];
        const items = [];
        const hList = heads || [];
        const first = reg[0];
        const pctA = (first[1] / prevClose - 1) * 100;
        const lineA = "From the last close to the opening price: " + pctText(pctA);
        const headsA = hList.filter(h => Date.parse(h.at) / 1000 < first[0]).slice(0, 3);
        items.push({ date: "Before the open", pct: pctA, t: first[0], line: lineA, heads: headsA });

        const windows = [];
        let cur = null;
        let curKey = null;
        for (const r of reg) {
            const key = Math.floor(r[0] / 1800);
            if (cur === null || key !== curKey) {
                if (cur !== null) windows.push(cur);
                cur = { first: r, last: r, volume: r[5] };
                curKey = key;
            } else {
                cur.last = r;
                cur.volume += r[5];
            }
        }
        if (cur !== null) windows.push(cur);

        const scored = [];
        for (let i = 0; i < windows.length; i++) {
            const w = windows[i];
            let pct;
            if (i === 0) {
                pct = (w.last[4] / w.first[1] - 1) * 100;
            } else {
                pct = (w.last[4] / windows[i - 1].last[4] - 1) * 100;
            }
            if (pct === 0) continue;
            scored.push({ w: w, pct: pct });
        }
        scored.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
        const top4 = scored.slice(0, 4);
        top4.sort((a, b) => a.w.first[0] - b.w.first[0]);
        for (const s of top4) {
            const w = s.w;
            const startT = Math.floor(w.first[0] / 1800) * 1800;
            const endT = startT + 1800;
            const name = clockName(startT);
            const endName = clockName(endT);
            const line = name + " to " + endName + ": " + pctText(s.pct) + ", " + volText(w.volume) + " shares traded";
            const headsB = hList.filter(h => {
                const at = Date.parse(h.at) / 1000;
                return at >= startT - 3600 && at < startT + 1800;
            }).slice(0, 3);
            items.push({ date: name, pct: s.pct, t: w.last[0], line: line, heads: headsB });
        }

        const lastRegT = reg[reg.length - 1][0];
        const lastRegClose = reg[reg.length - 1][4];
        const extAfter = all.filter(r => r[6] === 1 && r[0] > lastRegT);
        if (extAfter.length > 0) {
            const lastExt = extAfter[extAfter.length - 1];
            const pctC = (lastExt[4] / lastRegClose - 1) * 100;
            const lineC = "From the closing price to the latest trade: " + pctText(pctC);
            const headsC = hList.filter(h => Date.parse(h.at) / 1000 >= lastRegT).slice(0, 3);
            items.push({ date: "After the close", pct: pctC, t: lastExt[0], line: lineC, heads: headsC });
        }

        return items;
    }

    function stats(base, prevClose) {
        if (!base || base.length === 0) return null;
        const reg = base.filter(r => r[6] === 0);
        const open = reg.length > 0 ? reg[0][1] : null;
        let high = -Infinity;
        let low = Infinity;
        let volume = 0;
        for (const r of base) {
            if (r[2] > high) high = r[2];
            if (r[3] < low) low = r[3];
            volume += r[5];
        }
        const lastClose = base[base.length - 1][4];
        const change = prevClose ? (lastClose / prevClose - 1) * 100 : null;
        return { open: open, high: high, low: low, change: change, volume: volume };
    }

    function chartInput(shown, state, six, prevClose, items) {
        const r = F.chartInput(shown, { mode: state.mode, span: 1, vwap: state.vwap, a20: state.a20, a50: state.a50, compare: false, picks: state.picks }, six && six.days ? { days: six.days } : undefined);
        r.markers = [];
        const markerMap = {};
        for (let pos = 0; pos < items.length; pos++) {
            const item = items[pos];
            const n = pos + 1;
            let idx = -1;
            for (let i = 0; i < shown.length; i++) {
                if (shown[i][0] <= item.t) idx = i;
                else break;
            }
            if (idx === -1 || item.t > shown[shown.length - 1][0] + 900) continue;   // not in this view
            markerMap[idx] = { i: idx, n: n, up: item.pct >= 0 };
        }
        const keys = Object.keys(markerMap).map(Number).sort((a, b) => a - b);
        for (const k of keys) r.markers.push(markerMap[k]);

        r.percent = null;
        if (state.compare && six && six.week && six.week.compare && prevClose && shown.length > 0) {
            const date = M.dayKey(shown[shown.length - 1][0]);
            const stockValues = shown.map(row => (row[4] / prevClose - 1) * 100);
            const series = [{ values: stockValues, color: "var(--ink)", dash: "", width: 2.5, name: null }];
            const syms = ["SPY", "SCHG"];
            for (const sym of syms) {
                const weekData = six.week.compare[sym];
                const compareData = six.compare && six.compare[sym];
                if (!weekData || !compareData) continue;
                let base = null;
                for (const entry of compareData) {
                    if (entry[0] < date) base = entry[1];
                }
                if (base === null) continue;
                const values = shown.map(row => {
                    const t = row[0];
                    let lastClose = null;
                    for (const pair of weekData) {
                        if (pair[0] <= t) lastClose = pair[1];
                        else break;
                    }
                    if (lastClose === null) return null;
                    return (lastClose / base - 1) * 100;
                });
                const name = sym === "SPY" ? "S&P 500" : "SCHG (large growth stocks)";
                const color = sym === "SPY" ? "var(--s1)" : "var(--s2)";
                const dash = sym === "SPY" ? "" : "6 4";
                series.push({ values: values, color: color, dash: dash, width: 1.8, name: name });
            }
            r.percent = series;
            r.lines = [];
            r.legend = [];
            for (const s of series) {
                const lastVal = s.values.filter(v => v !== null).pop();
                let name = s.name === null ? "this stock" : s.name;
                let text = name + " ";
                if (lastVal !== undefined) {
                    const sign = lastVal >= 0 ? "+" : "";
                    text += sign + lastVal.toFixed(1) + "%";
                }
                r.legend.push({ text: text, color: s.color, dash: s.dash });
            }
        }
        return r;
    }

    const api = { viewRows, moves, hours, stats, chartInput };
    if (typeof window !== "undefined") window.LastParts = api;
    if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
