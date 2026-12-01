import {patchWarehousePerformance}from '../market-ops/warehouse-performance.mjs';

// The shared Market patch predates explicit static UI translation calls. Keep
// its exact anchor compatible without changing identifiers or Market behavior.
export function patchWarehousePerformanceI18n(source){
 if(!source.includes('POS_I18N_COMPLETE_V1')||source.includes('POS_MARKET_GOODS_PERF_v1'))return patchWarehousePerformance(source);
 const start=source.indexOf('function OpsGoods() {'),end=source.indexOf('// -------------------------------------------------------------- stocktake',start);
 if(start<0||end<start)throw Error('Restaurant goods boundaries missing');
 const translated='if (!data || !cats) return h("p", { className: "text-sm text-muted" }, psText("Yüklənir…"));';
 const original='if (!data || !cats) return h("p", { className: "text-sm text-muted" }, "Yüklənir…");';
 const goods=source.slice(start,end);
 if(!goods.includes(translated))return patchWarehousePerformance(source); // build.mjs already unwrapped psText("…")
 let patched=patchWarehousePerformance(source.slice(0,start)+goods.replace(translated,original)+source.slice(end));
 const a=patched.indexOf('function OpsGoods() {'),b=patched.indexOf('// -------------------------------------------------------------- stocktake',a);
 return patched.slice(0,a)+patched.slice(a,b).replace(original,translated)+patched.slice(b);
}
