// Claim calculations keep repair responsibility separate from the rental flow.
// Values are integer piasters and caps are centralized in config.js.
import { config } from '../config.js';
import { bps } from './pricing.js';

// Approved damage is charged in full with a protection plan, subject to the
// declared-value cap. Without a plan, the full repair amount is chargeable.
export function calculateLiability(repairCost, declaredValue, protectionPlan) {
  if (!protectionPlan) return repairCost;
  let cap = config.liabilityBands[config.liabilityBands.length - 1].capPiasters;
  for (const band of config.liabilityBands) {
    if (declaredValue <= band.maxDeclaredValuePiasters) { cap = band.capPiasters; break; }
  }
  return Math.min(bps(repairCost, config.renterLiabilityBps), cap);
}

// Splits a deposit safely and records anything not covered as a shortfall.
export function settleDeposit(deposit, deduction) {
  const appliedDeduction = Math.min(deposit, deduction);
  return { refund: deposit - appliedDeduction, appliedDeduction, shortfall: Math.max(0, deduction - deposit) };
}
