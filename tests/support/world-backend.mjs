// Disposable PostgREST contract fixture. Never connects to the linked project.
import { createServer } from "node:http";
let snapshots = new Map();
let failWrite = false, failRead = false, failFeed = false, failPolicy = false;
let contentSince = null;
// Buckets a test sets; null serves the ones the collector would have counted from the fixture rows.
let aggregateBuckets = null;
let calls = [];
const makeRows = () => Array.from({ length: 620 }, (_, i) => ({
  post_key: `fixture-${i}`, label: i % 3 === 0 ? "neutral" : i % 3 === 1 ? "bullish" : "bearish",
  sentiment_score: i % 3 === 0 ? 5 : i % 3 === 1 ? 8 : 2, confidence: .9,
  analyzed_at: new Date(Date.now() - 60_000 - i * 1000).toISOString()
}));
const symbol = (i) => i >= 500 ? "LATE" : `S${i % 12}`;
/** The collector's numeric summary of the same rows: page totals come from these, never from the title rows. */
const makeBuckets = () => {
  const buckets = new Map();
  makeRows().forEach((row, i) => {
    const bucket = buckets.get(symbol(i)) ?? { at: row.analyzed_at, source: "toss_stock_community", market: "us", symbol: symbol(i), bullish: 0, bearish: 0, neutral: 0, score_sum: 0 };
    bucket[row.label] += 1; if (row.label !== "neutral") bucket.score_sum += row.sentiment_score;
    buckets.set(symbol(i), bucket);
  });
  return [...buckets.values()];
};
const policyBlocked = process.env.POLICY_TEST_BLOCKED === "1";
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:3101");
  const send = (status, value) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
  let body = ""; for await (const part of req) body += part;
  if (url.pathname === "/_control") {
    if (req.method === "POST") {
      const control = JSON.parse(body || "{}");
      failWrite = Boolean(control.failWrite); failRead = Boolean(control.failRead);
      failFeed = Boolean(control.failFeed);
      failPolicy = Boolean(control.failPolicy);
      contentSince = typeof control.contentSince === "string" ? control.contentSince : null;
      aggregateBuckets = Array.isArray(control.aggregateBuckets) ? control.aggregateBuckets : null;
      if (control.reset) { snapshots.clear(); calls = []; }
    }
    return send(200, { snapshots: [...snapshots.values()], calls });
  }
  const table = url.pathname.split("/").pop(); calls.push({ table, method: req.method, query: url.search });
  if (req.method === "POST") calls[calls.length - 1].payload = JSON.parse(body);
  if (table === "detector_status" && failPolicy) return send(500, { message: "fixture policy unavailable" });
  if (table === "world_snapshots") {
    if (req.method === "POST") {
      if (failWrite) return send(500, { message: "fixture snapshot write failure" });
      const row = JSON.parse(body); snapshots.set(row.bucket_at, row); return send(200, null);
    }
    if (req.method === "DELETE") {
      const cutoff = (url.searchParams.get("bucket_at") ?? "").slice(3);
      for (const key of snapshots.keys()) if (key < cutoff) snapshots.delete(key);
      return send(200, null);
    }
    if (failRead) return send(500, { message: "fixture missing history" });
    const range = url.searchParams.getAll("bucket_at");
    return send(200, [...snapshots.values()].filter((row) => range.every((filter) => filter.startsWith("gte.") ? row.bucket_at >= filter.slice(4) : row.bucket_at < filter.slice(3))));
  }
  if (req.method !== "GET" && req.method !== "HEAD") return send(200, null);
  if (table === "sentiment_results") {
    const start = Number(url.searchParams.get("offset") ?? 0), limit = Number(url.searchParams.get("limit") ?? 1000);
    if (failFeed && start >= 500) return send(500, { message: "fixture feed second-page failure" });
    return send(200, makeRows().slice(start, start + limit));
  }
  if (table === "external_posts") {
    const filter = url.searchParams.get("post_key") ?? "";
    return send(200, makeRows().filter((row) => filter.includes(`\"${row.post_key}\"`) || new RegExp(`(?:\\(|,)${row.post_key}(?:,|\\))`).test(filter)).map((row) => {
      const i = Number(row.post_key.split("-")[1]);
      const source = process.env.AGGREGATE_TEST_MODE === "1" ? ["toss_stock_community_AAPL", "ppomppu_stock", "blind_stock_invest", "dc_krstock"][i % 4] : "toss_stock_community_AAPL";
      return { post_key: row.post_key, source, title: "테스트 수집 제목", clean_title: "테스트 수집 제목", url: "https://example.com/post", symbol: symbol(i) };
    }));
  }
  if (table === "symbol_metadata") return send(200, [...Array.from({ length: 12 }, (_, i) => `S${i}`), "LATE"].map((symbol) => ({ symbol, display_name: symbol === "LATE" ? "다음 페이지 종목" : symbol, market: "us", status: "ready", last_fetched_at: new Date().toISOString() })));
  if (table === "detector_status") {
    if (process.env.AGGREGATE_TEST_MODE === "1") return send(200, [{ singleton: true, collector_last_run_at: new Date().toISOString(), collector_errors: 0, llm_degraded: false, collection_policy: { processing_mode: "scoped_titles", sources: ["toss_stock_community", "ppomppu_stock", "blind_stock_invest", "dc_krstock"].map(source_name => ({ source_name, allow_fetch: true, allow_detail: false, postponed: false, reason: "operator_limited_use", display_mode: "titles", content_since: "2026-11-17T04:58:42Z", article_count: 6 })), aggregate_buckets: ["toss_stock_community", "ppomppu_stock", "blind_stock_invest", "dc_krstock"].map(source => ({ at: new Date(Date.now()-60000).toISOString(), source, market: "kr", symbol: null, bullish: 3, bearish: 1, neutral: 2, score_sum: 26 })) } }]);
    const blocked = policyBlocked && !contentSince;
    // Title rows only show for a source reviewed for titles since a date (filterReviewedSourceRows). The open state is the
    // collector's own: operator_limited_use with its cutoff; `contentSince` switches to a limited review with that cutoff.
    const review = blocked ? { reason: "terms_review_required", display_mode: "aggregate_only", content_since: null }
      : contentSince ? { reason: "reviewed_limited_use", display_mode: "titles", content_since: contentSince }
      : { reason: "operator_limited_use", display_mode: "titles", content_since: "2026-11-17T04:58:42Z" };
    return send(200, [{ singleton: true, collector_last_run_at: new Date().toISOString(), collector_errors: 0, llm_degraded: false, collection_policy: { checked_at: new Date().toISOString(), aggregate_buckets: aggregateBuckets ?? (policyBlocked ? [] : makeBuckets()), sources: [{ source_name: "toss_stock_community", allow_fetch: !blocked, allow_detail: false, postponed: blocked, ...review, article_count: blocked ? 0 : 620 }] } }]);
  }
  return send(200, []);
});
const port = Number(process.env.TEST_BACKEND_PORT || 3101);
server.listen(port, "127.0.0.1", () => process.stdout.write(`World test backend listening on ${port}\n`));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close(() => process.exit(0)));
