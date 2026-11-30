// Claim tests cover plan liability, cap bands, and deposit shortfalls.
// Money values in these checks are piasters.
import test from 'node:test'; import assert from 'node:assert/strict';
import { calculateLiability, settleDeposit } from '../src/domain/claimRules.js';
test('protection plan uses ten percent and declared value cap', () => { assert.equal(calculateLiability(1200000,60000000,true),120000); assert.equal(calculateLiability(1200000,60000000,false),1200000); assert.equal(calculateLiability(100000000,10000000,true),1000000); assert.equal(calculateLiability(100000000,50000000,true),2500000); assert.equal(calculateLiability(100000000,200000000,true),5000000); });
test('deposit settlement reports a shortfall', () => { assert.deepEqual(settleDeposit(620000,700000),{refund:0,appliedDeduction:620000,shortfall:80000}); });
