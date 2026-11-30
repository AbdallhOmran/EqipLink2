// Pure price calculations used by quotes and the settlement screen.
// Inputs and outputs are integer piasters; no database is needed here.
import { config } from '../config.js';

// Basis points keep percentage calculations accurate with integer money.
export function bps(amount, basisPoints) {
  return Math.round(amount * basisPoints / 10000);
}

// Builds the locked quote shown before the renter pays.
export function calculateQuote({ dailyRate, days, protectionPlan = true, returnPrice = config.returnPricePiasters }) {
  const rent = dailyRate * days;
  const serviceFee = bps(rent, config.renterServiceFeeBps);
  const protectionFee = protectionPlan ? bps(rent, config.protectionFeeBps) : 0;
  const returnInspectionTotal = bps(returnPrice, config.inspectionMarginBps) + returnPrice;
  const renterInspectionShare = Math.floor(returnInspectionTotal / 2);
  const ownerInspectionShare = returnInspectionTotal - renterInspectionShare;
  const dueNow = rent + serviceFee + protectionFee + renterInspectionShare;
  const deposit = dailyRate * config.depositDays;
  const ownerCommission = bps(rent + protectionFee, config.ownerCommissionBps);
  return { rent, serviceFee, protectionFee, returnInspectionTotal, renterInspectionShare, ownerInspectionShare, dueNow, deposit, totalPaidByRenter: dueNow + deposit, ownerCommission, platformMarginOnInspection: returnInspectionTotal - returnPrice };
}
