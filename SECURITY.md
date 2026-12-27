# Security model

## الأدوار والصلاحيات (Role enforcement)

- الواجهة تخفي الصفحات حسب الصلاحية، لكن الحماية الحقيقية مطبّقة على الخادم:
  كل قراءة/كتابة/بث من المتصفح تمرّ عبر `/api/data/read`, `/api/data/write`, `/api/data/stream`
  وتُفحص في `src/lib/data-acl.ts` (`checkDataAccess`) حسب الدور والصلاحيات المخصّصة.
- كلمات المرور لا تُرسل للمتصفح أبداً (`sanitizeDataForPath` يحذف `password` من كل استجابة،
  وأي طلب كتابة لكلمة مرور غير مُهشّاة يُرفض).
- جلسات الويب HttpOnly + SameSite=Lax، مخزّنة كهاش في `couriertrack/webSessions`،
  مع قفل مؤقت بعد 5 محاولات فاشلة (`couriertrack/webAuthAttempts`).
- نقل/تعديل معرّفات المستخدمين يتم عبر `/api/users/move` فقط، ولا يسمح بتعديل معرّف حساب Admin.

## قاعدة البيانات (Realtime Database rules)

`database.rules.json` الآن يمنع أي وصول مباشر من المتصفح:

```json
{
  "rules": {
    ".read": false,
    ".write": false
  }
}
```

بهذا لا يستطيع أي شخص يتجاوز الواجهة الوصول إلى قاعدة البيانات مباشرة، حتى لو كان
لديه إعدادات Firebase العامة. كل الوصول يتم من الخادم فقط.

### مطلوب قبل نشر القواعد (مهم جداً)

الخادم يحتاج متغيّر البيئة `FIREBASE_DB_SECRET` (Database secret من Firebase Console:

Project settings → Service accounts → Database secrets) ليتمكن من قراءة/كتابة RTDB
بعد إغلاق القواعد. أضفه في Vercel (Production + Preview) أو في `.env.local` محلياً،
ثم أعد النشر.

> لا تنشر القواعد المقيّدة قبل إضافة `FIREBASE_DB_SECRET` إلى بيئة الخادم،
> وإلا ستتوقف كل مسارات `/api/data/*` و`/api/web-auth/*` وواجهة CourierTrack بخطأ صلاحيات.
> نفس المتغيّر مطلوب أيضاً للـ backend المحلي/الأندرويد (`courierTrack/backend`) ولـ
> `scripts/ios-tracker-token.mjs`.

### نشر القواعد

من Firebase Console → Realtime Database → Rules → الصق محتوى `database.rules.json` → Publish،
أو عبر Firebase CLI:

```powershell
firebase deploy --only database
```

### التحقق بعد النشر

1. طلب مباشر بدون مصادقة يجب أن يفشل:
   `https://<project>-default-rtdb.firebaseio.com/users.json` → `Permission denied`.
2. تسجيل الدخول للموقع ثم فتح Dashboard / Control Panel / Settings يجب أن يعمل.
3. تشغيل الاختبارات: `npm test`.

## الاختبارات الآلية

```powershell
npm test
```

تغطي: مصفوفة الأدوار (`data-acl`)، فلترة الاستعلامات وتطبيق أحداث SSE (`server-db`)،
تجزئة كلمات المرور والقفل المؤقت والجلسات (`web-auth`)، صلاحيات القراءة/الكتابة/الحذف
ونقل معرّفات المستخدمين (`data-api`)، وتجميع سجلات الحضور على الخادم (`attendance-summary`).

## ملاحظات إضافية

- لا ترفع `keystore.properties` أو ملفات `*.jks` إلى Git (مستثناة في `.gitignore`).
- ملف توقيع أندرويد الخاص بالمشروع موجود خارج المستودع في
  `C:\Users\<user>\.couriertrack\couriertrack-release.jks`، وبياناته في
  `courierTrack/keystore.properties` (غير متعقّب في Git). احتفظ بنسخة احتياطية آمنة منه،
  فبدونه لا يمكن إصدار تحديثات لنفس التطبيق.
- إذا تسرّب `FIREBASE_DB_SECRET` أو كلمة مرور الـ keystore، بدّلهما فوراً.
