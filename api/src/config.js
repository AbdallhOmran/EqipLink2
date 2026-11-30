// This file contains the business prices, percentages, and timer lengths.
// Money values are integer piasters. 100 piasters equal one Egyptian pound.
const minuteMs=60*1000;
const hourMs=60*minuteMs;
const dayMs=24*hourMs;

export const config={
  piastersPerEgp:100,
  minuteMs,
  hourMs,
  dayMs,
  bcryptRounds:10,
  loginTokenHours:12,
  maxUploadBytes:10*1024*1024,
  handoverCodeMinimum:100000,
  handoverCodeRange:900000,
  defaultScheduleOffsetMs:dayMs,
  claimWindowExtensionMs:dayMs,
  demoBaselineAgeDays:12,

  ownerCommissionBps:800, // 8% of rent plus protection.
  renterServiceFeeBps:400, // 4% of rent.
  protectionFeeBps:1500, // 15% of rent; enabled by default.
  renterLiabilityBps:1000, // 10% of repair cost with the protection plan.
  depositDays:2, // The deposit equals two daily rental rates.
  inspectionMarginBps:1500, // 15% added on top of the inspection price.
  returnInspectionOwnerShareOddPiaster:true, // The owner pays the extra piaster when a split is odd.
  holdbackBps:500, // Keep 5% of the post-penalty inspection statement for 60 days.
  inspectorNoShowPenaltyBps:1500, // 15% of that inspection job's base price.
  lateReportPenaltyBps:1000, // 10% of that inspection job's base price.

  requestExpiryMs:48*hourMs,
  offerValidityMs:24*hourMs,
  maxOffersPerSide:5,
  agreementWindowMs:24*hourMs,
  paymentWindowMs:24*hourMs,
  minimumLeadTimeMs:24*hourMs,
  claimWindowMs:72*hourMs,
  claimHardStopMs:5*dayMs,
  claimResponseMs:72*hourMs,
  inspectionAcceptanceMs:6*hourMs,
  cancellationFullRefundMs:7*dayMs,
  cancellationPartialRefundMs:48*hourMs,
  cancellationFullRefundBps:10000,
  cancellationPartialRefundBps:5000,
  returnInspectionDeadlineMs:48*hourMs,
  baselineValidityMs:90*dayMs,
  baselineReminder14Ms:14*dayMs,
  baselineReminder7Ms:7*dayMs,
  holdbackReleaseMs:60*dayMs,

  defaultExposurePiasters:30000000, // EGP 300,000 per company.
  demoRenterExposurePiasters:500000000, // EGP 5,000,000 for the seeded renter.
  certificationPricePiasters:200000, // Placeholder price: EGP 2,000.
  returnPricePiasters:120000, // Placeholder price: EGP 1,200.
  minimumDeclaredValueMultiplier:100, // Declared value must be 100 times the return inspection price.
  liabilityBands:[
    {maxDeclaredValuePiasters:20000000,capPiasters:1000000}, // Up to EGP 200,000: EGP 10,000 cap.
    {maxDeclaredValuePiasters:100000000,capPiasters:2500000}, // Up to EGP 1,000,000: EGP 25,000 cap.
    {maxDeclaredValuePiasters:Infinity,capPiasters:5000000} // Above EGP 1,000,000: EGP 50,000 cap.
  ],
  inspectionChecklist:[
    'Engine and hydraulics',
    'Structure and frame',
    'Tires or tracks',
    'Controls and instruments',
    'Safety devices',
    'Fluids and leaks',
    'Electrical system',
    'Cleanliness'
  ]
};
