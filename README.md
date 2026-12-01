# EquipLink V1

## English — start the project on Windows

EquipLink supports company registration with email verification, password recovery, company approval, inspection workflows, rental requests, email-confirmed agreements, hosted Paymob checkouts, claims, statements, and a double-entry ledger. Fixture accounts are only for local development. Production requires real provider credentials and never treats a browser redirect as proof of payment.

### 1. Install Node.js

Install Node.js 20 or newer. Then open a new PowerShell window.

### 2. Start the API

Open PowerShell in the project folder:

~~~powershell
cd api
Copy-Item .env.example .env
npm install
npm start
~~~

The API runs at http://localhost:4000. Open http://localhost:4000/api/health to see whether it is using memory or PostgreSQL.

### 3. Configure the database

The website works without PostgreSQL. With no `DATABASE_URL`, it uses memory and returns to the demo accounts when the API restarts.

For data that survives restarts, install PostgreSQL or create a database with a hosted provider. In pgAdmin, create a database named `equiplink`. Then edit `api/.env`:

~~~text
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/equiplink
PGSSL=false
~~~

For a hosted database, paste the connection address from its dashboard and set `PGSSL=true` if the provider requires SSL. From the `api` folder, run:

~~~powershell
npm run db:reset
~~~

On startup, the API creates the relational schema and migrates the existing local snapshot into the business tables. It keeps each entity in its own row and stores the full record payload for compatibility with the current workflows. A single transaction lock protects changes while the API reloads and writes the current application state. Keep a database backup before deploying migrations.

### 4. Start the website

Open a second PowerShell window in the project folder:

~~~powershell
cd web
npm install
npm run dev
~~~

Open http://localhost:5173. Users can create a company account or sign in with their own email and password. New companies remain pending until an administrator reviews them.

### Demo accounts

The demo accounts below are available only when `SEED_DEMO_DATA=true`. Set it to `false` for a clean local workspace; the example environment uses `false`.

| Email | Role | Company |
|---|---|---|
| renter@demo.com | Company renter | Delta Build Co. |
| owner@demo.com | Equipment owner | Nile Heavy Equipment |
| both@demo.com | Renter and owner | Pharos Medical Supply |
| inspection@demo.com | Inspection company admin | Cairo Inspect Partners |
| inspector1@demo.com | Inspector, Omar Hassan | Cairo Inspect Partners |
| inspector2@demo.com | Inspector, Salma Adel | Cairo Inspect Partners |
| admin@demo.com | Platform admin | EquipLink |

Development fixture accounts are only for local exploration. Production accounts are created through registration or by an administrator; the account switcher is not shown. The platform administrator is bootstrapped from `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` and can create staff administrators with selected permissions.

### Provider connections and production setup

Local `.env` needs no payment or email keys for browsing the app. For Gmail email delivery, set `EMAIL_PROVIDER=gmail`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` (a Google App Password, never your normal password), and `EMAIL_FROM`. Resend is also supported with `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `EMAIL_FROM`. For a development-only checkout simulator, set `PAYMENT_PROVIDER=mock`; it collects no card details and never moves money. For Paymob test checkout, set `PAYMENT_PROVIDER=paymob`, `PAYMOB_MODE=test`, `PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_INTEGRATION_ID`, and `PAYMOB_HMAC_SECRET`. Add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET` for durable inspection photos. Keep private keys in the API environment only. Production rejects the local simulator and requires a real live Paymob configuration.

Production additionally requires `NODE_ENV=production`, a dedicated PostgreSQL database, `PGSSL=true`, HTTPS `WEB_ORIGIN` and `APP_PUBLIC_URL`, a 32+ character `JWT_SECRET`, a real `INITIAL_ADMIN_EMAIL`, and a 12+ character `INITIAL_ADMIN_PASSWORD`. Use `PAYMOB_MODE=live` only after the merchant account is approved for live payments. Do not point production at `equiplink-demo` or run `npm run db:reset` there. Payout transfers to inspection companies are not integrated, so the system will not mark statements paid or release funds. Configure a separate payout provider and settlement process before launch.

### Run the checks

From the `api` folder:

~~~powershell
npm test
npm run check:ledger
~~~

From the `web` folder:

~~~powershell
npm run build
~~~

The API journey test follows a complete certification, rental, damage claim, payout, and statement cycle. The upload test checks a saved image file.

### Troubleshooting

- **Port already in use:** close the program using port 4000 or 5173, then start again.
- **Database connection failed:** check `DATABASE_URL`, the database password, and that PostgreSQL is running. Use blank `DATABASE_URL` for memory mode.
- **Hosted database requires SSL:** set `PGSSL=true` in `api/.env`.
- **CORS error:** keep the website at port 5173 and `WEB_ORIGIN=http://localhost:5173`.
- **Blank page:** check the website terminal for an error, then refresh.
- **Demo data disappeared:** memory mode resets when the API restarts. PostgreSQL snapshot mode keeps the demo state.
- **Photos missing:** uploaded inspection photos are saved in `api/uploads` on this computer.

