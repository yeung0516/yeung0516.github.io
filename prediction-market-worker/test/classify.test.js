import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyDroppedPending,
  classifyKalshiOpenMarket,
  classifyKalshiUnopenedEvent,
  classifyKalshiUnopenedMarket,
  classifyPolymarketEvent,
  composeTitle,
  foldByEvent,
  identityHash,
  kalshiEventUrl,
  kalshiRecurringShort,
  polymarketPending,
} from "../src/classify.js";

const NOW = Date.parse("2026-12-09T07:00:00.000Z");

test("composes a Kalshi title from the event title and subtitle", () => {
  assert.equal(composeTitle("SpaceX compute", "nameplate compute"), "SpaceX compute — nameplate compute");
  assert.equal(composeTitle("Same title", "Same title"), "Same title");
});

test("builds a lowercase two-segment Kalshi event URL", () => {
  assert.equal(
    kalshiEventUrl("KXSPCXA", "KXSPCXA-28FEBNPC"),
    "https://kalshi.com/markets/kxspcxa/kxspcxa-28febnpc",
  );
});

test("Kalshi unopened events are pending, including recurring series", () => {
  const row = classifyKalshiUnopenedEvent({
    event_ticker: "KXBTC15M-26DEC09",
    series_ticker: "KXBTC15M",
    title: "Bitcoin 15 minute",
    sub_title: "above strike",
    category: "Crypto",
  }, { frequency: "fifteen_min", category: "Crypto" });

  assert.equal(row.status, "pending");
  assert.equal(row.platform, "kalshi");
  assert.equal(row.id, "kalshi:KXBTC15M-26DEC09");
  assert.equal(row.recurringShort, true);
  assert.equal(row.upstreamStatus, "unopened");
  assert.equal(row.category, "Crypto");
  assert.equal(row.seenOnEvents, 1);
});

test("a one_off series stays on the calendar even in a short-horizon category", () => {
  assert.equal(kalshiRecurringShort({
    frequency: "one_off",
    seriesTicker: "KXSPCXA",
    category: "Financials",
    openAt: "2026-12-09T15:00:00.000Z",
    closeAt: "2026-12-09T16:00:00.000Z",
  }), false);
});

test("a 15M ticker is recurring before series metadata arrives", () => {
  assert.equal(kalshiRecurringShort({
    frequency: "",
    seriesTicker: "KXETH15M",
    category: "Sports",
  }), true);
});

test("an unknown sports window is not treated as a recurring series", () => {
  assert.equal(kalshiRecurringShort({
    frequency: "",
    seriesTicker: "KXNCAAWB",
    category: "Sports",
    openAt: "2026-12-09T07:00:00.000Z",
    closeAt: "2026-12-09T12:00:00.000Z",
  }), false);
});

test("multivariate Kalshi contracts are skipped", () => {
  assert.equal(classifyKalshiUnopenedEvent({
    event_ticker: "KXMVECROSS-1",
    series_ticker: "KXMVECROSS",
    title: "Combo",
  }, null), null);
  assert.equal(classifyKalshiOpenMarket({
    ticker: "KXMVECROSS-1-A",
    event_ticker: "KXMVECROSS-1",
    status: "active",
    created_time: "2026-12-09T06:00:00.000Z",
    title: "Combo",
  }, null, NOW), null);
});

test("a recently activated Kalshi market is new and an old one is skipped", () => {
  const fresh = classifyKalshiOpenMarket({
    ticker: "KXSPCXA-28FEBNPC-3",
    event_ticker: "KXSPCXA-28FEBNPC",
    status: "active",
    title: "SpaceX compute above 3",
    created_time: "2026-12-09T01:03:44.037Z",
    open_time: "2026-12-09T15:00:00.000Z",
    close_time: "2029-02-16T15:00:00.000Z",
  }, { frequency: "one_off", category: "Financials" }, NOW);
  assert.equal(fresh.status, "new");
  assert.equal(fresh.recurringShort, false);
  assert.equal(fresh.upstreamStatus, "active");

  assert.equal(classifyKalshiOpenMarket({
    ticker: "KXOLD-1-A",
    event_ticker: "KXOLD-1",
    status: "active",
    title: "Old contract",
    created_time: "2020-01-01T00:00:00.000Z",
    open_time: "2020-01-02T00:00:00.000Z",
  }, null, NOW), null);
});

test("unopened Kalshi markets keep initialized status and fold to the earliest open", () => {
  const row = classifyKalshiUnopenedMarket({
    ticker: "KXBTC15M-26DEC09-T1",
    event_ticker: "KXBTC15M-26DEC09",
    status: "initialized",
    title: "Bitcoin above 100",
    created_time: "2026-12-09T06:00:00.000Z",
    open_time: "2026-12-09T08:00:00.000Z",
    close_time: "2026-12-09T08:15:00.000Z",
  }, null);
  assert.equal(row.status, "pending");
  assert.equal(row.upstreamStatus, "initialized");
  const later = { ...row, openAt: "2026-12-09T09:00:00.000Z", closeAt: "2026-12-09T10:00:00.000Z" };
  const folded = foldByEvent([later, row]);
  assert.equal(folded.length, 1);
  assert.equal(folded[0].openAt, "2026-12-09T08:00:00.000Z");
  assert.equal(folded[0].closeAt, "2026-12-09T10:00:00.000Z");
});

