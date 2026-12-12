'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const bundle = readFileSync(resolve(__dirname, '../index-DAmHwBc4.js'), 'utf8');

test('the existing audit route defaults to staff operations and preserves raw system audit', () => {
  const view = bundle.slice(bundle.indexOf('function AuditPage()'), bundle.indexOf('function AuditPage()') + 23000);
  assert.match(view, /useState\("staff"\)/);
  assert.match(view, /scope: auditScope/);
  assert.match(view, /riskOnly: auditScope === "staff" && riskOnly/);
  assert.match(view, /orderSearch: auditScope === "staff" \? orderSearch/);
  assert.match(view, /setAuditScope\)\("system"\)/);
  const helpers = bundle.slice(bundle.indexOf('function psStaffAuditOperator('), bundle.indexOf('function AuditPage()'));
  assert.match(helpers, /_operatorName/);
  assert.match(helpers, /_approverName/);
  assert.match(helpers, /varianceMinor/);
});