### What still needs provider setup

Without provider keys, local registration uses a development verification link, uploaded photos stay on the API computer, and new checkouts remain disabled. The current Paymob integration collects rental and certification payments but does not issue customer refunds or send owner/inspection-company payouts. Those balances are recorded as awaiting provider processing; connect and validate a Paymob Send account and refund operations before accepting live rentals. Inspection prices are initial configuration values and should be reviewed for your business.

## مصري — تشغيل المشروع على ويندوز

EquipLink بيدعم تسجيل الشركات وتأكيد البريد واستعادة كلمة السر، ومراجعة الشركات، وفحوصات المعدات، وطلبات التأجير والدفع المستضاف من Paymob. حسابات الاختبار موجودة للتطوير المحلي بس، ومش بتظهر في شاشة الدخول.

### ١. نزّل Node.js

نزّل Node.js إصدار ٢٠ أو أحدث، وبعدها افتح نافذة PowerShell جديدة.

### ٢. شغّل السيرفر

افتح PowerShell جوه مجلد المشروع:

~~~powershell
cd api
Copy-Item .env.example .env
npm install
npm start
~~~

السيرفر هيشتغل على http://localhost:4000. افتح http://localhost:4000/api/health عشان تعرف بيستخدم ذاكرة مؤقتة ولا PostgreSQL.

### ٣. اختار طريقة حفظ البيانات

الموقع يشتغل من غير PostgreSQL. لو `DATABASE_URL` فاضي، البيانات بتفضل في الذاكرة وبترجع لحسابات العرض بعد إعادة تشغيل السيرفر.

لو عايز البيانات تفضل بعد إعادة التشغيل، نزّل PostgreSQL أو اعمل قاعدة بيانات عند خدمة استضافة. من pgAdmin اعمل قاعدة باسم `equiplink`. بعد كده عدّل `api/.env`:

~~~text
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/equiplink
PGSSL=false
~~~

لو قاعدة البيانات مستضافة، حط عنوان الاتصال اللي الخدمة بتديهولك، وخلي `PGSSL=true` لو الخدمة محتاجة اتصال مشفّر. من مجلد `api` شغّل:

~~~powershell
npm run db:reset
~~~

عند تشغيل السيرفر، بيتجهز مخطط PostgreSQL وبتتنقل نسخة البيانات الحالية لجداول الشركات والمستخدمين والمعدات والتأجير والمدفوعات. خُد نسخة احتياطية قبل أي نشر أو ترحيل.

### ٤. شغّل الموقع

افتح نافذة PowerShell تانية من مجلد المشروع:

~~~powershell
cd web
npm install
npm run dev
~~~

افتح http://localhost:5173. المستخدم يقدر يسجّل شركة أو يدخل ببريده وكلمة السر. الشركات الجديدة بتفضل قيد المراجعة لحد ما مدير المنصة يوافق عليها.

### حسابات العرض

حسابات التجربة المذكورة هنا لا تُضاف إلا عند ضبط `SEED_DEMO_DATA=true`. القيمة الافتراضية في ملف المثال `false` حتى تبدأ ببيانات نظيفة. مدير المنصة يُجهز من `INITIAL_ADMIN_EMAIL` و`INITIAL_ADMIN_PASSWORD`، ومن لوحته ينشئ حسابات الموظفين ويحدد صلاحياتها.

