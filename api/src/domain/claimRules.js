import { config } from '../config.js';
import { bps } from './pricing.js';
// Claim calculations keep repair responsibility separate from the rental flow.
// Values are integer piasters and caps are centralized in config.js.
// One platform liability rule applies to every rental; there is no paid plan.
export function calculateLiability(repairCost, declaredValue) {
  let cap = config.liabilityBands[config.liabilityBands.length - 1].capPiasters;
  for (const band of config.liabilityBands) {
    if (declaredValue <= band.maxDeclaredValuePiasters) { cap = band.capPiasters; break; }
  }
  return Math.min(bps(Math.max(0, Number(repairCost) || 0), config.renterLiabilityBps), cap);
}

// Splits a deposit safely and records anything not covered as a shortfall.
export function settleDeposit(deposit, deduction) {
  const appliedDeduction = Math.min(deposit, deduction);
  return { refund: deposit - appliedDeduction, appliedDeduction, shortfall: Math.max(0, deduction - deposit) };
}
