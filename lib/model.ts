// Token Launch Radar — valuation model, version 7.
//
// The model reads a sealed snapshot of DeFi protocols and ranks the
// pre-token board (the snapshot watchlist plus early rows below the
// watchlist floor) by implied value. Protocols whose record shows a
// live token are never ranked here; they only supply the comparable
// multiples and the separate live view.
//
// Version 7 changes over version 6:
//   1. Multiple confidence — a category multiple is shrunk further
//      toward the global median when its live-token comparables
//      disagree about market-cap-to-TVL, and each category carries a
//      High / Moderate / Low confidence label.
//   2. Momentum quality — steady outperformance keeps the full
//      momentum reward; outperformance arriving with an extreme
//      absolute weekly move keeps only part of it.
//   3. Seasoning — the linear maturity factor becomes a saturating
//      curve, and every row carries a seasoning badge.
//   4. Downside view — the downside discount is rebuilt from four
//      named components (risk, stability, chain concentration and
//      multiple confidence), each reported separately.
//   5. Rank drivers — every row records which model multipliers lift
//      it most and hold it back most against the board medians.
//
// Everything is deterministic: identical snapshot bytes always yield
// identical output bytes. No clock, randomness or environment value
// is read anywhere in this file.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface DownsideComponents {
  risk_discount: number;
  stability_discount: number;
  chain_discount: number;
  confidence_discount: number;
  total_discount: number;
}

