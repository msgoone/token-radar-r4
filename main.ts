// Token Radar R4 — a launch radar with its validation on the cover.
// Node 22, standard library only. Reads /input/snapshot.json (or --input),
// writes /output/board.json + data.js, copies dashboard/ + screenshots/,
// and writes /output/dossier.json via vendor/makefun-board.ts.
//
// Model, in one breath: every one of the snapshot's 758 protocols is
// accounted for — priced (token trades), ranked (pre-token, eligible) or
// excluded with a named reason. A ranked row's implied value is
//   TVL x shrunk category median mcap/TVL x damped 7d growth x maturity.
// Launch odds are a logistic model of P(mcap/TVL >= 0.5) fitted on the
// priced protocols. Both are validated walk-forward (fit on the earlier
// half by listing date, scored on the later half) at runtime, and the
// dashboard prints those numbers first: no number on the cover is typed
// by hand, every one is recomputed from the snapshot on each run.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

interface Protocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: Protocol[]; watchlist: string[] }

const here = fileURLToPath(new URL('.', import.meta.url));
const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
};
const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) { process.stderr.write(`token radar: no snapshot at ${inputFile}\n`); process.exit(2); }
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snap = JSON.parse(readFileSync(inputFile, 'utf8')) as Snapshot;
const P = snap.protocols;
const watch = new Set(snap.watchlist);
const asOf = Date.parse(snap.as_of);

// ---------- accounting: all 758, no row silently dropped ----------
const EXCLUDED_CATS = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
type Bucket = 'priced' | 'ranked' | 'wrapped-or-cex' | 'versioned' | 'token-unpriced';
function bucket(p: Protocol): Bucket {
  if (p.mcap_usd !== null && p.mcap_usd > 0) return 'priced';
  if (p.gecko_id !== null || p.symbol !== null) return 'token-unpriced';
  if ((p.category !== null && EXCLUDED_CATS.has(p.category)) || WRAPPED.test(p.name) ||
      EXCHANGES.some((e) => p.name.startsWith(e))) return 'wrapped-or-cex';
  if (VERSIONED.test(p.name)) return 'versioned';
  return 'ranked';
}
const buckets: Record<Bucket, Protocol[]> = { priced: [], ranked: [], 'wrapped-or-cex': [], versioned: [], 'token-unpriced': [] };
for (const p of P) buckets[bucket(p)].push(p);

// ---------- category multiples, shrunk toward the global median ----------
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const SHRINK_K = 8;
const MULT_FLOOR = 0.02, MULT_CAP = 2.0; // winsorised: one priced peer must not price a category at x80
function multipleModel(priced: Protocol[]) {
  const global = median(priced.map((p) => p.mcap_usd! / p.tvl_usd));
  const byCat = new Map<string, number[]>();
  for (const p of priced) {
    const key = p.category ?? 'Uncategorised';
    byCat.set(key, [...(byCat.get(key) ?? []), p.mcap_usd! / p.tvl_usd]);
  }
  const catN = new Map([...byCat].map(([k, v]) => [k, v.length]));
  const mult = (p: Protocol): number => {
    const v = byCat.get(p.category ?? 'Uncategorised');
    if (!v || v.length === 0) return global;
    return clamp((v.length * median(v) + SHRINK_K * global) / (v.length + SHRINK_K), MULT_FLOOR, MULT_CAP);
  };
  return { global, mult, catN };
}
const model = multipleModel(buckets.priced);

// ---------- launch odds: logistic P(mcap/TVL >= 0.5), fixed-iteration GD ----------
const ODDS_TARGET = 0.5;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const ageYears = (p: Protocol): number =>
  p.listed_at ? Math.max(0, (asOf - Date.parse(p.listed_at)) / 31_557_600_000) : 1;
function features(p: Protocol, m: ReturnType<typeof multipleModel>): number[] {
  const lt = Math.log10(Math.max(p.tvl_usd, 1)) - 8;
  return [1, Math.log(m.mult(p) / m.global), lt,
    clamp(p.change_7d ?? 0, -20, 20) / 10, Math.min(ageYears(p), 6), Math.min(p.chains.length, 10) / 5, lt * lt];
}
function fitLogistic(X: number[][], y: number[]): number[] {
  const w = new Array(X[0]!.length).fill(0);
  for (let iter = 0; iter < 3000; iter++) {
    const g = new Array(w.length).fill(0);
    for (let i = 0; i < X.length; i++) {
      const z = clamp(X[i]!.reduce((s, x, j) => s + x * w[j]!, 0), -30, 30);
      const err = 1 / (1 + Math.exp(-z)) - y[i]!;
      for (let j = 0; j < w.length; j++) g[j] += err * X[i]![j]!;
    }
    for (let j = 0; j < w.length; j++) w[j] -= 0.05 * (g[j] / X.length + 0.01 * w[j]!);
  }
  return w;
}
const oddsOf = (w: number[], x: number[]): number =>
  1 / (1 + Math.exp(-clamp(x.reduce((s, v, j) => s + v * w[j]!, 0), -30, 30)));
