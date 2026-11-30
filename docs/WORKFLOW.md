# How EquipLink works

## English

### The four users

- **Company user:** rents equipment, lends equipment, or does both. A platform admin must approve the company before it can trade.
- **Inspection company admin:** receives jobs, assigns inspectors, reviews reports, and checks statements.
- **Inspector:** records the meter, photos, checklist answers, findings, and notes.
- **Platform admin:** approves companies, manages inspection partners, handles objected claims, applies late-job penalties, and pays statements.

### Big picture

~~~mermaid
flowchart LR
  A[Company: Register] --> B[Platform admin: Companies]
  B --> C{Approved?}
  C -->|Yes| D[Owner: My equipment]
  C -->|Needs changes| A
  D --> E[Add equipment and pay mock certification]
  E --> F[Inspection admin: Inbox]
  F --> G[Assign inspector and date]
  G --> H[Inspector: My tasks]
  H --> I[Upload 4+ photos, checklist, findings]
  I --> J[Inspection admin: Approve or request rework]
  J -->|Approved| K[Marketplace: certified equipment]
  J -->|Rework| H
  K --> L[Renter: Request dates]
  L --> M[Owner: Negotiate]
  M --> N[Both: Confirm agreement code]
  N --> O[Renter: Pay mock total and deposit]
  O --> P[Both: Confirm handover code]
  P --> Q[Use equipment]
  Q --> R[Renter: Start return]
  R --> S[Owner: Confirm receipt]
  S --> T[Inspection admin: Assign return inspection]
  T --> U[Inspector: Submit return report]
  U --> V[Inspection admin: Approve report]
  V --> W{New damage?}
  W -->|No| X[Automatic release after claim window]
  W -->|Yes| Y[Owner: Raise claim]
  Y --> Z[Renter: Accept or object]
  Z -->|Object| AA[Platform admin: Decide amount]
  Z -->|Accept or decided| AB[Settlement and owner payout]
  X --> AB
  AB --> AC[Platform admin: Generate and pay statement]
  AC --> AD[Release holdback after 60 days]
~~~

### The same flow as text

~~~text
Company registration
  -> platform admin approval
  -> owner lists equipment and pays a mock certification fee
  -> inspection company assigns an inspector
  -> inspector uploads photos and submits a report
  -> inspection admin approves the report
  -> equipment appears in Marketplace
  -> renter requests dates; owner and renter agree a price
  -> both confirm the agreement
  -> renter pays; both confirm the handover code
  -> renter returns the equipment; owner confirms receipt
  -> inspection company checks its return condition
  -> owner raises a claim or the deposit releases automatically
  -> owner gets paid; inspection company gets a statement
~~~

### Rental state

~~~mermaid
stateDiagram-v2
  [*] --> requested
  requested --> negotiating: counter offer
  requested --> agreement: accept
  negotiating --> negotiating: counter
  negotiating --> agreement: accept
  requested --> cancelled: withdraw
  requested --> rejected: reject
  requested --> expired: 48 hours
  agreement --> payment: both confirm code
  agreement --> cancelled: cancel
  agreement --> expired: 24 hours
  payment --> handover: renter pays
  payment --> cancelled: cancel
  payment --> expired: 24 hours
  handover --> active: both confirm handover code
  handover --> cancelled: cancel by policy
  active --> return: renter starts return
  return --> inspection: owner confirms receipt
  inspection --> settlement: return report approved
  settlement --> completed: claim accepted, decided, or released
~~~

### Inspection job state

~~~mermaid
stateDiagram-v2
  [*] --> pending_acceptance
  pending_acceptance --> assigned: inspection admin selects inspector
  assigned --> assigned: reassign inspector
  assigned --> in_progress: inspector starts
  in_progress --> submitted: inspector submits report
  submitted --> approved: inspection admin approves
  submitted --> rework_requested: inspection admin asks for changes
  rework_requested --> in_progress: inspector starts again
  assigned --> could_not_be_performed: visit could not happen
  in_progress --> could_not_be_performed: visit could not happen
~~~

### Equipment and claim states

~~~mermaid
stateDiagram-v2
  [*] --> available
  available --> reserved: both confirm rental agreement
  reserved --> rented: both confirm handover
  rented --> awaiting_return_inspection: owner confirms return
  awaiting_return_inspection --> available: no new damage
  awaiting_return_inspection --> needs_recertification: new damage or expired baseline
  needs_recertification --> available: new certification report approved
