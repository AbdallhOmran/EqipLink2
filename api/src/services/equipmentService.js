import { store } from '../models/store.js';

export function equipmentInspection(item) {
  const job = store.jobs
    .filter(entry => entry.equipmentId === item.id && entry.type === 'certification')
    .sort((a, b) => Number(b.approvedAt || b.submittedAt || b.createdAt) - Number(a.approvedAt || a.submittedAt || a.createdAt))[0];
  if (!job) return null;
  return {
    id: job.id,
    status: job.status,
    result: job.result || null,
    inspectedAt: job.approvedAt || job.submittedAt || job.scheduledDate || job.createdAt,
    inspectorName: store.users.find(user => user.id === job.inspectorId)?.name || null,
    inspectionCompanyName: store.inspectionCompanies.find(company => company.id === job.inspectionCompanyId)?.name || null,
    meterReading: job.meterReading ?? null,
    items: job.items || [],
    findings: job.findings || [],
    notes: job.notes || '',
    photos: job.photos || []
  };
}

export function equipmentWithInspection(item) {
  return { ...item, inspection: equipmentInspection(item) };
}
