import { randomInt } from 'node:crypto';
import { config } from '../config.js';
import { store } from '../models/store.js';
import { calculateQuote, calculateRentalPrice } from '../domain/pricing.js';
import { allowedActions } from '../domain/rentalRules.js';
import { fail } from '../middleware/httpErrors.js';
export function cairoDate(timestamp){const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(timestamp);const value=Object.fromEntries(parts.map(part=>[part.type,part.value]));return `${value.year}-${value.month}-${value.day}`;}
export function earlyReturnRefundCap(rental,returnDate){if(!/^\d{4}-\d{2}-\d{2}$/.test(returnDate)||!Number.isFinite(Date.parse(`${returnDate}T00:00:00Z`))||new Date(`${returnDate}T00:00:00Z`).toISOString().slice(0,10)!==returnDate||returnDate<cairoDate(Date.now()+store.offsetMs)||returnDate>=rental.endDate)return 0;const end=Date.parse(`${rental.endDate}T00:00:00Z`),returned=Date.parse(`${returnDate}T00:00:00Z`),unusedDays=Math.max(0,Math.ceil((end-returned)/config.dayMs)),rentalDays=Math.max(1,Number(rental.days)||1),unusedRent=Math.round((Number(rental.quote?.rent)||0)*unusedDays/rentalDays),legacyProtection=Number(rental.quote?.protectionFee)||0,ownerNetBeforeDamage=(Number(rental.quote?.rent)||0)+legacyProtection-(Number(rental.quote?.ownerCommission)||0)-(Number(rental.quote?.ownerInspectionShare)||0);return Math.max(0,Math.min(Number(rental.quote?.rent)||0,unusedRent,ownerNetBeforeDamage));}
export function renterRefundDue(rental){return Number.isSafeInteger(rental.refund)?rental.refund:(Number(rental.depositRefund)||0)+(Number(rental.earlyReturnRefundAmount)||0);}
export function beginRentalReturn(rental,earlyReturnOffer=null){rental.status='return';rental.returnCode=String(randomInt(config.handoverCodeMinimum,config.handoverCodeMinimum+config.handoverCodeRange));rental.returnCodeVerifiedAt=null;rental.returnCodeVerifiedBy=null;if(earlyReturnOffer){rental.earlyReturn=true;rental.earlyReturnRequestedAt=Date.now()+store.offsetMs;rental.earlyReturnDate=earlyReturnOffer.returnDate;rental.earlyReturnRefundAmount=earlyReturnOffer.refundAmount;rental.earlyReturnAgreedBy=[rental.renterCompanyId,rental.ownerCompanyId];rental.earlyReturnTurn=null;}}

// Finds one rental and returns a friendly missing-item response when needed.
export function findRental(request,response){const rental=store.rentals.find(item=>item.id===request.params.id);if(!rental){fail(response,404,'Rental not found.');return null;}return rental;}
export function ensureReturnCode(rental){if(rental.status!=='return'||rental.returnCode)return false;rental.returnCode=String(randomInt(config.handoverCodeMinimum,config.handoverCodeMinimum+config.handoverCodeRange));rental.returnCodeVerifiedAt=null;rental.returnCodeVerifiedBy=null;return true;}

// Builds a role-aware view of a rental for its participants.
export function rentalView(rental,user){
  const side=user.companyId===rental.renterCompanyId?'renter':user.companyId===rental.ownerCompanyId?'owner':user.role==='admin'?'admin':null;
  const claim=store.claims.find(item=>item.rentalId===rental.id)||null;
  const offerCount=store.offers.filter(offer=>offer.rentalId===rental.id&&offer.side===side).length;
  const ownerCompany=store.companies.find(company=>company.id===rental.ownerCompanyId)||null;
  const renterCompany=store.companies.find(company=>company.id===rental.renterCompanyId)||null;
  const representative=company=>{const contact=store.users.find(account=>account.companyId===company?.id);return contact?{name:contact.name,email:contact.email,phone:contact.phone||company?.phone||''}:null;};
  const payment=store.payments.find(item=>item.rentalId===rental.id&&item.kind==='rental');
  const baselineInspection=store.jobs.filter(job=>job.equipmentId===rental.equipmentId&&job.type==='certification'&&job.status==='approved').sort((a,b)=>(b.approvedAt||0)-(a.approvedAt||0))[0]||null;
  let actions=user.role==='admin'&&rental.status==='settlement'&&claim?.status==='objected'?['decide_claim']:allowedActions(rental.status,side,{isTurn:rental.turn===side,offerCount,returnCodeVerified:Boolean(rental.returnCodeVerifiedAt),returnWindowOpen:cairoDate(Date.now()+store.offsetMs)>=rental.endDate,earlyReturnTurn:rental.earlyReturnTurn});
  if(rental.status==='agreement'&&rental.agreementConfirmedAt?.[side])actions=actions.filter(action=>action!=='confirm_agreement');
  if(rental.status==='handover'){
    const confirmations=rental.handoverConfirmations||[];
    if(side==='owner'&&confirmations.includes('owner'))actions=actions.filter(action=>action!=='confirm_handover');
    if(side==='renter'&&(!confirmations.includes('owner')||confirmations.includes('renter')))actions=actions.filter(action=>action!=='confirm_handover');
  }
  if(rental.status==='settlement'&&side==='owner'&&claim)actions=[];
  if(rental.status==='settlement'&&side==='renter'&&claim?.status!=='raised')actions=[];
  if(rental.status==='settlement'&&side==='owner'&&(!rental.returnReportApproved||!rental.newDamage))actions=actions.filter(action=>action!=='raise_claim');
  return {...rental,handoverCode:side==='renter'&&rental.status==='handover'?rental.handoverCode:null,returnCode:side==='owner'&&rental.status==='return'?rental.returnCode:null,equipment:store.equipment.find(item=>item.id===rental.equipmentId),ownerCompany,renterCompany,ownerRepresentative:representative(ownerCompany),renterRepresentative:representative(renterCompany),inspectionCompany:store.inspectionCompanies.find(company=>company.id===rental.inspectionCompanyId)||null,baselineInspection,payment:payment?{id:payment.id,status:payment.status,amount:payment.amount,paidAt:payment.paidAt||null,method:payment.method}:null,returnReport:store.jobs.find(job=>job.id===rental.returnJobId)||null,actions,offers:store.offers.filter(item=>item.rentalId===rental.id),events:store.events.filter(item=>item.rentalId===rental.id),claim};
}
export function quoteRental(rental,equipment,inspectionCompany,unitRate=rental.agreedRate){
  const pricingUnit=rental.pricingUnit||'day';
  const dailyRate=rental.listedDailyRate||equipment.dailyRate;
  const discountBps=rental.pricingDiscountBps||0;
  const price=calculateRentalPrice({dailyRate,days:rental.days,pricingUnit,monthlyDiscountBps:pricingUnit==='month'?discountBps:0,yearlyDiscountBps:pricingUnit==='year'?discountBps:0,unitRate});
  rental.pricingUnits=price.pricingUnits;
  return calculateQuote({dailyRate,days:rental.days,rentAmount:price.rent,pricingUnit,pricingUnits:price.pricingUnits,unitRate:price.unitRate,listedUnitRate:rental.listedRate||price.listedUnitRate,discountAmount:price.discountAmount,returnPrice:inspectionCompany.returnPrice});
}
