// Ledger tests ensure each example posting is balanced before storage.
// Keeping the invariant here makes money mistakes easier to catch.
import test from 'node:test'; import assert from 'node:assert/strict';
import * as postings from '../src/domain/ledgerPostings.js';
test('core money postings are balanced', () => {
  const cases = [postings.certificationPaid(230000),postings.renterPaid(5853600),postings.returnReserve(69000,69000),postings.inspectionEarned(120000,138000),postings.rentalSettled(4991000,4591720,399280),postings.ownerShareRecovered(69000),postings.depositReleased(620000,120000),postings.ownerPaidOut(4660720)];
  for (const entries of cases) assert.equal(postings.isBalanced(entries),true);
});
