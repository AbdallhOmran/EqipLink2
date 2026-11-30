# Code tour

## English

### The folders

- `api/src/app.js` starts the Express routes and contains the current demo business actions.
- `api/src/config.js` keeps fees, percentages, upload size, and timer lengths in one place.
- `api/src/data/store.js` creates the demo accounts, companies, and equipment held in memory.
- `api/src/domain` has the small money and state-rule functions.
- `api/src/db/pool.js` opens PostgreSQL with the `pg` package and provides `query()`.
- `api/src/db/stateStore.js` loads and saves the whole demo store as one PostgreSQL JSON value when a database address is set.
- `api/schema.sql` describes the relational tables planned for the data.
- `api/seed.js` creates the schema and starter JSON snapshot.
- `api/uploads` holds real inspection image files.
- `api/tests` contains pure function tests and real HTTP tests.
- `web/src/App.jsx` has the screens, top controls, and API helper.
- `web/src/i18n.js` translates text and switches the page direction.
- `web/src/styles.css` styles the landing and sign-in pages. `web/src/workspace.css` styles the signed-in pages.

### One Pay click through the project

1. The **Pay** button appears in `RentalDetail` in `web/src/App.jsx`. It calls the `act` helper with `action: 'pay'`.
2. The helper sends `POST /api/rentals/:id/actions` and includes the sign-in token.
3. The route in `api/src/app.js` checks the rental and asks `allowedActions()` in `api/src/domain/rentalRules.js` whether the renter can pay now.
4. The route calls the money helpers in `api/src/domain/ledgerPostings.js`. They return debit and credit entries; `postLedger()` refuses an unbalanced movement.
5. The route changes the rental to `handover`, holds the deposit, and creates a six-digit handover code.
6. React reloads the rental list. The new state displays the code and the next allowed action.
7. If PostgreSQL is set up, middleware in `api/src/db/stateStore.js` saves the whole in-memory store to `demo_state` before the API sends the successful response.

The current route code does not call a separate `rentalService.js`, and it does not use a PostgreSQL transaction or update the matching relational rows. The SQL schema is included as a guide for the next database migration.

### Where common changes live

