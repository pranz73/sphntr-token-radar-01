export interface Protocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: Protocol[]; watchlist: string[]; }
export interface Row {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; relative_change_7d: number | null; mcap_usd: number | null; listed_at: string | null;
  age_days: number | null; watchlist: boolean; implied_value_usd: number; risk_adjusted_value_usd: number; downside_adjusted_value_usd: number;
  score: number; conviction: number; momentum_tier: string; comparable_count: number;
  farm_cost_usd: number; farm_hours: number; value_per_farmed_usd: number; value_per_farm_hour_usd: number;
  category_heat_band: string; stability_band: string; stability_factor: number; concentration_label: string;
  winsorized: boolean; category_percentile: number; category_rank: number; farm_score: number;
  farm_score_band: string; risk_rating: string; risk_inputs: { conviction: number; winsorized: boolean; chain_concentration: number; stability_band: string };
  conviction_inputs: { base: number; percentile_adjustment: number; risk_adjustment: number; breadth_adjustment: number; relative_momentum_adjustment: number; total: number };
  model: { category_multiple: number; momentum_multiplier: number; maturity_multiplier: number;
    breadth_multiplier: number; category_heat_multiplier: number; stability_multiplier: number;
    chain_concentration_penalty: number; effective_chain_count: number; category_median_change_7d: number | null;
    category_positive_share: number | null; breadth_conviction_adjustment: number; relative_momentum_adjustment: number;
    downside_discount: number; };
  farm_steps: string[];
}

