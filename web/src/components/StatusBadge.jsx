export function Status({ status }) {
  const kind = ['published', 'approved', 'active', 'completed', 'paid'].includes(status)
    ? 'ok'
    : ['pending', 'requested', 'negotiating', 'assigned', 'submitted', 'agreement', 'payment', 'handover', 'settlement', 'inspection'].includes(status)
      ? 'wait'
      : 'info';

  return (
    <span className={`statusChip ${kind}`}>
      <i />
      {status.replaceAll('_', ' ')}
    </span>
  );
}
