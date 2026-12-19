# نشر «نداء» على سيرفر واحد

خمس خدمات في Docker Compose:

| الخدمة | دورها |
| --- | --- |
| `db` | قاعدة البيانات PostgreSQL 16 |
| `web` | التطبيق |
| `worker` | التنبيهات وإعادة الرنين والـ Webhooks والتنظيف |
| `caddy` | HTTPS تلقائي من Let's Encrypt |
| `backup` | نسخة يومية من القاعدة |

خدمتان تعملان مرة واحدة ثم تتوقفان:
- `bootstrap`: تنشئ الأدوار والقاعدة.
- `migrate`: تطبق الترحيلات الجديدة.

فقط Caddy يفتح المنفذين 80 و443، والقاعدة لا تُرى من خارج السيرفر.

## المتطلبات

- سيرفر Linux بـ 2 GB ذاكرة على الأقل، وعليه Docker وDocker Compose.
- نطاق (domain) سجله A (أو AAAA) يشير إلى عنوان السيرفر.
- المنفذان 80 و443 مفتوحان في جدار الحماية.
- حساب Resend بنطاق مرسل موثّق، لإرسال رموز الدخول.

## أول تشغيل

```bash
git clone https://github.com/DrPhones/Nidaa.git && cd Nidaa/deploy
cp .env.example .env && chmod 600 .env
nano .env    # املأ كل CHANGE_ME (القيم العشوائية: openssl rand -hex 32)
docker compose up -d --build
docker compose ps    # bootstrap وmigrate: Exited (0)، والباقي: running
```

ثم افتح `https://نطاقك/login`.

مفاتيح Web Push تُولَّد مرة واحدة بالأمر `npx web-push generate-vapid-keys`. لا تغيّرها بعد ذلك، وإلا تتوقف اشتراكات التنبيه القائمة.

## التحديث

```bash
git pull
docker compose up -d --build    # يبني الصورة، ويطبق الترحيلات الجديدة، ثم يعيد تشغيل التطبيق والعامل
```

## النسخ الاحتياطي والاسترجاع

- النسخ اليومية في الـ volume `nidaa_backups` بصيغة `pg_dump -Fc`، وتُحفظ 14 يوماً (`BACKUP_KEEP_DAYS`).
- **انسخها خارج السيرفر** (مثلاً إلى تخزين سحابي) بأداة مجدولة. نسخة على نفس السيرفر لا تحمي من فقده.

استرجاع نسخة، على قاعدة فارغة أو بعد إيقاف التطبيق:

```bash
docker compose stop web worker
docker compose cp backup:/backups/nidaa-YYYYMMDDTHHMMSSZ.dump ./restore.dump
docker compose cp ./restore.dump db:/tmp/restore.dump
docker compose exec db pg_restore -U postgres -d nidaa --clean --if-exists /tmp/restore.dump
docker compose start web worker
```

جرّب الاسترجاع على سيرفر تجريبي قبل أن تحتاجه فعلاً.

## الأسرار

- كل الأسرار في `deploy/.env` على السيرفر فقط، بصلاحية 600، ولا تُرفع إلى المستودع (`.gitignore` يستبعدها).
- إذا تسرّب مفتاح، غيّره من مصدره:
  - `RESEND_API_KEY` و`ANTHROPIC_API_KEY`: من لوحة المزود.
  - `AUTH_SECRET`: تغييره يُبطل رموز الدخول المرسلة فقط.
  - `WEBHOOK_SECRET_KEY`: تغييره يغيّر أسرار كل روابط الـ Webhooks.
- ثم نفّذ `docker compose up -d`.

## ما لا يغطيه هذا الملف بعد

- مراقبة وتنبيهات (Uptime) وتجميع السجلات.
- حد لعدد الطلبات لكل IP قبل التطبيق. Caddy الأساسي لا يملكه، ويضاف بإضافة أو بخدمة أمامية مثل Cloudflare.
- نسخ احتياطي خارج السيرفر.
