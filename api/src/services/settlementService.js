import { config } from '../config.js';
import { store } from '../models/store.js';
import { bps } from '../domain/pricing.js';
import { calculateLiability, settleDeposit } from '../domain/claimRules.js';
import { reverseReturnReserve, rentalCancelled, rentalSettled, ownerShareRecovered, depositReleased } from '../domain/ledgerPostings.js';
import { postLedger, withCompanyAccounts } from './ledgerService.js';
import { notify } from './notificationService.js';
import { cairoDate, renterRefundDue } from './rentalService.js';
// Applies expiries, automatic claim acceptance, baseline expiry, and holdback release.
export function sweepDemo(){
  const now=Date.now()+store.offsetMs;
  restoreSimulatedOwnerPayoutsToWallet();
  for(const rental of store.rentals){
    if(rental.status==='requested'&&rental.requestExpiresAt<=now)rental.status='expired';
    if(rental.status==='negotiating'&&rental.offerExpiresAt<=now)rental.status='expired';
    if(rental.status==='agreement'&&rental.agreementDueAt&&rental.agreementDueAt<=now)rental.status='expired';
    if(rental.status==='payment'&&rental.paymentDueAt<=now){rental.status='expired';const item=store.equipment.find(e=>e.id===rental.equipmentId);if(item)item.unitStatus='available';}
    const claim=store.claims.find(item=>item.rentalId===rental.id);
    if(['inspection','settlement'].includes(rental.status)&&rental.receiptAt&&!claim){const approvedReturn=store.jobs.find(job=>job.id===rental.returnJobId&&job.type==='return'&&job.status==='approved');if(approvedReturn){rental.returnReportApproved=true;rental.newDamage=(approvedReturn.findings||[]).some(finding=>finding.classification==='new_damage');rental.damageCost=(approvedReturn.findings||[]).filter(finding=>finding.classification==='new_damage').reduce((sum,finding)=>sum+Number(finding.estimatedCost||0),0);if(!rental.newDamage){finishRental(rental,0);continue;}rental.status='settlement';}}
    if(claim?.status==='raised'&&claim.respondBy<=now){claim.liability=approvedDamageAmount(claim,rental);claim.status='accepted';finishRental(rental,claim.liability);}
    const hardStop=rental.receiptAt&&rental.receiptAt+config.claimHardStopMs<=now;
    const claimEnded=rental.returnReportApproved&&rental.claimWindowEndsAt<=now;
    if(['inspection','settlement'].includes(rental.status)&&!claim&&rental.receiptAt&&(hardStop||claimEnded)){if(!rental.returnReportApproved){rental.newDamage=true;postLedger('unperformed_return_reserve_reversed',withCompanyAccounts(reverseReturnReserve(rental.quote.renterInspectionShare,rental.quote.ownerInspectionShare),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id});postLedger('unperformed_return_share_refund_payable',[{account:'ESCROW',direction:'debit',amount:rental.quote.renterInspectionShare},{account:'CUSTOMER_REFUND_PAYABLE',direction:'credit',amount:rental.quote.renterInspectionShare}],{rentalId:rental.id});rental.returnShareReversed=true;}finishRental(rental,0);}
  }
  for(const item of store.equipment){
    if(!item.baselineValidUntil)continue;
    const ownerUser=store.users.find(user=>user.companyId===item.ownerCompanyId);
    item.remindersSent=item.remindersSent||{};
    if(item.baselineValidUntil<=now){item.listingStatus='paused';item.unitStatus='needs_recertification';continue;}
    if(item.baselineValidUntil-now<=config.baselineReminder14Ms&&!item.remindersSent.fourteenDays){notify(ownerUser?.id,`Certification expires soon: ${item.name}`);item.remindersSent.fourteenDays=true;}
    if(item.baselineValidUntil-now<=config.baselineReminder7Ms&&!item.remindersSent.sevenDays){notify(ownerUser?.id,`Certification expires in 7 days: ${item.name}`);item.remindersSent.sevenDays=true;}
  }
  for(const job of store.jobs){if(job.status==='pending_acceptance'&&job.createdAt+config.inspectionAcceptanceMs<=now)job.lateAcceptance=true;if(job.type==='return'&&job.status!=='approved'&&job.createdAt+config.returnInspectionDeadlineMs<=now)job.lateReport=true;}
}

