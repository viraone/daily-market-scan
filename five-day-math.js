(function () {
    "use strict";

    const pacificDateFormatter = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    });

    const pacificDayLabelFormatter = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        weekday: "short",
        day: "numeric"
    });

    const pacificTimeLabelFormatter = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        weekday: "short",
        hour: "numeric",
        minute: "numeric",
        hour12: true
    });

    function rows(points) {
        const result = [];
        if (!Array.isArray(points)) {
            return result;
        }
        for (const p of points) {
            if (!Array.isArray(p)) {
                continue;
            }
            const t = p[0];
            const close = p[1];
            if (!Number.isFinite(t) || !Number.isFinite(close)) {
                continue;
            }
            const ext = p[2] || 0;
            let open = close;
            let high = close;
            let low = close;
            let volume = 0;
            if (p.length >= 7) {
                open = p[3];
                high = p[4];
                low = p[5];
                volume = p[6];
            }
            result.push([t, open, high, low, close, volume, ext]);
        }
        result.sort((a, b) => a[0] - b[0]);
        return result;
    }

    // The trading day a trade belongs to: from 5 PM Seattle time (8 PM in New York) it counts
    // toward the next day, so Sunday evening is Monday.
    function dayKey(t) {
        const day = new Date(calendarKey(t + 7 * 3600) + "T12:00:00Z");
        while (day.getUTCDay() === 0 || day.getUTCDay() === 6) day.setUTCDate(day.getUTCDate() + 1);
        return day.toISOString().slice(0, 10);
    }

    function calendarKey(t) {
        const parts = pacificDateFormatter.formatToParts(new Date(t * 1000));
        let year = "";
        let month = "";
        let day = "";
        for (const part of parts) {
            if (part.type === "year") {
                year = part.value;
            } else if (part.type === "month") {
                month = part.value;
            } else if (part.type === "day") {
                day = part.value;
            }
        }
        return `${year}-${month}-${day}`;
    }

    function dayLabel(t) {
        const parts = pacificDayLabelFormatter.formatToParts(new Date(dayKey(t) + "T20:00:00Z"));   // noon in Seattle
        let weekday = "";
        let day = "";
        for (const part of parts) {
            if (part.type === "weekday") {
                weekday = part.value;
            } else if (part.type === "day") {
                day = part.value;
            }
        }
        return `${weekday} ${day}`;
    }

    function timeLabel(t) {
        const parts = pacificTimeLabelFormatter.formatToParts(new Date(t * 1000));
        let weekday = "";
        let hour = "";
        let minute = "";
        let dayPeriod = "";
        for (const part of parts) {
            if (part.type === "weekday") {
                weekday = part.value;
            } else if (part.type === "hour") {
                hour = part.value;
            } else if (part.type === "minute") {
                minute = part.value;
            } else if (part.type === "dayPeriod") {
                dayPeriod = part.value;
            }
        }
        return `${weekday} ${hour}:${minute} ${dayPeriod}`;
    }

    function lastDays(rows, n) {
        if (!Array.isArray(rows) || rows.length === 0 || n <= 0) {
            return [];
        }
        const keys = [];
        const seen = new Set();
        for (const row of rows) {
            const key = dayKey(row[0]);
            if (!seen.has(key)) {
                seen.add(key);
                keys.push(key);
            }
        }
        const lastKeys = keys.slice(-n);
        const lastKeySet = new Set(lastKeys);
        return rows.filter(row => lastKeySet.has(dayKey(row[0])));
    }

    function bucket(rows, seconds) {
        if (!Array.isArray(rows) || rows.length === 0) {
            return [];
        }
        const result = [];
        let currentBucket = null;
        let currentBucketId = null;
        for (const row of rows) {
            const t = row[0];
            const open = row[1];
            const high = row[2];
            const low = row[3];
            const close = row[4];
            const volume = row[5];
            const ext = row[6];
            const bucketId = Math.floor(t / seconds);
            if (currentBucket === null || bucketId !== currentBucketId) {
                if (currentBucket !== null) {
                    result.push(currentBucket);
                }
                currentBucket = [t, open, high, low, close, volume, ext];
                currentBucketId = bucketId;
            } else {
                currentBucket[2] = Math.max(currentBucket[2], high);
                currentBucket[3] = Math.min(currentBucket[3], low);
                currentBucket[4] = close;
                currentBucket[5] += volume;
                if (ext === 0) {
                    currentBucket[6] = 0;
                }
            }
        }
        if (currentBucket !== null) {
            result.push(currentBucket);
        }
        return result;
    }

    function vwap(rows) {
        if (!Array.isArray(rows)) {
            return [];
        }
        const result = [];
        let currentDayKey = null;
        let sumPV = 0;
        let sumV = 0;
        for (const row of rows) {
            const t = row[0];
            const high = row[2];
            const low = row[3];
            const close = row[4];
            const volume = row[5];
            const ext = row[6];
            const key = dayKey(t);
            if (key !== currentDayKey) {
                currentDayKey = key;
                sumPV = 0;
                sumV = 0;
            }
            if (ext === 1) {
                result.push(null);
            } else {
                const typicalPrice = (high + low + close) / 3;
                sumPV += typicalPrice * volume;
                sumV += volume;
                if (sumV === 0) {
                    result.push(null);
                } else {
                    result.push(sumPV / sumV);
                }
            }
        }
        return result;
    }

    function dayStarts(rows) {
        if (!Array.isArray(rows)) {
            return [];
        }
        const result = [];
        let lastKey = null;
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const key = dayKey(row[0]);
            if (key !== lastKey) {
                result.push({ i: i, t: row[0] });
                lastKey = key;
            }
        }
        return result;
    }

    const api = {
        rows,
        dayKey,
        dayLabel,
        timeLabel,
        lastDays,
        bucket,
        vwap,
        dayStarts
    };

    if (typeof window !== "undefined") {
        window.FiveMath = api;
    }
    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    }
})();
