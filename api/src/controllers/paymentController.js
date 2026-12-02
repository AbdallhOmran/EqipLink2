// HTTP handlers for the payment feature.
export function createPaymentController(context) {
  const { config, store, verifyPaymobTransaction, certificationPaid, renterPaid, returnReserve, walletFunded, fail, mockPaymentsEnabled, renterRefundDue, notify, postLedger, withCompanyAccounts, getAccountBalance, ensureWalletAccount } = context;
  return {
    postPaymentsMockByIdComplete: (req,res)=>{
    if(!mockPaymentsEnabled())return fail(res,404,'This checkout is not available.');
    const payment=store.payments.find(item=>item.id===req.params.id&&item.method==='test_simulator');
    if(!payment)return fail(res,404,'Test payment not found.');
    if(req.user.role!=='company'||payment.payerCompanyId!==req.user.companyId)return fail(res,403,'You do not have access to this test payment.');
    if(payment.status!=='pending')return fail(res,409,'This payment has already been completed.');
    const outcome=String(req.body?.outcome||'');
    if(!['approved','declined'].includes(outcome))return fail(res,400,'Choose an approved or declined test result.');
    const paymentMethod=String(req.body?.paymentMethod||'');
    if(!['card','bank_transfer','paypal'].includes(paymentMethod))return fail(res,400,'Choose a supported payment method.');
    payment.testPaymentMethod=paymentMethod;
    const rental=payment.rentalId&&store.rentals.find(item=>item.id===payment.rentalId);
    const equipment=payment.equipmentId&&store.equipment.find(item=>item.id===payment.equipmentId);
    if(outcome==='approved'&&payment.kind==='rental'&&(!rental||rental.status!=='payment'))return fail(res,409,'This rental is no longer waiting for payment.');
    if(outcome==='approved'&&payment.kind==='certification'){
      const eligibleForCertification=equipment&&(equipment.listingStatus==='pending_certification'||equipment.unitStatus==='needs_recertification');
      const activeCertificationJob=store.jobs.some(job=>job.equipmentId===equipment?.id&&job.type==='certification'&&!['approved','cancelled','could_not_be_performed'].includes(job.status));
      if(!eligibleForCertification||activeCertificationJob)return fail(res,409,'This equipment is no longer waiting for a certification or re-inspection payment.');
    }
    payment.providerTransactionId=`local-test-${store.createId('tx')}`;
    if(outcome==='declined')payment.status='failed';
    else{
      payment.status='paid';payment.paidAt=Date.now();
      if(payment.kind==='wallet_topup'){
        postLedger('wallet_topup',walletFunded(payment.amount,payment.payerCompanyId),{companyId:payment.payerCompanyId,paymentId:payment.id});
      }else if(payment.kind==='rental'){
        postLedger('renter_payment',renterPaid(rental.quote.totalPaidByRenter),{rentalId:rental.id,paymentId:payment.id});
        postLedger('return_inspection_reserve',withCompanyAccounts(returnReserve(rental.quote.renterInspectionShare,rental.quote.ownerInspectionShare),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id,paymentId:payment.id});
        rental.status='handover';rental.depositStatus='held';rental.handoverCode=String(Math.floor(config.handoverCodeMinimum+Math.random()*config.handoverCodeRange));rental.paidAmount=rental.quote.totalPaidByRenter;
      }else if(payment.kind==='certification'){
        const inspectionCompany=store.inspectionCompany;const customerTotal=payment.amount;
        const job={id:store.createId('job'),type:'certification',equipmentId:equipment.id,status:'pending_acceptance',inspectionCompanyId:inspectionCompany.id,basePrice:inspectionCompany.certificationPrice,customerTotal,createdAt:Date.now()+store.offsetMs,acceptDueAt:Date.now()+store.offsetMs+config.inspectionAcceptanceMs,reportDueAt:Date.now()+store.offsetMs+config.returnInspectionDeadlineMs};
        store.jobs.unshift(job);postLedger('certification_paid',certificationPaid(customerTotal),{equipmentId:equipment.id,companyId:equipment.ownerCompanyId,paymentId:payment.id});
        notify(store.users.find(user=>user.role==='inspection_admin'&&user.inspectionCompanyId===job.inspectionCompanyId)?.id,`New certification inspection: ${equipment.name}`);
      }
    }
    res.json({payment:{id:payment.id,status:payment.status,amount:payment.amount,kind:payment.kind},simulated:true});
  },
    postPaymentsPaymobWebhook: (req,res)=>{
    const transaction=verifyPaymobTransaction(req.body,req.query.hmac);
    if(!transaction)return fail(res,401,'Invalid payment callback signature.');
    const payment=store.payments.find(item=>item.providerOrderId===String(transaction.order?.id));
    if(!payment)return fail(res,404,'Payment reference not found.');
    if(Number(transaction.amount_cents)!==Number(payment.amount)||transaction.currency!=='EGP'||Number(transaction.integration_id)!==Number(process.env.PAYMOB_INTEGRATION_ID))return fail(res,400,'Payment amount or integration did not match the order.');
    if(payment.status==='paid'&&transaction.is_refunded===true){const rental=payment.rentalId&&store.rentals.find(item=>item.id===payment.rentalId);const refundAmount=rental?renterRefundDue(rental):0;if(rental&&refundAmount>0&&Number(transaction.refunded_amount_cents)>=Number(refundAmount)){rental.refundStatus='refunded';rental.depositStatus='refunded';}return res.json({received:true});}
    if(payment.status==='paid')return res.json({received:true});
    if(transaction.success!==true||transaction.pending===true||transaction.error_occured===true||transaction.is_voided===true){payment.status='failed';payment.providerTransactionId=String(transaction.id);return res.json({received:true});}
    payment.status='paid';payment.providerTransactionId=String(transaction.id);payment.paidAt=Date.now();
    if(payment.kind==='wallet_topup'){
      postLedger('wallet_topup',walletFunded(payment.amount,payment.payerCompanyId),{companyId:payment.payerCompanyId,paymentId:payment.id});
    }else if(payment.kind==='rental'){
      const rental=store.rentals.find(item=>item.id===payment.rentalId);
      if(!rental||rental.status!=='payment')return fail(res,409,'The rental is no longer waiting for payment.');
      postLedger('renter_payment',renterPaid(rental.quote.totalPaidByRenter),{rentalId:rental.id,paymentId:payment.id});
      postLedger('return_inspection_reserve',withCompanyAccounts(returnReserve(rental.quote.renterInspectionShare,rental.quote.ownerInspectionShare),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id,paymentId:payment.id});
      rental.status='handover';rental.depositStatus='held';rental.handoverCode=String(Math.floor(config.handoverCodeMinimum+Math.random()*config.handoverCodeRange));rental.paidAmount=rental.quote.totalPaidByRenter;
    }else if(payment.kind==='certification'){
      const equipment=store.equipment.find(item=>item.id===payment.equipmentId);
      if(!equipment)return fail(res,409,'The equipment listing could not be found.');
      const inspectionCompany=store.inspectionCompany;const customerTotal=payment.amount;
      const job={id:store.createId('job'),type:'certification',equipmentId:equipment.id,status:'pending_acceptance',inspectionCompanyId:inspectionCompany.id,basePrice:inspectionCompany.certificationPrice,customerTotal,createdAt:Date.now()+store.offsetMs,acceptDueAt:Date.now()+store.offsetMs+config.inspectionAcceptanceMs,reportDueAt:Date.now()+store.offsetMs+config.returnInspectionDeadlineMs};
      store.jobs.unshift(job);postLedger('certification_paid',certificationPaid(customerTotal),{equipmentId:equipment.id,companyId:equipment.ownerCompanyId,paymentId:payment.id});
      notify(store.users.find(user=>user.role==='inspection_admin'&&user.inspectionCompanyId===job.inspectionCompanyId)?.id,`New certification inspection: ${equipment.name}`);
    }
    res.json({received:true});
  },
    postRentalsByIdCheckout: (req,res)=>{const rental=store.rentals.find(item=>item.id===req.params.id);if(!rental)return fail(res,404,'Rental not found.');if(rental.renterCompanyId!==req.user.companyId||rental.status!=='payment')return fail(res,409,'This rental is not ready for payment.');const amount=rental.quote?.totalPaidByRenter;if(!Number.isSafeInteger(amount)||amount<=0)return fail(res,400,'The rental amount is invalid.');ensureWalletAccount(req.user.companyId);const balance=getAccountBalance(`WALLET:${req.user.companyId}`);if(balance<amount)return res.status(409).json({code:'wallet_insufficient',error:'Add funds to your wallet to complete this payment.',balance,amount});const payment={id:store.createId('payment'),rentalId:rental.id,payerCompanyId:req.user.companyId,kind:'rental',amount,method:'wallet',status:'paid',paidAt:Date.now()+store.offsetMs,createdAt:Date.now()+store.offsetMs};store.payments.unshift(payment);postLedger('renter_wallet_payment',renterPaid(amount,`WALLET:${req.user.companyId}`),{rentalId:rental.id,paymentId:payment.id,companyId:req.user.companyId});postLedger('return_inspection_reserve',withCompanyAccounts(returnReserve(rental.quote.renterInspectionShare,rental.quote.ownerInspectionShare),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id,paymentId:payment.id});rental.status='handover';rental.depositStatus='held';rental.handoverCode=String(Math.floor(config.handoverCodeMinimum+Math.random()*config.handoverCodeRange));rental.paidAmount=amount;res.status(201).json({paid:true,payment:{id:payment.id,status:'paid'}});},
    getPaymentsById: (req,res)=>{const payment=store.payments.find(item=>item.id===req.params.id);if(!payment)return fail(res,404,'Payment not found.');const rental=payment.rentalId&&store.rentals.find(item=>item.id===payment.rentalId);if(req.user.role!=='admin'&&payment.payerCompanyId!==req.user.companyId&&rental?.ownerCompanyId!==req.user.companyId)return fail(res,403,'You do not have access to this payment.');res.json({payment:{id:payment.id,status:payment.status,kind:payment.kind,amount:payment.amount,simulated:payment.method==='test_simulator'}});}
  };
}
