/* DealFloor core: turns Amazon order reports into the highest deal price each product can carry.
   No dependencies. Works in the browser (window.DealFloor) and in Node (require). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DealFloor = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DAY = 86400000;
  const LONG = 60, SHORT = 30, MEDIAN = 90;

  /** Minimum discount off the reference price, by deal type. Published for 2026 events. */
  const DEAL_TYPES = {
    best: { label: "Best Deal", off: 15 },
    lightning: { label: "Lightning Deal", off: 20 },
    prime: { label: "Prime Exclusive Discount", off: 15 },
  };

  const ZONES = {
    "amazon.com": "America/Los_Angeles", "amazon.ca": "America/Los_Angeles", "amazon.com.mx": "America/Mexico_City",
    "amazon.com.br": "America/Sao_Paulo", "amazon.co.uk": "Europe/London", "amazon.ie": "Europe/Dublin",
    "amazon.de": "Europe/Berlin", "amazon.fr": "Europe/Paris", "amazon.it": "Europe/Rome", "amazon.es": "Europe/Madrid",
    "amazon.nl": "Europe/Amsterdam", "amazon.se": "Europe/Stockholm", "amazon.pl": "Europe/Warsaw",
    "amazon.com.be": "Europe/Brussels", "amazon.com.tr": "Europe/Istanbul", "amazon.ae": "Asia/Dubai",
    "amazon.sa": "Asia/Riyadh", "amazon.in": "Asia/Kolkata", "amazon.sg": "Asia/Singapore",
    "amazon.co.jp": "Asia/Tokyo", "amazon.com.au": "Australia/Sydney",
  };

  // ---- days are plain integers (days since 1970) so no time zone can shift them

  const toDay = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return null;
    const t = Date.UTC(+m[1], m[2] - 1, +m[3]);
    return new Date(t).toISOString().slice(0, 10) === iso ? t / DAY : null;
  };
  const fromDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);

  const formats = {};
  function localDay(date, channel) {
    const zone = ZONES[channel.toLowerCase()] || "UTC";
    formats[zone] = formats[zone] || new Intl.DateTimeFormat("en-CA",
      { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
    return toDay(formats[zone].format(date));
  }

  // ---- money is integer cents

  function toCents(text) {
    let s = String(text == null ? "" : text).trim();
    if (!s) return null;
    if (/^-?\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
    s = s.replace(/,(?=\d{3}(\D|$))/g, "");
    return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(parseFloat(s) * 100) : null;
  }

  function digits(currency) {
    try {
      return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
    } catch (e) { return 2; }
  }
  function money(cents, currency) {
    if (cents == null) return "–";
    try {
      return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
    } catch (e) { return (cents / 100).toFixed(2) + " " + currency; }
  }
  /** A ceiling is always rounded down to a price that can be typed in. */
  const floorPrice = (cents, currency) => {
    const unit = Math.pow(10, 2 - Math.min(2, digits(currency)));
    return Math.floor((cents + 1e-6) / unit) * unit;
  };

  // ---- report

  function splitRows(text) {
    text = text.replace(/^\uFEFF/, "");
    const head = text.slice(0, (text + "\n").indexOf("\n"));
    if (head.includes("\t")) return text.split(/\r?\n/).filter(Boolean).map((l) => l.split("\t").map((c) => c.replace(/^"([\s\S]*)"$/, "$1")));
    const rows = [[]];
    let cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === ",") { rows[rows.length - 1].push(cell); cell = ""; }
      else if (c === "\n") { rows[rows.length - 1].push(cell); cell = ""; rows.push([]); }
      else if (c !== "\r") cell += c;
    }
    rows[rows.length - 1].push(cell);
    return rows.filter((r) => r.length > 1);
  }

  const REQUIRED = ["amazon-order-id", "purchase-date", "sku", "asin", "quantity", "currency", "item-price"];

  /** Reads one "All Orders" report. Buyer details in it are never kept. */
  function parseReport(text) {
    const rows = splitRows(text);
    const head = (rows.shift() || []).map((h) => h.trim().toLowerCase().replace(/[ _]+/g, "-"));
    const missing = REQUIRED.filter((c) => !head.includes(c));
    if (missing.length) {
      throw new Error("This is not an All Orders report. Missing columns: " + missing.join(", ") + ".");
    }
    const col = Object.fromEntries(head.map((h, i) => [h, i]));
    const out = [];
    let skipped = 0;
    for (const r of rows) {
      const get = (name) => (col[name] === undefined ? "" : (r[col[name]] || "").trim());
      const channel = get("sales-channel") || "Unknown";
      // Multi-channel fulfilment orders were not bought on Amazon.
      if (/^non-amazon/i.test(channel)) continue;
      const date = new Date(get("purchase-date"));
      const quantity = parseInt(get("quantity"), 10);
      const total = toCents(get("item-price"));
      const discount = Math.abs(toCents(get("item-promotion-discount")) || 0);
      const cancelled = /cancel/i.test(get("order-status") + get("item-status"));
      const bad = isNaN(date) || !get("asin") || !get("currency") || !(quantity > 0) || !total || total <= discount;
      if (bad && !cancelled) { skipped++; continue; }
      if (isNaN(date)) continue;
      out.push({
        key: get("amazon-order-id") + "|" + get("sku"),
        updated: get("last-updated-date") || get("purchase-date"),
        cancelled, channel, asin: get("asin"), sku: get("sku"), title: get("product-name"),
        currency: get("currency"), quantity, day: localDay(date, channel),
        price: bad ? null : Math.floor((total - discount) / quantity), promo: discount > 0,
      });
    }
    return { rows: out, skipped };
  }

  /** Joins overlapping reports. An order seen twice counts once, in its latest state. */
  function mergeReports(reports) {
    const orders = new Map();
    for (const rep of reports) {
      const mine = new Map();
      for (const r of rep.rows) mine.set(r.key, (mine.get(r.key) || []).concat(r));
      for (const [key, rows] of mine) {
        const seen = orders.get(key);
        if (!seen || rows[0].updated >= seen[0].updated) orders.set(key, rows);
      }
    }
    const out = [];
    for (const rows of orders.values()) for (const r of rows) if (!r.cancelled) out.push(r);
    return out;
  }

  // ---- rules

  function median(sales) {
    const s = sales.slice().sort((a, b) => a.price - b.price);
    const units = s.reduce((n, x) => n + x.quantity, 0);
    if (!units) return null;
    const at = (k) => { for (const x of s) { k -= x.quantity; if (k < 0) return x.price; } };
    return Math.round((at(Math.floor((units - 1) / 2)) + at(Math.floor(units / 2))) / 2);
  }

  /** Estimates the Typical ("Was") price: median non-promotional price over 90 days, or the median of
      all sales when the price was below that on more than half of the days. */
  function typicalPrice(sales, day) {
    const win = sales.filter((s) => s.day >= day - MEDIAN && s.day < day);
    const plain = median(win.filter((s) => !s.promo));
    if (plain == null) return win.length ? { price: median(win), usesPromos: true } : null;
    const low = new Map();
    for (const s of win) low.set(s.day, Math.min(s.price, low.has(s.day) ? low.get(s.day) : Infinity));
    let below = 0, last = null;
    for (let d = day - MEDIAN; d < day; d++) {
      if (low.has(d)) last = low.get(d);
      if (last != null && last < plain) below++;
    }
    return below > MEDIAN / 2 ? { price: median(win), usesPromos: true } : { price: plain, usesPromos: false };
  }

  const lowest = (sales, day, span) => sales.reduce((low, s) =>
    s.day >= day - span && s.day < day && (!low || s.price < low.price || (s.price === low.price && s.day > low.day)) ? s : low, null);

  function ceilingOn(sales, day, off, reference, currency) {
    const low60 = lowest(sales, day, LONG), low30 = lowest(sales, day, SHORT);
    const limits = [];
    if (low60) limits.push({ rule: "low60", price: floorPrice(low60.price, currency), sale: low60 });
    if (low30) limits.push({ rule: "low30", price: floorPrice(low30.price * 95 / 100, currency), sale: low30 });
    if (reference) limits.push({ rule: "reference", price: floorPrice(reference * (100 - off) / 100, currency) });
    const history = low60 !== null;
    const bind = limits.reduce((a, b) => (!a || b.price < a.price ? b : a), null);
    return { max: history ? bind.price : null, bind: history ? bind : null, limits };
  }

  /**
   * @param rows    merged sales
   * @param options day (deal start), off (minimum % off), excluded [[from, to]], references {productKey: cents}
   */
  function analyse(rows, options) {
    const { day, off, excluded = [], references = {} } = options;
    const isOut = (d) => excluded.some(([a, b]) => d >= a && d <= b);
    const groups = new Map();
    for (const r of rows) {
      const id = r.channel + "|" + r.asin + "|" + r.currency;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(r);
    }
    const spans = new Map();
    for (const r of rows) {
      const s = spans.get(r.channel) || [Infinity, -Infinity];
      spans.set(r.channel, [Math.min(s[0], r.day), Math.max(s[1], r.day)]);
    }
    const out = [];
    for (const [id, all] of groups) {
      const { channel, asin, currency } = all[0];
      const sales = all.filter((s) => !isOut(s.day)).sort((a, b) => a.day - b.day);
      const typical = typicalPrice(sales, day);
      const reference = references[id] || (typical && typical.price);
      const now = ceilingOn(sales, day, off, reference, currency);
      // What the ceiling becomes on later start dates if nothing sells for less meanwhile.
      // The reference price is held still: tomorrow's median cannot be known.
      const future = [];
      let next = null;
      if (now.max != null) {
        for (let d = day; d <= day + LONG; d++) {
          const held = sales.filter((s) => s.day < day);
          const c = ceilingOn(held, d, off, reference, currency);
          const max = c.max == null ? future[future.length - 1].max : c.max;
          future.push({ day: d, max });
          if (!next && max > now.max) next = { day: d, max };
        }
      }
      const latest = all.reduce((a, b) => (b.day >= a.day ? b : a));
      const [first] = spans.get(channel);
      out.push({
        id, channel, asin, currency, title: latest.title, skus: [...new Set(all.map((s) => s.sku))],
        sales, units: sales.filter((s) => s.day >= day - MEDIAN && s.day < day).reduce((n, s) => n + s.quantity, 0),
        max: now.max, bind: now.bind, limits: now.limits, reference, typical, ownReference: !!references[id],
        future, next, lacksDays: Math.max(0, first - (day - LONG)), dataTo: spans.get(channel)[1],
      });
    }
    return out.sort((a, b) => b.units - a.units || a.asin.localeCompare(b.asin));
  }

  /** Which rules would a planned price break? */
  const check = (item, cents) => (item.max == null ? null : item.limits.filter((l) => cents > l.price).map((l) => l.rule));

  function toCsv(items, day) {
    const safe = (v) => {
      let s = String(v == null ? "" : v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // spreadsheets must not run a product title as a formula
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const num = (c) => (c == null ? "" : (c / 100).toFixed(2));
    const by = (i, r) => { const l = i.limits.find((x) => x.rule === r); return l ? num(l.price) : ""; };
    return [["marketplace", "asin", "sku", "title", "currency", "deal_start", "max_deal_price", "limited_by",
      "limit_60_day", "limit_30_day", "limit_reference", "reference_price", "next_date", "next_max"]]
      .concat(items.map((i) => [i.channel, i.asin, i.skus.join(" "), i.title, i.currency, fromDay(day), num(i.max),
        i.bind ? i.bind.rule : "", by(i, "low60"), by(i, "low30"), by(i, "reference"), num(i.reference),
        i.next ? fromDay(i.next.day) : "", i.next ? num(i.next.max) : ""]))
      .map((r) => r.map(safe).join(",")).join("\r\n") + "\r\n";
  }

  return { DEAL_TYPES, DAY, toDay, fromDay, toCents, money, parseReport, mergeReports, typicalPrice, analyse, check, toCsv };
});
