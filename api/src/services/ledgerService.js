import { store } from '../models/store.js';
import { isBalanced } from '../domain/ledgerPostings.js';

export function postLedger(type, entries, metadata = {}) {
  if (!isBalanced(entries)) throw new Error(`Unbalanced ledger transaction: ${type}`);
  store.ledgerTransactions.push({ id: store.createId('ledger'), type, entries, metadata, createdAt: Date.now() + store.offsetMs });
}

export function withCompanyAccounts(entries, companyId, inspectionCompanyId = store.inspectionCompany.id) {
  return entries.map(item => ({
    ...item,
    account: item.account === 'OWNER_WALLET'
      ? `WALLET:${companyId}`
      : item.account === 'RECEIVABLE_OWNER'
        ? `RECEIVABLE_OWNER:${companyId}`
        : item.account === 'PAYABLE_INSPECTION_CO'
          ? `PAYABLE_INSPECTION_CO:${inspectionCompanyId}`
          : item.account
  }));
}

export function getAccountBalance(account) {
  let balance = 0;
  for (const transaction of store.ledgerTransactions) {
    for (const entry of transaction.entries) {
      if (entry.account === account) balance += entry.direction === 'credit' ? entry.amount : -entry.amount;
    }
  }
  return balance;
}

export function ensureWalletAccount(companyId) {
  const legacy = `OWNER_WALLET:${companyId}`;
  const amount = getAccountBalance(legacy);
  if (amount <= 0) return false;
  postLedger('wallet_balance_migrated', [
    { account: legacy, direction: 'debit', amount },
    { account: `WALLET:${companyId}`, direction: 'credit', amount }
  ], { companyId });
  return true;
}