~~~

~~~mermaid
stateDiagram-v2
  [*] --> no_claim
  no_claim --> raised: owner reports new damage in time
  raised --> accepted: renter accepts or stays silent for 72 hours
  raised --> objected: renter objects
  objected --> decided: platform admin chooses an amount
  accepted --> settled
  decided --> settled
~~~

### Money example

The golden example uses an agreed rate of EGP 3,100 per day for 14 days, a protection plan, and a return inspection price of EGP 1,200.

~~~mermaid
flowchart LR
  R[Renter pays EGP 58,536] --> E[Mock escrow]
  E --> O[Owner payout EGP 46,427.20]
  E --> D[Deposit refund EGP 5,000]
  E --> I[Return inspection reserve EGP 1,380]
  I --> P[Inspection company earns EGP 1,200]
  I --> M[Platform inspection margin EGP 180]
  R --> F[Platform rental revenue EGP 5,908.80]
  C[Owner certification payment EGP 2,300] --> CI[Inspection company earns EGP 2,000]
  C --> CM[Platform certification margin EGP 300]
  CI --> S[Statement gross EGP 3,200]
  S --> H[5% holdback EGP 160]
  S --> N[Net paid now EGP 3,040]
~~~

| Check | EGP |
|---|---:|
| Rent, 14 × 3,100 | 43,400 |
| Service fee, 4% | 1,736 |
| Protection fee, 15% | 6,510 |
| Renter return-inspection share | 690 |
| Due now | 52,336 |
| Deposit | 6,200 |
| Total renter payment | 58,536 |
| Repair claim | 12,000 |
| Renter liability with plan | 1,200 |
| Deposit refund | 5,000 |
| Owner payout | 46,427.20 |
| Rental platform revenue | 5,908.80 |
| Inspection company earned before holdback | 3,200 |
| Statement holdback | 160 |
| Statement net payment | 3,040 |

The renter's rental platform fee is EGP 5,908.80: the EGP 1,736 service fee, EGP 3,992.80 owner commission, and EGP 180 return-inspection margin. Certification adds another EGP 300 platform margin.

### Timers

| Timer | Length | What happens |
|---|---:|---|
| Minimum booking lead | 24 hours | The start date must be at least one day away. |
| Rental request | 48 hours | An unanswered request expires. |
| Offer | 24 hours | An unanswered counter offer expires. |
| Agreement | 24 hours | Both sides must confirm the agreement code. |
| Payment | 24 hours | The renter must pay the mock amount. |
| Inspection acceptance | 6 hours | The job is marked late if nobody accepts it. |
| Return report | 48 hours | The job is marked late if the report is not approved. |
| Claim window | 72 hours | The owner can raise a claim after receipt and report approval. |
| Claim response | 72 hours | Silence accepts the claim. |
| Claim hard stop | 5 days | No new claim can be raised after this limit. |
| Certification baseline | 90 days | The listing pauses when the inspection expires. Reminders are sent 14 and 7 days before. |
| Holdback | 60 days | The admin can release the held statement amount. |

### Data and money notes

The API runs in memory by default. If PostgreSQL is configured, the current demo state is saved as one JSON snapshot. The relational tables in `api/schema.sql` are not yet the source of truth for the routes. Payments are pretend payments. Photo files stay in `api/uploads`.

## مصري — المشروع بيشتغل إزاي

### الأربع مستخدمين

- **الشركة:** بتستأجر معدات أو بتأجر معداتها أو بتعمل الاتنين. مدير المنصة لازم يوافق عليها الأول.
- **مدير شركة الفحص:** يستقبل الطلبات، يعيّن المفتشين، يراجع التقارير، ويشوف كشوف المستحقات.
- **المفتش:** يسجل العداد، ويرفع الصور، ويجاوب على قائمة الفحص، ويسجل الملاحظات.
- **مدير المنصة:** يوافق على الشركات، ويدير شركات الفحص، ويفصل في المطالبات المعترض عليها، ويطبق الغرامات ويدفع الكشوف.

### الرحلة الكبيرة

