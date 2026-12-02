// Keeps demo fixtures out of production while sharing one store shape across environments.
import bcrypt from 'bcryptjs';
import { config } from '../config.js';

export function createStore({seedDemo=process.env.NODE_ENV!=='production'&&String(process.env.SEED_DEMO_DATA||'true').toLowerCase()!=='false'}={}) {
  const companies = seedDemo ? [
    { id:'co-renter', name:'Delta Build Co.', type:'renter', status:'approved', exposureLimit:config.demoRenterExposurePiasters },
    { id:'co-owner', name:'Nile Heavy Equipment', type:'owner', status:'approved', exposureLimit:config.defaultExposurePiasters },
    { id:'co-both', name:'Pharos Medical Supply', type:'both', status:'approved', exposureLimit:config.defaultExposurePiasters },
    { id:'co-pending', name:'New Horizon Works', type:'owner', status:'pending', exposureLimit:config.defaultExposurePiasters }
  ] : [];
  const users = seedDemo ? [
    { id:'u-renter', name:'Mona Adel', email:'renter@demo.com', password:'demo1234', role:'company', companyId:'co-renter' },
    { id:'u-owner', name:'Karim Nabil', email:'owner@demo.com', password:'demo1234', role:'company', companyId:'co-owner' },
    { id:'u-both', name:'Layla Sami', email:'both@demo.com', password:'demo1234', role:'company', companyId:'co-both' },
    { id:'u-inspection', name:'Hany Fawzy', email:'inspection@demo.com', password:'demo1234', role:'inspection_admin', inspectionCompanyId:'inspect-co' },
    { id:'u-inspector1', name:'Omar Hassan', email:'inspector1@demo.com', password:'demo1234', role:'inspector', inspectionCompanyId:'inspect-co' },
    { id:'u-inspector2', name:'Salma Adel', email:'inspector2@demo.com', password:'demo1234', role:'inspector', inspectionCompanyId:'inspect-co' },
    { id:'u-admin', name:'Platform Admin', email:'admin@demo.com', password:'demo1234', role:'admin', isRootAdmin:true, adminPermissions:['*'] }
  ] : [];
  for(const user of users){user.passwordHash=bcrypt.hashSync(user.password,config.bcryptRounds);delete user.password;}
  const adminEmail=String(process.env.INITIAL_ADMIN_EMAIL||'').trim().toLowerCase();
  const adminPassword=String(process.env.INITIAL_ADMIN_PASSWORD||'');
  if(adminEmail&&adminPassword){
    const seededAdmin=users.findIndex(user=>user.role==='admin');
    if(seededAdmin>=0)users.splice(seededAdmin,1);
    users.push({id:'u-admin',name:String(process.env.INITIAL_ADMIN_NAME||'Platform Administrator').trim(),email:adminEmail,passwordHash:bcrypt.hashSync(adminPassword,config.bcryptRounds),role:'admin',isActive:true,emailVerified:true,isRootAdmin:true,adminPermissions:['*']});
  }
  const equipment = seedDemo ? [
    ['eq-excavator','Excavator CAT 320','construction','Cairo',60000000,320000,'co-owner'],
    ['eq-crane','Tower Crane 8T','construction','Cairo',240000000,950000,'co-owner'],
    ['eq-xray','Mobile X-ray Unit','medical','Giza',90000000,240000,'co-both'],
    ['eq-forklift','Forklift 3T','logistics','Cairo',35000000,90000,'co-owner'],
    ['eq-generator','Generator 500 kVA','energy','Alexandria',45000000,180000,'co-owner'],
    ['eq-harvester','Combine Harvester','agriculture','Fayoum',180000000,520000,'co-owner'],
    ['eq-compressor','Industrial Compressor 10 bar','industrial','Giza',15000000,80000,'co-owner']
  ].map(([id,name,category,city,declaredValue,dailyRate,ownerCompanyId],index)=>({id,name,category,city,year:2022,hours:650+index*120,serialNumber:`DEMO-${index+1}`,description:'Professionally maintained equipment with a current independent condition report.',declaredValue,dailyRate,ownerCompanyId,listingStatus:'published',unitStatus:'available',baselineValidUntil:Date.now()+config.baselineValidityMs,lastBaselineDate:Date.now()-config.demoBaselineAgeDays*config.dayMs})) : [];
  if(seedDemo){equipment[1].unitStatus='needs_recertification';equipment[1].listingStatus='paused';}
  const inspectionCompanies=[{id:'inspect-co',name:seedDemo?'Cairo Inspect Partners':String(process.env.INITIAL_INSPECTION_COMPANY_NAME||'EquipLink Inspection Operations'),city:process.env.INITIAL_INSPECTION_COMPANY_CITY||'Cairo',certificationPrice:config.certificationPricePiasters,returnPrice:config.returnPricePiasters,isActive:true}];
  return { companies, users, equipment, rentals:[], offers:[], payments:[], authTokens:[], jobs:[], claims:[], statements:[], events:[], notifications:[], ledgerTransactions:[], offsetMs:0, inspectionCompanies, get inspectionCompany(){return this.inspectionCompanies.find(company=>company.isActive)||this.inspectionCompanies[0];}, nextId:1, createId(prefix){const id=`${prefix}-${this.nextId}`;this.nextId+=1;return id;} };
}
export const store=createStore();
