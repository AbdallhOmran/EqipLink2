// Golden quote checks protect the example shown in the learning guide.
// Run with Node's built-in test command from the api folder.
import test from 'node:test'; import assert from 'node:assert/strict';
import { calculateQuote } from '../src/domain/pricing.js';
test('rental quote excludes protection and calculates the published fees', () => {
  const q = calculateQuote({ dailyRate: 310000, days: 14, returnPrice: 120000 });
  assert.deepEqual(q, { rent:4340000, serviceFee:173600, returnInspectionTotal:138000, renterInspectionShare:69000, ownerInspectionShare:69000, dueNow:4582600, deposit:620000, totalPaidByRenter:5202600, ownerCommission:347200, platformMarginOnInspection:18000 });
});