export interface Row {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  relative_change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  risk_adjusted_value_usd: number;
  downside_adjusted_value_usd: number;
  score: number;
  conviction: number;
  momentum_tier: string;
  momentum_quality: string;
  multiple_confidence: string;
  multiple_dispersion: number | null;
  seasoning_badge: string;
  comparable_count: number;
  farm_cost_usd: number;
  farm_hours: number;
  value_per_farmed_usd: number;
  value_per_farm_hour_usd: number;
  category_heat_band: string;
  stability_band: string;
  stability_factor: number;
  concentration_label: string;
  winsorized: boolean;
  category_percentile: number;
  category_rank: number;
  farm_score: number;
  farm_score_band: string;
  risk_rating: string;
  risk_inputs: {
    conviction: number;
    winsorized: boolean;
    chain_concentration: number;
    stability_band: string;
  };
  conviction_inputs: {
    base: number;
    percentile_adjustment: number;
    risk_adjustment: number;
    breadth_adjustment: number;
    relative_momentum_adjustment: number;
    momentum_quality_adjustment: number;
    confidence_adjustment: number;
    total: number;
  };
  downside_components: DownsideComponents;
  why_this_rank: string;
  model: {
    category_multiple: number;
    momentum_multiplier: number;
    momentum_quality_multiplier: number;
    maturity_multiplier: number;
    seasoning_multiplier: number;
    chain_multiplier: number;
    breadth_multiplier: number;
    category_heat_multiplier: number;
    stability_multiplier: number;
    chain_concentration_penalty: number;
    effective_chain_count: number;
    category_median_change_7d: number | null;
    category_positive_share: number | null;
    breadth_conviction_adjustment: number;
    relative_momentum_adjustment: number;
    multiple_dispersion: number | null;
    multiple_confidence: string;
    downside_discount: number;
    downside_components: DownsideComponents;
  };
  farm_steps: string[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export function parseSnapshot(raw: string | unknown): Snapshot {
  let input: any;
  try {
    input = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    throw new SnapshotError('snapshot is not valid JSON');
  }
  const reject = (reason: string): never => {
    throw new SnapshotError(`invalid snapshot: ${reason}`);
  };
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    reject('expected object');
  }
  if (
    typeof input.as_of !== 'string' ||
    !/^\d{4}-\d\d-\d\d$/.test(input.as_of) ||
    typeof input.source !== 'string' ||
    !isFiniteNumber(input.floor_usd) ||
    !Array.isArray(input.protocols) ||
    !Array.isArray(input.watchlist)
  ) {
    reject('invalid top-level fields');
  }
  const expectedKeys = [
    'slug', 'name', 'category', 'chains', 'tvl_usd',
    'change_7d', 'mcap_usd', 'listed_at', 'gecko_id', 'symbol',
  ].sort().join(',');
  const seenSlugs = new Set<string>();
  for (const protocol of input.protocols) {
    if (
      !protocol ||
      typeof protocol !== 'object' ||
      Object.keys(protocol).sort().join(',') !== expectedKeys
    ) {
      reject('protocol fields do not match schema');
    }
    if (
      typeof protocol.slug !== 'string' ||
      !protocol.slug ||
      seenSlugs.has(protocol.slug) ||
      typeof protocol.name !== 'string' ||
      !(protocol.category === null || typeof protocol.category === 'string') ||
      !Array.isArray(protocol.chains) ||
      !protocol.chains.every((chain: any) => typeof chain === 'string') ||
      !isFiniteNumber(protocol.tvl_usd) ||
      !(protocol.change_7d === null || isFiniteNumber(protocol.change_7d)) ||
      !(protocol.mcap_usd === null || isFiniteNumber(protocol.mcap_usd)) ||
      !(protocol.listed_at === null || typeof protocol.listed_at === 'string') ||
      !(protocol.gecko_id === null || typeof protocol.gecko_id === 'string') ||
      !(protocol.symbol === null || typeof protocol.symbol === 'string')
    ) {
      reject(`invalid protocol ${String(protocol.slug)}`);
    }
    seenSlugs.add(protocol.slug);
  }
  if (!input.watchlist.every((slug: any) => typeof slug === 'string' && seenSlugs.has(slug))) {
    reject('invalid watchlist');
  }
  return input as Snapshot;
}

// ---------------------------------------------------------------------------
// Small deterministic helpers
// ---------------------------------------------------------------------------

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Linear-interpolation quantile over a pre-sorted copy. Used only for
// the dispersion measure, so the exact convention matters less than
// that it is fixed forever.
function quantileOf(values: number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const position = fraction * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.min(lower + 1, sorted.length - 1);
  const remainder = position - lower;
  return sorted[lower] * (1 - remainder) + sorted[upper] * remainder;
}

function clampTo(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

function ageInDays(listedAt: string | null, snapshotDate: string): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(listedAt + 'T00:00:00Z');
  const end = Date.parse(snapshotDate + 'T00:00:00Z');
  return Math.floor((end - start) / 86400000);
}

// ---------------------------------------------------------------------------
// Farm plan templates.
//
// These six plan lines are the established farm templates; their
// wording, costs and times are intentionally stable across versions.
// ---------------------------------------------------------------------------

const preferredChains = [
  'Base', 'Arbitrum', 'Solana', 'Binance',
  'Polygon', 'Avalanche', 'Optimism', 'Ethereum',
];

function primaryChain(protocol: Protocol): string {
  for (const chain of preferredChains) {
    if (protocol.chains.includes(chain)) return chain;
  }
  return protocol.chains[0] ?? 'the protocol’s supported chain';
}

function transactionCost(chain: string): string {
  return chain === 'Ethereum' ? 'roughly $8 to $15' : 'cents to about $1';
}

function makeFarmPlan(protocol: Protocol, age: number | null): string[] {
  const chain = primaryChain(protocol), gas = transactionCost(chain);
  const capital = protocol.tvl_usd >= 1e9 ? 250 : protocol.tvl_usd >= 1e8 ? 150 : protocol.tvl_usd >= 2e7 ? 75 : 50;
  const category = (protocol.category ?? '').toLowerCase();
  let action = 'make a generic USDC deposit';
  if (/lending|cdp/.test(category)) action = 'supply capital';
  else if (/dex|yield|aggregator/.test(category)) action = 'provide liquidity';
  else if (/curator|allocator|risk curator/.test(category)) action = 'deposit into a vault';
  else if (/derivative|perpetual/.test(category)) action = 'make a margin deposit and one small hedge';
  else if (/rwa/.test(category)) action = 'mint or hold the asset';
  else if (/basis trading/.test(category)) action = 'deposit and trade a small volume';
  else if (/restaking|staking/.test(category)) action = 'stake';
  else if (/payments|chain/.test(category)) action = 'make a real transfer or payment';
  else if (/insurance/.test(category)) action = 'buy cover';
  const weekly = /lending|cdp/.test(category) ? 'make a small deposit or borrow' : /dex|yield|aggregator|basis/.test(category) ? 'make a small swap' : /governance/.test(category) ? 'cast a vote' : 'make a qualifying deposit';
  const secondChain = protocol.chains.find(candidate => candidate !== chain) ?? chain;
  const secondGas = transactionCost(secondChain);
  const second = protocol.chains.length >= 3 ? `Open a smaller $${Math.floor(capital / 2)} position on ${secondChain}.` : `Add a smaller top-up on ${chain} and check the protocol’s own points or rewards page for a season or campaign to join.`;
  const days = age !== null && age < 180 ? 60 : age !== null && age < 365 ? 45 : 30;
  return [
    `Set up a fresh wallet holding only farm funds, keep its seed phrase offline, and fund it on ${chain}. Cost: ${gas} for one transaction. Time: 20 minutes once.`,
    `On ${chain}, ${action} with $${capital} in farm capital using the protocol’s own interface. Cost: ${gas} for one transaction. Time: 20 minutes once.`,
    `On ${chain}, ${weekly} once each week to leave a qualifying on-chain record. Cost: ${gas} weekly. Time: 10 minutes a week.`,
    second + ` Cost: ${protocol.chains.length >= 3 ? secondGas : gas} for one transaction. Time: 15 minutes once.`,
    `Hold the position for ${days} days so your activity spans more than one snapshot; review it weekly. Cost: $0 while holding. Time: 5 minutes a week.`,
    `Claim only from the link on the protocol’s own points or rewards page, never pay to claim, then record the wallet, dates and transactions in a farm log. Cost: ${gas} only if a free claim transaction is available. Time: 10 minutes once.`
  ];
}

function farmEconomics(protocol: Protocol, steps: string[]): { cost: number; hours: number } {
  const chain = primaryChain(protocol);
  const perTransaction = chain === 'Ethereum' ? 11.5 : 0.5;
  let transactions = 0;
  let weeklyCosts = 0;
  let minutes = 0;
  for (const step of steps) {
    const costText = step.match(/Cost: ([^.]+)\./)?.[1];
    if (costText) {
      if (costText.includes('weekly')) weeklyCosts += perTransaction;
      else if (costText.includes('only if')) transactions += perTransaction * 0.5;
      else if (costText === '$0 while holding') transactions += 0;
      else transactions += perTransaction;
    }
    const once = step.match(/Time: (\d+) minutes once\./);
    const weekly = step.match(/Time: (\d+) minutes a week\./);
    if (once) minutes += Number(once[1]);
    else if (weekly) minutes += Number(weekly[1]) * 4;
  }
  return {
    cost: Math.max(1, +(transactions + weeklyCosts * 4).toFixed(2)),
    hours: +(minutes / 60).toFixed(2),
  };
}

// ---------------------------------------------------------------------------
// Category multiples with multiple confidence (v7 change 1)
//
// Dispersion is the interquartile range of the comparables'
// market-cap-to-TVL ratios divided by their median: a scale-free
// measure of how much the comparables disagree. The category
// multiple starts from the comparable-count shrinkage used before
// and is then pulled further toward the global median as dispersion
// rises, so a category whose comparables disagree wildly earns a
// more cautious multiple.
// ---------------------------------------------------------------------------

const MULTIPLE_FLOOR = 0.02;
const MULTIPLE_CEILING = 1.5;
const COUNT_PRIOR_STRENGTH = 3;
const DISPERSION_SHRINK_RATE = 0.75;
const CONFIDENCE_HIGH_MAX_DISPERSION = 0.85;
const CONFIDENCE_MODERATE_MAX_DISPERSION = 1.6;
const CONFIDENCE_MIN_COMPARABLES = 3;

interface CategoryMultiple {
  multiple: number;
  count: number;
  dispersion: number | null;
  confidence: string;
}

function measureDispersion(samples: number[]): number | null {
  // Fewer than three comparables cannot show agreement or
  // disagreement, so dispersion stays unreported rather than 0.
  if (samples.length < CONFIDENCE_MIN_COMPARABLES) return null;
  const centre = medianOf(samples);
  if (centre <= 0) return null;
  const spread = quantileOf(samples, 0.75) - quantileOf(samples, 0.25);
  return spread / centre;
}

function confidenceLabel(count: number, dispersion: number | null): string {
  if (count < CONFIDENCE_MIN_COMPARABLES || dispersion === null) return 'Low';
  if (dispersion <= CONFIDENCE_HIGH_MAX_DISPERSION) return 'High';
  if (dispersion <= CONFIDENCE_MODERATE_MAX_DISPERSION) return 'Moderate';
  return 'Low';
}

function confidenceConvictionAdjustment(confidence: string): number {
  if (confidence === 'High') return 3;
  if (confidence === 'Low') return -3;
  return 0;
}

function categoryMultiple(samples: number[], globalMultiple: number): CategoryMultiple {
  const count = samples.length;
  const dispersion = measureDispersion(samples);
  const confidence = confidenceLabel(count, dispersion);
  if (count === 0) {
    return { multiple: clampTo(globalMultiple, MULTIPLE_FLOOR, MULTIPLE_CEILING), count, dispersion, confidence };
  }
  const countWeight = count / (count + COUNT_PRIOR_STRENGTH);
  const dispersionWeight = dispersion === null
    ? 1
    : 1 / (1 + DISPERSION_SHRINK_RATE * dispersion);
  const weight = countWeight * dispersionWeight;
  const multiple = clampTo(
    globalMultiple + (medianOf(samples) - globalMultiple) * weight,
    MULTIPLE_FLOOR,
    MULTIPLE_CEILING,
  );
  return { multiple, count, dispersion, confidence };
}

// ---------------------------------------------------------------------------
// Momentum with momentum quality (v7 change 2)
//
// The tier label still describes the relative move alone. The
// quality label combines that relative move with the size of the
// row's own absolute weekly move: Steady outperformance keeps the
// full momentum reward, while Surging outperformance — beating
// peers during an extreme absolute move — keeps only part of it.
// ---------------------------------------------------------------------------

const MOMENTUM_POSITIVE_SCALE = 32;
const MOMENTUM_POSITIVE_CAP = 0.55;
const MOMENTUM_NEGATIVE_SCALE = 45;
const MOMENTUM_NEGATIVE_PENALTY = 0.28;
const MOMENTUM_FLOOR = 0.65;
const QUALITY_STEADY_RELATIVE_MIN = 5;
const QUALITY_FADING_RELATIVE_MAX = -5;
const QUALITY_EXTREME_ABSOLUTE_MOVE = 18;
const QUALITY_SURGING_KEEP_SHARE = 0.6;

interface MomentumReading {
  factor: number;
  tier: string;
  quality: string;
  qualityMultiplier: number;
  qualityConvictionAdjustment: number;
}

function momentumTier(relative: number): string {
  if (relative >= 20) return 'Surging';
  if (relative >= 5) return 'Building';
  if (relative >= 0) return 'Steady';
  if (relative <= -20) return 'Fading';
  return 'Cooling';
}

function momentumQuality(relative: number, absoluteMove: number): string {
  if (relative <= QUALITY_FADING_RELATIVE_MAX) return 'Fading';
  if (absoluteMove > QUALITY_EXTREME_ABSOLUTE_MOVE) return 'Surging';
  if (relative >= QUALITY_STEADY_RELATIVE_MIN) return 'Steady';
  return 'Calm';
}

function qualityConvictionAdjustment(quality: string, relative: number): number {
  if (quality === 'Steady') return 4;
  if (quality === 'Surging') return 1;
  if (quality === 'Fading') return relative <= -20 ? -3 : -2;
  if (quality === 'Calm') return 0;
  return 0;
}

function readMomentum(relative: number | null, absoluteMove: number | null): MomentumReading {
  if (relative === null || absoluteMove === null) {
    return {
      factor: 1,
      tier: 'Unreported',
      quality: 'Unreported',
      qualityMultiplier: 1,
      qualityConvictionAdjustment: 0,
    };
  }
  const baseFactor = relative >= 0
    ? 1 + MOMENTUM_POSITIVE_CAP * (1 - Math.exp(-relative / MOMENTUM_POSITIVE_SCALE))
    : Math.max(
        MOMENTUM_FLOOR,
        1 - MOMENTUM_NEGATIVE_PENALTY * (1 - Math.exp(relative / MOMENTUM_NEGATIVE_SCALE)),
      );
  const quality = momentumQuality(relative, absoluteMove);
  // A Surging row keeps only part of the reward above 1: the excess
  // is scaled down, the base of 1 is untouched.
  const qualityMultiplier = quality === 'Surging' && baseFactor > 1
    ? (1 + (baseFactor - 1) * QUALITY_SURGING_KEEP_SHARE) / baseFactor
    : 1;
  return {
    factor: baseFactor * qualityMultiplier,
    tier: momentumTier(relative),
    quality,
    qualityMultiplier,
    qualityConvictionAdjustment: qualityConvictionAdjustment(quality, relative),
  };
}

// ---------------------------------------------------------------------------
// Category heat, breadth and stability bands
// ---------------------------------------------------------------------------

function heatReading(medianChange: number | null): { factor: number; band: string } {
  if (medianChange === null) return { factor: 1, band: 'Unrated' };
  if (medianChange >= 12) return { factor: 1.06, band: 'Hot' };
  if (medianChange >= 3) return { factor: 1.03, band: 'Warming' };
  if (medianChange <= -12) return { factor: 0.94, band: 'Cold' };
  if (medianChange <= -3) return { factor: 0.97, band: 'Cooling' };
  return { factor: 1, band: 'Neutral' };
}

function stabilityReading(change: number | null): { factor: number; band: string } {
  if (change === null) return { factor: 0.92, band: 'Unobserved' };
  const size = Math.abs(change);
  if (size < 10) return { factor: 1, band: 'Calm' };
  if (size < 25) return { factor: 0.94, band: 'Choppy' };
  if (size < 50) return { factor: 0.84, band: 'Volatile' };
  return { factor: 0.7, band: 'Turbulent' };
}

function stabilityConvictionPenalty(band: string): number {
  if (band === 'Calm') return 0;
  if (band === 'Choppy') return 2;
  if (band === 'Volatile') return 5;
  if (band === 'Turbulent') return 8;
  return 3;
}

// ---------------------------------------------------------------------------
// Seasoning (v7 change 3)
//
// Seasoning is earned quickly at first, then flattens: an
// exponential approach toward a ceiling, bounded close to the range
// the old linear factor produced. The badge is a plain-words read
// of the same tracked age.
// ---------------------------------------------------------------------------

const SEASONING_FLOOR = 0.78;
const SEASONING_RANGE = 0.47;
const SEASONING_HALF_LIFE_DAYS = 540;
const SEASONING_UNKNOWN_AGE_DAYS = 365;

function seasoningMultiplier(ageDays: number | null): number {
  const age = ageDays ?? SEASONING_UNKNOWN_AGE_DAYS;
  return SEASONING_FLOOR + SEASONING_RANGE * (1 - Math.exp(-age / SEASONING_HALF_LIFE_DAYS));
}

function seasoningBadge(ageDays: number | null): string {
  if (ageDays === null) return 'Unrecorded';
  if (ageDays < 90) return 'New';
  if (ageDays < 365) return 'Seasoning';
  if (ageDays < 1095) return 'Established';
  return 'Veteran';
}

// ---------------------------------------------------------------------------
// Chain spread
// ---------------------------------------------------------------------------

interface ChainReading {
  distinctCount: number;
  topShare: number;
  penalty: number;
  effectiveCount: number;
  factor: number;
  label: string;
}

function readChains(chains: string[]): ChainReading {
  const distinct = [...new Set(chains)];
  const count = distinct.length;
  const appearances = distinct.map(chain => chains.filter(entry => entry === chain).length);
  const topShare = chains.length ? Math.max(...appearances) / chains.length : 1;
  const penalty = 1 - topShare;
  const effectiveCount = count * (1 - 0.55 * topShare);
  const factor = 1 + 0.12 * Math.log1p(Math.max(0, effectiveCount - 1));
  const label = count <= 1
    ? 'Single-chain'
    : topShare >= 0.6
      ? 'Concentrated'
      : count >= 4
        ? 'Distributed'
        : 'Balanced';
  return { distinctCount: count, topShare, penalty, effectiveCount, factor, label };
}

// ---------------------------------------------------------------------------
// Downside view (v7 change 4)
//
// Four named discounts, each small and legible on its own: the risk
// rating, the stability band, how much TVL sits on the top chain,
// and how much the category comparables agree. The combined
// discount is capped so the downside view stays a discount, never
// a wipe-out.
// ---------------------------------------------------------------------------

const DOWNSIDE_CAP = 0.5;

function downsideComponents(
  riskRating: string,
  stabilityBand: string,
  topChainShare: number,
  confidence: string,
): DownsideComponents {
  const riskDiscount = riskRating === 'Elevated' ? 0.22 : riskRating === 'Guarded' ? 0.12 : 0.05;
  const stabilityDiscount =
    stabilityBand === 'Turbulent' ? 0.17
    : stabilityBand === 'Volatile' ? 0.11
    : stabilityBand === 'Choppy' ? 0.05
    : stabilityBand === 'Unobserved' ? 0.09
    : 0;
  const chainDiscount =
    topChainShare >= 0.75 ? 0.08
    : topChainShare >= 0.5 ? 0.04
    : topChainShare >= 0.34 ? 0.02
    : 0;
  const confidenceDiscount = confidence === 'Low' ? 0.07 : confidence === 'Moderate' ? 0.03 : 0;
  const totalDiscount = Math.min(
    DOWNSIDE_CAP,
    riskDiscount + stabilityDiscount + chainDiscount + confidenceDiscount,
  );
  return {
    risk_discount: riskDiscount,
    stability_discount: stabilityDiscount,
    chain_discount: chainDiscount,
    confidence_discount: confidenceDiscount,
    total_discount: +totalDiscount.toFixed(4),
  };
}

// ---------------------------------------------------------------------------
// Category reference data
// ---------------------------------------------------------------------------

interface CategoryReference {
  category: string;
  live_count: number;
  multiple: number;
  dispersion: number | null;
  confidence: string;
  heat_band: string;
  heat_multiplier: number;
  median_change_7d: number;
  positive_share: number | null;
}

function categoryReferenceData(snapshot: Snapshot) {
  const live = snapshot.protocols.filter(p => p.mcap_usd !== null && p.tvl_usd > 0);
  const globalMultiple = medianOf(live.map(p => p.mcap_usd! / p.tvl_usd));
  const ratioSamples = new Map<string, number[]>();
  const changeSamples = new Map<string, number[]>();
  const positiveTallies = new Map<string, { all: number; up: number }>();
  for (const protocol of snapshot.protocols) {
    const key = protocol.category ?? '';
    if (!ratioSamples.has(key)) ratioSamples.set(key, []);
    if (!changeSamples.has(key)) changeSamples.set(key, []);
    if (!positiveTallies.has(key)) positiveTallies.set(key, { all: 0, up: 0 });
  }
  for (const protocol of live) {
    const key = protocol.category ?? '';
    ratioSamples.get(key)!.push(protocol.mcap_usd! / protocol.tvl_usd);
    if (protocol.change_7d !== null) {
      changeSamples.get(key)!.push(protocol.change_7d);
      const tally = positiveTallies.get(key)!;
      tally.all++;
      if (protocol.change_7d > 0) tally.up++;
    }
  }
  const categories: CategoryReference[] = [...ratioSamples]
    .map(([category, samples]) => {
      const changes = changeSamples.get(category) ?? [];
      const heat = heatReading(changes.length ? medianOf(changes) : null);
      const tally = positiveTallies.get(category)!;
      const reading = categoryMultiple(samples, globalMultiple);
      return {
        category,
        live_count: samples.length,
        multiple: +reading.multiple.toFixed(4),
        dispersion: reading.dispersion === null ? null : +reading.dispersion.toFixed(4),
        confidence: reading.confidence,
        heat_band: heat.band,
        heat_multiplier: heat.factor,
        median_change_7d: medianOf(changes),
        positive_share: tally.all ? tally.up / tally.all : null,
      };
    })
    .sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1));
  return { globalMultiple, ratioSamples, changeSamples, positiveTallies, categories };
}

