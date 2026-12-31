(function () {
  "use strict";
  const D = window.DealFloor, $ = (id) => document.getElementById(id), PAGE = 50;
  let rows = [], skipped = 0, items = [], shown = PAGE, planned = {}, references = {};

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const svg = (tag, attrs, text) => {
    const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  };
  const nice = (day) => new Date(day * D.DAY).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
  const short = (day) => new Date(day * D.DAY).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

  for (const [k, t] of Object.entries(D.DEAL_TYPES)) {
    const o = el("option", "", `${t.label}, ${t.off}%`);
    o.value = k;
    $("type").append(o);
  }

  function fail(message) { $("error").textContent = message; $("error").hidden = !message; }

  async function readFile(file) {
    const buf = await file.arrayBuffer();
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) {
      // Older reports use the local encoding of the marketplace.
      try { return new TextDecoder("shift_jis", { fatal: true }).decode(buf); } catch (e2) { return new TextDecoder("windows-1252").decode(buf); }
    }
  }

  async function load(files) {
    fail("");
    const reports = [];
    for (const f of files) {
      try { reports.push(D.parseReport(await readFile(f))); } catch (e) { fail(`${f.name}: ${e.message}`); return; }
    }
    begin(reports);
  }

  function begin(reports) {
    rows = D.mergeReports(reports);
    skipped = reports.reduce((n, r) => n + r.skipped, 0);
    if (!rows.length) { fail("These reports have no completed Amazon sales in them."); return; }
    const last = rows.reduce((m, r) => Math.max(m, r.day), 0);
    planned = {}; references = {}; shown = PAGE;
    $("start").value = D.fromDay(last + 1);
    $("exFrom").value = $("exTo").value = $("find").value = "";
    $("intro").hidden = true; $("result").hidden = false;
    update();
    window.scrollTo(0, 0);
  }

  function options() {
    const from = D.toDay($("exFrom").value), to = D.toDay($("exTo").value);
    return { day: D.toDay($("start").value), off: D.DEAL_TYPES[$("type").value].off, references,
      excluded: from != null && to != null && to >= from ? [[from, to]] : [] };
  }

  function update() {
    const o = options();
    if (o.day == null) return;
    items = D.analyse(rows, o);
    draw();
  }

  function draw() {
    const q = $("find").value.trim().toLowerCase(), day = options().day;
    const list = items.filter((i) => !q || (i.title + " " + i.asin + " " + i.skus.join(" ")).toLowerCase().includes(q));
    $("summary").textContent = `${list.length} ${list.length === 1 ? "product" : "products"}, best sellers first. ` +
      `${list.filter((i) => i.next).length} can carry a higher price if you wait.` +
      (skipped ? ` ${skipped} rows without a paid price were left out.` : "");
    const lacks = items.reduce((m, i) => Math.max(m, i.lacksDays), 0), ends = items.reduce((m, i) => Math.min(m, i.dataTo), Infinity);
    const notes = [];
    if (lacks) notes.push(`Your files miss the first ${lacks} of the 60 days before the deal. An older, lower sale would not show here.`);
    if (day - ends > 3) notes.push(`Your files end on ${nice(ends)}. A lower sale after that date would bring the price down.`);
    $("warning").textContent = notes.join(" ");
    $("warning").hidden = !notes.length;
    $("list").replaceChildren(...list.slice(0, shown).map((i) => card(i, day)));
    $("more").hidden = list.length <= shown;
  }

  function reason(i) {
    if (!i.bind) return "No sale in the 60 days before the deal, so there is nothing to compare with.";
    if (i.bind.rule === "reference") return `Set by the reference price of ${D.money(i.reference, i.currency)}${i.ownReference ? "" : " (estimated)"}.`;
    const s = i.bind.sale;
    return `Set by a sale at ${D.money(s.price, i.currency)} on ${nice(s.day)}${s.promo ? ", with a promotion" : ""}` +
      (i.bind.rule === "low30" ? ", less 5%." : ".");
  }

  function card(i, day) {
    const box = el("article", "card"), left = el("div"), right = el("div");
    left.append(el("h3", "", i.title || i.asin), el("p", "quiet", `${i.asin} · ${i.skus.join(", ")} · ${i.channel}`));
    left.append(el("div", "quiet", "Highest deal price"), el("p", "max", D.money(i.max, i.currency)), el("p", "why", reason(i)));
    if (i.next) left.append(el("p", "next", `${D.money(i.next.max, i.currency)} from ${nice(i.next.day)}`));
    const inputs = el("div", "inputs"), verdict = el("p", "verdict");
    inputs.append(field("Your deal price", planned[i.id], (c) => { planned[i.id] = c; judge(); }),
      field("Reference price", references[i.id], (c) => {
        if (c) references[i.id] = c; else delete references[i.id];
        items = D.analyse(rows, options());
        box.replaceWith(card(items.find((x) => x.id === i.id), day));
      }, i.typical && (i.typical.price / 100).toFixed(2), true));
    left.append(inputs, verdict);
    const names = { low60: "60-day low", low30: "30-day low", reference: "reference price" };
    function judge() {
      const c = planned[i.id], broken = c ? D.check(i, c) : null;
      verdict.className = "verdict " + (broken && broken.length ? "no" : "yes");
      verdict.textContent = !broken ? "" : broken.length ? "Too high for the " + broken.map((b) => names[b]).join(", ") + "." : "Fits all three rules.";
    }
    judge();
    if (i.max != null) {
      right.append(chart(i, day));
      const dl = el("dl", "limits");
      for (const l of i.limits) {
        const d = el("div");
        d.append(el("dt", "", { low60: "60-day low", low30: "30-day low, less 5%", reference: "Reference, less " + options().off + "%" }[l.rule]), el("dd", "", D.money(l.price, i.currency)));
        dl.append(d);
      }
      right.append(dl);
    }
    box.append(left, right);
    return box;
  }

  function field(label, cents, change, hint, late) {
    const l = el("label", "", label), n = el("input");
    n.inputMode = "decimal"; n.autocomplete = "off";
    n.value = cents ? (cents / 100).toFixed(2) : "";
    if (hint) n.placeholder = hint;
    n.addEventListener(late ? "change" : "input", () => { const c = D.toCents(n.value); change(c > 0 ? c : null); });
    l.append(n);
    return l;
  }

  function chart(i, day) {
    const W = 640, H = 236, L = 8, R = 8, T = 24, B = 26, from = day - 90, to = day + 60;
    const sales = i.sales.filter((s) => s.day >= from && s.day < day);
    const all = sales.map((s) => s.price).concat(i.future.map((f) => f.max));
    const lo = Math.min(...all), hi = Math.max(...all), pad = Math.max((hi - lo) * 0.08, 1);
    const x = (d) => L + (d - from) / (to - from) * (W - L - R), y = (p) => H - B - (p - lo + pad) / (hi - lo + 2 * pad) * (H - T - B);
    const s = svg("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": `Prices paid before ${nice(day)} and the highest deal price for the 60 days after it` });
    s.append(svg("rect", { class: "win", x: x(day - 60), y: T, width: x(day) - x(day - 60), height: H - T - B }),
      svg("line", { class: "grid", x1: L, x2: W - R, y1: H - B, y2: H - B }));
    const seen = new Set();
    for (const p of sales) {
      const k = p.day + "|" + p.price;
      if (seen.has(k)) continue;
      seen.add(k);
      s.append(svg("circle", { cx: x(p.day), cy: y(p.price), r: 3 }));
    }
    const b = i.bind.sale;
    if (b) s.append(svg("circle", { class: "binding", cx: x(b.day), cy: y(b.price), r: 6 }));
    let path = "";
    i.future.forEach((f, k) => { path += k ? `H${x(f.day).toFixed(1)}V${y(f.max).toFixed(1)}` : `M${x(f.day).toFixed(1)} ${y(f.max).toFixed(1)}`; });
    s.append(svg("path", { class: "cap", d: path }), svg("line", { class: "day", x1: x(day), x2: x(day), y1: T, y2: H - B }),
      svg("text", { x: x(day - 60) + 6, y: T - 8 }, "Last 60 days"), svg("text", { class: "em", x: x(day) + 6, y: T - 8 }, "Highest deal price"),
      svg("text", { x: L, y: H - 7 }, short(from)), svg("text", { x: x(day), y: H - 7, "text-anchor": "middle" }, short(day)),
      svg("text", { x: W - R, y: H - 7, "text-anchor": "end" }, short(to)));
    return s;
  }

  $("files").addEventListener("change", (e) => { if (e.target.files.length) load([...e.target.files]); e.target.value = ""; });
  addEventListener("dragover", (e) => { e.preventDefault(); $("drop").classList.add("over"); });
  addEventListener("dragleave", (e) => { if (!e.relatedTarget) $("drop").classList.remove("over"); });
  addEventListener("drop", (e) => { e.preventDefault(); $("drop").classList.remove("over"); if (e.dataTransfer.files.length) load([...e.dataTransfer.files]); });
  $("sample").addEventListener("click", () => { fail(""); begin([D.parseReport(window.sampleReport(new Date()))]); });
  $("again").addEventListener("click", () => { $("result").hidden = true; $("intro").hidden = false; rows = []; items = []; });
  $("more").addEventListener("click", () => { shown += PAGE; draw(); });
  for (const id of ["start", "type", "exFrom", "exTo"]) $(id).addEventListener("change", update);
  $("find").addEventListener("input", () => { shown = PAGE; draw(); });
  $("csv").addEventListener("click", () => {
    const a = el("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + D.toCsv(items, options().day)], { type: "text/csv" }));
    a.download = "dealfloor.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
})();
