export function walletIdForUser(user) {
  return user.role === 'inspection_admin' ? user.inspectionCompanyId : user.companyId;
}
