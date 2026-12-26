# النشر على Cloudflare Workers

التطبيق يعمل على Cloudflare Workers عبر `@opennextjs/cloudflare`. القاعدة PostgreSQL على Supabase
(فرانكفورت، `eu-central-1`، أقرب منطقة للسعودية)، ويصل إليها Cloudflare عبر Hyperdrive.
بقيت القاعدة PostgreSQL لأن عزل المنشآت مبني على RLS، وD1 (SQLite) لا يدعمه.
(كُتب الدليل أولاً لـ Neon؛ تعذّر الدخول لحساب Neon فاستُخدم Supabase. الخطوات نفسها مع فرق الأدوار أدناه.)

## الحالة الحالية (2026-12-20)

| الخطوة | الحالة |
| --- | --- |
| مشروع Supabase `nidaa` (فرانكفورت، المجاني) | تم |
| الأدوار `nidaa_owner` و`nidaa_app` و`nidaa_worker` (بلا superuser ولا BYPASSRLS) ومهلاتها | تم |
| الترحيلات الـ 20 (بدور `nidaa_owner`، المجاميع مطابقة لـ `migrate.ts`؛ 0014 إلى 0020 طُبّقت 2026-12-21 قبل نشر الكود الذي يحتاجها) | تم |
| إغلاق مخطط `public` عن `anon` و`authenticated` (واجهة Supabase التلقائية لا ترى الجداول) | تم |
| إعدادا Hyperdrive `nidaa-app` و`nidaa-worker` (التخزين المؤقت معطّل) ومعرّفاهما في `wrangler.jsonc` | تم |
| الأسرار `AUTH_SECRET` و`WEBHOOK_SECRET_KEY` و`VAPID_PRIVATE_KEY` في Worker `nidaa-web` | تم |
| خطة Workers Paid (5$ شهرياً) | مفعّلة (تحققت من اشتراكات الحساب عبر API) |
| `RESEND_API_KEY` (دخول المالك بالبريد) | تم: النطاق `demeure.vip` موثّق في Resend (منطقة eu-west-1، تتبّع الفتح والنقر معطّل)، وسجلات DKIM وSPF وMX وDMARC (`p=none`) في Cloudflare، والمفتاح في الـ Worker مفتاح إرسال فقط مقيّد بالنطاق |
| النطاق `app.demeure.vip` | مربوط بـ Worker `nidaa-web` (Custom Domain، الشهادة تلقائية من Cloudflare) |
| Web Analytics على `app.demeure.vip` | معطّل بقاعدة إعداد (Configuration Rule `app_disable_rum`، `disable_rum`) محصورة بهذا النطاق الفرعي: سياسة CSP تمنع سكربته، وصفحة الخصوصية لا تذكره. باقي نطاق `demeure.vip` على حاله |
| أمر النشر نفسه | تم عبر Workers Builds من GitHub: أول نشر ناجح 2026-12-20 23:26 UTC (commit `8f5c441`)، و`app.demeure.vip` يعمل. كل push لفرع الإنتاج يُنشر تلقائياً |

### النشر من GitHub عبر Workers Builds (الطريقة المعتمدة)

Cloudflare يسحب الكود ويبنيه وينشره بنفسه عند كل push، فلا يمر الرفع عبر أي وسيط. الربط بـ GitHub
يتم من لوحة Cloudflare مرة واحدة (يحتاج تثبيت تطبيق Cloudflare على GitHub):

Workers & Pages ← `nidaa-web` ← Settings ← Build ← Connect ← GitHub ← `DrPhones/Nidaa`، ثم:

| الإعداد | القيمة |
| --- | --- |
| Branch (فرع الإنتاج) | `claude/sweet-faraday-bifd7m` حتى يُدمج الـ PR، ثم `main` |
| Builds for non-production branches | معطّل |
| Root directory | `web` |
| Build command | `npx @opennextjs/cloudflare build` |
| Deploy command | `npx @opennextjs/cloudflare deploy` |
| Build variables | لا شيء. Node الافتراضي 24 يكفي (wrangler يحتاج 22.19 فأعلى)، ومتغيرات Hyperdrive المحلية غير لازمة بسبب القيمة البديلة في `wrangler.jsonc` |

