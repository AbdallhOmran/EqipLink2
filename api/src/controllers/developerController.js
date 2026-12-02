// HTTP handlers for the developer feature.
export function createDeveloperController(context) {
  const { config, createStore, store, fail, sweepDemo } = context;
  return {
    getDevAccounts: (req,res)=>{if(process.env.NODE_ENV==='production')return fail(res,404,'This page is not available.');res.json({accounts:store.users.map(user=>({id:user.id,email:user.email,label:user.companyId?store.companies.find(c=>c.id===user.companyId)?.name||user.name:user.name,role:user.role}))});},
    postDevAdvanceTime: (req,res)=>{if(process.env.NODE_ENV==='production')return fail(res,404,'This page is not available.');const hours=Number(req.body.hours);if(!hours||hours<0)return fail(res,400,'Enter a positive number of hours.');store.offsetMs+=hours*config.hourMs;sweepDemo();res.json({offsetMs:store.offsetMs});},
    postDevReset: (req,res)=>{if(process.env.NODE_ENV==='production')return fail(res,404,'This page is not available.');const fresh=createStore();for(const key of Object.keys(store))delete store[key];Object.assign(store,fresh);Object.defineProperty(store,'inspectionCompany',{enumerable:true,configurable:true,get(){return this.inspectionCompanies.find(company=>company.isActive)||this.inspectionCompanies[0];}});res.json({reset:true});}
  };
}
