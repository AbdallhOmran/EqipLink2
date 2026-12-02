import { useEffect, useState } from 'react';
import { amount, rentalUnitDays, listedUnitRate, rentalUnitLabel, rentalUnitCount, dayString, dateInputString, addInputDays, displayDate, roleName, icon } from '../lib/helpers.js';
import { Metric } from '../components/MetricCard.jsx';
import { QuickCard } from '../components/QuickCard.jsx';
import { Status } from '../components/StatusBadge.jsx';

export function HomePage({user,api,setPage,data,mode}){const company=user.company?.name||user.name;const activeRentals=(data.rentals||[]).filter(r=>!['completed','rejected','cancelled','expired'].includes(r.status)).length;const jobs=data.jobs||[];const inspectorJobs=jobs.filter(job=>['assigned','in_progress','rework_requested'].includes(job.status)).length;const reportsToReview=jobs.filter(job=>job.status==='submitted').length;const cards=homeCardsFor(user,mode);const primaryTitle=user.role==='admin'?'Companies to review':user.role==='inspector'?'Assigned inspections':user.role==='inspection_admin'?'Inspection jobs':'Available equipment';const primaryValue=user.role==='admin'?data.pendingCompanies??'—':user.role==='inspector'?inspectorJobs:user.role==='inspection_admin'?jobs.length:data.equipment?.length??'—';const secondTitle=user.role==='inspector'?'Reports awaiting review':user.role==='inspection_admin'?'Reports to review':'Rentals in progress';const secondValue=user.role==='inspector'||user.role==='inspection_admin'?reportsToReview:user.role==='admin'?data.activeRentals??'—':data.rentals?activeRentals:'—';const thirdTitle=user.role==='admin'?'Inspection jobs':'Notifications';const thirdValue=user.role==='admin'?data.jobs??'—':data.notifications?.filter(item=>!item.read).length??'—';return <>{user.company?.status==='pending'&&<div className="message">Your company registration is under review. You can browse the marketplace now; listing equipment and requesting rentals will be available after approval.</div>}<div className="welcomeRow"><div><div className="eyebrow">YOUR EQUIPLINK DESK</div><h2>{`Good to see you, ${user.name.split(' ')[0]}.`}</h2><p>{company} · {roleName(user.role)}</p></div><div className="nextMove"><span className="moveLabel">YOUR MOVE</span><h3>{user.role==='admin'?'Review your marketplace':user.role==='inspector'?'Check your assigned inspections':user.role==='inspection_admin'?'Keep inspections moving':mode==='lending'?'Manage your equipment and rental requests':'Find equipment that is ready to work.'}</h3><button className="button" onClick={()=>setPage(cards[0].page)}>Open next step ↗</button></div></div><div className="metricGrid"><Metric title={primaryTitle} value={primaryValue} tone="lime"/><Metric title={secondTitle} value={secondValue} tone="violet"/><Metric title={thirdTitle} value={thirdValue} tone="cyan"/></div><div className="sectionTitle"><div><span className="eyebrow">START HERE</span><h2>Move something forward.</h2></div></div><div className="quickGrid">{cards.map(card=><QuickCard key={card.title} icon={card.icon} title={card.title} body={card.body} action={card.action} onClick={()=>setPage(card.page)}/>)}</div></>}

export function homeCardsFor(user,mode){
  if(user.role==='inspector')return [
    {icon:'✓',title:'Your assigned inspections',body:'Review scheduled jobs, complete the checklist, and submit reports.',action:'Open my tasks',page:'My tasks'},
    {icon:'?',title:'Inspection workflow guide',body:'Review the steps for a complete inspection report.',action:'Open guide',page:'Help'}
  ];
  if(user.role==='inspection_admin')return [
    {icon:'▤',title:'Assign inspection jobs',body:'Schedule incoming requests and assign them to your inspectors.',action:'Open inbox',page:'Inbox'},
    {icon:'✓',title:'Review inspection reports',body:'Check submitted reports and approve them or request changes.',action:'Review inspections',page:'Inspections'},
    {icon:'≋',title:'Inspection company statements',body:'Review payouts and released holdbacks.',action:'Open statements',page:'Statements'}
  ];
  if(user.role==='admin')return [
    {icon:'⌂',title:'Review company applications',body:'Approve eligible companies so they can rent or list equipment.',action:'Review companies',page:'Companies'},
    {icon:'✓',title:'Monitor inspections',body:'Review jobs, reports, and overdue work.',action:'Open inspections',page:'Inspections'},
    {icon:'⊞',title:'Check the platform ledger',body:'Review balances and confirm transactions remain balanced.',action:'Open ledger',page:'Ledger'}
  ];
  const renting=user.company?.type==='renter'||(user.company?.type==='both'&&mode!=='lending');
  return renting?[
    {icon:'⌕',title:'Browse verified equipment',body:'See equipment with a current inspection report.',action:'Open marketplace',page:'Marketplace'},
    {icon:'⇄',title:'Track your rental requests',body:'Review offers, payment, handover, and return steps.',action:'Open rentals',page:'Rentals'},
    {icon:'◉',title:'Review rental payments',body:'See charges, held deposit, and final settlement.',action:'Open wallet',page:'Wallet'}
  ]:[
    {icon:'▰',title:'Manage your equipment',body:'List a machine and arrange independent certification.',action:'Open equipment',page:'My equipment'},
    {icon:'↗',title:'Review rental requests',body:'Respond to renter requests and agree on rental terms.',action:'Open requests',page:'Requests'},
    {icon:'⇄',title:'Track active rentals',body:'Follow handover, return, inspection, and settlement.',action:'Open rentals',page:'Rentals'}
  ];
}

// Browses approved equipment and offers a booking request form.