- **A fee, percentage, or timer:** `api/src/config.js`.
- **A rental price calculation:** `api/src/domain/pricing.js`, then update its expected result in `api/tests/pricing.test.js`.
- **A button allowed for a rental status:** `api/src/domain/rentalRules.js`, then make the matching action in `api/src/app.js).
- **An inspection result or claim rule:** `api/src/app.js` and `api/src/domain/claimRules.js`.
- **A new website page:** add a screen in `web/src/App.jsx`, add its navigation button, and style it in `web/src/workspace.css`.
- **A new API action:** add an Express route in `api/src/app.js`; check permissions and validate its input before changing the store.
- **A test:** copy the setup from a nearby test in `api/tests`. API tests start a temporary server and use ordinary HTTP requests.

### Five small practice exercises

1. Change `ownerCommissionBps` in `api/src/config.js` to 1,000. Run the pricing tests. Update the golden expected commission and payout after you understand why they changed.
2. Change the default protection plan fee from 15% to 12%. Run `npm test` from `api` and compare the quote amounts.
3. Add one checklist item to `inspectionChecklist`. Update the inspection form and its API test so every item must be answered.
4. Add a new status chip color in `web/src/workspace.css`, then use it for one status in the `Status` component.
5. Add one English label and its Egyptian Arabic wording to `web/src/i18n.js`. Toggle the website to Arabic and confirm that the page direction moves right to left.

## مصري — جولة جوه الكود

### المجلدات

- `api/src/app.js` فيه مسارات السيرفر وخطوات العرض الحالية.
- `api/src/config.js` فيه الرسوم والنسب وأحجام الصور ومدد الوقت.
- `api/src/data/store.js` بيجهز حسابات وشركات ومعدات العرض في الذاكرة.
- `api/src/domain` فيه دوال حساب الفلوس وقواعد الحالات.
- `api/src/db/pool.js` بيفتح اتصال PostgreSQL بمكتبة `pg` وبيوفر دالة `query()`.
- `api/src/db/stateStore.js` بيحفظ مخزن العرض كله كقيمة JSON واحدة في PostgreSQL لو حطيت عنوان قاعدة بيانات.
- `api/schema.sql` بيوصف الجداول العادية المخطط استخدامها.
- `api/seed.js` بيجهز الجداول وسجل بيانات العرض.
- `api/uploads` فيه صور الفحص الحقيقية.
- `api/tests` فيه اختبارات الحسابات والطلبات الحقيقية للسيرفر.
- `web/src/App.jsx` فيه الشاشات والأزرار وطريقة طلب البيانات.
- `web/src/i18n.js` بيترجم الكلام وبيغيّر اتجاه الصفحة.
- `web/src/styles.css` بينسق صفحات البداية والدخول. و`web/src/workspace.css` بينسق الصفحات بعد الدخول.

### ضغطة Pay بتوصل فين؟

1. زر **Pay** موجود في `RentalDetail` داخل `web/src/App.jsx`. بيشغّل المساعد `act` ويبعت `action: 'pay'`.
2. المساعد يبعت `POST /api/rentals/:id/actions` ومعاه كود تسجيل الدخول.
3. مسار الطلب في `api/src/app.js` يراجع التأجير ويستدعي `allowedActions()` من `api/src/domain/rentalRules.js` عشان يتأكد إن المستأجر يقدر يدفع دلوقتي.
4. المسار يستدعي دوال الفلوس في `api/src/domain/ledgerPostings.js`. الدوال ترجع طرف مدين وطرف دائن، و`postLedger()` يرفض حركة مش متوازنة.
5. المسار يغيّر التأجير لـ`handover`، ويحجز التأمين، ويطلع كود تسليم من ست أرقام.
6. React يحمّل بيانات التأجير تاني، فتظهر الحالة الجديدة والكود والخطوة اللي بعدها.
7. لو PostgreSQL متوصل، `api/src/db/stateStore.js` بيحفظ مخزن العرض كله في `demo_state` قبل ما السيرفر يبعت رد النجاح.

الكود الحالي مفيهوش ملف منفصل اسمه `rentalService.js`، ومش بيعمل معاملة PostgreSQL أو بيحدّث صفوف الجداول العادية. ملف SQL موجود كخطة للخطوة الجاية.

### أغيّر إيه وفين؟

- **رسوم أو نسبة أو مدة:** في `api/src/config.js`.
- **حساب سعر التأجير:** في `api/src/domain/pricing.js`، وبعدها عدّل النتيجة المتوقعة في `api/tests/pricing.test.js`.
- **الأزرار المسموحة لحالة تأجير:** في `api/src/domain/rentalRules.js`، وبعدها ضيف نفس التصرف في `api/src/app.js`.
- **نتيجة فحص أو قاعدة مطالبة:** في `api/src/app.js` و`api/src/domain/claimRules.js`.
- **صفحة جديدة:** ضيف الشاشة وزر القائمة في `web/src/App.jsx`، والتنسيق في `web/src/workspace.css`.
- **حركة API جديدة:** ضيف مسار Express في `api/src/app.js`، وراجع الصلاحية والبيانات قبل تعديل المخزن.
- **اختبار جديد:** استخدم شكل اختبار قريب في `api/tests`. اختبارات API بتشغل سيرفر مؤقت وبتكلمه بطلبات HTTP عادية.

### خمس تجارب صغيرة

1. غيّر `ownerCommissionBps` في `api/src/config.js` لـ١٠٠٠. شغّل اختبارات السعر. حدّث العمولة ومستحق المالك بعد ما تفهم سبب الفرق.
2. غيّر رسوم الحماية من ١٥٪ لـ١٢٪. شغّل `npm test` من مجلد `api` وقارن الأسعار.
3. زوّد بند في `inspectionChecklist`. عدّل نموذج التفتيش واختبار الـAPI عشان لازم كل البنود تتجاوب.
4. ضيف لون لحالة جديدة في `web/src/workspace.css`، وبعدها استخدمه في `Status`.
5. ضيف عبارة إنجليزي وترجمتها المصري في `web/src/i18n.js`. بدّل الموقع للعربي واتأكد إن الصفحة بقت من اليمين لليسار.

