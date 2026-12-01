# Full cycle: click-by-click

## English

Use the account switcher in the top bar. Keep the API terminal open during the cycle. Payments are simulated. Every time below that says “the API changes data” refers to the current demo store; in PostgreSQL mode, the full store is saved in the `demo_state` JSON snapshot.

### Part A — add and certify equipment

1. On the sign-in screen, press **Register a new company**. Enter a new company name, your name, email, password, and choose **Lending**.  
   **You should see:** the new company Home page and a message that it is waiting for platform approval.  
   **Behind the screen:** `POST /api/auth/register` creates the company and user with a hashed password and pending status.

2. Switch to **Platform Admin** and open **Companies**. Find the new company and press **Approve**.  
   **You should see:** its status change to approved after refresh.  
   **Behind the screen:** `POST /api/companies/:id/approve` changes the company status.

3. Switch back to the new company. Open **My equipment**, press **Add equipment**, and enter:
   - Name: `Excavator CAT 320`
   - Category: `construction`
   - City: `Cairo`
   - Year: `2024`
   - Meter hours: `400` from the machine’s hour meter; use `0` if it has none
   - Manufacturer serial: optional, copied from the equipment plate
   - Equipment ID: generated automatically by EquipLink
   - Declared value: `600000`
   - Daily rate: `3100`
   - Description: `Practically maintained excavator`

   Press **Save equipment and pay certification**.  
   **You should see:** the new equipment waiting for certification. The mock certification payment is EGP 2,300.  
   **Behind the screen:** `POST /api/equipment` adds the equipment, a certification job, and balanced mock ledger entries.

4. Switch to **Inspection company admin**, open **Inbox**, pick an inspector and a date, and press **Assign inspector**.  
   **You should see:** the job assigned to the selected inspector with a due time.  
   **Behind the screen:** `POST /api/inspection/jobs/:id/accept` records the inspector and scheduled date, then adds a notification.

5. Switch to **Inspector: Omar** (or the inspector you picked), open **My tasks**, then press **Start inspection**. Complete the form:
   - Meter reading: `400`
   - Select at least four real image files from your computer.
   - For each of the eight checklist items, choose **Pass**.
   - Finding: **No finding**
   - Notes: `Passed at the customer site.`

   Press **Submit inspection report**.  
   **You should see:** a report submitted for review. The image file names appear as photo angles.  
   **Behind the screen:** each image is sent as a protected upload and saved in `api/uploads`; the report stores the photo URLs, checklist, meter, and notes.

6. Switch to **Inspection company admin**, open **Inspections**, and press **Approve report**.  
   **You should see:** the job approved and the equipment ready for the marketplace.  
   **Behind the screen:** the API posts the inspection earning and makes the equipment listing public for 90 days.

7. Switch to the renter and open **Marketplace**. Search for `Excavator CAT 320`.  
   **You should see:** a certified equipment card with its owner, price, and inspection-valid date.  
   **Behind the screen:** `GET /api/equipment` returns available, published equipment.

### Part B — rent, return, and settle

8. As the renter, press **Book** on the excavator. Choose a start date three days from today and an end date sixteen days from today. Keep **Protection plan** enabled and send the request.  
   **You should see:** a 14-day request. The quote should show rent EGP 43,400, service fee EGP 1,736, protection EGP 6,510, renter inspection share EGP 690, due now EGP 52,336, and a separate EGP 6,200 deposit.  
   **Behind the screen:** `POST /api/rentals` stores the request, first offer, date range, exposure check, and locked quote.

9. Switch to the owner and open **Requests**. Enter `3100` as the daily counter offer, then press **Counter offer**. Switch to the renter and press **Accept**.  
   **You should see:** the rental move to Agreement.  
   **Behind the screen:** the open offer is countered, then the renter's accepted rate becomes the quote rate.

10. As the owner, type any six digits such as `123456` and press **Confirm agreement**. As the renter, enter six digits and press the same button.  
    **You should see:** the rental move to Payment.  
    **Behind the screen:** each side's agreement confirmation is recorded; the second confirmation reserves the equipment and starts the payment timer.

11. As the renter, press **Pay**. The site displays a six-digit handover code. Both parties open the rental and enter that same code in **Confirm handover**.  
    **You should see:** the rental become Active.  
    **Behind the screen:** mock payment and the return-inspection reserve are posted, the deposit becomes held, and the second handover confirmation changes the unit to rented.