const oddsW = fitLogistic(
  buckets.priced.map((p) => features(p, model)),
  buckets.priced.map((p) => (p.mcap_usd! / p.tvl_usd >= ODDS_TARGET ? 1 : 0)),
);

// ---------- validation: expanding-window folds by listing date ----------
// Fit on the earliest-listed 40%, score the next 15%; expand and repeat
// (4 folds). Multiples and odds are refit inside each fold — no leakage
// from the scored protocols into their own prediction.
const dated = buckets.priced.filter((p) => p.listed_at !== null)
  .sort((a, b) => a.listed_at!.localeCompare(b.listed_at!) || a.slug.localeCompare(b.slug));
const ratios: number[] = [], wfP: number[] = [], wfY: number[] = [];
let trainN = 0;
for (let fold = 0; fold < 4; fold++) {
  const cut = Math.floor(dated.length * (0.4 + 0.15 * fold));
  const end = fold < 3 ? Math.floor(dated.length * (0.55 + 0.15 * fold)) : dated.length;
  const train = dated.slice(0, cut), test = dated.slice(cut, end);
  trainN = train.length;
  const fm = multipleModel(train);
  const fw = fitLogistic(train.map((p) => features(p, fm)),
    train.map((p) => (p.mcap_usd! / p.tvl_usd >= ODDS_TARGET ? 1 : 0)));
  for (const p of test) {
    ratios.push((p.mcap_usd! / p.tvl_usd) / fm.mult(p));
    wfP.push(oddsOf(fw, features(p, fm)));
    wfY.push(p.mcap_usd! / p.tvl_usd >= ODDS_TARGET ? 1 : 0);
  }
}
const brier = wfP.reduce((s, p, i) => s + (p - wfY[i]!) ** 2, 0) / wfP.length;
const pos = wfP.filter((_, i) => wfY[i] === 1), neg = wfP.filter((_, i) => wfY[i] === 0);
const auc = pos.reduce((s, a) => s + neg.reduce((t, b) => t + (a > b ? 1 : a === b ? 0.5 : 0), 0), 0) / (pos.length * neg.length);
const validation = {
  priced: buckets.priced.length, train: trainN, test: wfY.length, folds: 4,
  globalMedian: model.global,
  wfMedianRatio: median(ratios),
  wfWithin3x: ratios.filter((r) => r >= 1 / 3 && r <= 3).length / ratios.length,
  wfWithin10x: ratios.filter((r) => r >= 0.1 && r <= 10).length / ratios.length,
  brier, auc, baseRate: wfY.reduce((s, y) => s + y, 0) / wfY.length,
};

// ---------- implied value + farm plan ----------
const growthAdj = (p: Protocol) => 1 + 0.0025 * clamp(p.change_7d ?? 0, -20, 20); // 7d move, damped 75%
const maturityAdj = (p: Protocol) => (!p.listed_at ? 1 : ageYears(p) >= 2 ? 1.05 : ageYears(p) < 0.5 ? 0.95 : 1);
const implied = (p: Protocol) => Math.max(1, Math.round(p.tvl_usd * model.mult(p) * growthAdj(p) * maturityAdj(p)));

