// Pure price calculations used by quotes and the settlement screen.
// Inputs and outputs are integer piasters; no database is needed here.
import { config } from '../config.js';

// Basis points keep percentage calculations accurate with integer money.
export function bps(amount, basisPoints) {
  return Math.round(amount * basisPoints / 10000);
}

// Applies the owner's optional monthly/yearly discount and rounds partial
// periods up so the rental quote has one predictable billing unit.
export function calculateRentalPrice({dailyRate,days,pricingUnit='day',monthlyDiscountBps=0,yearlyDiscountBps=0,unitRate}){
  const normalizedUnit=['day','month','year'].includes(pricingUnit)?pricingUnit:'day';
  const normalizedPeriodDays=normalizedUnit==='month'?30:normalizedUnit==='year'?365:1;
  const units=normalizedUnit==='day'?days:Math.ceil(days/normalizedPeriodDays);
  const discountBps=normalizedUnit==='month'?monthlyDiscountBps:normalizedUnit==='year'?yearlyDiscountBps:0;
  const grossUnitRate=dailyRate*normalizedPeriodDays;
  const listedUnitRate=grossUnitRate-bps(grossUnitRate,discountBps);
  const agreedUnitRate=Number.isSafeInteger(unitRate)&&unitRate>0?unitRate:listedUnitRate;
  const rent=agreedUnitRate*units;
  return {pricingUnit:normalizedUnit,pricingUnits:units,unitRate:agreedUnitRate,listedUnitRate,grossUnitRate,discountBps,rent,discountAmount:Math.max(0,(grossUnitRate-agreedUnitRate)*units)};
}

// Builds the locked quote shown before the renter pays.
export function calculateQuote({ dailyRate, days, rentAmount, pricingUnit='day', pricingUnits=days, unitRate=dailyRate, listedUnitRate=dailyRate, discountAmount=0, protectionPlan = true, returnPrice = config.returnPricePiasters }) {
  const rent = Number.isSafeInteger(rentAmount)&&rentAmount>=0?rentAmount:dailyRate*days;
  const serviceFee = bps(rent, config.renterServiceFeeBps);
  const protectionFee = protectionPlan ? bps(rent, config.protectionFeeBps) : 0;
  const returnInspectionTotal = bps(returnPrice, config.inspectionMarginBps) + returnPrice;
  const renterInspectionShare = Math.floor(returnInspectionTotal / 2);
  const ownerInspectionShare = returnInspectionTotal - renterInspectionShare;
  const dueNow = rent + serviceFee + protectionFee + renterInspectionShare;
  const deposit = dailyRate * config.depositDays;
  const ownerCommission = bps(rent + protectionFee, config.ownerCommissionBps);
  return { rent, serviceFee, protectionFee, returnInspectionTotal, renterInspectionShare, ownerInspectionShare, dueNow, deposit, totalPaidByRenter: dueNow + deposit, ownerCommission, platformMarginOnInspection: returnInspectionTotal - returnPrice, pricingUnit, pricingUnits, unitRate, listedUnitRate, discountAmount };
}
