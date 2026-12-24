(function () {
    "use strict";
    const M = typeof window !== "undefined" && window.FiveMath ? window.FiveMath : require("./five-day-math.js");
    const S = typeof window !== "undefined" && window.SixMath ? window.SixMath : require("./six-month-math.js");

    function shownRows(all, state) {
        const base = M.lastDays(all, state.span);
        const shown = state.mode === "candles" ? M.bucket(base, 1800) : base;
        return { base: base, shown: shown };
    }

    function chartInput(shown, state, six) {
        const compareMode = state.compare && six && six.week && six.week.compare;
        let lines = [];
        let legend = [];
        let percent = null;

        if (!compareMode) {
            if (state.vwap) {
                const vwapValues = M.vwap(shown);
                if (vwapValues.some(v => v !== null)) {
                    lines.push({ values: vwapValues, color: "var(--s1)", dash: "" });
                }
            }
            if (state.a20 && six && six.days) {
                const avg = S.average(six.days, 20).slice(-1)[0];   // the newest daily average
                if (avg !== null && avg !== undefined) {
                    const values = shown.map(() => avg);
                    lines.push({ values: values, color: "var(--s2)", dash: "7 4" });
                }
            }
            if (state.a50 && six && six.days) {
                const avg = S.average(six.days, 50).slice(-1)[0];   // the newest daily average
                if (avg !== null && avg !== undefined) {
                    const values = shown.map(() => avg);
                    lines.push({ values: values, color: "var(--ink2)", dash: "2 3" });
                }
            }
            for (const line of lines) {
                let text = "";
                if (line.dash === "") {
                    text = "Day's average";
                } else if (line.dash === "7 4") {
                    text = "20-day average";
                } else if (line.dash === "2 3") {
                    text = "50-day average";
                }
                const lastVal = line.values.filter(v => v !== null).pop();
                if (lastVal !== undefined) {
                    text += " $" + lastVal.toFixed(2);
                }
                legend.push({ text: text, color: line.color, dash: line.dash });
            }
        } else {
            const times = shown.map(r => r[0]);
            const stockSeries = {
                values: S.percentFrom(shown.map(r => [r[0], r[4]]), times),
                color: "var(--ink)",
                dash: "",
                width: 2.5,
                name: null
            };
            percent = [stockSeries];
            if (six.week.compare.SPY) {
                percent.push({
                    values: S.percentFrom(six.week.compare.SPY, times),
                    color: "var(--s1)",
                    dash: "",
                    width: 1.8,
                    name: "S&P 500"
                });
            }
            if (six.week.compare.SCHG) {
                percent.push({
                    values: S.percentFrom(six.week.compare.SCHG, times),
                    color: "var(--s2)",
                    dash: "6 4",
                    width: 1.8,
                    name: "SCHG (large growth stocks)"
                });
            }
            for (const series of percent) {
                const lastVal = series.values.filter(v => v !== null).pop();
                let name = series.name === null ? "this stock" : series.name;
                let text = name + " ";
                if (lastVal !== undefined) {
                    const sign = lastVal >= 0 ? "+" : "";
                    text += sign + lastVal.toFixed(1) + "%";
                }
                legend.push({ text: text, color: series.color, dash: series.dash });
            }
        }

        let markers = [];
        if (six && six.week && six.week.days) {
            six.week.days.forEach((entry, pos) => {
                const n = pos + 1;
                const matchingRows = shown.map((r, i) => ({ r, i })).filter(x => M.dayKey(x.r[0]) === entry.date);
                if (matchingRows.length === 0) return;
                let target = matchingRows[matchingRows.length - 1];
                const regularRows = matchingRows.filter(x => x.r[6] === 0);
                if (regularRows.length > 0) {
                    target = regularRows[regularRows.length - 1];
                }
                markers.push({ i: target.i, n: n, up: entry.pct >= 0 });
            });
        }

        let picks = [];
        if (state.picks && shown.length > 0) {
            for (const pickT of state.picks) {
                let idx = -1;
                for (let i = 0; i < shown.length; i++) {
                    if (shown[i][0] <= pickT) {
                        idx = i;
                    } else {
                        break;
                    }
                }
                if (idx !== -1) {
                    picks.push(idx);
                }
            }
        }

        const shade = shown.map(r => r[6] === 1);

        let labels = [];
        if (state.span > 1) {
            labels = M.dayStarts(shown).map(d => ({ i: d.i, text: M.dayLabel(d.t) }));
        } else if (state.span === 1) {
            const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hour12: true });
            let lastHour = "";
            for (let i = 0; i < shown.length; i++) {
                const t = shown[i][0];
                const parts = fmt.formatToParts(new Date(t * 1000));
                let hour = "";
                let dayPeriod = "";
                for (const p of parts) {
                    if (p.type === "hour") hour = p.value;
                    if (p.type === "dayPeriod") dayPeriod = p.value;
                }
                const h = parseInt(hour, 10);
                if (h + dayPeriod !== lastHour) {
                    lastHour = h + dayPeriod;
                    if (h % 3 === 0) {
                        const text = h + " " + dayPeriod;   // 12 is midnight or noon
                        labels.push({ i: i, text: text });
                    }
                }
            }
        }

        let lineColor = "var(--up,#178a3a)";
        if (shown.length > 0) {
            const firstClose = shown[0][4];
            const lastClose = shown[shown.length - 1][4];
            if (lastClose < firstClose) {
                lineColor = "var(--down,#c0392b)";
            }
        }

        return { lines, percent, markers, picks, shade, labels, lineColor, legend };
    }

    function stats(base) {
        if (!base || base.length === 0) {
            return { high: 0, low: 0, change: 0, volume: 0 };
        }
        let high = -Infinity;
        let low = Infinity;
        let volume = 0;
        for (const r of base) {
            if (r[2] > high) high = r[2];
            if (r[3] < low) low = r[3];
            volume += r[5];
        }
        const firstClose = base[0][4];
        const lastClose = base[base.length - 1][4];
        const change = (lastClose / firstClose - 1) * 100;
        return { high, low, change, volume };
    }

    const api = { shownRows, chartInput, stats };
    if (typeof window !== "undefined") window.FiveParts = api;
    if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
