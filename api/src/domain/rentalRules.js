// Rental action rules decide which buttons are available to each participant.
// These pure rules are shared by the API response and the action service.
import { config } from '../config.js';
export function allowedActions(status, side, options = {}) {
  if (['completed','rejected','cancelled','expired'].includes(status)) return [];
  if (status === 'requested') return side === 'owner' ? ['accept','counter','reject'] : side === 'renter' ? [...((options.offerCount||0)<config.maxOffersPerSide?['counter']:[]), 'withdraw'] : [];
  if (status === 'negotiating') { if (!options.isTurn) return side === 'renter' ? ['withdraw'] : []; const actions=['accept','counter','reject']; if((options.offerCount||0)>=config.maxOffersPerSide)return actions.filter(action=>action!=='counter'); return actions; }
  if (['agreement','payment','handover'].includes(status)) return side === 'renter' || side === 'owner' ? [...(status === 'agreement' ? ['confirm_agreement'] : []), ...(status === 'payment' && side === 'renter' ? ['pay'] : []), ...(status === 'handover' ? ['confirm_handover'] : []), 'cancel'] : [];
  if (status === 'active' && side === 'renter') return options.returnWindowOpen ? ['start_return'] : ['request_early_return'];
  if (status === 'early_return_negotiation') return options.earlyReturnTurn === side ? ['accept_early_return','counter_early_return','reject_early_return'] : [];
  if (status === 'return') return side === 'renter' ? ['confirm_return_code'] : side === 'owner' && options.returnCodeVerified ? ['confirm_receipt'] : [];
  if (status === 'settlement') return side === 'owner' ? ['raise_claim'] : side === 'renter' ? ['accept_claim','object_claim'] : [];
  return [];
}
