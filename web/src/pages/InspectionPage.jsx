import { useEffect, useState } from 'react';
import { amount, rentalUnitDays, listedUnitRate, rentalUnitLabel, rentalUnitCount, dayString, dateInputString, addInputDays, displayDate, roleName, icon } from '../lib/helpers.js';
import { Empty } from '../components/EmptyState.jsx';
import { Status } from '../components/StatusBadge.jsx';
import { deadlineLabel } from './RentalPages.jsx';

export function InspectionPage({data,api,run,user}){
  const [form,setForm]=useState({meterReading:'',notes:'',classification:'none',finding:'',estimatedCost:''});
  const [itemResults,setItemResults]=useState({});
  const [photoFiles,setPhotoFiles]=useState([]);
  const [cannotReason,setCannotReason]=useState('');
  const [atFault,setAtFault]=useState('nobody');
  const [reassigning,setReassigning]=useState(null);
  const allJobs=Array.isArray(data.jobs)?data.jobs:[];
  const jobs=user.role==='inspector'
    ?allJobs.filter(job=>['assigned','in_progress','rework_requested'].includes(job.status))
    :allJobs;
  const demoNow=data.demoNow||Date.now();
  const checklist=data.checklist||['Engine and hydraulics','Structure and frame','Tires or tracks','Controls and instruments','Safety devices','Fluids and leaks','Electrical system','Cleanliness'];
  const inspectors=data.inspectors||[];
  function submitReport(event,job){
    event.preventDefault();
    if(photoFiles.length<4)return;
    run(async()=>{
      const photos=await Promise.all(photoFiles.map(async photoFile=>{const formData=new FormData();formData.append('photo',photoFile);const uploaded=await api('/uploads',{method:'POST',body:formData});return{angle:photoFile.name.replace(/\.[^.]+$/,''),url:uploaded.url};}));
      const items=checklist.map(key=>({key,result:itemResults[key]}));
      const findings=form.classification==='none'?[]:[{classification:form.classification,description:form.finding,estimatedCost:Math.round(Number(form.estimatedCost||0)*100)}];
      await api(`/inspection/jobs/${job.id}/submit`,{method:'POST',body:JSON.stringify({meterReading:form.meterReading,notes:form.notes,photos,items,findings})});
      setPhotoFiles([]);
    },'Inspection report submitted for review.');
  }
  return <>
    <div className="pageIntro"><p>Inspection jobs move from an independent assignment to a reviewed report.</p><span className="countPill">{jobs.length} jobs</span></div>
    {jobs.length===0?<Empty title={user.role==='inspector'?'No assigned inspections':'No inspection jobs'} body={user.role==='inspector'?'New inspections assigned to you will appear here.':'New certification and return inspection requests appear here.'} action="Refresh"/>:<div className="listStack">{jobs.map(job=><article className="rentalCard" key={job.id}>
      <div className="rentalHead static"><div><span className="eyebrow">{job.type} inspection · {job.status.replaceAll('_',' ')}</span><h3>{job.equipment?.name||job.id}</h3><small>Independent inspection · {job.scheduledDate||'Schedule needed'}{job.lateAcceptance||job.lateReport?' · Late':deadlineLabel(job,demoNow)}</small></div><Status status={job.status}/></div>
      {job.cannotPerformReason&&<div className="cannotPerformNote"><b>Inspection could not be completed</b><p>{job.cannotPerformReason}</p><span>Recorded responsibility: {job.atFault==='owner'?'Equipment owner':job.atFault==='renter'?'Renter':'No one'}</span></div>}
      {job.result&&['submitted','approved','rework_requested'].includes(job.status)&&<section className="inspectionReport"><div className="reportHeading"><div><span className="eyebrow">SAVED INSPECTION REPORT</span><h3>{job.result.replaceAll('_',' ')}</h3></div><span>{job.inspectionCompanyName||'Inspection company'}{job.inspectorName?` · ${job.inspectorName}`:''}</span></div><div className="reportFacts"><span>Meter reading <b>{job.meterReading??'Not recorded'}</b></span><span>Submitted <b>{job.submittedAt?new Date(job.submittedAt).toLocaleString():'—'}</b></span></div><div className="reportChecklist">{job.items?.map(item=><span key={item.key}>{item.key}<b className={item.result==='fail'?'findingFail':''}>{item.result?.toUpperCase()}</b></span>)}</div><div className="reportFindings"><b>Findings</b>{job.findings?.length?job.findings.map((finding,index)=><p key={`${finding.classification}-${index}`}>{finding.classification?.replaceAll('_',' ')} · {finding.description}{finding.estimatedCost>0?` · ${amount(finding.estimatedCost)}`:''}</p>):<p>No findings recorded.</p>}</div><div className="reportFindings"><b>Inspector notes</b><p>{job.notes||'No notes.'}</p></div>{job.photos?.length>0&&<><b>Inspection photos</b><div className="photoGallery">{job.photos.map(photo=><a href={photo.url} target="_blank" rel="noreferrer" key={photo.url}><img src={photo.url} alt={photo.angle}/><small>{photo.angle}</small></a>)}</div></>}</section>}
      {job.reworkNote&&<p className="reworkNote">{job.reworkNote}</p>}
      <div className="inspectionActions">
        {user.role==='inspection_admin'&&job.status==='pending_acceptance'&&<form className="inlineAction" onSubmit={event=>{event.preventDefault();run(()=>api(`/inspection/jobs/${job.id}/accept`,{method:'POST',body:JSON.stringify({inspectorId:document.getElementById(`inspector-${job.id}`).value,scheduledDate:document.getElementById(`schedule-${job.id}`).value})}),'Inspector assigned.');}}><select id={`inspector-${job.id}`} aria-label="Choose inspector" required>{inspectors.map(inspector=><option value={inspector.id} key={inspector.id}>{inspector.name}</option>)}</select><input id={`schedule-${job.id}`} type="date" aria-label="Scheduled date" defaultValue={dayString(1)} required/><button className="button">Assign inspector</button></form>}
        {user.role==='inspection_admin'&&job.status==='assigned'&&reassigning!==job.id&&<div className="assignmentState"><span>{`Assigned to ${job.inspectorName||'inspector'} · scheduled ${job.scheduledDate||'date pending'}`}</span><button className="secondaryButton" onClick={()=>setReassigning(job.id)}>Change assignment</button></div>}
        {user.role==='inspection_admin'&&job.status==='assigned'&&reassigning===job.id&&<form className="inlineAction" onSubmit={event=>{event.preventDefault();run(()=>api(`/inspection/jobs/${job.id}/reassign`,{method:'POST',body:JSON.stringify({inspectorId:document.getElementById(`inspector-${job.id}`).value,scheduledDate:document.getElementById(`schedule-${job.id}`).value})}),'Inspector assignment updated.',undefined,()=>setReassigning(null));}}><select id={`inspector-${job.id}`} aria-label="Choose inspector" defaultValue={job.inspectorId} required>{inspectors.map(inspector=><option value={inspector.id} key={inspector.id}>{inspector.name}</option>)}</select><input id={`schedule-${job.id}`} type="date" aria-label="Scheduled date" defaultValue={job.scheduledDate||dayString(1)} required/><button className="button">Save assignment</button><button type="button" className="quiet" onClick={()=>setReassigning(null)}>Cancel</button></form>}
        {['inspector','inspection_admin'].includes(user.role)&&!['approved','cancelled','could_not_be_performed'].includes(job.status)&&<form className="cannotPerformForm" onSubmit={event=>{event.preventDefault();run(()=>api(`/inspection/jobs/${job.id}/cannot-perform`,{method:'POST',body:JSON.stringify({reason:cannotReason,atFault})}),'Inspection marked as unable to proceed.');}}><label>Reason the inspection cannot be completed<textarea rows="3" placeholder="Example: The machine was not at the agreed location, or access was not provided." value={cannotReason} onChange={event=>setCannotReason(event.target.value)} required/></label><small>Use this only if you cannot carry out the inspection. The reason is saved for the owner and platform administrator.</small><label>Who caused the issue?<select aria-label="Who was at fault" value={atFault} onChange={event=>setAtFault(event.target.value)}><option value="nobody">No one / outside the parties’ control</option><option value="owner">Equipment owner</option><option value="renter">Renter</option></select></label><button className="secondaryButton">Mark unable to inspect</button></form>}
        {user.role==='inspector'&&['assigned','rework_requested'].includes(job.status)&&<button className="button" onClick={()=>run(()=>api(`/inspection/jobs/${job.id}/start`,{method:'POST'}),'Inspection started.')}>Start inspection</button>}
        {user.role==='inspector'&&['in_progress','rework_requested'].includes(job.status)&&<form className="reportForm" onSubmit={event=>submitReport(event,job)}>
          <label>Meter reading (optional) <small className="fieldHelp">Inspection record only; it does not change rental or fee amounts.</small><input type="number" min="0" step="1" placeholder="0 or leave blank" value={form.meterReading} onChange={event=>setForm({...form,meterReading:event.target.value})}/></label>
          <label className="wide">Photos (at least 4)<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple onChange={event=>setPhotoFiles(Array.from(event.target.files||[]))}/><small>{photoFiles.length} selected · up to 10 MB each</small></label>
          <div className="checklistGrid wide"><b>Checklist</b>{checklist.map(key=><label key={key}>{key}<select required value={itemResults[key]||''} onChange={event=>setItemResults({...itemResults,[key]:event.target.value})}><option value="">Choose result</option><option value="pass">Pass</option><option value="fail">Fail</option><option value="na">N/A</option></select></label>)}</div>
          <label>Finding<select value={form.classification} onChange={event=>setForm({...form,classification:event.target.value})}><option value="none">No finding</option><option value="pre_existing">Already there</option><option value="normal_wear">Normal wear</option><option value="new_damage">New damage</option></select></label>
          {form.classification!=='none'&&<><label>Finding details<input value={form.finding} onChange={event=>setForm({...form,finding:event.target.value})}/></label>{form.classification==='new_damage'&&<label>Estimated repair cost (EGP)<input type="number" min="0" value={form.estimatedCost} onChange={event=>setForm({...form,estimatedCost:event.target.value})}/></label>}</>}
          <label className="wide">Notes<input value={form.notes} onChange={event=>setForm({...form,notes:event.target.value})}/></label>
          <button className="button" disabled={photoFiles.length<4}>Submit inspection report</button>
        </form>}
        {user.role==='inspection_admin'&&job.status==='submitted'&&<div className="inlineAction"><button className="button" onClick={()=>run(()=>api(`/inspection/jobs/${job.id}/approve`,{method:'POST',body:'{}'}),'Inspection report approved.')}>Approve report</button><button className="secondaryButton" onClick={()=>run(()=>api(`/inspection/jobs/${job.id}/rework`,{method:'POST',body:JSON.stringify({note:'Please add more detail to the report.'})}),'Report returned for rework.')}>Send back for rework</button></div>}
        {user.role==='admin'&&job.status==='approved'&&<div className="inlineAction">{job.lateAcceptance&&!job.penalties?.some(penalty=>penalty.kind==='no_show')&&<button className="dangerButton" onClick={()=>run(()=>api(`/admin/jobs/${job.id}/penalty`,{method:'POST',body:JSON.stringify({kind:'no_show'})}),'No-show penalty added.')}>Add no-show penalty</button>}{job.lateReport&&!job.penalties?.some(penalty=>penalty.kind==='late_report')&&<button className="dangerButton" onClick={()=>run(()=>api(`/admin/jobs/${job.id}/penalty`,{method:'POST',body:JSON.stringify({kind:'late_report'})}),'Late-report penalty added.')}>Add late-report penalty</button>}{job.penaltyAmount>0&&<span>Penalties: {amount(job.penaltyAmount)}</span>}</div>}
      </div>
    </article>)}</div>}
  </>;
}
// Lets the platform admin approve or reject company applications with a clear reason.
