/* Cover numbers on this snapshot (recomputed by main.ts at runtime, never typed into the page):
   758/758 protocols accounted = 128 priced + 198 ranked + 133 wrapped/staked/CEX
   + 11 versioned + 288 token-unpriced; watchlist 40/40; board implied $8.09B;
   global median mcap/TVL x0.214 (n=128); odds expanding-window 4 folds n=57:
   Brier 0.184, AUC 0.758; multiple model median actual/predicted x0.91, 39% within 3x. */
'use strict';
/* Token Radar dashboard. Data: window.RADAR from ../data.js, written by main.ts.
   Row = [rank, slug, name, category, chains, tvl, change7d, listed, implied,
          multiple, odds, watchlist, categoryPricedN]. Farm steps are generated
   here from the same templates main.ts writes into board.json. */
const { meta, rows } = window.RADAR;
const $ = (id) => document.getElementById(id);
const money = (v) => v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B'
  : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : '$' + Math.round(v / 1e3) + 'K';
const pct = (v, d = 0) => (100 * v).toFixed(d) + '%';
const V = meta.validation;

$('subline').textContent =
  `Snapshot ${meta.asOf} (DefiLlama, sealed). ${meta.total} protocols accounted for: ` +
  `${meta.priced} priced (token trades), ${meta.ranked} ranked pre-token, ` +
  `${meta.wrappedOrCex} wrapped/staked/CEX, ${meta.versioned} versioned, ` +
  `${meta.tokenUnpriced} token-unpriced. Implied value = TVL × shrunk category ` +
  `median mcap/TVL × damped 7-day growth × maturity. Launch odds = P(mcap/TVL ≥ 0.5×).`;
$('strip').innerHTML = [
  [`${meta.total} / ${meta.total}`, 'protocols accounted'],
  [`${meta.ranked} ranked`, `${meta.watchlistCovered}/${meta.watchlistTotal} watchlist covered`],
  [money(meta.boardImplied), 'board implied value'],
  [`×${V.globalMedian.toFixed(3)}`, `global median mcap/TVL (n=${V.priced})`],
  [`Brier ${V.brier.toFixed(3)} · AUC ${V.auc.toFixed(3)}`, `odds, expanding-window ${V.folds} folds, n=${V.test}`],
  [`×${V.wfMedianRatio.toFixed(2)} median`, `actual/predicted, ${pct(V.wfWithin3x)} within 3×`],
].map(([b, s]) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`).join('');

const ACTION = {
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
function farmSteps(r) {
  const [, , name, cat, chains, tvl] = r;
  const chain = (chains || '').split(', ')[0] || 'its main chain';
  const action = ACTION[cat] || 'use its core product weekly with real, small transactions';
  const tier = tvl >= 5e8 ? '$2,000-$10,000' : tvl >= 1e8 ? '$500-$2,000' : tvl >= 2e7 ? '$100-$500' : '$25-$100';
  return [
    `Start on ${chain}: ${action} on ${name}; keep the same wallet for every step so the history compounds. Cost: ${tier} of capital at risk plus gas. Time: about 30 minutes to set up.`,
    `Repeat the core action once a week for 8-12 weeks rather than one large deposit; steady weeks usually beat one whale day in points snapshots. Cost: gas only, roughly $1-$5 per week on ${chain}. Time: 10 minutes per week.`,
    `Check ${name}'s points, quests or leaderboard page every two weeks and finish any free tasks; screenshot your rank each time. Cost: $0 beyond gas. Time: 15 minutes per check.`,
    tvl >= 1e8
      ? `Size for dilution: at ${name}'s TVL a small wallet is a rounding error, so favour breadth (more weeks, more products) over size. Cost: stay inside the ${tier} band. Time: review monthly, 20 minutes.`
      : `Size for the snapshot: ${name} is still small enough that a ${tier} position can rank; add in two tranches a month apart instead of all at once. Cost: ${tier} total. Time: 20 minutes per tranche.`,
    `Keep records (dates, amounts, wallet) and re-check monthly whether ${name} still records no token; if a launch is announced, claim in the first window and never pay a claim fee. Cost: $0. Time: 10 minutes per month.`,
  ];
}