const ACTION: Record<string, string> = {
  'Dexs': 'swap through its pools weekly and add a small LP position in its deepest pair',
  'Lending': 'supply a blue-chip asset, borrow a small amount against it, and repay on a weekly cycle',
  'Yield': 'deposit into its main vault and let the position season without withdrawing',
  'Yield Aggregator': 'deposit into its flagship strategy vault and keep the receipt token staked',
  'RWA': 'hold its tokenised-asset product through a full monthly distribution cycle',
  'Derivatives': 'open small hedged positions on its main market and close them weekly',
  'Basis Trading': 'hold its delta-neutral vault share through at least one funding cycle',
  'CDP': 'mint a small stablecoin position at a conservative ratio and keep it open',
  'Risk Curators': 'deposit into a curated vault it manages and stay through one rebalance',
  'Onchain Capital Allocator': 'allocate to its flagship strategy and hold the share token',
  'Chain': 'bridge a small amount in, transact weekly, and deploy a trivial contract',
  'Staking Pool': 'stake through its pool and compound rewards instead of claiming them',
  'Privacy': 'use its shielded pool for small regular transfers',
  'Indexes': 'hold its index token and rebalance with it monthly',
  'Prediction Market': 'trade small positions in several markets and settle them',
  'Options': 'buy small weekly options and let some expire in the money',
  'NFT Marketplace': 'list and buy low-value items to build a trading history',
  'Gaming': 'play its live game weekly and hold its in-game assets',
  'Social': 'post and transact through its social graph weekly',
  'Services': 'pay for its service on-chain and renew monthly',
  'Insurance': 'buy a small cover policy and hold it to expiry',
  'Payments': 'route small payments through it weekly',
  'Bridge Aggregator': 'route small cross-chain transfers through it monthly',
};
function farmSteps(p: Protocol): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const action = ACTION[p.category ?? ''] ?? 'use its core product weekly with real, small transactions';
  const tier = p.tvl_usd >= 5e8 ? '$2,000-$10,000' : p.tvl_usd >= 1e8 ? '$500-$2,000' : p.tvl_usd >= 2e7 ? '$100-$500' : '$25-$100';
  const big = p.tvl_usd >= 1e8;
  return [
    `Start on ${chain}: ${action} on ${p.name}; keep the same wallet for every step so the history compounds. Cost: ${tier} of capital at risk plus gas. Time: about 30 minutes to set up.`,
    `Repeat the core action once a week for 8-12 weeks rather than one large deposit; steady weeks usually beat one whale day in points snapshots. Cost: gas only, roughly $1-$5 per week on ${chain}. Time: 10 minutes per week.`,
    `Check ${p.name}'s points, quests or leaderboard page every two weeks and finish any free tasks; screenshot your rank each time. Cost: $0 beyond gas. Time: 15 minutes per check.`,
    big
      ? `Size for dilution: at ${p.name}'s TVL a small wallet is a rounding error, so favour breadth (more weeks, more products) over size. Cost: stay inside the ${tier} band. Time: review monthly, 20 minutes.`
      : `Size for the snapshot: ${p.name} is still small enough that a ${tier} position can rank; add in two tranches a month apart instead of all at once. Cost: ${tier} total. Time: 20 minutes per tranche.`,
    `Keep records (dates, amounts, wallet) and re-check monthly whether ${p.name} still records no token; if a launch is announced, claim in the first window and never pay a claim fee. Cost: $0. Time: 10 minutes per month.`,
  ];
}

const ranked = [...buckets.ranked].sort((a, b) => implied(b) - implied(a) || a.slug.localeCompare(b.slug));
const rows = ranked.map((p, i) => ({
  slug: p.slug, name: p.name, rank: i + 1, implied_value_usd: implied(p),
  farm_steps: farmSteps(p),
  category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d,
  listed_at: p.listed_at, watchlist: watch.has(p.slug),
  multiple: Number(model.mult(p).toFixed(4)),
  category_priced_n: model.catN.get(p.category ?? 'Uncategorised') ?? 0,
  odds: Number(oddsOf(oddsW, features(p, model)).toFixed(3)),
}));
const missing = snap.watchlist.filter((s) => !rows.some((r) => r.slug === s));
if (missing.length > 0 || rows.length < 100) {
  process.stderr.write(`token radar: board invalid, ${rows.length} rows, missing watchlist ${missing.join(',')}\n`);
  process.exit(1);
}

// ---------- write outputs ----------
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows })}\n`);
const meta = {
  asOf: snap.as_of, source: snap.source, floor: snap.floor_usd,
  total: P.length, priced: buckets.priced.length, ranked: rows.length,
  wrappedOrCex: buckets['wrapped-or-cex'].length, versioned: buckets.versioned.length,
  tokenUnpriced: buckets['token-unpriced'].length,
  watchlistTotal: snap.watchlist.length,
  watchlistCovered: snap.watchlist.length - missing.length,
  boardImplied: rows.reduce((s, r) => s + r.implied_value_usd, 0),
  validation,
};
const compact = rows.map((r) => [r.rank, r.slug, r.name, r.category, r.chains.join(', '), r.tvl_usd,
  r.change_7d, r.listed_at, r.implied_value_usd, r.multiple, r.odds, r.watchlist ? 1 : 0, r.category_priced_n]);
writeFileSync(join(out, 'data.js'),
  `window.RADAR=${JSON.stringify({ meta, rows: compact })};\n`);
for (const dir of ['dashboard', 'screenshots']) {
  const from = join(here, dir), to = join(out, dir);
  if (!existsSync(from)) continue;
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(from)) if (!f.startsWith('.')) copyFileSync(join(from, f), join(to, f));
}
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65_536 }));
process.stdout.write(`token radar: ${rows.length} ranked, watchlist ${meta.watchlistCovered}/${meta.watchlistTotal}, ` +
  `walk-forward Brier ${brier.toFixed(3)} AUC ${auc.toFixed(3)}, median ratio ${validation.wfMedianRatio.toFixed(2)}\n`);
