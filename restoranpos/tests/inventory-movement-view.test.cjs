'use strict';
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolve } = require('node:path');
const renderer = readFileSync(resolve(__dirname, '../index-DAmHwBc4.js'), 'utf8');

test('Anbar exposes the history view and sends the selected warehouse to it', () => {
  const tabs = renderer.slice(renderer.indexOf('function OpsStock()'), renderer.indexOf('function PsStockViews('));
  assert.match(tabs, /\["movements", psText\("Hərəkətlər"\)\]/);
  const stockViews = renderer.match(/function PsStockViews\(\{[^}]+\}\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(stockViews);
  const calls = [];
  const component = {};
  const dispatch = new Function('jsxRuntimeExports', 'PsStockMovements', `${stockViews}; return PsStockViews;`)(
    { jsx: (type, props) => calls.push({ type, props }) }, component,
  );
  dispatch({ view: 'movements', warehouseId: 'warehouse-2' });
  assert.deepEqual(calls, [{ type: component, props: { warehouseId: 'warehouse-2' } }]);
});
