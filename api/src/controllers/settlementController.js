// HTTP handlers for the settlement feature.
export function createSettlementController(context) {
  const { store, refundPaymobTransaction, ownerPaidOut, customerRefundPaid, customerRefundToWallet, fail, mockPaymentsEnabled, renterRefundDue, postLedger, withCompanyAccounts, rentalView, approvedDamageAmount, finishRental, getAccountBalance, ensureWalletAccount } = context;
  return {
    postAdminRentalsByIdRefund: async(req,res)=>{
    const rental=store.rentals.find(item=>item.id===req.params.id);
    if(!rental||!['completed','cancelled'].includes(rental.status))return fail(res,404,'Closed rental not found.');
    const refundAmount=renterRefundDue(rental);
    if(rental.refundStatus!=='awaiting_refund_provider'||!Number.isSafeInteger(refundAmount)||refundAmount<=0)return fail(res,409,'This rental has no refund waiting for processing.');
    if(rental.refundSubmittedAt)return fail(res,409,'A refund request has already been sent. Check its status before retrying.');
    const payment=store.payments.find(item=>item.rentalId===rental.id&&item.kind==='rental'&&item.status==='paid');
    if(payment?.method==='wallet'){
      ensureWalletAccount(rental.renterCompanyId);
      if(getAccountBalance('CUSTOMER_REFUND_PAYABLE')<refundAmount)return fail(res,409,'The customer refund balance is not enough to complete this refund.');
      postLedger('customer_refund_to_wallet',customerRefundToWallet(refundAmount,rental.renterCompanyId),{rentalId:rental.id,paymentId:payment.id,companyId:rental.renterCompanyId});
      rental.refund=refundAmount;rental.refundMode='wallet';rental.refundStatus='refunded';rental.depositStatus='refunded';rental.refundSubmittedAt=Date.now()+store.offsetMs;rental.refundPaymentId=payment.id;
      return res.json({rental:rentalView(rental,req.user),refund:{status:rental.refundStatus,creditedToWallet:true}});
    }
    if(mockPaymentsEnabled()){
      if(!payment||payment.method!=='test_simulator')return fail(res,409,'No completed simulated payment is linked to this rental.');
      if(getAccountBalance('CUSTOMER_REFUND_PAYABLE')<refundAmount)return fail(res,409,'The customer refund payable balance is not enough to record this refund.');
      postLedger('simulated_customer_refund',customerRefundPaid(refundAmount),{rentalId:rental.id,paymentId:payment.id});
      rental.refund=refundAmount;rental.refundMode='simulated';rental.refundStatus='refunded';rental.depositStatus='refunded';rental.refundSubmittedAt=Date.now();rental.refundPaymentId=payment.id;
      return res.json({rental:rentalView(rental,req.user),refund:{status:rental.refundStatus,simulated:true}});
    }
    if(!payment||payment.method!=='paymob'||!payment.providerTransactionId)return fail(res,409,'A completed Paymob payment is required to process this refund.');
    rental.refundSubmittedAt=Date.now();rental.refundPaymentId=payment.id;
    try{
      const result=await refundPaymobTransaction(payment.providerTransactionId,refundAmount);
      rental.refundProviderTransactionId=String(result.id||'');
      if(result.pending===true){rental.refundStatus='processing';rental.depositStatus='refund_processing';}
      else if(result.success===true){rental.refundStatus='refunded';rental.depositStatus='refunded';}
      else{rental.refundStatus='processing';rental.depositStatus='refund_processing';}
      res.json({rental:rentalView(rental,req.user),refund:{status:rental.refundStatus}});
    }catch(error){
      rental.refundStatus='refund_review_required';rental.depositStatus='refund_review_required';res.locals.persistState=true;
      console.error('Paymob refund outcome needs review:',error.message);
      fail(res,502,'The refund outcome could not be confirmed. Check your Paymob dashboard before trying again.');
    }
  },
    postAdminRentalsByIdPayout: (req,res)=>{
    const rental=store.rentals.find(item=>item.id===req.params.id);
    if(!rental||!['completed','cancelled'].includes(rental.status))return fail(res,404,'Closed rental not found.');
    if(rental.payoutStatus==='simulated_paid')return fail(res,409,'The owner payout was already recorded.');
    if(rental.payoutStatus!=='awaiting_payout_provider'||!Number.isSafeInteger(rental.ownerPayout)||rental.ownerPayout<=0)return fail(res,409,'This rental has no owner payout waiting to be recorded.');
    if(!mockPaymentsEnabled())return fail(res,503,'Owner payouts are not connected. No transfer was made.');
    const payment=store.payments.find(item=>item.rentalId===rental.id&&item.kind==='rental'&&item.status==='paid'&&['test_simulator','wallet'].includes(item.method));
    if(!payment)return fail(res,409,'A completed test payment is required before recording settlement.');
    const ownerAccount=`WALLET:${rental.ownerCompanyId}`;
    if(getAccountBalance(ownerAccount)<rental.ownerPayout)return fail(res,409,'The owner wallet balance is not enough for this payout.');
    postLedger('simulated_owner_payout',withCompanyAccounts(ownerPaidOut(rental.ownerPayout),rental.ownerCompanyId),{rentalId:rental.id,paymentId:payment.id});
    rental.payoutStatus='simulated_paid';rental.payoutMode='simulated';rental.payoutProcessedAt=Date.now()+store.offsetMs;
    res.json({rental:rentalView(rental,req.user),payout:{status:rental.payoutStatus,recorded:true}});
  },
    postAdminRentalsByIdRecalculateSettlement: (req,res)=>{
    const rental=store.rentals.find(item=>item.id===req.params.id);
    if(!rental||!['completed','cancelled'].includes(rental.status))return fail(res,404,'Closed rental not found.');
    if(!mockPaymentsEnabled())return fail(res,503,'Settlement recalculation is only available in the internal simulator.');
    if(rental.settlementRecalculatedAt||rental.payoutProcessedAt||rental.refundSubmittedAt||rental.refundMode==='simulated')return fail(res,409,'This settlement has already been updated or processed.');
    if(!['awaiting_payout_provider','not_due'].includes(rental.payoutStatus)||!['awaiting_refund_provider','not_due'].includes(rental.refundStatus))return fail(res,409,'This settlement is not waiting for processing.');
    const claim=store.claims.find(item=>item.rentalId===rental.id);
    if(!claim||!['accepted','decided'].includes(claim.status))return fail(res,409,'There is no approved damage claim to recalculate.');
    const entries=store.ledgerTransactions.filter(item=>item.metadata?.rentalId===rental.id&&['rental_settlement','owner_inspection_share_recovered','deposit_refund_payable_created'].includes(item.type));
    if(entries.length<2)return fail(res,409,'The original settlement entries could not be found.');
    for(const original of entries){const reversal=original.entries.map(entry=>({...entry,direction:entry.direction==='debit'?'credit':'debit'}));postLedger('settlement_reversal',reversal,{rentalId:rental.id,reverses:original.id});}
    const amount=approvedDamageAmount(claim,rental);claim.liability=amount;claim.decidedAmount=amount;
    finishRental(rental,amount);rental.settlementRecalculatedAt=Date.now()+store.offsetMs;
    res.json({rental:rentalView(rental,req.user),settlement:{damage:amount,depositApplied:Math.min(rental.quote.deposit,amount),depositRefund:rental.depositRefund,shortfall:rental.shortfall,recalculated:true}});
  }
  };
}