// ---------------------------------------------------------------------------
// Board membership — unchanged rule: the snapshot watchlist plus the
// same early rows below the floor; a protocol whose record shows a
// live token never joins the board.
// ---------------------------------------------------------------------------

const exchangeNamePattern = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const excludedCategories = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX',
]);

function isBoardMember(protocol: Protocol, watchlist: Set<string>): boolean {
  if (watchlist.has(protocol.slug)) return true;
  if (protocol.gecko_id !== null || protocol.symbol !== null) return false;
  if (excludedCategories.has(protocol.category ?? '')) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(protocol.name)) return false;
  if (exchangeNamePattern.test(protocol.name)) return false;
  if (/\s(?:[Vv]\d+(?:\.\d+)?|\d+\.\d+)$/.test(protocol.name)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Rank drivers (v7 change 5, model half)
//
// Each headline multiplier is compared with the board median of the
// same multiplier. The strongest driver is the largest ratio, the
// weakest the smallest; the sentence names both in plain words.
// ---------------------------------------------------------------------------

interface DriverReading {
  label: string;
  ratio: number;
}

function describeRankDrivers(drivers: DriverReading[]): string {
  const ordered = [...drivers].sort((a, b) => b.ratio - a.ratio);
  const strongest = ordered[0];
  const weakest = ordered[ordered.length - 1];
  const ratioText = (ratio: number) => `${ratio.toFixed(2)}× the board median`;
  if (weakest.ratio >= 1) {
    return (
      `Lifted most by ${strongest.label} (${ratioText(strongest.ratio)}); ` +
      `no multiplier sits below the board median, and ${weakest.label} comes closest to it (${ratioText(weakest.ratio)}).`
    );
  }
  return (
    `Lifted most by ${strongest.label} (${ratioText(strongest.ratio)}); ` +
    `held back most by ${weakest.label} (${ratioText(weakest.ratio)}).`
  );
}

// ---------------------------------------------------------------------------
// Board construction
// ---------------------------------------------------------------------------

interface WorkingRow {
  protocol: Protocol;
  ageDays: number | null;
  multiple: CategoryMultiple;
  momentum: MomentumReading;
  heat: { factor: number; band: string };
  stability: { factor: number; band: string };
  seasoning: number;
  badge: string;
  chains: ChainReading;
  impliedValue: number;
  riskAdjustedValue: number;
  clipped: boolean;
  steps: string[];
  economics: { cost: number; hours: number };
  valuePerHour: number;
  baseConviction: number;
  relativeChange: number | null;
  categoryMedianChange: number | null;
  positiveShare: number | null;
  breadthMultiplier: number;
  categoryRank: number;
  categoryPercentile: number;
  riskRating: string;
  conviction: number;
  convictionInputs: Row['conviction_inputs'];
  farmScore: number;
  farmScoreBand: string;
  downside: DownsideComponents;
  downsideValue: number;
  whyThisRank: string;
}

export function buildBoard(snapshot: Snapshot): Row[] {
  const { globalMultiple, ratioSamples, changeSamples, positiveTallies } =
    categoryReferenceData(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const members = snapshot.protocols.filter(p => isBoardMember(p, watchlist));

  const working: WorkingRow[] = members.map(protocol => {
    const ageDays = ageInDays(protocol.listed_at, snapshot.as_of);
    const key = protocol.category ?? '';
    const multiple = categoryMultiple(ratioSamples.get(key) ?? [], globalMultiple);
    const categoryChanges = changeSamples.get(key) ?? [];
    const categoryMedianChange = categoryChanges.length ? medianOf(categoryChanges) : null;
    const tally = positiveTallies.get(key)!;
    const positiveShare = tally.all ? tally.up / tally.all : null;

    // Winsorize extreme weekly moves against the protocol's own
    // category before any momentum arithmetic.
    const peers = snapshot.protocols
      .filter(p => (p.category ?? '') === key && p.change_7d !== null)
      .map(p => Math.abs(p.change_7d!));
    const winsorLimit = Math.max(5, 3 * medianOf(peers));
    const rawChange = protocol.change_7d;
    const adjustedChange = rawChange === null
      ? null
      : clampTo(rawChange, -winsorLimit, winsorLimit);
    const clipped = rawChange !== null && adjustedChange !== rawChange;

    const relativeChange = adjustedChange === null || categoryMedianChange === null
      ? null
      : adjustedChange - categoryMedianChange;
    const momentum = readMomentum(
      relativeChange,
      adjustedChange === null ? null : Math.abs(adjustedChange),
    );
    const heat = heatReading(categoryMedianChange);
    const stability = stabilityReading(adjustedChange);
    const seasoning = seasoningMultiplier(ageDays);
    const badge = seasoningBadge(ageDays);
    const chains = readChains(protocol.chains);
    const breadthMultiplier = positiveShare === null ? 1 : 1 + 0.12 * (positiveShare - 0.5);

    const impliedValue = Math.max(
      1,
      Math.round(
        protocol.tvl_usd *
        multiple.multiple *
        momentum.factor *
        seasoning *
        chains.factor *
        heat.factor *
        breadthMultiplier,
      ),
    );
    const riskAdjustedValue = Math.max(1, Math.round(impliedValue * stability.factor));

    const steps = makeFarmPlan(protocol, ageDays);
    const economics = farmEconomics(protocol, steps);
    const valuePerHour = impliedValue / economics.hours;

    const baseConviction = Math.round(clampTo(
      (rawChange === null ? 0 : 25) +
      (protocol.listed_at === null ? 0 : 20) +
      Math.min(chains.distinctCount, 5) * 5 +
      30 * (1 - Math.exp(-multiple.count / 4)) -
      (clipped ? 5 : 0) -
      stabilityConvictionPenalty(stability.band) -
      (chains.label === 'Single-chain' ? 4 : chains.label === 'Concentrated' ? 3 : 0),
      0,
      100,
    ));

    return {
      protocol,
      ageDays,
      multiple,
      momentum,
      heat,
      stability,
      seasoning,
      badge,
      chains,
      impliedValue,
      riskAdjustedValue,
      clipped,
      steps,
      economics,
      valuePerHour,
      baseConviction,
      relativeChange,
      categoryMedianChange,
      positiveShare,
      breadthMultiplier,
      categoryRank: 0,
      categoryPercentile: 0,
      riskRating: 'Measured',
      conviction: 0,
      convictionInputs: {
        base: 0, percentile_adjustment: 0, risk_adjustment: 0,
        breadth_adjustment: 0, relative_momentum_adjustment: 0,
        momentum_quality_adjustment: 0, confidence_adjustment: 0, total: 0,
      },
      farmScore: 0,
      farmScoreBand: 'Patient',
      downside: {
        risk_discount: 0, stability_discount: 0, chain_discount: 0,
        confidence_discount: 0, total_discount: 0,
      },
      downsideValue: 0,
      whyThisRank: '',
    };
  });

  // Category standing: rank and percentile inside each category.
  const byCategory = new Map<string, WorkingRow[]>();
  for (const row of working) {
    const key = row.protocol.category ?? '';
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key)!.push(row);
  }
  for (const group of byCategory.values()) {
    group.sort((a, b) => b.impliedValue - a.impliedValue || (a.protocol.slug < b.protocol.slug ? -1 : 1));
    group.forEach((row, index) => {
      row.categoryRank = index + 1;
      row.categoryPercentile = group.length === 1
        ? 100
        : Math.round(100 * (group.length - 1 - index) / (group.length - 1));
    });
  }

  // Conviction, risk, Farm Score and the downside view.
  for (const row of working) {
    const riskScore =
      (row.baseConviction <= 35 ? 2 : row.baseConviction <= 60 ? 1 : 0) +
      (row.clipped ? 1 : 0) +
      (row.chains.topShare >= 0.75 ? 1 : 0) +
      (row.stability.band === 'Turbulent' ? 2 : row.stability.band === 'Volatile' ? 1 : 0);
    row.riskRating = riskScore >= 4 ? 'Elevated' : riskScore >= 2 ? 'Guarded' : 'Measured';

    const percentileAdjustment =
      row.categoryPercentile >= 90 ? 4
      : row.categoryPercentile >= 70 ? 2
      : row.categoryPercentile < 20 ? -2
      : 0;
    const riskAdjustment = row.riskRating === 'Elevated' ? -7 : row.riskRating === 'Guarded' ? -3 : 1;
    const breadthAdjustment = row.positiveShare === null
      ? 0
      : Math.round((row.positiveShare - 0.5) * 8);
    // The momentum term in conviction now comes from the quality
    // label rather than the plain relative tier.
    const qualityAdjustment = row.momentum.qualityConvictionAdjustment;
    const confidenceAdjustment = confidenceConvictionAdjustment(row.multiple.confidence);
    row.conviction = Math.round(clampTo(
      row.baseConviction +
      percentileAdjustment +
      riskAdjustment +
      breadthAdjustment +
      qualityAdjustment +
      confidenceAdjustment,
      0,
      100,
    ));
    row.convictionInputs = {
      base: row.baseConviction,
      percentile_adjustment: percentileAdjustment,
      risk_adjustment: riskAdjustment,
      breadth_adjustment: breadthAdjustment,
      relative_momentum_adjustment: qualityAdjustment,
      momentum_quality_adjustment: qualityAdjustment,
      confidence_adjustment: confidenceAdjustment,
      total: row.conviction,
    };

    const efficiency = clampTo(
      100 * Math.log1p(row.valuePerHour / 50000) / Math.log1p(100000000 / 50000),
      0,
      100,
    );
    row.farmScore = Math.round(0.58 * row.conviction + 0.42 * efficiency);
    row.farmScoreBand =
      row.farmScore >= 80 ? 'Prime'
      : row.farmScore >= 65 ? 'Strong'
      : row.farmScore >= 45 ? 'Selective'
      : 'Patient';

    row.downside = downsideComponents(
      row.riskRating,
      row.stability.band,
      row.chains.topShare,
      row.multiple.confidence,
    );
    row.downsideValue = Math.max(
      1,
      Math.round(row.impliedValue * (1 - row.downside.total_discount)),
    );
  }

  // Rank drivers against board medians of each headline multiplier.
  const medianMultiple = medianOf(working.map(r => r.multiple.multiple));
  const medianMomentum = medianOf(working.map(r => r.momentum.factor));
  const medianSeasoning = medianOf(working.map(r => r.seasoning));
  const medianChain = medianOf(working.map(r => r.chains.factor));
  const medianHeat = medianOf(working.map(r => r.heat.factor));
  const medianBreadth = medianOf(working.map(r => r.breadthMultiplier));
  const safeRatio = (value: number, median: number) => (median > 0 ? value / median : 1);
  for (const row of working) {
    row.whyThisRank = describeRankDrivers([
      { label: 'category multiple', ratio: safeRatio(row.multiple.multiple, medianMultiple) },
      { label: 'momentum', ratio: safeRatio(row.momentum.factor, medianMomentum) },
      { label: 'seasoning', ratio: safeRatio(row.seasoning, medianSeasoning) },
      { label: 'chain spread', ratio: safeRatio(row.chains.factor, medianChain) },
      { label: 'category heat', ratio: safeRatio(row.heat.factor, medianHeat) },
      { label: 'category breadth', ratio: safeRatio(row.breadthMultiplier, medianBreadth) },
    ]);
  }

  working.sort((a, b) => b.impliedValue - a.impliedValue || (a.protocol.slug < b.protocol.slug ? -1 : 1));

  return working.map((row, index) => ({
    rank: index + 1,
    slug: row.protocol.slug,
    name: row.protocol.name,
    category: row.protocol.category,
    chains: row.protocol.chains,
    tvl_usd: row.protocol.tvl_usd,
    change_7d: row.protocol.change_7d,
    relative_change_7d: row.relativeChange,
    mcap_usd: row.protocol.mcap_usd,
    listed_at: row.protocol.listed_at,
    age_days: row.ageDays,
    watchlist: watchlist.has(row.protocol.slug),
    implied_value_usd: row.impliedValue,
    risk_adjusted_value_usd: row.riskAdjustedValue,
    downside_adjusted_value_usd: row.downsideValue,
    score: row.conviction,
    conviction: row.conviction,
    momentum_tier: row.momentum.tier,
    momentum_quality: row.momentum.quality,
    multiple_confidence: row.multiple.confidence,
    multiple_dispersion: row.multiple.dispersion === null
      ? null
      : +row.multiple.dispersion.toFixed(4),
    seasoning_badge: row.badge,
    comparable_count: row.multiple.count,
    farm_cost_usd: row.economics.cost,
    farm_hours: row.economics.hours,
    value_per_farmed_usd: +(row.impliedValue / row.economics.cost).toFixed(2),
    value_per_farm_hour_usd: +row.valuePerHour.toFixed(2),
    category_heat_band: row.heat.band,
    stability_band: row.stability.band,
    stability_factor: row.stability.factor,
    concentration_label: row.chains.label,
    winsorized: row.clipped,
    category_percentile: row.categoryPercentile,
    category_rank: row.categoryRank,
    farm_score: row.farmScore,
    farm_score_band: row.farmScoreBand,
    risk_rating: row.riskRating,
    risk_inputs: {
      conviction: row.conviction,
      winsorized: row.clipped,
      chain_concentration: +row.chains.topShare.toFixed(4),
      stability_band: row.stability.band,
    },
    conviction_inputs: row.convictionInputs,
    downside_components: row.downside,
    why_this_rank: row.whyThisRank,
    model: {
      category_multiple: +row.multiple.multiple.toFixed(4),
      momentum_multiplier: +row.momentum.factor.toFixed(4),
      momentum_quality_multiplier: +row.momentum.qualityMultiplier.toFixed(4),
      maturity_multiplier: +row.seasoning.toFixed(4),
      seasoning_multiplier: +row.seasoning.toFixed(4),
      chain_multiplier: +row.chains.factor.toFixed(4),
      breadth_multiplier: +row.breadthMultiplier.toFixed(4),
      category_heat_multiplier: row.heat.factor,
      stability_multiplier: row.stability.factor,
      chain_concentration_penalty: +row.chains.penalty.toFixed(4),
      effective_chain_count: +row.chains.effectiveCount.toFixed(3),
      category_median_change_7d: row.categoryMedianChange === null
        ? null
        : +row.categoryMedianChange.toFixed(4),
      category_positive_share: row.positiveShare === null
        ? null
        : +row.positiveShare.toFixed(4),
      breadth_conviction_adjustment: row.convictionInputs.breadth_adjustment,
      relative_momentum_adjustment: row.convictionInputs.relative_momentum_adjustment,
      multiple_dispersion: row.multiple.dispersion === null
        ? null
        : +row.multiple.dispersion.toFixed(4),
      multiple_confidence: row.multiple.confidence,
      downside_discount: row.downside.total_discount,
      downside_components: row.downside,
    },
    farm_steps: row.steps,
  }));
}

export function buildLiveRows(snapshot: Snapshot) {
  return snapshot.protocols
    .filter(p => p.mcap_usd !== null)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1))
    .slice(0, 24);
}