12. As the renter, press **Start return**. As the owner, press **Confirm receipt**.  
    **You should see:** a return inspection job in the inspection company's Inbox.  
    **Behind the screen:** the receipt time and claim window are stored, the equipment waits for return inspection, and a new return job is created.

13. As inspection admin, assign the return job to Omar. As inspector, start it and submit at least four photos. Mark every checklist item **Pass** except one item that has new damage. Choose **New damage**, enter `Hydraulic hose damage`, and set repair cost to `12000` EGP. Submit the report.  
    **You should see:** the report waiting for review with its photos and finding.  
    **Behind the screen:** the repair estimate is stored as 1,200,000 piasters.

14. As inspection admin, approve the return report. Switch to the owner and open the rental. Press **Raise claim**; enter `12000` as the repair cost. Switch to the renter and press **Accept claim**.  
    **You should see:** Completed with owner payout EGP 46,427.20, platform rental revenue EGP 5,908.80, and deposit refund EGP 5,000.  
    **Behind the screen:** protection limits the renter liability to EGP 1,200, then the ledger releases the remainder of the deposit and pays out the owner.

### Part C — pay the inspection company

15. Switch to **Platform Admin**, open **Statements**, select Cairo Inspect Partners, and press **Generate statement**.  
    **You should see:** gross EGP 3,200, holdback EGP 160, and net EGP 3,040.  
    **Behind the screen:** approved unpaid inspection jobs are grouped into a statement.

16. Press **Mark as paid**. Open **Demo tools**, press **61 days**, return to Statements, then press **Release holdback**. Open **Ledger**.  
    **You should see:** the statement is paid, the holdback is released, and every ledger transaction is balanced.  
    **Behind the screen:** the holdback payment moves through the demo ledger. The release timer is advanced by the demo clock.

### Part D — short exception practice

#### Owner rejects a request

1. Create a rental request as the renter and switch to the owner.
2. Open **Requests** and press **Reject**.
3. Confirm the browser prompt.
4. Switch back to the renter and check the rental history.
5. The request should show rejected and have no further actions.

#### Renter cancels at the three refund levels

Repeat the steps below once for each start time. Use a fresh rental and equipment item each time.

1. Request a rental with a start date 8 days away, 72 hours away, or 36 hours away.
2. As owner and renter, accept the offer and confirm the agreement with six digits.
3. As renter, press **Pay** and note the handover code.
4. Open the rental as the renter and press **Cancel**.
5. Confirm the browser prompt.
6. At 8 days, rent is fully refunded but the service fee stays paid.
7. At 72 hours, half the rent and protection fee are refunded.
8. At 36 hours, rent and protection are not refunded.
9. In all three renter cancellations, the deposit and renter inspection share are returned.
10. Repeat with the owner pressing Cancel to return everything.

#### Request expiry and payment expiry

1. As renter, create a rental request and leave it unanswered.
2. Switch to the admin and open **Demo tools**.
3. Press **49 hours**, then switch back and refresh the rental. It should say expired.
4. Create a new request, accept it as the owner, then confirm the agreement as both sides.
5. Leave it at Payment and advance **25 hours**.
6. Refresh the rental. It should say expired and the equipment should be available again.

#### Objected claim and admin decision

1. Finish a rental return with a new-damage report.
2. As owner, raise the claim.
3. As renter, press **Object claim**.
4. Switch to admin and open **Claims**.
5. Enter the decision amount (from EGP 0 through the displayed liability) and press **Decide claim**.
6. Check the completed rental's payout and deposit refund.

#### Automatic deposit release

1. Finish the return inspection with no new damage and approve the report.
2. Do not raise a claim.
3. Use **Demo tools** to advance **72 hours**.
4. Refresh the rental. It should complete with a zero deduction and a full deposit refund.

#### Rework loop and failed certification

1. Assign a certification job to an inspector and start it.
2. Submit a report with a failed checklist item.
3. As inspection admin, press **Send back for rework** and read the note.
4. As inspector, start the report again, correct the checklist, and submit.
5. As inspection admin, approve it. For a separate run, approve a report that still has a failed item.
6. A failed certification stays paused and requires the owner to press **Request re-certification**.

### What should I check?

- Equipment was published only after an approved certification report.
- Both agreement confirmations were needed before payment.
- Both matching handover confirmations were needed before the rental became active.
- The quote is 43,400 + 1,736 + 6,510 + 690 = 52,336, with a separate 6,200 deposit.
- A 12,000 repair creates 1,200 liability with the protection plan.
- The renter receives 5,000 back from the deposit.
- The owner payout is 46,427.20 and rental platform revenue is 5,908.80.
- The inspection company statement is 3,200 gross, 160 held, 3,040 paid now.
- The Ledger page says transactions balance and escrow for completed rentals is zero.

