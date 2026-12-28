# معاينة Burhan Studio 0.2.0 — 2026-12-28 r2

مرشح منفصل، ليس إصدارًا مستقرًا. يدمج تحديثات main حتى المراجعة
[`ac7831b85eb1f19ca048c602cf7fbd21c777e17d`](https://github.com/LeaderX404/Burhan-IDE/commit/ac7831b85eb1f19ca048c602cf7fbd21c777e17d)
(مَعْزَل Windows المستقل وتشخيص المشروع المربوط).

| الحزمة | الحجم بالبايت | حالة التأهيل |
| --- | ---: | --- |
| [Web / PWA](Burhan-Studio-Web-0.2.0-launch-preview-r2.zip) | 926580 | المصدر وWASM، المتصفح الفعلي متبقٍ |
| [Linux x86-64](Studio-Native-Linux-x86_64-0.2.0-launch-preview-r2.tar.gz) | 308806 | فحص المصدر والرسم دون نافذة من الحزمة المستخرجة؛ X11 حي متبقٍ |
| [Windows x64](Studio-Native-Windows-x64-0.2.0-launch-preview-r2.zip) | 179260 | مطابقة بناء PE وبصمتي معزل/ضيف المستقلين؛ التشغيل الفعلي متبقٍ |

تحقق أولاً من [SHA256SUMS](SHA256SUMS) بواسطة `sha256sum -c SHA256SUMS`
أو PowerShell `Get-FileHash -Algorithm SHA256`. فك كل حزمة في دليل
جديد، تحقق من قائمة البصمات الداخلية واقرأ README المرفق قبل التشغيل.
الحزم الثلاث أعيد توليدها مرتين متطابقتين بايتًا ببايت؛ 70 بصمة داخلية
(19 + 26 + 25) مطابقة. تبقى [الحزم السابقة](../launch-20261228/README.md)
وبصماتها مستقلة دون تغيير. الحزمة Windows المحمولة ليست مثبت r4.

راجع [الدين التقني](../../docs/reference/TECHNICAL-DEBT.md) و[سجل التأهيل](../../docs/reference/LAUNCH-READINESS.md).
لا تستنتج جاهزية عامة من الفحوص المحلية؛ لا تغيّر رؤية المستودع أو قنوات النشر.
