# برهان Studio | Burhan IDE

**بيئة تطوير عربية للغة برهان، من الشيفرة إلى بناء التطبيقات.**

Arabic-first development environment for [Burhan](https://github.com/LeaderX404/Burhan): an offline-capable editor, sovereign WebAssembly compiler and evolving native desktop runtimes.

> **0.2.0 — معاينة تطويرية.** هذه ليست نسخة مستقرة. تشغيل المتصفح الفعلي، تأهيل Windows ودورة المثبّت، واختبار X11 على خادم عرض حقيقي بوابات مستقلة لا تُستبدل بفحص البصمة أو البناء المتقاطع. راجع [سجل التأهيل](docs/reference/LAUNCH-READINESS.md).

## ابدأ في دقيقة

[صفحة تجربة الويب وملفاتها](docs/demo/README.md) — معاينة تطويرية.

نزّل [**Burhan-Editor.html**](Burhan-Editor.html) وافتحه في Chromium حديث. اكتب:

```
اطبع_سطر "مرحبًا من برهان"
```

ثم اضغط «شغّل». يعمل الملف المستقل دون خادم أو اتصال أول، ولا يرسل شيفرتك أو مدخلاتك إلى خادم. يتيح فتح مشاريع متعددة الملفات ذات اللاحقتين `.برهان` و`.burhan`، وتشغيل المصدر أو التحقق منه أو تصدير Wasm؛ دون تشغيل تلقائي للملفات المستوردة.

## شارك مشروعًا ببرهان

[برهان Playgrounds — معاينة مشاركة المشاريع](https://leaderx404.github.io/Burhan-IDE/playground/) · [دليل المشاركة والأوسمة](docs/community/README.md).

## اختر مسار التجربة

| المسار | ما يحتويه | مستوى التأهيل |
| --- | --- | --- |
| [حزمة Web / PWA](release-preview/launch-20261228-r2/README.md) | ملف مستقل وملفات الاستضافة والتثبيت الاختياري | إعادة بناء واختبارات المصدر؛ المتصفح الفعلي مطلوب |
| [المحرر الأصلي Linux x86-64](سطح_المكتب/أصلي/README.md) | ELF بلغة برهان، رسم X11، نواة محرر أصلية، فحص وتشغيل عبر موفّرين اختياريين | معاينة؛ اختبار X11 حقيقي مطلوب |
| [المحرر الأصلي Windows x64](سطح_المكتب/ويندوز/README.md) | PE32+ بلغة برهان، واجهة Win32، ترجمة وربط وتشخيص مشروع، ومَعْزَل Windows مستقل | معاينة غير موقعة؛ Windows وLPAC/Job الفعليان مطلوبان |
| [Studio Linux مع التطبيقات المعزولة](release-preview/linux-x64-0.2.0-app-preview/README.md) | حزمة سابقة مع LSP وMazal ومضيف محلي | معاينة مستقلة، وليست GUI أصلية |
| [مثبت Studio Windows r4](release-preview/windows-x64-0.2.0-preview-setup-r4/README.md) | مثبت x64 لحساب المستخدم، يعتمد WebView2 | غير موقع؛ دورة التثبيت والترقية والإزالة مطلوبة |

[الحزم الجديدة وبصماتها وتعليمات فكها](release-preview/launch-20261228-r2/README.md). لا تستبدل هذه المعاينات أي أصل تاريخي أو بصمة منشورة.

## قدرات البيئة والمنظومة

- مترجم Wasm سيادي مثبت بالمراجعة والبصمة، ونواة IDE مبنية من مصادر برهان.
- تحرير عربي متعدد الملفات، بحث وفهرسة وتنقل بين الدوال والاستيرادات، تشخيصات، اختبارات مشاريع ومعاينة معزولة.
- [نسق](https://github.com/LeaderX404/nasaq) للتنسيق والفحص المعجمي، [حزم](https://github.com/LeaderX404/Hazm) لمراجعة الأقفال واستعادة المصادر، [مرسوم](https://github.com/LeaderX404/Marsum) للمكتبة المضمّنة.
- [Burhan-LSP](https://github.com/LeaderX404/Burhan-LSP) عبر المضيف المحلي الاختياري؛ [مَعْزَل](https://github.com/LeaderX404/Mazal) للتشغيل المقيد على Linux؛ [Burhan-GUI](https://github.com/LeaderX404/Burhan-GUI) لمزوّد الرسم الأصلي. ليست جميع التكاملات متاحة في جميع المسارات.
- مسارا PE وELF معاينتان مستقلتان لا تدّعيان تكافؤًا كاملًا مع Studio. لا يدعم مسار WebAssembly BFS أو حزم `.brh` أو stdin حيًا أثناء التنفيذ.

## المصدر والتوثيق والتحقق

| الدليل | الرابط |
| --- | --- |
| دليل Studio الكامل (الاستخدام والميزات والحدود) | [GUIDE.md](docs/reference/GUIDE.md) |
| التأهيل وإعادة البناء | [تأهيل/README.md](تأهيل/README.md) · [سجل الافتتاح](docs/reference/LAUNCH-READINESS.md) · [الدين التقني](docs/reference/TECHNICAL-DEBT.md) |
| تثبيت المصدر والبصمات | [UPSTREAM](UPSTREAM) · [SHA256SUMS](SHA256SUMS) |
| الاعتماديات والرخص | [DEPENDENCIES.md](docs/reference/DEPENDENCIES.md) · [LICENSING.md](LICENSING.md) · [NOTICE](NOTICE) |
| المساهمة والأمان والنشر | [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [PUBLICATION.md](docs/reference/PUBLICATION.md) |

```sh
sha256sum -c SHA256SUMS
node wasm/build-ide-core.mjs --check
node wasm/bundle.mjs --check
node --test web/core.test.mjs tests/*.test.mjs
```

المكونات الأصلية تحت [Apache-2.0](LICENSE) مع حفظ شروط الاعتماديات. لا تُشغّل أي ملف تنفيذي غير موثوق؛ راجع المصدر والبصمات أولًا.