## مصري — دورة كاملة خطوة بخطوة

بدّل بين الحسابات من القائمة اللي فوق. سيب نافذة السيرفر شغالة طول الدورة. الدفع تجريبي. لما نقول إن السيرفر غيّر بيانات، المقصود مخزن العرض الحالي. في وضع PostgreSQL بيتحفظ المخزن كله في سجل JSON واحد اسمه `demo_state`.

### الجزء أ — إضافة المعدة وفحصها

1. من شاشة الدخول اضغط **Register a new company**. اكتب اسم الشركة واسمك والبريد وكلمة السر واختار **Lending**.  
   **المفروض تشوف:** الصفحة الرئيسية للشركة ورسالة إنها مستنية موافقة مدير المنصة.  
   **اللي حصل جوه:** `POST /api/auth/register` أنشأ الشركة والحساب وكلمة السر المشفّرة وحالة الشركة المعلقة.

2. بدّل إلى **Platform Admin** وافتح **Companies**. دور على الشركة الجديدة واضغط **Approve**.  
   **المفروض تشوف:** الحالة بقت approved بعد التحديث.  
   **اللي حصل جوه:** `POST /api/companies/:id/approve` غيّر حالة الشركة لموافق عليها.

3. ارجع للشركة الجديدة. افتح **My equipment** واضغط **Add equipment** واكتب:
   - الاسم: `Excavator CAT 320`
   - التصنيف: `construction`
   - المدينة: `Cairo`
   - السنة: `2024`
   - ساعات التشغيل: `400`
   - الرقم المسلسل: رقم جديد زي `MY-EXCAVATOR-001`
   - القيمة المعلنة: `600000`
   - سعر اليوم: `3100`
   - الوصف: `حفار بحالة جيدة وصيانة منتظمة`

   اضغط **Save equipment and pay certification**.  
   **المفروض تشوف:** المعدة مستنية الفحص. رسوم الشهادة التجريبية ٢,٣٠٠ جنيه.  
   **اللي حصل جوه:** `POST /api/equipment` أضاف المعدة ومهمة الفحص وحركات دفتر الفلوس المتوازنة.

4. بدّل إلى **Inspection company admin** وافتح **Inbox**، اختار مفتش وموعد، واضغط **Assign inspector**.  
   **المفروض تشوف:** المهمة اتعيّنت للمفتش والميعاد ظاهر.  
   **اللي حصل جوه:** `POST /api/inspection/jobs/:id/accept` حفظ المفتش والميعاد وبعت إشعار.

5. بدّل إلى **Inspector: Omar** أو المفتش اللي اخترته، افتح **My tasks** واضغط **Start inspection**. كمّل النموذج:
   - قراءة العداد: `400`
   - اختار أربع صور حقيقية على الأقل من الكمبيوتر.
   - لكل بند من بنود الفحص الثمانية اختار **Pass**.
   - الملاحظة: **No finding**
   - الملاحظات: `الفحص اتعمل في موقع العميل.`

   اضغط **Submit inspection report**.  
   **المفروض تشوف:** التقرير مستني المراجعة، وأسماء الملفات ظاهرة كزوايا للصور.  
   **اللي حصل جوه:** كل صورة اترفعت واتحفظت في `api/uploads`، والتقرير حفظ روابطها والعداد وقائمة الفحص والملاحظات.

6. بدّل لمدير شركة الفحص، افتح **Inspections** واضغط **Approve report**.  
   **المفروض تشوف:** المهمة معتمدة والمعدة جاهزة للسوق.  
   **اللي حصل جوه:** السيرفر سجّل مستحقات الفحص وفتح عرض المعدة لمدة ٩٠ يوم.

7. بدّل للمستأجر وافتح **Marketplace** وابحث عن `Excavator CAT 320`.  
   **المفروض تشوف:** بطاقة المعدة وحالة الفحص والسعر والمالك.  
   **اللي حصل جوه:** `GET /api/equipment` رجّع المعدات المنشورة والمتاحة.

### الجزء ب — التأجير والإرجاع والتسوية

