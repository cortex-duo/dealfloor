const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../core.js");
const sample = require("../sample.js");

const HEAD = "amazon-order-id\tpurchase-date\tlast-updated-date\torder-status\tsales-channel\tproduct-name\tsku\tasin\titem-status\tquantity\tcurrency\titem-price\titem-promotion-discount";
const DEAL = D.toDay("2026-11-20");
let n = 0;
/** sale(daysBeforeDeal, linePrice, {options}) */
const sale = (ago, price, o = {}) => [o.id || "o" + ++n, (o.at || D.fromDay(DEAL - ago) + "T20:00:00+00:00"), o.updated || "2026-01-01",
  o.status || "Shipped", o.channel || "Amazon.com", o.title || "Mug", "SKU", o.asin || "B01", "", o.qty || 1, o.cur || "USD", price, o.off || ""].join("\t");
const read = (...lines) => D.parseReport([HEAD, ...lines].join("\n"));
const run = (lines, o = {}) => D.analyse(D.mergeReports([read(...lines)]), { day: DEAL, off: 15, ...o })[0];
const steady = (price) => Array.from({ length: 90 }, (_, i) => sale(i + 1, price));

test("steady price: reference rule decides", () => {
  const r = run(steady("20.00"));
  assert.deepEqual([r.max, r.bind.rule, r.reference], [1700, "reference", 2000]);
  assert.equal(r.next, null);
});

test("a coupon sale 45 days ago caps the deal, and the cap lifts when it leaves the window", () => {
  const r = run([...steady("20.00"), sale(45, "20.00", { off: "6.00" })]);
  assert.deepEqual([r.max, r.bind.rule, r.bind.sale.day], [1400, "low60", DEAL - 45]);
  assert.deepEqual(r.next, { day: DEAL + 16, max: 1700 });
});

test("30-day low needs a further 5% off", () => {
  const r = run([...steady("20.00"), sale(10, "15.99")]);
  assert.deepEqual([r.max, r.bind.rule], [1519, "low30"]); // 15.1905 rounds down
});

test("window edges", () => {
  assert.equal(run([...steady("20.00"), sale(60, "10.00")]).max, 1000);
  assert.equal(run([...steady("20.00"), sale(61, "10.00")]).max, 1700);
  assert.equal(run([...steady("20.00"), sale(0, "10.00")]).max, 1700);
  assert.equal(run([...steady("20.00"), sale(30, "10.00")]).max, 950);
  assert.equal(run([...steady("20.00"), sale(31, "10.00")]).max, 1000);
});

test("line total is divided by quantity after the discount", () => {
  assert.equal(run([sale(5, "60.00", { qty: 3, off: "9.00" })]).limits[0].sale.price, 1700);
});

test("no sale within 60 days gives no answer", () => {
  const r = run([sale(70, "20.00")]);
  assert.deepEqual([r.max, r.future.length, D.check(r, 100)], [null, 0, null]);
});

test("typical price ignores promotions, unless most days were below it", () => {
  const some = [...steady("20.00"), ...Array.from({ length: 200 }, (_, i) => sale(1 + (i % 10), "20.00", { off: "5.00" }))];
  assert.equal(run(some).reference, 2000);
  const most = [...Array.from({ length: 30 }, (_, i) => sale(61 + i, "20.00")),
    ...Array.from({ length: 60 }, (_, i) => sale(i + 1, "20.00", { off: "5.00" }))];
  assert.deepEqual(run(most).typical, { price: 1500, usesPromos: true });
});

test("own reference price and excluded days", () => {
  const lines = [...steady("20.00"), sale(45, "12.00")];
  assert.equal(run(lines, { references: { "Amazon.com|B01|USD": 3000 } }).max, 1200);
  assert.equal(run(lines, { excluded: [[DEAL - 46, DEAL - 44]] }).max, 1700);
});

test("overlapping reports count an order once, in its latest state", () => {
  const a = read(sale(5, "20.00", { id: "X" }), sale(5, "8.00", { id: "Y", updated: "2026-01-01" }));
  const b = read(sale(5, "20.00", { id: "X" }), sale(5, "", { id: "Y", status: "Cancelled", updated: "2026-01-02" }));
  for (const order of [[a, b], [b, a]]) {
    const rows = D.mergeReports(order);
    assert.deepEqual(rows.map((r) => r.price), [2000]);
  }
});

test("pending, free and off-Amazon rows are not sales", () => {
  const r = read(sale(5, ""), sale(5, "0.00"), sale(5, "9.00", { off: "9.00" }), sale(5, "9.00", { channel: "Non-Amazon US" }), sale(5, "9.00"));
  assert.deepEqual([r.rows.length, r.skipped], [1, 3]);
});

test("marketplaces are kept apart and use their own calendar", () => {
  const rows = read(sale(0, "20.00", { at: "2026-11-20T06:00:00+00:00" }), sale(0, "18.00", { at: "2026-11-19T23:30:00+00:00", channel: "Amazon.de", cur: "EUR" })).rows;
  assert.deepEqual(rows.map((r) => D.fromDay(r.day)), ["2026-11-19", "2026-11-20"]);
  assert.equal(D.analyse(rows, { day: DEAL + 1, off: 15 }).length, 2);
});

test("yen ceilings are whole yen", () => {
  assert.equal(run([sale(5, "1999", { cur: "JPY", channel: "Amazon.co.jp" })]).limits[1].price, 189900);
});

test("money parsing", () => {
  assert.deepEqual(["19.99", "19,99", "1,299.50", "1299", "", "abc"].map(D.toCents), [1999, 1999, 129950, 129900, null, null]);
});

test("quoted CSV works and a wrong file says what is missing", () => {
  const csv = HEAD.replace(/\t/g, ",") + '\n1,2026-11-10T20:00:00Z,x,Shipped,Amazon.com,"Mug, ""big""",S,B1,,1,USD,20.00,\n';
  assert.equal(D.parseReport(csv).rows[0].title, 'Mug, "big"');
  assert.throws(() => D.parseReport("a\tb\n1\t2"), /Missing columns: amazon-order-id/);
});

test("planned price check and CSV export", () => {
  const r = run([...steady("20.00"), sale(45, "14.00", { title: "=HYPERLINK(1)" }), sale(1, "20.00", { title: "=HYPERLINK(1)" })]);
  assert.deepEqual(D.check(r, 1400), []);
  assert.deepEqual(D.check(r, 1500), ["low60"]);
  assert.deepEqual(D.check(r, 1950), ["low60", "low30", "reference"]);
  assert.match(D.toCsv([r], DEAL), /'=HYPERLINK\(1\)/);
});

test("missing history is reported", () => {
  assert.equal(run([sale(20, "20.00")]).lacksDays, 40);
  assert.equal(run(steady("20.00")).lacksDays, 0);
});

test("a large store does not overflow the stack", () => {
  const rows = Array.from({ length: 150000 }, (_, i) => ({ key: "k" + i, updated: "", cancelled: false }));
  assert.equal(D.mergeReports([{ rows }]).length, 150000);
});

test("invalid dates are refused", () => {
  assert.deepEqual(["2026-02-30", "x", ""].map(D.toDay), [null, null, null]);
});

test("sample data covers each kind of result", () => {
  const today = new Date("2026-12-31T12:00:00Z");
  const items = D.analyse(D.mergeReports([D.parseReport(sample(today))]), { day: D.toDay("2026-12-31"), off: 15 });
  assert.equal(items.length, 6);
  assert.deepEqual([...new Set(items.map((i) => i.bind.rule))].sort(), ["low30", "low60", "reference"]);
});