المخطط الإنجليزي فوق بيورّي كل صفحة وكل مستخدم والخطوة اللي بعدها. نفس الرحلة بالكلام:

~~~text
الشركة تسجل
  -> مدير المنصة يوافق عليها
  -> المالك يعرض معدة ويدفع رسوم شهادة تجريبية
  -> شركة الفحص تعيّن مفتش
  -> المفتش يرفع الصور ويبعت التقرير
  -> مدير شركة الفحص يوافق على التقرير
  -> المعدة تظهر في السوق
  -> المستأجر يطلب المواعيد والمالك والمستأجر يتفقوا على السعر
  -> الطرفين يأكدوا كود الاتفاق
  -> المستأجر يدفع والطرفين يأكدوا كود التسليم
  -> المستأجر يرجّع المعدة والمالك يأكد الاستلام
  -> شركة الفحص تراجع حالة المعدة بعد الإرجاع
  -> المالك يقدم مطالبة أو التأمين يتحرر تلقائيًا
  -> المالك يقبض وشركة الفحص تستلم كشف مستحقات
~~~

### حالات التأجير والفحص والمعدة والمطالبة

مخططات الحالات الموجودة فوق بتشرح انتقال التأجير من الطلب لحد الإكمال، وانتقال مهمة الفحص من الاستلام لحد الاعتماد أو طلب التعديل، وحالة المعدة، وحالة المطالبة.

### مثال الفلوس

المثال بيستخدم سعر ٣,١٠٠ جنيه في اليوم لمدة ١٤ يوم، وخطة حماية، وفحص رجوع سعره ١,٢٠٠ جنيه.

| الرقم اللي تراجعه | المبلغ بالجنيه |
|---|---:|
| الإيجار | ٤٣,٤٠٠ |
| رسوم الخدمة | ١,٧٣٦ |
| الحماية | ٦,٥١٠ |
| نصيب المستأجر من فحص الرجوع | ٦٩٠ |
| المطلوب وقت الدفع | ٥٢,٣٣٦ |
| التأمين | ٦,٢٠٠ |
| إجمالي اللي دفعه المستأجر | ٥٨,٥٣٦ |
| تكلفة الإصلاح في المطالبة | ١٢,٠٠٠ |
| مسؤولية المستأجر مع خطة الحماية | ١,٢٠٠ |
| التأمين اللي يرجع للمستأجر | ٥,٠٠٠ |
| اللي المالك يستلمه | ٤٦,٤٢٧٫٢٠ |
| دخل المنصة من التأجير | ٥,٩٠٨٫٨٠ |
| مستحقات شركة الفحص قبل الحجز | ٣,٢٠٠ |
| المبلغ المحجوز من الكشف | ١٦٠ |
| الصافي اللي يتدفع | ٣,٠٤٠ |

دخل المنصة من التأجير بيشمل ١,٧٣٦ رسوم خدمة و٣,٩٩٢٫٨٠ عمولة و١٨٠ هامش فحص. فحص الشهادة بيضيف ٣٠٠ جنيه للمنصة.

### المواعيد المهمة

- لازم بداية التأجير تكون بعد ٢٤ ساعة على الأقل.
- الطلب بينتهي بعد ٤٨ ساعة.
- العرض والاتفاق والدفع كل واحد فيهم مدته ٢٤ ساعة.
- شركة الفحص عندها ٦ ساعات لقبول المهمة.
- تقرير الإرجاع مطلوب خلال ٤٨ ساعة.
- نافذة المطالبة ٧٢ ساعة، والرد عليها ٧٢ ساعة.
- أقصى وقت للمطالبة ٥ أيام.
- شهادة الفحص صالحة ٩٠ يوم، وفي تذكير قبلها بـ١٤ يوم و٧ أيام.
- مبلغ الحجز من كشف شركة الفحص يتحرر بعد ٦٠ يوم.

### ملاحظات البيانات والفلوس

السيرفر بيستخدم الذاكرة المؤقتة افتراضيًا. لو ربطت PostgreSQL، النسخة الحالية بتحفظ بيانات العرض كلها في سجل JSON واحد. الجداول العادية في `api/schema.sql` لسه مش هي المصدر الفعلي لمسارات الموقع. الدفع تجريبي، وملفات الصور بتفضل في `api/uploads`.

