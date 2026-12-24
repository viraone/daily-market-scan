(function () {
  "use strict";

  const api = {
    startIndex: function (days, fromDate) {
      for (let i = 0; i < days.length; i++) {
        if (days[i][0] >= fromDate) {
          return i;
        }
      }
      return days.length;
    },

    average: function (days, n) {
      const result = new Array(days.length);
      let sum = 0;
      for (let i = 0; i < days.length; i++) {
        sum += days[i][4];
        if (i >= n) {
          sum -= days[i - n][4];
        }
        if (i < n - 1) {
          result[i] = null;
        } else {
          result[i] = sum / n;
        }
      }
      return result;
    },

    monthChanges: function (days, count) {
      const months = [];
      for (let i = 0; i < days.length; i++) {
        const month = days[i][0].slice(0, 7);
        if (months.length === 0 || months[months.length - 1].month !== month) {
          months.push({ month: month, lastClose: days[i][4] });
        } else {
          months[months.length - 1].lastClose = days[i][4];
        }
      }
      const changes = [];
      for (let i = 1; i < months.length; i++) {
        const pct = (months[i].lastClose / months[i - 1].lastClose - 1) * 100;
        changes.push({ month: months[i].month, pct: pct });
      }
      const start = Math.max(0, changes.length - count);
      return changes.slice(start);
    },

    weekChanges: function (days, count) {
      const weeks = [];
      for (let i = 0; i < days.length; i++) {
        const dateStr = days[i][0];
        const d = new Date(dateStr + "T12:00:00Z");
        const day = d.getUTCDay();
        const diff = day === 0 ? -6 : 1 - day;
        d.setUTCDate(d.getUTCDate() + diff);
        const year = d.getUTCFullYear();
        const month = String(d.getUTCMonth() + 1).padStart(2, "0");
        const dayOfMonth = String(d.getUTCDate()).padStart(2, "0");
        const weekKey = year + "-" + month + "-" + dayOfMonth;
        if (weeks.length === 0 || weeks[weeks.length - 1].week !== weekKey) {
          weeks.push({ week: weekKey, lastClose: days[i][4] });
        } else {
          weeks[weeks.length - 1].lastClose = days[i][4];
        }
      }
      const changes = [];
      for (let i = 1; i < weeks.length; i++) {
        const pct = (weeks[i].lastClose / weeks[i - 1].lastClose - 1) * 100;
        changes.push({ week: weeks[i].week, pct: pct });
      }
      const start = Math.max(0, changes.length - count);
      return changes.slice(start);
    },

    percentFrom: function (pairs, dates) {
      const values = new Array(dates.length);
      let p = 0;
      let last = null;
      for (let i = 0; i < dates.length; i++) {
        const date = dates[i];
        while (p < pairs.length && pairs[p][0] <= date) {
          last = pairs[p][1];
          p++;
        }
        values[i] = last;
      }
      let base = null;
      for (let i = 0; i < values.length; i++) {
        if (values[i] !== null) {
          base = values[i];
          break;
        }
      }
      const result = new Array(dates.length);
      for (let i = 0; i < values.length; i++) {
        if (values[i] === null) {
          result[i] = null;
        } else {
          result[i] = (values[i] / base - 1) * 100;
        }
      }
      return result;
    },

    between: function (days, i, j) {
      const a = Math.min(i, j);
      const b = Math.max(i, j);
      return {
        from: days[a][0],
        to: days[b][0],
        sessions: b - a,
        amount: days[b][4] - days[a][4],
        pct: (days[b][4] / days[a][4] - 1) * 100
      };
    }
  };

  if (typeof window !== "undefined") {
    window.SixMath = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
