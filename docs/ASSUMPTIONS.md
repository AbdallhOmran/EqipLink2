# Assumptions

## English

- The website starts in memory mode when `DATABASE_URL` is blank. This keeps the first run simple.
- When a PostgreSQL address is supplied, the demo saves one JSONB snapshot in `demo_state`. The other relational tables in `schema.sql` describe the planned design; current API actions do not write to those tables.
- Demo payments update the ledger only. They do not move real money.
- Inspection photos use local disk storage in `api/uploads`. A hosted API would need shared or object storage for uploaded files.
- Inspection prices are placeholders until inspection companies provide real quotes: EGP 2,000 for certification and EGP 1,200 for return inspection.
- The active inspection company is the one most recently created by the platform admin. New jobs use its price list; older jobs keep their saved price and company.
- Agreement codes accept any six digits. Handover uses the exact six-digit code generated when the renter pays.
- Cancellation uses the moderate refund policy in the build prompt. The service fee remains with the platform when the renter cancels.
- A late inspection job is flagged and the platform admin may add the configured penalty after the job is approved.
- Notifications appear inside the website. Email, SMS, real card payments, and real bank transfers are outside this demo.
- Mock renter, owner, inspector, and admin accounts exist to make the full flow easy to explore.

## مصري

- الموقع بيبدأ بوضع الذاكرة لو `DATABASE_URL` فاضي، عشان أول تشغيل يبقى بسيط.
- لو حطيت عنوان PostgreSQL، العرض بيحفظ نسخة JSONB واحدة في `demo_state`. باقي الجداول في `schema.sql` تصميم للمرحلة الجاية؛ خطوات API الحالية مش بتكتب فيها.
- الدفع التجريبي بيغيّر دفتر العرض بس، ومفيش فلوس حقيقية بتتحرك.
- صور الفحص بتتحفظ على القرص في `api/uploads`. لو استضفت السيرفر، هتحتاج مكان مشترك أو تخزين ملفات خارجي للصور.
- أسعار الفحص مؤقتة لحد ما شركات الفحص تدي أسعارها الحقيقية: ٢,٠٠٠ جنيه للشهادة و١,٢٠٠ جنيه لفحص الإرجاع.
- شركة الفحص النشطة هي آخر شركة أنشأها مدير المنصة. المهام الجديدة بتستخدم أسعارها؛ المهام القديمة بتحتفظ بسعرها والشركة اللي اتسجلت عليها.
- كود الاتفاق بيقبل أي ست أرقام. كود التسليم لازم يطابق الكود اللي ظهر بعد دفع المستأجر.
- الإلغاء بيستخدم سياسة الاسترداد المتوسطة المذكورة في مواصفات البناء. رسوم الخدمة ما بترجعش لما المستأجر يلغي.
- المهمة المتأخرة بتظهر كمتأخرة، ومدير المنصة يقدر يضيف الغرامة بعد اعتماد المهمة.
- الإشعارات بتظهر جوه الموقع. مفيش بريد إلكتروني أو SMS أو دفع حقيقي بالبطاقات أو التحويل البنكي في العرض.
- فيه حسابات عرض للمستأجر والمالك والمفتش والمدير عشان تقدر تجرب الدورة كاملة.

