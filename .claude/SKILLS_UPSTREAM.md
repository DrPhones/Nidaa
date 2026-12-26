# مصادر المهارات والوكلاء (Skills provenance)

كل ما في `.claude/skills` و`.claude/agents` منسوخ من مستودعات خارجية بعد قراءته،
ومثبّت على الإصدار المذكور أدناه. لا يُحدَّث تلقائياً: التحديث يعني نسخاً جديداً
ومراجعة جديدة وتعديل هذا الملف. رخص المصادر في `.claude/licenses/`.

المراجعة شملت: الرخصة، ووجود hooks أو سكربتات تعمل تلقائياً، واتصالات الشبكة في
السكربتات، وعبارات تحاول توجيه الوكيل خارج المهمة. لم يُعثر على اتصال شبكي أو
تعليمات مخفية في الملفات المنسوخة.

## مثبّت في المستودع

| المصدر | الإصدار (commit) | الرخصة | ما نُسخ | ما لم يُنسخ |
|---|---|---|---|---|
| DietrichGebert/ponytail | c01848810e995f356b91dfcf5d1d24fa8c5dda67 | MIT | 7 مهارات ponytail* | الـ hooks وسطر الحالة (تشغّل كوداً في كل جلسة) |
| upstash/context7 | c06841ef69327d3007203e249266ce7597d96f79 | MIT | مهارتا context7-mcp وfind-docs، وخادم MCP في `.mcp.json` | الإضافات لأدوات أخرى |
| vercel-labs/skills | 97dc068369c333513f644050f39315cb745d73d4 | MIT | مهارة find-skills | أداة `npx skills` نفسها |
| nextlevelbuilder/ui-ux-pro-max-skill | babcba7506f82f64221d38b2899698dcd046bced (طوبق مع 2d52958 في 2026-12-20: نفس الملفات) | MIT | مهارة ui-ux-pro-max مع بياناتها وسكربتات البحث (Python، بلا شبكة) | اختباراتها والمهارات الأخرى في المستودع |
| cloudflare/security-audit-skill | ff8913ca900023b4b50b7d0db54fb9c321d7d29f | MIT | مهارة security-audit ومراجعها وسكربتاتها (Node) | ملفات الاختبار وbench. ملاحظة: `delegate/run-agents.cjs` يشغّل وكلاء CLI آخرين محلياً عند طلب التفويض فقط |
| msitarzewski/agency-agents | dca2ec4dfad654e7e0b355786aa79566ecdeb7d1 | MIT | 22 وكيلاً مختاراً لهذا المشروع (هندسة، أمن، اختبار، تصميم، منتج). أُضيف لاحقاً للمراجعة الشاملة: design-persona-walkthrough وtesting-evidence-collector وsecurity-ai-generated-code-auditor | بقية ~350 وكيلاً: تحميلها كلها يملأ قائمة الوكلاء في كل جلسة. التعديل الوحيد: حقل name صار اسم الملف |

## لم يُثبَّت في المستودع، ولماذا

| المصدر | السبب | إن أردته على جهازك |
|---|---|---|
| Leonxlnx/taste-skill | حجمه 122 ميجابايت (صور وأيقونات)، ويشغّل hook في كل جلسة. قواعده (2.6.0، bada7b7) طُبّقت يدوياً على الموقع التسويقي دون تشغيل سكربتاته | داخل Claude Code: `/plugin marketplace add Leonxlnx/taste-skill` ثم ثبّته من `/plugin` |
| thedotmack/claude-mem | يسجّل محادثاتك ويرسلها لنموذج لتلخيصها، ويشغّل خدمة خلفية وhooks في كل جلسة. قرار خصوصية يخصك | داخل Claude Code: `/plugin marketplace add thedotmack/claude-mem` ثم ثبّته من `/plugin` |
| xtool-org/xtool | ليس مهارة؛ أداة بناء iOS تحتاج Xcode SDK على جهاز غير Apple (مخالف لرخصة Apple) | لا يُنصح به؛ استخدم Codemagic للبناء |
| google/elephant-goldfish-model | استُخدمت طريقته فقط (مراجعون مستقلون بلا سياق المحادثة، بدرجات Blocker/Major/Nit) لمراجعة الموقع التسويقي في 2026-12-20؛ لم يُنسخ منه ملف | داخل Claude Code: `claude plugin marketplace add google/elephant-goldfish-model` ثم `claude plugin install egm@egm` |
| VoltAgent/awesome-design-md | ملفاته تحليل لعلامات تجارية حقيقية؛ نسخ أحدها يقلّد علامة غيرنا. أُخذت الصيغة فقط لكتابة `web/DESIGN.md` بقيم مشروعنا | يُقرأ كمرجع للصيغة فقط |
| meta/astryx | نظام تصميم React من Meta (0.7.37، 8aef579، رخصة MIT، ما زال Beta). مرجع لاستعمال لاحق: مكوّنات لوحة التحكم (جداول، نوافذ، اختيار تاريخ) وقوالب صفحات، ومعه نصوص عربية `ar-SA`. لم يُضف لأنه يحتاج مكتبة جديدة (`@stylexjs/stylex`) ويغيّر ترتيب طبقات CSS في المشروع كله؛ قرار اعتماده يسبقه تجربة صفحة واحدة | يُقرأ من المستودع؛ لا يُشغَّل `astryx init` هنا لأنه يعدّل `CLAUDE.md` |
| Graphify-Labs/graphify | يبني خريطة لعلاقات الكود (Apache-2.0). يفيد في فهم مستودع كبير لا نعرفه، وهذا المشروع نعرف ملفاته. وعند تشغيله ينزّل حزمة `graphifyy` من PyPI لم تُفحص | مهارة في جلسة Claude Code؛ لا تُنسخ هنا |
| pbakaus/impeccable | قواعد تصميم واجهات (Apache-2.0). طُبّقت قواعده لواجهات المنتجات في 2026-12-26 على صفحات الطلب والشاشات ولوحة التحكم: تباين، وأهداف لمس، وبلا بطاقات متداخلة ولا أشرطة جانبية ملونة. لم يُنسخ حتى لا تتعارض مهارتا تصميم | مهارة في جلسة Claude Code |
| pierridotite/mobile-agent-testers | مختبِرون آليون على مقاسات جوالات (69f12cb). استُخدمت فكرته: سكربت Playwright يفتح الصفحات على 20 جهازاً ويبحث عن أخطاء وتجاوز للعرض وأزرار صغيرة. آخر تشغيل 2026-12-26: 440 زيارة صفحة بلا ملاحظات | يُستنسخ بجانب المشروع عند الحاجة |
| anthropics/claude-code-security-review | الأمر `/security-review` مدمج في Claude Code أصلاً. الـ GitHub Action يحتاج مفتاح ANTHROPIC_API_KEY في أسرار المستودع ودقائق Actions | يُضاف بعد ضبط ميزانية Actions ووضع المفتاح في GitHub Secrets |