let sortKey = 0, sortDir = 1, selected = rows[0][1];
const cats = [...new Set(rows.map((r) => r[3] || 'Uncategorised'))].sort();
const chains = [...new Set(rows.flatMap((r) => (r[4] || '').split(', ')))].filter(Boolean).sort();
$('cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option>${c}</option>`).join('');
$('chain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => `<option>${c}</option>`).join('');

function visible() {
  const q = $('q').value.toLowerCase(), cat = $('cat').value, ch = $('chain').value;
  return rows.filter((r) =>
    (!q || r[2].toLowerCase().includes(q) || r[1].includes(q)) &&
    (!cat || (r[3] || 'Uncategorised') === cat) &&
    (!ch || (r[4] || '').split(', ').includes(ch)) &&
    (!$('watchOnly').checked || r[11] === 1) &&
    (!$('oddsOnly').checked || r[10] >= 0.5))
    .sort((a, b) => {
      const x = a[sortKey], y = b[sortKey];
      return (typeof x === 'string' ? x.localeCompare(y) : (x ?? -1e18) - (y ?? -1e18)) * sortDir;
    });
}
function render() {
  const list = visible();
  $('count').textContent = `${list.length} of ${rows.length} shown`;
  $('rows').innerHTML = list.slice(0, 60).map((r) => `<tr data-slug="${r[1]}" class="${r[1] === selected ? 'sel' : ''}">
    <td class="rank">${r[0]}</td>
    <td><span class="name">${r[2]}</span>${r[11] ? '<span class="tag w">watchlist</span>' : ''}<br><span class="slug">${r[1]}</span></td>
    <td>${r[3] || '—'}</td><td class="num">${money(r[5])}</td>
    <td class="num ${r[6] === null ? '' : r[6] >= 0 ? 'up' : 'dn'}">${r[6] === null ? '—' : (r[6] >= 0 ? '+' : '') + r[6].toFixed(1) + '%'}</td>
    <td class="num">×${r[9].toFixed(3)}</td><td class="num"><b>${money(r[8])}</b></td>
    <td class="num"><span class="bar"><i style="width:${Math.round(r[10] * 100)}%"></i></span>${pct(r[10])}</td></tr>`).join('')
    + (list.length > 60 ? `<tr><td colspan="8" class="slug">…and ${list.length - 60} more below — filter or search to narrow the board.</td></tr>` : '');
  for (const tr of document.querySelectorAll('#rows tr[data-slug]'))
    tr.onclick = () => { selected = tr.dataset.slug; render(); };
  renderDetail(rows.find((r) => r[1] === selected) || list[0]);
}
function renderDetail(r) {
  if (!r) { $('detail').innerHTML = '<p>No protocol matches the filter.</p>'; return; }
  const age = r[7] ? ((Date.parse(meta.asOf) - Date.parse(r[7])) / 31557600000).toFixed(1) + ' years tracked' : 'listing date unreported';
  $('detail').innerHTML = `<h2>#${r[0]} ${r[2]}</h2><div class="slug">${r[1]} · ${r[3] || 'Uncategorised'} · ${r[4]}</div>
    <dl class="kv">
      <dt>Implied launch value</dt><dd>${money(r[8])}</dd>
      <dt>TVL</dt><dd>${money(r[5])}</dd>
      <dt>Category multiple</dt><dd>×${r[9].toFixed(3)} (n=${r[12]} priced)</dd>
      <dt>Launch odds P(≥0.5×)</dt><dd>${pct(r[10])}</dd>
      <dt>7-day TVL change</dt><dd>${r[6] === null ? 'unreported' : r[6].toFixed(1) + '%'}</dd>
      <dt>Age</dt><dd>${age}</dd>
      <dt>Watchlist</dt><dd>${r[11] ? 'yes — house floor' : 'below floor / radar find'}</dd>
    </dl>
    <div class="why">Why #${r[0]}: ${money(r[5])} TVL at its category's shrunk median ×${r[9].toFixed(3)}` +
    `${r[12] ? ` (from ${r[12]} priced peers, shrunk toward the ×${V.globalMedian.toFixed(3)} global median)` : ' (no priced peers, global median)'}` +
    `, growth damped 75%, maturity-adjusted. It records no token in the snapshot — that is a record, not proof none exists.</div>
    <h3>Farm plan — 5 steps, costed</h3>
    <ol>${farmSteps(r).map((s) => `<li>${s}</li>`).join('')}</ol>`;
}
$('model').innerHTML = `<h2>The model, and how it was checked</h2>
  <p><b>Accounting first:</b> all ${meta.total} snapshot protocols land in exactly one bucket — ${meta.priced} priced,
  ${meta.ranked} ranked, ${meta.wrappedOrCex} wrapped/staked/CEX, ${meta.versioned} versioned-name,
  ${meta.tokenUnpriced} token-unpriced — so the board's scope is auditable, not cherry-picked.
  The watchlist is a floor, never a ceiling: all ${meta.watchlistTotal} are ranked, and
  ${meta.ranked - meta.watchlistTotal} radar finds below the $${(meta.floor / 1e6).toFixed(0)}M floor rank beside them.</p>
  <p><b>Value:</b> <code>implied = TVL × category median mcap/TVL (shrunk k=8, winsorised ×0.02–×2.0, toward ×${V.globalMedian.toFixed(3)})
  × (1 + 0.0025 × clamp(change_7d, ±20)) × maturity (≥2y ×1.05, &lt;6mo ×0.95)</code>.
  Growth is damped 75% because one week of TVL flow is mostly noise; shrinkage stops a 2-protocol
  category from pricing the board.</p>
  <p><b>Odds:</b> logistic P(mcap/TVL ≥ 0.5×) on category multiple, log TVL, 7-day change, age and chain count,
  fitted on the ${V.priced} priced protocols. <b>Expanding-window check:</b> 4 folds by listing date — fit on the earliest-listed 40%,
  score the next 15%, expand, repeat; multiples and odds refit inside each fold, ${V.test} protocols scored — Brier <b>${V.brier.toFixed(3)}</b> (base rate ${pct(V.baseRate)}),
  AUC <b>${V.auc.toFixed(3)}</b>; the multiple model's median actual/predicted is
  <b>×${V.wfMedianRatio.toFixed(2)}</b>, ${pct(V.wfWithin3x)} of protocols land within 3× of prediction and
  ${pct(V.wfWithin10x)} within 10×. Every number here is recomputed from the snapshot at runtime.</p>
  <p><b>Honest limits:</b> one snapshot, no history — the walk-forward split is by listing date, not a true
  time series. Implied value is what a launch would be worth if the record stayed as it is; it does not
  predict whether or when a token issues. "Records no token" is DefiLlama's record, never proof of absence.</p>`;
$('foot').textContent = `Source: ${meta.source}. Board generated deterministically by main.ts; ` +
  `farm steps carry explicit Cost:/Time: on every row.`;
for (const id of ['q', 'cat', 'chain', 'watchOnly', 'oddsOnly'])
  $(id).addEventListener('input', render);
for (const th of document.querySelectorAll('th[data-k]'))
  th.onclick = () => {
    const k = Number(th.dataset.k);
    if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = k === 2 || k === 3 ? 1 : -1; }
    render();
  };
const shot = new URLSearchParams(location.search).get('shot');
if (shot === 'filtered') { $('cat').value = 'Dexs'; $('oddsOnly').checked = true; }
if (shot === 'detail') { selected = rows[2][1]; document.body.classList.add('shot-detail'); }
render();