الأوامر من دليل OpenNext لـ Workers Builds. جُرّب البناء نفسه على نسخة نظيفة من الفرع بلا أي متغيرات:
البناء نجح، و`wrangler deploy --dry-run` أظهر كل الربطات، والحجم 1.65 ميغابايت مضغوطاً.

### النشر من جهازك (مرة واحدة)

```
git pull
cd web && npm ci
npx wrangler login
npm run cf:deploy
```

أمر النشر يشغّل محاكاة محلية للربطات، وwrangler يطلب لها عنواناً محلياً لكل ربطة Hyperdrive. لذلك
في `wrangler.jsonc` قيمة `localConnectionString` بديلة (لا قاعدة خلفها ولا تُرفع)، ويتقدم عليها متغير
`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_<BINDING>` عند التشغيل المحلي على قاعدة حقيقية.
القاعدة الحقيقية يصلها Worker عبر Hyperdrive. ثم: `npx wrangler secret put RESEND_API_KEY` حين يجهز حساب Resend.

## ما الذي يعمل أين

| الجزء | على Cloudflare | ملاحظات |
| --- | --- | --- |
| التطبيق والصفحات والـ API | Worker واحد `nidaa-web` | اتصال جديد بالقاعدة لكل طلب (Hyperdrive يجمع الاتصالات) |
| مكان التشغيل | `placement.region = aws:eu-central-1` | بجانب القاعدة في فرانكفورت: الصفحة ترسل استعلامات متتالية، وبُعد الخادم عن القاعدة يتضاعف مع كل واحد. يتغير مع منطقة القاعدة |
| الرنين وإعادته والـ Webhooks | Durable Object `JobScheduler` | يوقظه التطبيق بعد كل حفظ يضيف عملاً، ويضبط منبّهه لموعد العمل التالي فقط؛ القاعدة تنام حين لا يوجد عمل |
| التنظيف وشبكة أمان | Cron كل ساعة (الدقيقة 17) | يمسح بيانات العملاء بعد 30 يوماً، ويوقظ المجدول احتياطاً |
| الصور والملفات الثابتة | Static Assets | من مخرجات البناء |

