// HTTP handlers for the platform feature.
export function createPlatformController(context) {
  const { config, pool, mailIsConfigured, checkoutMode } = context;
  return {
    getHealth: (req,res)=>res.json({status:'ok',name:'EquipLink API',storage:pool?'PostgreSQL':'memory'}),
    getPlatformStatus: (req,res)=>res.json({checkoutMode:checkoutMode(),companyReviewRequired:true,payoutMode:'unavailable',emailMode:mailIsConfigured()?'ready':'unavailable',storageMode:process.env.SUPABASE_URL&&process.env.SUPABASE_SERVICE_ROLE_KEY?'supabase':'local',serverNow:Date.now(),minimumLeadTimeMs:config.minimumLeadTimeMs})
  };
}
