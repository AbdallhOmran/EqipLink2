import { Panel } from './Panel.jsx';

export function HelpPage({ user }) {
  const content = user.role === 'inspector'
    ? ['Inspection workflow guide', 'Check the assigned equipment and schedule, complete every checklist item, upload at least four photos, record the meter and findings, then submit the report.']
    : user.role === 'inspection_admin'
      ? ['Inspection company guide', 'Assign each incoming job to an inspector, set its schedule, then review the report and approve it or request changes.']
      : user.role === 'admin'
        ? ['Platform admin guide', 'Review company applications, oversee inspection jobs and claims, and check statements and ledger balances.']
        : ['Your EquipLink account', 'Use the marketplace to find equipment, submit rental requests, and follow the agreement and handover steps. Companies need approval before they can rent or list equipment.'];

  return <Panel title={content[0]} body={content[1]} />;
}