8. كمستأجر اضغط **Book** على الحفار. اختار بداية بعد ٣ أيام ونهاية بعد ١٦ يوم. سيب **Protection plan** شغالة وابعت الطلب.  
   **المفروض تشوف:** تأجير لمدة ١٤ يوم. الإيجار ٤٣,٤٠٠ جنيه، الخدمة ١,٧٣٦، الحماية ٦,٥١٠، نصيب فحص الإرجاع ٦٩٠، المطلوب ٥٢,٣٣٦، والتأمين لوحده ٦,٢٠٠ جنيه.  
   **اللي حصل جوه:** `POST /api/rentals` حفظ الطلب والعرض الأول وفترة التأجير وفحص حد التعرض وعرض السعر المقفول.

9. بدّل للمالك وافتح **Requests**. اكتب `3100` كسعر يومي واضغط **Counter offer**. ارجع للمستأجر واضغط **Accept**.  
   **المفروض تشوف:** التأجير وصل لمرحلة الاتفاق.  
   **اللي حصل جوه:** العرض القديم اتقفل والعرض المقبول حفظ السعر المستخدم في الحساب.

10. كمالك اكتب ست أرقام زي `123456` واضغط **Confirm agreement**. كمستأجر اكتب ست أرقام واضغط نفس الزر.  
    **المفروض تشوف:** التأجير انتقل لمرحلة الدفع.  
    **اللي حصل جوه:** تأكيد كل طرف اتسجل؛ التأكيد الثاني حجز المعدة وبدأ مهلة الدفع.

11. كمستأجر اضغط **Pay**. هيظهر كود تسليم من ست أرقام. كل طرف يفتح التأجير ويدخل نفس الكود في **Confirm handover**.  
    **المفروض تشوف:** حالة التأجير بقت Active.  
    **اللي حصل جوه:** الدفع وحجز فحص الإرجاع اتسجلوا كتجربة، والتأمين اتحجز، والمعدة بقت مؤجرة بعد تأكيد الطرفين.

12. كمستأجر اضغط **Start return**. كمالك اضغط **Confirm receipt**.  
    **المفروض تشوف:** مهمة فحص إرجاع ظهرت في Inbox شركة الفحص.  
    **اللي حصل جوه:** وقت الاستلام ونافذة المطالبة اتحفظوا، والمعدة استنت فحص الرجوع واتعملت مهمة جديدة.

13. كمدير فحص عيّن المهمة لعمر. كمفتش ابدأ الفحص وارفع ٤ صور على الأقل. خلي كل البنود Pass ما عدا بند فيه تلف جديد. اختار **New damage** واكتب `Hydraulic hose damage` وخلي تكلفة الإصلاح `12000` جنيه. ابعت التقرير.  
    **المفروض تشوف:** التقرير مستني المراجعة ومعاه الصور والملاحظة.  
    **اللي حصل جوه:** قيمة الإصلاح اتحفظت بمبلغ ١,٢٠٠,٠٠٠ قرش.

14. كمدير شركة الفحص وافق على التقرير. بدّل للمالك وافتح التأجير واضغط **Raise claim** واكتب `12000`. بدّل للمستأجر واضغط **Accept claim**.  
    **المفروض تشوف:** التأجير اكتمل، والمالك يستلم ٤٦,٤٢٧٫٢٠ جنيه، دخل المنصة من التأجير ٥,٩٠٨٫٨٠، ويرجع للمستأجر ٥,٠٠٠ جنيه تأمين.  
    **اللي حصل جوه:** خطة الحماية حددت مسؤولية المستأجر بـ١,٢٠٠ جنيه، وباقي التأمين اتحرر واتدفعت حصة المالك.

### الجزء ج — دفع شركة الفحص

15. بدّل إلى **Platform Admin** وافتح **Statements** واختار Cairo Inspect Partners واضغط **Generate statement**.  
    **المفروض تشوف:** إجمالي ٣,٢٠٠ جنيه، محجوز ١٦٠ جنيه، وصافي ٣,٠٤٠ جنيه.  
    **اللي حصل جوه:** المهام المعتمدة اللي لسه ما اتدفعتش اتجمعت في كشف واحد.

16. اضغط **Mark as paid**. افتح **Demo tools** واضغط **61 days**، ارجع للكشوف واضغط **Release holdback**. افتح **Ledger**.  
    **المفروض تشوف:** الكشف مدفوع والمبلغ المحجوز اتحرر وكل حركات الدفتر متوازنة.  
    **اللي حصل جوه:** المبلغ اتحرك في دفتر العرض، وساعة التجربة اتقدمت عشان تعدي مهلة الحجز.

### الجزء د — تجارب استثنائية قصيرة

#### المالك يرفض الطلب

