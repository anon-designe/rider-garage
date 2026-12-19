# تتبّع iPhone عبر OwnTracks (بدون حساب مطوّر Apple ولا App Store خاص)

هذا المسار يتيح ظهور موقع مندوب iPhone على خريطة Rider Garage الحالية بدون بناء تطبيق iOS:

```
OwnTracks (App Store) --POST JSON--> /api/track/owntracks/<token> --> drivers/{driverId}/location --> الخريطة
```

- يستقبل `POST /api/track/owntracks/:token` حمولات OwnTracks (وضع HTTP) ويحوّلها إلى نفس صيغة الموقع التي يكتبها تطبيق أندرويد:
  `{ lat, lng, updatedAt, accuracy?, speed?, heading? }` (السرعة تُحوَّل من km/h إلى m/s).
- لا يُخزَّن الرمز (token) نفسه؛ يُخزَّن فقط هاش SHA-256 له كمفتاح في `couriertrack/iosTrackers`.
- `GET /api/track/owntracks/:token` يعرض حالة الرابط (اسم المندوب وآخر ظهور) لاختبار الإعداد.
- النقاط الأقدم من آخر موقع معلَن لا تستبدله (حماية من وصول نقاط متأخرة خارج الترتيب).
- أحداث OwnTracks غير الموقعية (`lwt`, `transition`, ...) تُؤكَّد بـ 200 دون تعديل الموقع.

## 1) إنشاء رمز لمندوب

من جذر المشروع (Node 18+):

```powershell
npm run ios:token -- create DRV-001 "iPhone Younis"
```

يطبع الرمز ورابط OwnTracks الجاهز مرة واحدة فقط، مثل:

```
https://rider-garage-anon-s-projects4.vercel.app/api/track/owntracks/ot_xxxxxxxxxxxxxxxx
```

أوامر أخرى:

```powershell
npm run ios:token -- list
npm run ios:token -- revoke <trackerKey أو جزء فريد منه>
```

- الرمز يعمل فورًا بعد نشر الكود على Vercel (أو محليًا مع `npm run dev`).
- إن كانت قواعد Firebase تتطلب مصادقة للكتابة، عيّن `FIREBASE_DB_SECRET` قبل تشغيل الأمر (ومتغير `IOS_TRACKER_PUBLIC_URL` لتغيير رابط الموقع المطبوع).

## 2) إعداد OwnTracks على iPhone

1. نزّل **OwnTracks** من App Store (مجاني، مفتوح المصدر).
2. من إعدادات التطبيق: **Connection → Mode: HTTP**، وضع الرابط الذي طبعه الأمر أعلاه في **URL**.
3. اسمح بالموقع: **Location → Always** (مع تشغيل Background App Refresh)، وفعّل التتبّع من الشاشة الرئيسية للتطبيق.
4. اختياري: اضبط وضع الحركة/المسافة (Move mode) لتقليل استهلاك البطارية.
   أسماء القوائم قد تختلف قليلًا حسب إصدار OwnTracks.

## 3) التحقق

- افتح الرابط في المتصفح (GET): يجب أن يظهر JSON فيه `"success": true` واسم المندوب و`last_seen_at`.
- أو:

```powershell
curl "<الرابط>"
curl -X POST "<الرابط>" -H "Content-Type: application/json" -d '{"_type":"location","lat":37.97,"lon":23.72,"acc":8,"tst":1790000000}'
```

- بعد أول نقطة يظهر المندوب على الخريطة بنفس آلية تطبيق أندرويد (`drivers/{driverId}/location`)، وتُطبَّق عليها مهلة «Stale» بعد 10 دقائق كالمعتاد.

## 4) حدود يجب معرفتها

- **لا يوجد كشف تلقائي لعمل وولت/إيفود على iOS** (نظام iOS يمنع أي تطبيق من معرفة التطبيق المفتوح أو قراءة إشعارات تطبيقات أخرى). التتبّع هنا مستمر ما دام OwnTracks يعمل؛ يمكن لاحقًا ربط بدء/انتهاء الوردية عبر اختصار Shortcuts («عند فتح Wolt/eFood») أو بدء/إيقاف يدوي.
- لا يُنشئ هذا المسار «جلسات» في لوحة CourierTrack (لا تظهر في سجل الجلسات/التقارير)؛ يحدّث الموقع المباشر على الخريطة فقط.
- iOS قد يؤخّر التحديثات في الخلفية (خصوصًا مع Low Power Mode)، وقد تظهر علامة الموقع الزرقاء أثناء التتبّع.
- الرابط سرّي: من يملكه يستطيع إرسال مواقع باسم المندوب. لا تشاركه، وأبطِله بـ `revoke` عند فقدان الجهاز.
- لا تستخدم OwnTracks وأندرويد معًا لنفس المندوب في نفس الوقت؛ آخر كاتب يفوز بموقع `drivers/{driverId}/location`.