export class SnapshotError extends Error { constructor(message: string) { super(message); this.name = 'SnapshotError'; } }
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export function parseSnapshot(raw: string | unknown): Snapshot {
  let input: any;
  try { input = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { throw new SnapshotError('snapshot is not valid JSON'); }
  const reject = (reason: string): never => { throw new SnapshotError(`invalid snapshot: ${reason}`); };
  if (!input || typeof input !== 'object' || Array.isArray(input)) reject('expected object');
  if (typeof input.as_of !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(input.as_of) || typeof input.source !== 'string' || !finite(input.floor_usd) || !Array.isArray(input.protocols) || !Array.isArray(input.watchlist)) reject('invalid top-level fields');
  const keys = ['slug','name','category','chains','tvl_usd','change_7d','mcap_usd','listed_at','gecko_id','symbol'].sort().join(',');
  const seen = new Set<string>();
  for (const p of input.protocols) {
    if (!p || typeof p !== 'object' || Object.keys(p).sort().join(',') !== keys) reject('protocol fields do not match schema');
    if (typeof p.slug !== 'string' || !p.slug || seen.has(p.slug) || typeof p.name !== 'string' || !(p.category === null || typeof p.category === 'string') || !Array.isArray(p.chains) || !p.chains.every((c: any) => typeof c === 'string') || !finite(p.tvl_usd) || !(p.change_7d === null || finite(p.change_7d)) || !(p.mcap_usd === null || finite(p.mcap_usd)) || !(p.listed_at === null || typeof p.listed_at === 'string') || !(p.gecko_id === null || typeof p.gecko_id === 'string') || !(p.symbol === null || typeof p.symbol === 'string')) reject(`invalid protocol ${String(p.slug)}`);
    seen.add(p.slug);
  }
  if (!input.watchlist.every((slug: any) => typeof slug === 'string' && seen.has(slug))) reject('invalid watchlist');
  return input as Snapshot;
}

const median = (values: number[]) => { const sorted = [...values].sort((a,b)=>a-b), n=sorted.length; return n ? n%2 ? sorted[(n-1)/2] : (sorted[n/2-1]+sorted[n/2])/2 : 0; };
const clamp = (value:number, low:number, high:number) => Math.max(low,Math.min(high,value));
const preferredChains = ['Base','Arbitrum','Solana','Binance','Polygon','Avalanche','Optimism','Ethereum'];
const exchangeName = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const excludedCategories = new Set(['Bridge','Canonical Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX']);
const ageInDays = (date:string|null,snapshot:string):number|null => date===null?null:Math.floor((Date.parse(snapshot+'T00:00:00Z')-Date.parse(date+'T00:00:00Z'))/86400000);
function primaryChain(p:Protocol) { for(const c of preferredChains) if(p.chains.includes(c)) return c; return p.chains[0]??'the protocol’s supported chain'; }
const transactionCost = (chain:string) => chain==='Ethereum'?'roughly $8 to $15':'cents to about $1';

// These six plan lines are the established farm templates; keep their wording stable.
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

function shrunkMultiple(samples:number[],global:number) { const n=samples.length; return {multiple:clamp(global+(median(samples)-global)*n/(n+3),.02,1.5),count:n}; }
function momentum(relative:number|null) { if(relative===null)return{factor:1,tier:'Unreported'}; if(relative>=0)return{factor:1+.55*(1-Math.exp(-relative/32)),tier:relative>=20?'Surging':relative>=5?'Building':'Steady'}; return{factor:Math.max(.65,1-.28*(1-Math.exp(relative/45))),tier:relative<=-20?'Fading':'Cooling'}; }
function heatBand(change:number|null) { if(change===null)return{factor:1,band:'Unrated'}; return change>=12?{factor:1.06,band:'Hot'}:change>=3?{factor:1.03,band:'Warming'}:change<=-12?{factor:.94,band:'Cold'}:change<=-3?{factor:.97,band:'Cooling'}:{factor:1,band:'Neutral'}; }
function stability(change:number|null) { if(change===null)return{factor:.92,band:'Unobserved'}; const n=Math.abs(change); return n<10?{factor:1,band:'Calm'}:n<25?{factor:.94,band:'Choppy'}:n<50?{factor:.84,band:'Volatile'}:{factor:.70,band:'Turbulent'}; }
function categoryData(snapshot:Snapshot) {
  const live=snapshot.protocols.filter(p=>p.mcap_usd!==null&&p.tvl_usd>0), global=median(live.map(p=>p.mcap_usd!/p.tvl_usd));
  const groups=new Map<string,number[]>(), changes=new Map<string,number[]>(), positives=new Map<string,{all:number;up:number}>();
  for(const p of snapshot.protocols){const k=p.category??'';if(!groups.has(k))groups.set(k,[]);if(!changes.has(k))changes.set(k,[]);if(!positives.has(k))positives.set(k,{all:0,up:0});}
  for(const p of live){const k=p.category??'';groups.get(k)!.push(p.mcap_usd!/p.tvl_usd);if(p.change_7d!==null){changes.get(k)!.push(p.change_7d);const tally=positives.get(k)!;tally.all++;if(p.change_7d>0)tally.up++;}}
  const categories=[...groups].map(([category,samples])=>{const medianChange=changes.get(category)??[],heat=heatBand(median(medianChange)),tally=positives.get(category)!;return{category,live_count:samples.length,multiple:+shrunkMultiple(samples,global).multiple.toFixed(4),heat_band:heat.band,heat_multiplier:heat.factor,median_change_7d:median(medianChange),positive_share:tally.all?tally.up/tally.all:null};}).sort((a,b)=>b.multiple-a.multiple||(a.category<b.category?-1:1));
  return{global,groups,changes,positives,categories};
}
function chainQuality(chains:string[]) { const distinct=[...new Set(chains)],count=distinct.length,shares=distinct.map(c=>chains.filter(x=>x===c).length),topShare=chains.length?Math.max(...shares)/chains.length:1,penalty=1-topShare,effectiveCount=count*(1-.55*topShare),factor=1+.12*Math.log1p(Math.max(0,effectiveCount-1)),label=count<=1?'Single-chain':topShare>=.6?'Concentrated':count>=4?'Distributed':'Balanced';return{count,topShare,penalty,effectiveCount,factor,label}; }
function costAndHours(p:Protocol,steps:string[]) { const chain=primaryChain(p),perTx=chain==='Ethereum'?11.5:.5;let tx=0,weekly=0,fixed=0,minutes=0;for(const s of steps){const c=s.match(/Cost: ([^.]+)\./)?.[1];if(c){if(c.includes('weekly'))weekly+=perTx;else if(c.includes('only if'))tx+=perTx*.5;else if(c==='$0 while holding')fixed+=0;else tx+=perTx;}const once=s.match(/Time: (\d+) minutes once\./),each=s.match(/Time: (\d+) minutes a week\./);if(once)minutes+=Number(once[1]);else if(each)minutes+=Number(each[1])*4;}return{cost:Math.max(1,+(tx+weekly*4+fixed).toFixed(2)),hours:+(minutes/60).toFixed(2)}; }
function downsideDiscount(risk:string,stabilityBand:string) { const riskRate=risk==='Elevated'?.25:risk==='Guarded'?.14:.06,stabilityRate=stabilityBand==='Turbulent'?.18:stabilityBand==='Volatile'?.12:stabilityBand==='Choppy'?.06:stabilityBand==='Unobserved'?.10:0;return Math.min(.48,riskRate+stabilityRate); }

export function buildBoard(snapshot:Snapshot):Row[] {
  const {global,groups,changes,positives}=categoryData(snapshot), watchlist=new Set(snapshot.watchlist);
  const members=snapshot.protocols.filter(p=>{if(watchlist.has(p.slug))return true;if(p.gecko_id!==null||p.symbol!==null)return false;if(excludedCategories.has(p.category??'')||/\b(wrapped|staked|staking)\b/i.test(p.name)||exchangeName.test(p.name)||/\s(?:[Vv]\d+(?:\.\d+)?|\d+\.\d+)$/.test(p.name))return false;return true;});
  const rows=members.map(protocol=>{
    const age=ageInDays(protocol.listed_at,snapshot.as_of),key=protocol.category??'',category=shrunkMultiple(groups.get(key)??[],global),categoryChanges=changes.get(key)??[],categoryMedian=categoryChanges.length?median(categoryChanges):null,tally=positives.get(key)!,positiveShare=tally.all?tally.up/tally.all:null;
    const peers=snapshot.protocols.filter(p=>(p.category??'')===key&&p.change_7d!==null).map(p=>Math.abs(p.change_7d!));
    const limit=Math.max(5,3*median(peers)),original=protocol.change_7d,adjusted=original===null?null:clamp(original,-limit,limit),clipped=original!==null&&adjusted!==original;
    const relative=adjusted===null||categoryMedian===null?null:adjusted-categoryMedian,trend=momentum(relative),heat=heatBand(categoryMedian),stable=stability(adjusted),maturity=.75+.5*Math.min(age??365,1460)/1460,chain=chainQuality(protocol.chains);
    const breadth=positiveShare===null?1:1+.12*(positiveShare-.5),value=Math.max(1,Math.round(protocol.tvl_usd*category.multiple*trend.factor*maturity*chain.factor*heat.factor*breadth)),riskValue=Math.max(1,Math.round(value*stable.factor));
    const steps=makeFarmPlan(protocol,age),economics=costAndHours(protocol,steps),hourly=value/economics.hours;
    const base=Math.round(clamp((original===null?0:25)+(protocol.listed_at===null?0:20)+Math.min(chain.count,5)*5+30*(1-Math.exp(-category.count/4))-(clipped?5:0)-(stable.band==='Calm'?0:stable.band==='Choppy'?2:stable.band==='Volatile'?5:stable.band==='Turbulent'?8:3)-(chain.label==='Single-chain'?4:chain.label==='Concentrated'?3:0),0,100));
    return{protocol,age,category,trend,heat,stable,maturity,chain,value,riskValue,clipped,steps,economics,hourly,base,relative,categoryMedian,positiveShare,breadth};
  });
  const byCategory=new Map<string,typeof rows>();for(const r of rows){const k=r.protocol.category??'';if(!byCategory.has(k))byCategory.set(k,[]);byCategory.get(k)!.push(r);}
  for(const group of byCategory.values()){group.sort((a,b)=>b.value-a.value||(a.protocol.slug<b.protocol.slug?-1:1));group.forEach((r,i)=>{(r as any).categoryRank=i+1;(r as any).categoryPercentile=group.length===1?100:Math.round(100*(group.length-1-i)/(group.length-1));});}
  for(const r of rows){const pct=(r as any).categoryPercentile as number,riskScore=(r.base<=35?2:r.base<=60?1:0)+(r.clipped?1:0)+(r.chain.topShare>=.75?1:0)+(r.stable.band==='Turbulent'?2:r.stable.band==='Volatile'?1:0),risk=riskScore>=4?'Elevated':riskScore>=2?'Guarded':'Measured';
    const breadthAdjustment=r.positiveShare===null?0:Math.round((r.positiveShare-.5)*8),relativeAdjustment=r.relative===null?0:r.relative>=5?3:r.relative>0?2:r.relative<=-20?-3:r.relative<0?-2:0;
    const percentileAdjustment=pct>=90?4:pct>=70?2:pct<20?-2:0,riskAdjustment=risk==='Elevated'?-7:risk==='Guarded'?-3:1,conviction=Math.round(clamp(r.base+percentileAdjustment+riskAdjustment+breadthAdjustment+relativeAdjustment,0,100));(r as any).risk=risk;(r as any).conviction=conviction;(r as any).convictionDelta={base:r.base,percentile_adjustment:percentileAdjustment,risk_adjustment:riskAdjustment,breadth_adjustment:breadthAdjustment,relative_momentum_adjustment:relativeAdjustment,total:conviction};
    const efficiency=clamp(100*Math.log1p(r.hourly/50000)/Math.log1p(100000000/50000),0,100),farmScore=Math.round(.58*conviction+.42*efficiency);(r as any).farmScore=farmScore;(r as any).farmBand=farmScore>=80?'Prime':farmScore>=65?'Strong':farmScore>=45?'Selective':'Patient';
    const discount=downsideDiscount(risk,r.stable.band);(r as any).downsideDiscount=discount;(r as any).downsideValue=Math.max(1,Math.round(r.value*(1-discount)));
  }
  rows.sort((a,b)=>b.value-a.value||(a.protocol.slug<b.protocol.slug?-1:1));
  return rows.map((r,index)=>({rank:index+1,slug:r.protocol.slug,name:r.protocol.name,category:r.protocol.category,chains:r.protocol.chains,tvl_usd:r.protocol.tvl_usd,change_7d:r.protocol.change_7d,relative_change_7d:r.relative,mcap_usd:r.protocol.mcap_usd,listed_at:r.protocol.listed_at,age_days:r.age,watchlist:watchlist.has(r.protocol.slug),implied_value_usd:r.value,risk_adjusted_value_usd:r.riskValue,downside_adjusted_value_usd:(r as any).downsideValue,score:(r as any).conviction,conviction:(r as any).conviction,momentum_tier:r.trend.tier,comparable_count:r.category.count,farm_cost_usd:r.economics.cost,farm_hours:r.economics.hours,value_per_farmed_usd:+(r.value/r.economics.cost).toFixed(2),value_per_farm_hour_usd:+r.hourly.toFixed(2),category_heat_band:r.heat.band,stability_band:r.stable.band,stability_factor:r.stable.factor,concentration_label:r.chain.label,winsorized:r.clipped,category_percentile:(r as any).categoryPercentile,category_rank:(r as any).categoryRank,farm_score:(r as any).farmScore,farm_score_band:(r as any).farmBand,risk_rating:(r as any).risk,risk_inputs:{conviction:(r as any).conviction,winsorized:r.clipped,chain_concentration:+r.chain.topShare.toFixed(4),stability_band:r.stable.band},conviction_inputs:(r as any).convictionDelta,model:{category_multiple:+r.category.multiple.toFixed(4),momentum_multiplier:+r.trend.factor.toFixed(4),maturity_multiplier:+r.maturity.toFixed(4),breadth_multiplier:+r.breadth.toFixed(4),category_heat_multiplier:r.heat.factor,stability_multiplier:r.stable.factor,chain_concentration_penalty:+r.chain.penalty.toFixed(4),effective_chain_count:+r.chain.effectiveCount.toFixed(3),category_median_change_7d:r.categoryMedian===null?null:+r.categoryMedian.toFixed(4),category_positive_share:r.positiveShare===null?null:+r.positiveShare.toFixed(4),breadth_conviction_adjustment:(r as any).convictionDelta.breadth_adjustment,relative_momentum_adjustment:(r as any).convictionDelta.relative_momentum_adjustment,downside_discount:(r as any).downsideDiscount},farm_steps:r.steps}));
}
export function buildLiveRows(snapshot:Snapshot){return snapshot.protocols.filter(p=>p.mcap_usd!==null).sort((a,b)=>b.mcap_usd!-a.mcap_usd!||(a.slug<b.slug?-1:1)).slice(0,24);}
export function boardIssue(snapshot:Snapshot,rows:Row[]):string|null{if(rows.length<100||rows.length>4000)return`board row count ${rows.length} is outside 100..4000`;const slugs=new Set(rows.map(r=>r.slug));for(const s of snapshot.watchlist)if(!slugs.has(s))return`watchlist slug missing: ${s}`;for(let i=0;i<rows.length;i++){const r=rows[i];if(r.rank!==i+1)return'ranks are not exactly 1..N';if(i&&rows[i-1].implied_value_usd<r.implied_value_usd)return'implied values rise as rank ascends';if(!snapshot.protocols.some(p=>p.slug===r.slug))return`unknown protocol slug: ${r.slug}`;if(!Number.isSafeInteger(r.implied_value_usd)||r.implied_value_usd<1||r.implied_value_usd>1e14)return`invalid implied value for ${r.slug}`;if(r.farm_steps.length<3||r.farm_steps.length>12||r.farm_steps.some(s=>typeof s!=='string'||s.trim().length<20||s.trim().length>600))return`invalid farm steps for ${r.slug}`;}if(rows.every(r=>r.implied_value_usd===rows[0].implied_value_usd))return'all implied values are identical';return null;}
export function dataScript(snapshot:Snapshot,rows:Row[]){const live=buildLiveRows(snapshot),{global,categories}=categoryData(snapshot);const compact=rows.map(r=>({rank:r.rank,slug:r.slug,name:r.name,category:r.category,chains:r.chains,tvl_usd:r.tvl_usd,change_7d:r.change_7d,relative_change_7d:r.relative_change_7d,age_days:r.age_days,listed_at:r.listed_at,watchlist:r.watchlist,implied_value_usd:r.implied_value_usd,risk_adjusted_value_usd:r.risk_adjusted_value_usd,downside_adjusted_value_usd:r.downside_adjusted_value_usd,score:r.score,conviction:r.conviction,momentum_tier:r.momentum_tier,comparable_count:r.comparable_count,farm_cost_usd:r.farm_cost_usd,farm_hours:r.farm_hours,value_per_farmed_usd:r.value_per_farmed_usd,value_per_farm_hour_usd:r.value_per_farm_hour_usd,category_heat_band:r.category_heat_band,stability_band:r.stability_band,stability_factor:r.stability_factor,concentration_label:r.concentration_label,winsorized:r.winsorized,category_percentile:r.category_percentile,category_rank:r.category_rank,farm_score:r.farm_score,farm_score_band:r.farm_score_band,risk_rating:r.risk_rating,risk_inputs:r.risk_inputs,conviction_inputs:r.conviction_inputs,...r.model,farm_steps:r.farm_steps}));const dataset={as_of:snapshot.as_of,source:snapshot.source,floor_usd:snapshot.floor_usd,model_version:'token-radar-v6',model_constants:{category_prior_strength:3,winsor_band_median_multiple:3,momentum_positive_scale:32,momentum_positive_cap:.55,momentum_negative_scale:45,momentum_negative_penalty:.28,momentum_floor:.65,breadth_value_weight:.12,breadth_conviction_scale:8,relative_momentum_conviction:{building:2,surging:3,cooling:-2,fading:-3},downside_risk_discount:{Measured:.06,Guarded:.14,Elevated:.25},downside_stability_discount:{Calm:0,Choppy:.06,Volatile:.12,Turbulent:.18,Unobserved:.10},maturity_floor:.75,maturity_range:.5,maturity_days:1460,farm_score_weights:{conviction:.58,value_per_hour:.42}},global_multiple:+global.toFixed(4),category_multiples:categories,watchlist_size:snapshot.watchlist.length,board_size:rows.length,early_size:rows.filter(r=>!r.watchlist).length,live_size:live.length,rows:compact,live_rows:live};return`window.RADAR = ${JSON.stringify(dataset)};\n`;}