1. كمستأجر اعمل طلب تأجير وبدّل للمالك.
2. افتح **Requests** واضغط **Reject**.
3. أكد رسالة المتصفح.
4. ارجع للمستأجر وافتح سجل التأجير.
5. هتلاقي الطلب مرفوض ومبقاش له خطوات تانية.

#### المستأجر يلغي عند مستويات الاسترداد الثلاثة

كرر الخطوات دي بتأجير جديد ومعدة جديدة، مرة مع بداية بعد ٨ أيام، ومرة بعد ٧٢ ساعة، ومرة بعد ٣٦ ساعة.

1. اعمل طلب بتاريخ البداية المطلوب.
2. كمالك ومستأجر اقبل العرض وأكد الاتفاق بكود من ست أرقام.
3. كمستأجر اضغط **Pay** وخد كود التسليم.
4. افتح التأجير كمستأجر واضغط **Cancel**.
5. أكد رسالة المتصفح.
6. بعد ٨ أيام يرجع الإيجار كامل، لكن رسوم الخدمة لا ترجع.
7. بعد ٧٢ ساعة يرجع نصف الإيجار والحماية.
8. بعد ٣٦ ساعة الإيجار والحماية ما بيرجعوش.
9. في كل إلغاءات المستأجر يرجع التأمين ونصيب فحص المستأجر.
10. جرّب إلغاء المالك؛ المبلغ كله يرجع.

#### انتهاء الطلب وانتهاء مهلة الدفع

1. كمستأجر اعمل طلب وسيبه من غير رد.
2. بدّل لمدير المنصة وافتح **Demo tools**.
3. اضغط **49 hours**، وارجع للتأجير وحدّث الصفحة. المفروض يبقى expired.
4. اعمل طلب جديد، اقبله كمالك، وأكد الاتفاق من الطرفين.
5. سيبه عند الدفع وقدّم الوقت **25 hours**.
6. حدّث التأجير؛ المفروض ينتهي وترجع المعدة متاحة.

#### اعتراض على مطالبة وقرار المدير

1. كمّل تأجير وفحص رجوع فيه تلف جديد.
2. كمالك ارفع مطالبة.
3. كمستأجر اضغط **Object claim**.
4. بدّل لمدير المنصة وافتح **Claims**.
5. اكتب مبلغ القرار من صفر لحد مسؤولية المستأجر واضغط **Decide claim**.
6. راجع مستحقات المالك والتأمين بعد التسوية.

#### تحرير التأمين تلقائيًا

1. اعمل فحص رجوع من غير تلف جديد ووافق على التقرير.
2. ما تقدمش مطالبة.
3. من **Demo tools** قدّم الوقت **72 hours**.
4. حدّث التأجير؛ المفروض يكتمل من غير خصم ويرجع التأمين كله.

#### إعادة التقرير وإعادة الاعتماد

1. عيّن مهمة فحص وابدأها كمفتش.
2. ابعت تقرير فيه بند فحص نتيجته Fail.
3. كمدير الفحص اضغط **Send back for rework** واقرأ الملاحظة.
4. كمفتش ابدأ التقرير تاني وصحّح البنود وابعت التقرير من جديد.
5. كمدير فحص وافق عليه. في تجربة منفصلة، وافق على تقرير ما زال فيه فشل.
6. الشهادة الفاشلة تفضل متوقفة؛ المالك يضغط **Request re-certification**.

### أراجع إيه عشان أتأكد؟

- المعدة ما تظهرش في السوق قبل اعتماد تقرير الشهادة.
- لازم الطرفين يأكدوا الاتفاق قبل الدفع.
- لازم الطرفين يدخلوا كود التسليم الصحيح عشان التأجير يبدأ.
- ٤٣,٤٠٠ + ١,٧٣٦ + ٦,٥١٠ + ٦٩٠ = ٥٢,٣٣٦، والتأمين ٦,٢٠٠ لوحده.
- إصلاح ١٢,٠٠٠ جنيه يعمل مسؤولية ١,٢٠٠ جنيه مع خطة الحماية.
- يرجع للمستأجر ٥,٠٠٠ جنيه من التأمين.
- المالك يستلم ٤٦,٤٢٧٫٢٠ جنيه والمنصة ٥,٩٠٨٫٨٠ من التأجير.
- كشف الفحص إجماليه ٣,٢٠٠، محجوز منه ١٦٠، ويتدفع ٣,٠٤٠.
- صفحة **Ledger** تقول إن الحركات متوازنة ورصيد Escrow للتأجيرات المكتملة صفر.

