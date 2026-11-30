// Creates hosted Paymob checkout sessions and verifies transaction webhooks on the server.
import { createHmac, timingSafeEqual } from 'node:crypto';

export function paymobIsConfigured(){return Boolean(process.env.PAYMOB_SECRET_KEY&&process.env.PAYMOB_PUBLIC_KEY&&process.env.PAYMOB_INTEGRATION_ID&&process.env.PAYMOB_HMAC_SECRET&&['test','live'].includes(process.env.PAYMOB_MODE||'test'));}
export function paymobMode(){return paymobIsConfigured()?(process.env.PAYMOB_MODE||'test'):'unavailable';}

export async function createPaymobCheckout({amount,customer,paymentId,label}){
  if(!paymobIsConfigured())throw new Error('Paymob checkout is not configured.');
  const firstName=String(customer.name||'EquipLink').trim().split(/\s+/)[0]||'EquipLink';
  const lastName=String(customer.name||'Customer').trim().split(/\s+/).slice(1).join(' ')||'Customer';
  const phone=String(customer.phone||'').trim();
  if(!/^\+?[0-9\s()-]{7,20}$/.test(phone))throw new Error('Add a valid phone number before paying.');
  const base=String(process.env.PAYMOB_BASE_URL||'https://accept.paymob.com').replace(/\/$/,'');
  const web=String(process.env.APP_PUBLIC_URL||process.env.WEB_ORIGIN||'').replace(/\/$/,'');
  const response=await fetch(`${base}/v1/intention/`,{method:'POST',headers:{Authorization:`Token ${process.env.PAYMOB_SECRET_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({
    amount,currency:'EGP',payment_methods:[Number(process.env.PAYMOB_INTEGRATION_ID)],items:[{name:String(label).slice(0,120),amount,description:String(label).slice(0,250),quantity:1}],
    billing_data:{first_name:firstName,last_name:lastName,email:customer.email,phone_number:phone,street:'',building:'',floor:'',apartment:'',city:customer.city||'Cairo',state:customer.city||'Cairo',country:'EG',postal_code:'NA'},
    customer:{first_name:firstName,last_name:lastName,email:customer.email},special_reference:paymentId,extras:{equiplink_payment_id:paymentId},expiration:3600,
    notification_url:`${web}/api/payments/paymob/webhook`,redirection_url:`${web}/?payment=${encodeURIComponent(paymentId)}`
  })});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.client_secret||!result.intention_order_id)throw new Error('Paymob could not start checkout. Check the merchant keys and integration ID.');
  const checkoutUrl=`${base}/unifiedcheckout/?publicKey=${encodeURIComponent(process.env.PAYMOB_PUBLIC_KEY)}&clientSecret=${encodeURIComponent(result.client_secret)}`;
  return {intentionId:String(result.id||''),orderId:String(result.intention_order_id),checkoutUrl};
}

export async function refundPaymobTransaction(transactionId,amount){
  if(!process.env.PAYMOB_SECRET_KEY||!/^\d+$/.test(String(transactionId))||!Number.isSafeInteger(Number(amount))||Number(amount)<=0)throw new Error('The Paymob refund details are not valid.');
  const base=String(process.env.PAYMOB_BASE_URL||'https://accept.paymob.com').replace(/\/$/,'');
  const response=await fetch(`${base}/api/acceptance/void_refund/refund`,{method:'POST',headers:{Authorization:`Token ${process.env.PAYMOB_SECRET_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({transaction_id:String(transactionId),amount_cents:String(amount)})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error('Paymob did not accept the refund request. Review the payment in your Paymob dashboard.');
  return result;
}

export function verifyPaymobTransaction(payload,providedHmac){
  const transaction=payload?.obj;
  const hmac=String(providedHmac||payload?.hmac||transaction?.hmac||'').toLowerCase();
  if(!transaction||!/^[a-f0-9]{128}$/.test(hmac)||!process.env.PAYMOB_HMAC_SECRET)return null;
  const source=transaction.source_data||{};
  const order=transaction.order||{};
  const fields=[transaction.amount_cents,transaction.created_at,transaction.currency,transaction.error_occured,transaction.has_parent_transaction,transaction.id,transaction.integration_id,transaction.is_3d_secure,transaction.is_auth,transaction.is_capture,transaction.is_refunded,transaction.is_standalone_payment,transaction.is_voided,order.id,transaction.owner,transaction.pending,source.pan,source.sub_type,source.type,transaction.success];
  const encoded=fields.map(value=>value===null||value===undefined?'':typeof value==='boolean'?String(value):String(value)).join('');
  const expected=createHmac('sha512',process.env.PAYMOB_HMAC_SECRET).update(encoded).digest();
  const received=Buffer.from(hmac,'hex');
  return expected.length===received.length&&timingSafeEqual(expected,received)?transaction:null;
}
