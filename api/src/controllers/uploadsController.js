// HTTP handlers for the uploads feature.
export function createUploadsController(context) {
  const { saveInspectionImage, fail } = context;
  return {
    postUploads: async(req,res)=>{if(!req.file)return fail(res,400,'Choose a valid image to upload.');try{const url=await saveInspectionImage(req.file);res.status(201).json({url});}catch(error){console.error('Image storage failed:',error.message);fail(res,503,'The inspection image could not be saved. Please try again.');}}
  };
}
