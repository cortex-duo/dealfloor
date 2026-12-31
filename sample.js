/* Made-up store used by the "Try it with sample data" button. */
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make;
  else root.sampleReport = make;
})(typeof self !== "undefined" ? self : this, function (today) {
  "use strict";
  // [asin, sku, title, regular price, [daysAgoFrom, daysAgoTo, price, promotion discount]...]
  const goods = [
    ["B0SAMPLE01", "MUG-DBL-2", "Double wall glass mugs, set of 2", 24.99, [47, 45, 24.99, 7.5]],
    ["B0SAMPLE02", "ORG-DRW-6", "Bamboo drawer organizer, 6 slots", 32.0, [21, 18, 27.5, 0]],
    ["B0SAMPLE03", "LMP-DSK-W", "Dimmable desk lamp, white", 45.9],
    ["B0SAMPLE04", "TWL-GYM-3", "Quick dry gym towels, 3 pack", 19.5, [80, 34, 15.9, 0]],
    ["B0SAMPLE05", "BTL-KDS-B", "Kids water bottle, 12 oz, blue", 14.99, [58, 58, 1.49, 0]],
    ["B0SAMPLE06", "MAT-YGA-6", "Cork yoga mat, 6 mm", 58.0, [9, 7, 58.0, 8.7]],
  ];
  const lines = [["amazon-order-id", "purchase-date", "last-updated-date", "order-status", "sales-channel", "product-name",
    "sku", "asin", "item-status", "quantity", "currency", "item-price", "item-promotion-discount"].join("\t")];
  let n = 1000;
  goods.forEach(([asin, sku, title, regular, ...events], g) => {
    for (let ago = 92; ago >= 1; ago--) {
      const e = events.find(([a, b]) => ago <= a && ago >= b);
      if (!e && (ago * 7 + g * 3) % 5 > 2) continue;
      const when = new Date(today.getTime() - ago * 86400000).toISOString().slice(0, 10) + "T19:00:00+00:00";
      const qty = g === 0 ? 2 : !e && ago % 11 === 0 ? 2 : 1;
      lines.push(["111-0000000-000" + n++, when, when, "Shipped", "Amazon.com", title, sku, asin, "Shipped", qty, "USD",
        ((e ? e[2] : regular) * qty).toFixed(2), e && e[3] ? (e[3] * qty).toFixed(2) : ""].join("\t"));
    }
  });
  return lines.join("\n");
});