| البريد الإلكتروني | الدور | الشركة |
|---|---|---|
| renter@demo.com | شركة مستأجرة | Delta Build Co. |
| owner@demo.com | مالك معدات | Nile Heavy Equipment |
| both@demo.com | مستأجر ومالك | Pharos Medical Supply |
| inspection@demo.com | مدير شركة الفحص | Cairo Inspect Partners |
| inspector1@demo.com | المفتش عمر حسن | Cairo Inspect Partners |
| inspector2@demo.com | المفتشة سلمى عادل | Cairo Inspect Partners |
| admin@demo.com | مدير المنصة | EquipLink |

الحسابات دي للتجربة المحلية فقط. مستخدمو الإنتاج بيسجلوا حساباتهم ببريدهم، وبيحتاجوا تأكيد البريد قبل الدخول.

### ربط الخدمات

لإرسال أكواد التحقق والاتفاق عبر Gmail محليًا، استخدم `EMAIL_PROVIDER=gmail` مع `GMAIL_USER` و`GMAIL_APP_PASSWORD` (كلمة مرور تطبيق من Google وليست كلمة مرور حسابك) و`EMAIL_FROM`. يمكن أيضًا استخدام Resend عبر `EMAIL_PROVIDER=resend` و`RESEND_API_KEY`. لتخزين صور الفحص بشكل دائم أضف `SUPABASE_URL` و`SUPABASE_SERVICE_ROLE_KEY` واسم الحاوية `SUPABASE_STORAGE_BUCKET`. لتجربة الدفع استخدم `PAYMENT_PROVIDER=mock` للمحاكي المحلي، أو أضف مفاتيح Paymob الاختبارية. لا تضع المفاتيح السرية في ملفات الواجهة أو ترسلها في المحادثات.

تحويل مستحقات شركات الفحص البنكي غير مربوط حتى الآن؛ لذلك الموقع لا يعتبر كشف الحساب مدفوعًا ولا يصرف أموالًا تلقائيًا.

### تشغيل الفحوصات

من مجلد `api`:

~~~powershell
npm test
npm run check:ledger
~~~

ومن مجلد `web`:

~~~powershell
npm run build
~~~

اختبار الـ API بيمشي دورة كاملة من اعتماد المعدة للتأجير والمطالبة والتسوية والكشف. اختبار الصور بيتأكد إن الملف اتحفظ فعلًا.

### لو حصلت مشكلة

- **البورت مستخدم:** اقفل البرنامج اللي شغال على 4000 أو 5173 وبعدها جرّب تاني.
- **قاعدة البيانات مش بتتصل:** راجع `DATABASE_URL` وكلمة السر وإن PostgreSQL شغال. لو عايز وضع الذاكرة، سيب الرابط فاضي.
- **الاستضافة محتاجة اتصال مشفّر:** خلي `PGSSL=true` في `api/.env`.
- **مشكلة CORS:** شغّل الموقع على 5173 وخلي `WEB_ORIGIN=http://localhost:5173`.
- **صفحة بيضا:** راجع نافذة الموقع لأي خطأ وبعدها حدّث الصفحة.
- **البيانات اختفت:** وضع الذاكرة بيرجع بيانات البداية بعد إعادة تشغيل السيرفر. وضع PostgreSQL بيحفظ نسخة البيانات.
- **الصور مش ظاهرة:** صور الفحص المرفوعة بتتحفظ في `api/uploads` على نفس الكمبيوتر اللي عليه السيرفر.

### الحاجات المبسطة

الدفع تجريبي. وضع PostgreSQL بيحفظ نسخة JSON واحدة بدل تخزين كل حركة في جداولها. الصور محفوظة على كمبيوتر السيرفر. مفيش رسائل بريد أو SMS. أسعار الفحص مؤقتة: ٢,٠٠٠ جنيه لفحص الشهادة و١,٢٠٠ جنيه لفحص الإرجاع.