// Old demo settlements incorrectly treated wallet credits as external payouts.
// Reverse each simulated cash-out once so the owner's net earnings stay in-wallet.
function restoreSimulatedOwnerPayoutsToWallet(){
  for(const rental of store.rentals){
    if(['completed','cancelled'].includes(rental.status)&&rental.payoutStatus==='awaiting_payout_provider'&&Number(rental.ownerPayout)>0)rental.payoutStatus='credited_to_wallet';
  }
  const simulatedPayouts=store.ledgerTransactions.filter(transaction=>transaction.type==='simulated_owner_payout');
  for(const transaction of simulatedPayouts){
    if(store.ledgerTransactions.some(item=>item.type==='simulated_payout_returned_to_wallet'&&item.metadata?.reverses===transaction.id))continue;
    const rental=store.rentals.find(item=>item.id===transaction.metadata?.rentalId);
    if(!rental||rental.payoutStatus!=='simulated_paid')continue;
    const reversal=transaction.entries.map(item=>({...item,direction:item.direction==='debit'?'credit':'debit'}));
    postLedger('simulated_payout_returned_to_wallet',reversal,{rentalId:rental.id,reverses:transaction.id});
    rental.payoutStatus='credited_to_wallet';
    rental.payoutReversedAt=Date.now()+store.offsetMs;
  }
}

// Finishes the mock money outcome and records the deposit shortfall if needed.
export function approvedDamageAmount(claim,rental){const equipment=store.equipment.find(item=>item.id===rental.equipmentId);return calculateLiability(claim.repairCost,equipment?.declaredValue||0);}
export function returnInspectionFailed(rental){return Boolean(store.jobs.find(job=>job.id===rental.returnJobId)?.result==='failed');}
export function finishRental(rental,deduction){
  const result=settleDeposit(rental.quote.deposit,deduction);
  const earlyRefund=Number(rental.earlyReturnRefundAmount)||0;
  rental.deduction=deduction;rental.depositRefund=result.refund;rental.earlyReturnRefundAmount=earlyRefund;rental.refund=result.refund+earlyRefund;rental.shortfall=result.shortfall;
  const legacyProtection=Number(rental.quote.protectionFee)||0;
  rental.ownerPayout=rental.quote.rent+legacyProtection-rental.quote.ownerCommission+result.appliedDeduction-(rental.returnShareReversed?0:rental.quote.ownerInspectionShare)-earlyRefund;
  rental.platformRevenue=rental.quote.serviceFee+rental.quote.ownerCommission+rental.quote.platformMarginOnInspection;
  postLedger('rental_settlement',withCompanyAccounts(rentalSettled(rental.quote.rent+rental.quote.serviceFee+legacyProtection-earlyRefund,rental.quote.rent+legacyProtection-rental.quote.ownerCommission-earlyRefund,rental.quote.serviceFee+rental.quote.ownerCommission),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id});
  if(!rental.returnShareReversed)postLedger('owner_inspection_share_recovered',withCompanyAccounts(ownerShareRecovered(rental.quote.ownerInspectionShare),rental.ownerCompanyId),{rentalId:rental.id});
  postLedger('deposit_refund_payable_created',withCompanyAccounts(depositReleased(rental.quote.deposit,result.appliedDeduction,earlyRefund),rental.ownerCompanyId),{rentalId:rental.id});
  rental.payoutStatus=rental.ownerPayout>0?'credited_to_wallet':'not_due';
  rental.refundStatus=renterRefundDue(rental)>0?'awaiting_refund_provider':'not_due';
  rental.status='completed';rental.completedAt=Date.now()+store.offsetMs;rental.depositStatus=rental.refundStatus==='not_due'?'released':'refund_pending';
  const equipment=store.equipment.find(item=>item.id===rental.equipmentId);
  if(equipment){const needsRecertification=Boolean(rental.newDamage||deduction>0||returnInspectionFailed(rental));equipment.unitStatus=needsRecertification?'needs_recertification':'available';if(needsRecertification)equipment.listingStatus='paused';}
}
export function reconcileCompletedDamagedEquipment(){let changed=false;const equipmentIds=new Set(store.rentals.filter(rental=>rental.status==='completed'&&(rental.newDamage||Number(rental.deduction)>0||returnInspectionFailed(rental))).map(rental=>rental.equipmentId));for(const equipmentId of equipmentIds){const lastUnsafeReturn=store.rentals.filter(rental=>rental.equipmentId===equipmentId&&rental.status==='completed'&&(rental.newDamage||Number(rental.deduction)>0||returnInspectionFailed(rental))).reduce((latest,rental)=>Math.max(latest,Number(rental.completedAt)||0),0);const lastPassingRecertification=store.jobs.filter(job=>job.equipmentId===equipmentId&&job.type==='certification'&&job.status==='approved'&&job.result!=='failed').reduce((latest,job)=>Math.max(latest,Number(job.approvedAt)||0),0);const equipment=store.equipment.find(item=>item.id===equipmentId);if(lastPassingRecertification>lastUnsafeReturn){if(equipment&&(equipment.unitStatus!=='available'||equipment.listingStatus!=='published')){equipment.unitStatus='available';equipment.listingStatus='published';changed=true;}continue;}if(equipment&&(equipment.unitStatus!=='needs_recertification'||equipment.listingStatus!=='paused')){equipment.unitStatus='needs_recertification';equipment.listingStatus='paused';changed=true;}}return changed;}