`Cache Components` معطّلة: المحوّل لا يشغّلها بعد على Workers (طلبات تتعلق). تُعاد حين يصدر الإصلاح
(opennextjs/opennextjs-cloudflare#1318).

## الخطة والتكلفة (مقاسة محلياً، الحد الأعلى لأنها تشمل وقت القاعدة)

| الطلب | الزمن الوسيط |
| --- | --- |
| استعلام حالة الطلب (يتكرر كل 4 ثوانٍ) | 14ms |
| صفحة الدخول | 18ms |
| صفحة طلب العميل | 23ms |
| لوحة التحكم | 26ms |
| المنيو (80 صنفاً) | 30ms |
| قائمة الطلبات | 34ms |

الخطة المجانية تسمح بـ 10ms من المعالج لكل طلب و100 ألف طلب واستعلام Hyperdrive يومياً، وشاشة واحدة
تتحدث كل ثانيتين تقارب هذا الحد وحدها. لذلك الخطة الواقعية **Workers Paid (5$ شهرياً)**.
Supabase المجاني: مساحة قاعدة صغيرة، ويُوقَف المشروع بعد أسبوع بلا نشاط (يُستأنف من لوحة Supabase).
مع التجربة الفعلية في الفرع يبقى نشطاً؛ قبل البيع لمنشآت أخرى انقل لخطة مدفوعة أو قاعدة أخرى.

## الإعداد مرة واحدة

يحتاج: حساب Cloudflare فيه نطاق `demeure.vip`، ومشروع Neon، وتوكن API من Cloudflare بصلاحيات
Workers Scripts وWorkers Routes وHyperdrive وDurable Objects (يُحفظ في متغير `CLOUDFLARE_API_TOKEN`
على جهاز النشر، لا في ملف).

1. **القاعدة (Neon):** أنشئ مشروعاً في `aws-eu-central-1`، ثم شغّل `web/db/bootstrap.sql` بدور
   مالك المشروع عبر `psql` (كلمات المرور متغيرات psql: `-v owner_password=... -v app_password=...
   -v worker_password=...`، كل واحدة 32 حرفاً عشوائياً على الأقل). لا تستخدم أدوار لوحة Neon للتطبيق:
   أدوار اللوحة أعضاء في `neon_superuser` وتتجاوز RLS. ثم الترحيلات:
   `MIGRATION_DATABASE_URL=<nidaa_owner> npm run db:migrate`.
   **على Supabase (المستخدم حالياً):** الخطوات نفسها، مع: `grant nidaa_owner to postgres` ليستطيع
   `postgres` تنفيذ الترحيلات بدوره، و`revoke usage on schema public from public, anon, authenticated`
   حتى لا تكشف واجهة Supabase التلقائية الجداول.
2. **Hyperdrive:** إعدادان، والتخزين المؤقت معطّل في الاثنين (النتائج تعتمد على إعدادات المعاملة):
   ```
   npx wrangler hyperdrive create nidaa-app --connection-string="$APP_URL_NIDAA_APP" --caching-disabled
   npx wrangler hyperdrive create nidaa-worker --connection-string="$WORKER_URL_NIDAA_WORKER" --caching-disabled
   ```
   ضع المعرّفين في `web/wrangler.jsonc` مكان `REPLACE_WITH_...` (المعرّف ليس سراً).
3. **الأسرار** (كل أمر يطلب القيمة ولا تمر بملف):
   ```
   npx wrangler secret put AUTH_SECRET
   npx wrangler secret put WEBHOOK_SECRET_KEY
   npx wrangler secret put VAPID_PRIVATE_KEY
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put ANTHROPIC_API_KEY   # اختياري: استيراد المنيو بالصور
   ```
   وغير السرية في `vars` داخل `wrangler.jsonc`: `VAPID_PUBLIC_KEY` و`VAPID_SUBJECT` (mailto: بريد
   التواصل) و`EMAIL_FROM`. `APP_URL` و`TRUST_PROXY=1` و`CLIENT_IP_HEADER=cf-connecting-ip` موجودة.
4. **النشر:** من `web/`: `npm run cf:deploy`. ينشئ النطاق `app.demeure.vip` وسجل DNS وشهادته تلقائياً
   (النطاق في الحساب نفسه). روابط `*.workers.dev` والمعاينات معطّلة.

## التحقق بعد النشر

- `GET /api/health` يرد `{"ok":true}` إذا كان التطبيق وقاعدته يعملان، و503 إذا لا. اربطه بخدمة مراقبة خارجية.
- افتح `/demo`: أول زيارة تبني نسختي العرض في قاعدة الإنتاج، ومهمة كل ساعة تعيد ضبطهما مرة في اليوم.
- مدير المنصة: يُضاف صف واحد في `platform_admins` من محرر SQL، ثم تظهر له «إدارة المنصة» في لوحة التحكم.


- `https://app.demeure.vip/` و`/login` و`/m/<slug>` تعيد 200.
- إنشاء طلب ثم «جاهز»: يصل الإشعار خلال ثوانٍ، وتعاد الرنة بعد دقيقة إن لم يفتحه العميل.
- `npx wrangler tail nidaa-web` بلا أخطاء متكررة.

## التشغيل المحلي على بيئة Workers

`npm run cf:build` ثم `npx wrangler dev` مع:
- `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` و`..._HYPERDRIVE_WORKER` في البيئة (لا في ملف مُتتبَّع).
- ملف `web/.dev.vars` (متجاهَل في git) للأسرار المحلية، و`APP_URL=http://127.0.0.1:8787`.

## مخاطر معروفة

- **DNS rebinding في الـ Webhooks:** على Node يُفحص العنوان المحلول لحظة الاتصال؛ fetch في Workers
  لا يسمح بذلك، فيبقى فحص الرابط فقط. طلبات Workers تخرج من شبكة Cloudflare التي لا تصل شبكتنا
  الداخلية، فالأثر محدود.
- **روابط الإشعارات:** تُقبل فقط خدمات إشعارات المتصفحات (Google وMozilla وMicrosoft وApple)،
  فلا يستطيع أحد توجيه الخادم إلى عنوان من اختياره.
- **Supabase المجاني:** يتوقف المشروع بعد أسبوع بلا نشاط، والنسخ الاحتياطي فيه محدود؛ لا تُدخل بيانات
  منشأة حقيقية قبل خطة نسخ واستعادة مجرّبة. أدوار Supabase الافتراضية (`postgres`، `service_role`)
  تتجاوز RLS؛ التطبيق لا يستخدمها.