export function boardIssue(snapshot: Snapshot, rows: Row[]): string | null {
  if (rows.length < 100 || rows.length > 4000) {
    return `board row count ${rows.length} is outside 100..4000`;
  }
  const slugs = new Set(rows.map(r => r.slug));
  for (const slug of snapshot.watchlist) {
    if (!slugs.has(slug)) return `watchlist slug missing: ${slug}`;
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.rank !== i + 1) return 'ranks are not exactly 1..N';
    if (i && rows[i - 1].implied_value_usd < row.implied_value_usd) {
      return 'implied values rise as rank ascends';
    }
    if (!snapshot.protocols.some(p => p.slug === row.slug)) {
      return `unknown protocol slug: ${row.slug}`;
    }
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > 1e14) {
      return `invalid implied value for ${row.slug}`;
    }
    if (
      row.farm_steps.length < 3 ||
      row.farm_steps.length > 12 ||
      row.farm_steps.some(s => typeof s !== 'string' || s.trim().length < 20 || s.trim().length > 600)
    ) {
      return `invalid farm steps for ${row.slug}`;
    }
  }
  if (rows.every(r => r.implied_value_usd === rows[0].implied_value_usd)) {
    return 'all implied values are identical';
  }
  return null;
}

export function dataScript(snapshot: Snapshot, rows: Row[]): string {
  const live = buildLiveRows(snapshot);
  const { globalMultiple, categories } = categoryReferenceData(snapshot);
  const compact = rows.map(r => ({
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    relative_change_7d: r.relative_change_7d,
    age_days: r.age_days,
    listed_at: r.listed_at,
    watchlist: r.watchlist,
    implied_value_usd: r.implied_value_usd,
    risk_adjusted_value_usd: r.risk_adjusted_value_usd,
    downside_adjusted_value_usd: r.downside_adjusted_value_usd,
    score: r.score,
    conviction: r.conviction,
    momentum_tier: r.momentum_tier,
    momentum_quality: r.momentum_quality,
    multiple_confidence: r.multiple_confidence,
    multiple_dispersion: r.multiple_dispersion,
    seasoning_badge: r.seasoning_badge,
    comparable_count: r.comparable_count,
    farm_cost_usd: r.farm_cost_usd,
    farm_hours: r.farm_hours,
    value_per_farmed_usd: r.value_per_farmed_usd,
    value_per_farm_hour_usd: r.value_per_farm_hour_usd,
    category_heat_band: r.category_heat_band,
    stability_band: r.stability_band,
    stability_factor: r.stability_factor,
    concentration_label: r.concentration_label,
    winsorized: r.winsorized,
    category_percentile: r.category_percentile,
    category_rank: r.category_rank,
    farm_score: r.farm_score,
    farm_score_band: r.farm_score_band,
    risk_rating: r.risk_rating,
    risk_inputs: r.risk_inputs,
    conviction_inputs: r.conviction_inputs,
    downside_components: r.downside_components,
    why_this_rank: r.why_this_rank,
    ...r.model,
    farm_steps: r.farm_steps,
  }));
  const dataset = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: 'token-radar-v7',
    model_constants: {
      category_prior_strength: COUNT_PRIOR_STRENGTH,
      dispersion_shrink_rate: DISPERSION_SHRINK_RATE,
      confidence_dispersion_bands: {
        high_max: CONFIDENCE_HIGH_MAX_DISPERSION,
        moderate_max: CONFIDENCE_MODERATE_MAX_DISPERSION,
        min_comparables: CONFIDENCE_MIN_COMPARABLES,
      },
      confidence_conviction_adjustment: { High: 3, Moderate: 0, Low: -3 },
      winsor_band_median_multiple: 3,
      momentum_positive_scale: MOMENTUM_POSITIVE_SCALE,
      momentum_positive_cap: MOMENTUM_POSITIVE_CAP,
      momentum_negative_scale: MOMENTUM_NEGATIVE_SCALE,
      momentum_negative_penalty: MOMENTUM_NEGATIVE_PENALTY,
      momentum_floor: MOMENTUM_FLOOR,
      momentum_quality: {
        steady_relative_min: QUALITY_STEADY_RELATIVE_MIN,
        fading_relative_max: QUALITY_FADING_RELATIVE_MAX,
        extreme_absolute_move: QUALITY_EXTREME_ABSOLUTE_MOVE,
        surging_keep_share: QUALITY_SURGING_KEEP_SHARE,
        conviction_adjustment: { Steady: 4, Surging: 1, Calm: 0, Fading: -3 },
      },
      breadth_value_weight: 0.12,
      breadth_conviction_scale: 8,
      relative_momentum_conviction: { Steady: 4, Surging: 1, Calm: 0, Fading: -3 },
      downside_components: {
        risk: { Measured: 0.05, Guarded: 0.12, Elevated: 0.22 },
        stability: { Calm: 0, Choppy: 0.05, Volatile: 0.11, Turbulent: 0.17, Unobserved: 0.09 },
        chain_concentration: { top_share_75_plus: 0.08, top_share_50_plus: 0.04, top_share_34_plus: 0.02 },
        multiple_confidence: { High: 0, Moderate: 0.03, Low: 0.07 },
        cap: DOWNSIDE_CAP,
      },
      downside_risk_discount: { Measured: 0.05, Guarded: 0.12, Elevated: 0.22 },
      downside_stability_discount: { Calm: 0, Choppy: 0.05, Volatile: 0.11, Turbulent: 0.17, Unobserved: 0.09 },
      seasoning_floor: SEASONING_FLOOR,
      seasoning_range: SEASONING_RANGE,
      seasoning_half_life_days: SEASONING_HALF_LIFE_DAYS,
      seasoning_badge_bands: { New: 'under 90 days', Seasoning: '90 to 364 days', Established: '365 to 1094 days', Veteran: '1095 days or more' },
      maturity_floor: SEASONING_FLOOR,
      maturity_range: SEASONING_RANGE,
      maturity_days: SEASONING_HALF_LIFE_DAYS,
      farm_score_weights: { conviction: 0.58, value_per_hour: 0.42 },
    },
    global_multiple: +globalMultiple.toFixed(4),
    category_multiples: categories,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    early_size: rows.filter(r => !r.watchlist).length,
    live_size: live.length,
    rows: compact,
    live_rows: live,
  };
  return `window.RADAR = ${JSON.stringify(dataset)};\n`;
}
