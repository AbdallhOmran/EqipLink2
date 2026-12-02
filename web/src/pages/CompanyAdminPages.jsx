import { useEffect, useState } from 'react';
import { amount, rentalUnitDays, listedUnitRate, rentalUnitLabel, rentalUnitCount, dayString, dateInputString, addInputDays, displayDate, roleName, icon } from '../lib/helpers.js';
import { Empty } from '../components/EmptyState.jsx';
import { Status } from '../components/StatusBadge.jsx';

const ADMIN_PERMISSION_OPTIONS = [
  ['dashboard', 'Platform overview'],
  ['companies', 'Review companies'],
  ['inspections', 'Inspection operations'],
  ['rentals', 'Rental management'],
  ['claims', 'Claims review'],
  ['finance', 'Statements and ledger']
];

export function CompaniesPage({data,api,run}){
  const [reason,setReason]=useState('Please update the company details and apply again.');
  const companies=data.companies||[];
  return <><div className="pageIntro"><p>Review company applications before they can rent or list equipment.</p></div><div className="listStack">{companies.map(company=><div className="listRow companyRow" key={company.id}><div className="rowIcon">Co</div><div className="rowText"><b>{company.name}</b><small>{company.type} · {company.city} · {company.status}{company.rejectionReason?` · ${company.rejectionReason}`:''}</small></div><Status status={company.status}/>{company.status==='pending'&&<><button className="button smallButton" onClick={()=>run(()=>api(`/companies/${company.id}/approve`,{method:'POST',body:'{}'}),'Company approved.')}>Approve</button><input aria-label="Reason for rejecting company" value={reason} onChange={event=>setReason(event.target.value)}/><button className="dangerButton" onClick={()=>run(()=>api(`/companies/${company.id}/reject`,{method:'POST',body:JSON.stringify({reason})}),'Company rejected with a reason.')}>Reject</button></>}</div>)}</div></>;
}

// Lets the root administrator create and manage delegated administrator accounts.

export function AdminAccountsPage({data,api,run}){
  const blank={name:'',email:'',password:'',permissions:['companies']};
  const [form,setForm]=useState(blank);
  const admins=data.admins||[];
  function change(event){setForm({...form,[event.target.name]:event.target.value});}
  function togglePermission(permission){setForm(current=>({...current,permissions:current.permissions.includes(permission)?current.permissions.filter(item=>item!==permission):[...current.permissions,permission]}));}
  return <><div className="pageIntro"><p>Only the platform administrator can create staff accounts. Each staff member can access only the areas assigned here.</p></div><div className="listStack">{admins.map(admin=><div className="listRow" key={admin.id}><div className="rowIcon">{admin.isRootAdmin?'★':'A'}</div><div className="rowText"><b>{admin.name}{admin.isRootAdmin?' · Platform administrator':''}</b><small>{admin.email} · {admin.isRootAdmin?'All permissions':(admin.adminPermissions||[]).map(permission=>ADMIN_PERMISSION_OPTIONS.find(item=>item[0]===permission)?.[1]||permission).join(', ')||'No permissions'}</small></div><Status status={admin.isActive===false?'paused':'active'}/>{!admin.isRootAdmin&&<><button className="secondaryButton smallButton" onClick={()=>run(()=>api(`/admin/users/${admin.id}`,{method:'PATCH',body:JSON.stringify({isActive:admin.isActive===false})}),admin.isActive===false?'Administrator activated.':'Administrator suspended.')}>{admin.isActive===false?'Activate':'Suspend'}</button><button className="dangerButton" onClick={()=>{if(window.confirm(`Delete administrator account for ${admin.email}?`))run(()=>api(`/admin/users/${admin.id}`,{method:'DELETE'}),'Administrator deleted.');}}>Delete</button></>}</div>)}</div><form className="formCard" onSubmit={event=>{event.preventDefault();run(()=>api('/admin/users',{method:'POST',body:JSON.stringify(form)}).then(()=>setForm(blank)),'Administrator account created.');}}><span className="eyebrow">CREATE STAFF ACCOUNT</span><div className="formGrid">{[['name','Full name'],['email','Email'],['password','Temporary password (12+ characters)']].map(([name,label])=><label key={name}>{label}<input name={name} type={name==='password'?'password':name==='email'?'email':'text'} value={form[name]} onChange={change} required minLength={name==='password'?12:undefined}/></label>)}</div><fieldset className="permissionChoices"><legend>Give access to</legend>{ADMIN_PERMISSION_OPTIONS.map(([permission,label])=><label key={permission}><input type="checkbox" checked={form.permissions.includes(permission)} onChange={()=>togglePermission(permission)}/>{label}</label>)}</fieldset><button className="button" disabled={!form.permissions.length}>Create administrator ↗</button></form></>;
}

