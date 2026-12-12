import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateBakery } from '../src/bakery/costing.mjs';

test('spoiled items are excluded from revenue and unit cost', () => {
  const out=calculateBakery({ inputCostMinor: 4800, extraCostMinor: 300, quantity: 100, waste: 5, saleMinor: 80 });
  assert.deepEqual(out, { sellable:95, costMinor:5100, revenueMinor:7600, profitMinor:2500, unitCostMinor:54, margin:2500/7600 });
});

test('zero sellable quantity still shows the cost without dividing by zero', () => {
  const out=calculateBakery({ inputCostMinor: 500, extraCostMinor: 300, quantity: 5, waste: 5, saleMinor: 80 });
  assert.equal(out.unitCostMinor,null);
  assert.equal(out.profitMinor,-800);
  assert.equal(out.margin,null);
});