// Reverses inspection reserves and returns the correct amounts on cancellation.
export function cancelPaidRental(rental,side){const renterShare=rental.quote.renterInspectionShare;const ownerShare=rental.quote.ownerInspectionShare;const legacyProtection=Number(rental.quote.protectionFee)||0;postLedger('cancel_reverse_return_reserve',withCompanyAccounts(reverseReturnReserve(renterShare,ownerShare),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id});let refund=0;let ownerCredit=0;let platformCredit=0;if(side==='owner'){refund=rental.quote.totalPaidByRenter;}else{const hoursUntilStart=new Date(rental.startDate).getTime()-(Date.now()+store.offsetMs);const refundBps=hoursUntilStart>=config.cancellationFullRefundMs?config.cancellationFullRefundBps:hoursUntilStart>=config.cancellationPartialRefundMs?config.cancellationPartialRefundBps:0;const rentRefund=bps(rental.quote.rent,refundBps);const protectionRefund=bps(legacyProtection,refundBps);refund=rental.quote.deposit+renterShare+rentRefund+protectionRefund;const retainedRent=rental.quote.rent-rentRefund;const retainedProtection=legacyProtection-protectionRefund;const commission=bps(retainedRent+retainedProtection,config.ownerCommissionBps);ownerCredit=retainedRent+retainedProtection-commission;platformCredit=rental.quote.serviceFee+commission;}postLedger('rental_cancelled',withCompanyAccounts(rentalCancelled(rental.quote.totalPaidByRenter,refund,ownerCredit,platformCredit),rental.ownerCompanyId),{rentalId:rental.id});rental.refund=refund;rental.refundStatus=refund>0?'awaiting_refund_provider':'not_due';rental.cancelledBy=side;rental.depositStatus=refund>0?'refund_pending':'released';rental.payoutStatus=ownerCredit>0?'credited_to_wallet':'not_due';const equipment=store.equipment.find(item=>item.id===rental.equipmentId);if(equipment&&equipment.unitStatus==='reserved')equipment.unitStatus='available';}

// Calculates an account's credit-minus-debit balance from its posted entries.