// Creates inspection companies and the first account that can manage each one.

export function InspectionCompaniesPage({data,api,run}){
  const [form,setForm]=useState({name:'',city:'Cairo',certificationPrice:'2000',returnPrice:'1200',adminName:'',adminEmail:'',password:''});
  function change(event){setForm({...form,[event.target.name]:event.target.value});}
  const companies=data.inspectionCompanies||[];
  return <><div className="pageIntro"><p>Manage inspection partners and their quoted prices. New prices apply to new jobs.</p></div><div className="listStack">{companies.map(company=><div className="listRow" key={company.id}><div className="rowIcon">IP</div><div className="rowText"><b>{company.name}</b><small>{company.city} · Certification {amount(company.certificationPrice)} · Return {amount(company.returnPrice)}</small></div><Status status={company.isActive?'active':'paused'}/></div>)}</div><form className="formCard" onSubmit={event=>{event.preventDefault();run(()=>api('/admin/inspection-companies',{method:'POST',body:JSON.stringify(form)}),'Inspection company and admin account created.');}}><span className="eyebrow">NEW INSPECTION PARTNER</span><div className="formGrid">{[['name','Company name'],['city','City'],['certificationPrice','Certification price (EGP)'],['returnPrice','Return inspection price (EGP)'],['adminName','Admin name'],['adminEmail','Admin email'],['password','Admin password (8+ characters)']].map(([name,label])=><label key={name}>{label}<input name={name} type={name==='password'?'password':name==='adminEmail'?'email':'text'} value={form[name]} onChange={change} required/></label>)}</div><button className="button">Create inspection company ↗</button></form></>;
}

// Lets the inspection company admin add and view its inspector accounts.

export function InspectorsPage({data,api,run}){
  const [form,setForm]=useState({name:'',email:'',password:''});
  function change(event){setForm({...form,[event.target.name]:event.target.value});}
  const inspectors=data.inspectors||[];
  return <><div className="pageIntro"><p>Inspectors can only see jobs assigned to them.</p></div>{inspectors.length?<div className="listStack">{inspectors.map(inspector=><div className="listRow" key={inspector.id}><div className="rowIcon">{inspector.name.slice(0,1)}</div><div className="rowText"><b>{inspector.name}</b><small>{inspector.email}</small></div><Status status="active"/></div>)}</div>:<Empty title="No inspectors yet" body="Add the first inspector for your company." action="Add an inspector"/>}<form className="formCard" onSubmit={event=>{event.preventDefault();run(()=>api('/inspection/inspectors',{method:'POST',body:JSON.stringify(form)}),'Inspector account created.');}}><span className="eyebrow">ADD INSPECTOR</span><div className="formGrid">{[['name','Full name'],['email','Email'],['password','Password (8+ characters)']].map(([name,label])=><label key={name}>{label}<input name={name} type={name==='password'?'password':name==='email'?'email':'text'} value={form[name]} onChange={change} required/></label>)}</div><button className="button">Create inspector account ↗</button></form></>;
}

// Shows inspection company earnings and lets the admin pay statements.
