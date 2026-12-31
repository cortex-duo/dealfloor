# DealFloor

**The highest Amazon deal price each of your products can carry, the sale that set it, and the day it lifts.**

### [Open DealFloor](https://cortex-duo.github.io/dealfloor/)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img alt="DealFloor showing the highest deal price for a product, with a chart of prices paid and the later date when a higher price is allowed" src="docs/screenshot.png">
</picture>

*The store in the picture is made up.*

## Why

For its 2026 events Amazon compares a deal with what customers actually paid. A single $17.49 coupon sale in mid-November can block a $20 deal at the end of December, and nothing tells you which sale it was or when it stops counting.

DealFloor reads the order reports you already have in Seller Central and answers three questions for every product:

1. How high can the deal price be?
2. Which sale is holding it down?
3. When does that sale leave the window, and what can the price be then?

## How to use it

1. In Seller Central, request the **All Orders** report by order date for the last three months.
2. Open DealFloor and drop the files in.
3. Pick the deal start date and type. Enter the price you have in mind to see whether it fits, or download the whole list as CSV.

No account, no API key, nothing to install. There is a sample store if you want to look first.

## Your data

Order reports are sensitive, so the page has no server and is blocked from making network requests (`connect-src 'none'` in its content security policy). Files are read in your browser and forgotten when you close the tab. You can also download this repository and open `index.html` offline.

## The rules

| Rule | Limit |
|---|---|
| 60-day low | At or below the lowest price paid in the 60 days before the deal, coupons and past deals included |
| 30-day low | At least 5% below the lowest price paid in the last 30 days |
| Reference price | At least 15% below it for a Best Deal or Prime Exclusive Discount, 20% for a Lightning Deal |

The lowest of the three is the cap, rounded down to a price you can enter.

The reference price is an estimate of Amazon's [Typical Price](https://sellercentral.amazon.com/seller-forums/discussions/t/f48a1fe5-aa8e-4806-b687-2d9aeec5c351): the median non-promotional price over 90 days, or the median of all sales if the price was below that on more than half of the days. If Seller Central shows a different figure, type it in.

The event rules come from published 2026 seller guides, for example [SellerMagnet](https://blog.sellermagnet.com/post/amazon-black-friday-deals-sellers-2026/en) and [Clear Ads](https://clearadsagency.com/amazon-full-service-management/pricing-and-promotions/). Amazon can change them for any event.

## What it cannot see

- **Other sellers and retailers.** It only knows your own orders. A lower sale by another seller on the same ASIN, or a lower price elsewhere, can bring Amazon's limit down further.
- **Which discounts were deals.** The report shows coupons and promotions as a discount, but a lowered selling price looks like a normal sale.
- **Excluded events.** Amazon has left some events out of the lookback. Use "Leave out sales from" for those dates.
- **The future.** The date a higher price is allowed assumes nothing sells for less before then, and holds the reference price still.

The maximum deal price in Seller Central is the one that counts. Use DealFloor to see why it is what it is and to plan around it.

## Development

Plain JavaScript with no dependencies. The rules live in [`core.js`](core.js), which also runs in Node. Run the tests with `node --test`.

If a rule changed or a report from your marketplace does not load, please open an issue. Do not attach real order reports; a few made-up rows are enough.

---

MIT license. Made by [Cortexduo](https://cortexduo.com/en/). Not affiliated with Amazon.