test("Polymarket is new when public pending flags are false, even with a future start", () => {
  const event = {
    id: "1532876",
    title: "Hourly crypto",
    slug: "hourly-crypto",
    createdAt: "2026-12-09T06:00:00.000Z",
    startDate: "2026-12-20T00:00:00.000Z",
    endDate: "2026-12-20T01:00:00.000Z",
    closed: false,
    active: true,
    pendingDeployment: false,
    deploying: false,
    acceptingOrders: false,
    tags: [{ slug: "crypto", label: "Crypto" }],
    series: [{ slug: "hourly-crypto", recurrence: "daily" }],
    markets: [{ pendingDeployment: false, deploying: false, acceptingOrders: false }],
  };
  assert.equal(polymarketPending(event), false);
  const row = classifyPolymarketEvent(event, NOW);
  assert.equal(row.status, "new");
  assert.equal(row.recurringShort, false);
  assert.equal(row.category, "Crypto");
  assert.equal(row.url, "https://polymarket.com/event/hourly-crypto");
  assert.equal(row.openAt, "2026-12-20T00:00:00.000Z");
});

test("Polymarket recurring tags and 5m series are short-horizon new rows", () => {
  const row = classifyPolymarketEvent({
    id: "9",
    title: "Solana up or down",
    slug: "sol-up",
    createdAt: "2026-12-09T06:50:00.000Z",
    startDate: "2026-12-09T06:55:00.000Z",
    endDate: "2026-12-09T07:00:00.000Z",
    closed: false,
    active: true,
    pendingDeployment: false,
    deploying: false,
    tags: [{ slug: "recurring", label: "Recurring" }, { slug: "5M", label: "5M" }, { slug: "crypto", label: "Crypto" }],
    series: [{ slug: "sol-up-or-down-5m", recurrence: "5m" }],
    markets: [{ pendingDeployment: false, deploying: false }],
  }, NOW);
  assert.equal(row.status, "new");
  assert.equal(row.recurringShort, true);
});

test("Polymarket pending is stored only when a public flag is true", () => {
  const row = classifyPolymarketEvent({
    id: "42",
    title: "Awaiting deployment",
    slug: "awaiting",
    createdAt: "2026-01-01T00:00:00.000Z",
    closed: false,
    active: false,
    pendingDeployment: false,
    deploying: false,
    markets: [{ pendingDeployment: true, deploying: false }],
  }, NOW);
  assert.equal(row.status, "pending");
  assert.equal(row.upstreamStatus, "pendingDeployment");
  assert.equal(classifyPolymarketEvent({
    id: "7",
    title: "Old and live",
    slug: "old",
    createdAt: "2020-01-01T00:00:00.000Z",
    pendingDeployment: false,
    deploying: false,
    active: true,
    closed: false,
  }, NOW), null);
});

test("a dropped Kalshi pending row becomes new only after its open time has passed", () => {
  const base = {
    id: "kalshi:KX",
    platform: "kalshi",
    nativeId: "KX",
    title: "Question",
    category: "Economics",
    status: "pending",
    url: "https://kalshi.com/markets/kx/kx",
    seriesKey: "KX",
    seriesFrequency: "one_off",
    recurringShort: false,
    upstreamStatus: "unopened",
  };
  const opened = classifyDroppedPending({
    ...base,
    listedAt: "2026-12-01T00:00:00.000Z",
    openAt: "2026-12-09T06:00:00.000Z",
  }, NOW);
  assert.equal(opened.status, "new");
  assert.equal(opened.active, 1);

  const stillAhead = classifyDroppedPending({
    ...base,
    listedAt: "2026-12-09T06:00:00.000Z",
    openAt: "2026-12-20T00:00:00.000Z",
  }, NOW);
  assert.equal(stillAhead.active, 0);
  assert.equal(stillAhead.status, "pending");
});

test("identity hashes change when the public fields change", () => {
  const row = {
    platform: "kalshi",
    nativeId: "KX",
    title: "Question",
    category: "Economics",
    status: "pending",
    url: "https://kalshi.com/markets/kx/kx",
    seriesKey: "KX",
    seriesFrequency: "one_off",
    recurringShort: false,
    upstreamStatus: "unopened",
  };
  assert.equal(identityHash(row), identityHash({ ...row }));
  assert.notEqual(identityHash(row), identityHash({ ...row, status: "new" }));
});
