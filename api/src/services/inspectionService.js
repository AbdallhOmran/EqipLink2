export function createInspectionService({ store, config, bps, ensureWalletAccount, getAccountBalance, postLedger, certificationPaid, notify }) {
  function certificationPaymentFor(item, user, company) {
    const total = store.inspectionCompany.certificationPrice + bps(store.inspectionCompany.certificationPrice, config.inspectionMarginBps);
    ensureWalletAccount(company.id);
    const balance = getAccountBalance(`WALLET:${company.id}`);
    if (balance < total) {
      const error = new Error('Add funds to your wallet to pay for this inspection.');
      error.code = 'wallet_insufficient';
      error.balance = balance;
      error.amount = total;
      throw error;
    }
    return {
      id: store.createId('payment'),
      equipmentId: item.id,
      payerCompanyId: company.id,
      kind: 'certification',
      amount: total,
      method: 'wallet',
      status: 'paid',
      paidAt: Date.now() + store.offsetMs,
      createdAt: Date.now() + store.offsetMs
    };
  }

  function recordCertificationJob(item, payment) {
    const inspectionCompany = store.inspectionCompany;
    const job = {
      id: store.createId('job'),
      type: 'certification',
      equipmentId: item.id,
      status: 'pending_acceptance',
      inspectionCompanyId: inspectionCompany.id,
      basePrice: inspectionCompany.certificationPrice,
      customerTotal: payment.amount,
      createdAt: Date.now() + store.offsetMs,
      acceptDueAt: Date.now() + store.offsetMs + config.inspectionAcceptanceMs,
      reportDueAt: Date.now() + store.offsetMs + config.returnInspectionDeadlineMs
    };
    if (item.unitStatus === 'needs_recertification') item.unitStatus = 'recertification_pending';
    store.jobs.unshift(job);
    postLedger('certification_wallet_payment', certificationPaid(payment.amount, `WALLET:${payment.payerCompanyId}`), {
      equipmentId: item.id,
      companyId: payment.payerCompanyId,
      paymentId: payment.id
    });
    notify(store.users.find(user => user.role === 'inspection_admin' && user.inspectionCompanyId === job.inspectionCompanyId)?.id, `New certification inspection: ${item.name}`);
    return job;
  }

  return { certificationPaymentFor, recordCertificationJob };
}
