// Small posting functions describe each balanced movement of money.
// A posting returns entries; the ledger writer must reject unbalanced entries.
function entry(account, direction, amount) { return { account, direction, amount }; }
export function certificationPaid(amount, walletAccount='CASH_IN') { return [entry(walletAccount,'debit',amount), entry('INSPECTION_POOL','credit',amount)]; }
export function renterPaid(amount, walletAccount='CASH_IN') { return [entry(walletAccount,'debit',amount), entry('ESCROW','credit',amount)]; }
export function walletFunded(amount, companyId) { return [entry('CASH_IN','debit',amount), entry(`WALLET:${companyId}`,'credit',amount)]; }
export function walletWithdrawal(amount, companyId) { return [entry(`WALLET:${companyId}`,'debit',amount), entry(`WITHDRAWAL_PENDING:${companyId}`,'credit',amount)]; }
export function withdrawalCompleted(amount, companyId) { return [entry(`WITHDRAWAL_PENDING:${companyId}`,'debit',amount), entry('CASH_OUT','credit',amount)]; }
export function returnReserve(renterShare, ownerShare) { return [entry('ESCROW','debit',renterShare), entry('RECEIVABLE_OWNER','debit',ownerShare), entry('INSPECTION_POOL','credit',renterShare + ownerShare)]; }
export function inspectionEarned(price, total) { return [entry('INSPECTION_POOL','debit',price), entry('INSPECTION_POOL','debit',total-price), entry('PAYABLE_INSPECTION_CO','credit',price), entry('PLATFORM_REVENUE','credit',total-price)]; }
export function rentalSettled(amount, ownerAmount, platformAmount) { return [entry('ESCROW','debit',amount), entry('OWNER_WALLET','credit',ownerAmount), entry('PLATFORM_REVENUE','credit',platformAmount)]; }
export function ownerShareRecovered(amount) { return [entry('OWNER_WALLET','debit',amount), entry('RECEIVABLE_OWNER','credit',amount)]; }
export function depositReleased(deposit, deduction, earlyReturnRefund=0) { return [entry('ESCROW','debit',deposit+earlyReturnRefund), entry('CUSTOMER_REFUND_PAYABLE','credit',deposit-deduction+earlyReturnRefund), entry('OWNER_WALLET','credit',deduction)]; }
export function ownerPaidOut(amount) { return [entry('OWNER_WALLET','debit',amount), entry('CASH_OUT','credit',amount)]; }
export function customerRefundPaid(amount) { return [entry('CUSTOMER_REFUND_PAYABLE','debit',amount), entry('CASH_OUT','credit',amount)]; }
export function customerRefundToWallet(amount, companyId) { return [entry('CUSTOMER_REFUND_PAYABLE','debit',amount), entry(`WALLET:${companyId}`,'credit',amount)]; }
export function reverseReturnReserve(renterShare, ownerShare) { return [entry('INSPECTION_POOL','debit',renterShare+ownerShare),entry('ESCROW','credit',renterShare),entry('RECEIVABLE_OWNER','credit',ownerShare)]; }
export function rentalCancelled(escrowAmount, renterRefund, ownerAmount, platformAmount) { return [entry('ESCROW','debit',escrowAmount),entry('CUSTOMER_REFUND_PAYABLE','credit',renterRefund),entry('OWNER_WALLET','credit',ownerAmount),entry('PLATFORM_REVENUE','credit',platformAmount)]; }

// Checks the invariant required before any transaction is saved.
export function isBalanced(entries) {
  let debit = 0; let credit = 0;
  for (const item of entries) { if (item.direction === 'debit') debit += item.amount; else credit += item.amount; }
  return debit === credit;
}
