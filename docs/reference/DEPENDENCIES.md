# تدقيق تكاملات Studio

مراجعة 23 ديسمبر 2026. حافظنا على استقلال مستودعات الأدوات، وقارنا الوظائف المضمّنة وحدها مع أحدث مراجعاتها؛ لا ينفذ المحرّر أوامر حزم أو شيفرة خارجية تلقائيًا.

| المكوّن | المرجع المثبّت | النتيجة |
| --- | --- | --- |
| نَسَق 0.5.2 | [68e37bdc](https://github.com/LeaderX404/nasaq/tree/68e37bdc05e303c69316fa8b79d48c20db718f53) | `مصادر/نسق.برهان` و`مصادر/تدفق.برهان` متطابقان مع النسخ المضمّنة حرفيًا، مع اعتماد اسم الاستيراد العربي الأصلي. لا تضمين لواجهة Linux أو المدقق الدلالي. |
| حَزْم 0.2.1 | [76ecfc55](https://github.com/LeaderX404/Hazm/tree/76ecfc556403e5b616c502f7568b0b5dc6407ab1) | دوال قارئ القفل الـ13 مطابقة حرفيًا لدوال المستودع الحالي، رغم تغييرات مدير الحزم وتخطيط مصادره. لا تضمين للمثبّت أو مستودع الحزم أو CLI. |
| مَرسوم | [db5ea0d6](https://github.com/LeaderX404/Marsum/tree/db5ea0d6bcca44b02c31d226399457a9349423ac) | المصدر المضمّن نفسه تمامًا (Git blob مطابق). |

تُسجّل مسارات المصادر وبصمات Git في [UPSTREAM](../../UPSTREAM)، وتُثبّت مراجعات العقود في [nasij.component.json](../../nasij.component.json). يراجع اختبار [dependency-provenance](../../tests/dependency-provenance.test.mjs) بصمات Nasaq وMarsum والرخص، وبصمات أجسام دوال Hazm المستخرجة حرفيًا من المراجعة المحددة. لا تُحمّل الاختبارات شيفرة أو حزمًا من الشبكة.

هذه مراجعة مستقلة للمصدر. تبقى معاينة Windows r3 المنشورة ببايتاتها وإشعاراتها التاريخية دون تعديل؛ لا تعني مراجعة الاعتماديات اختبار Windows الفعلي أو إعادة إصدار المثبت.


## موصل LSP المحلي الاختياري (24 ديسمبر)
مرجع خادم [Burhan-LSP 0.1.0-preview](https://github.com/LeaderX404/Burhan-LSP/tree/7e71a350e8910e881199d0c6dcbb0e0a37882f0b) مع [برهان #109](https://github.com/LeaderX404/Burhan/pull/109). لا يُضمّن خادم Linux في المتصفح أو مثبت Windows. الموصل المحلي الجديد يختبر ELF الحقيقي ويعيد نتائج المشروع المربوط إلى لوحة المشكلات. انظر [دليل التشغيل](../../desktop/linux/README.md). بقيت بذرة Wasm نفسها، بما في ذلك المسار المستقل دون اتصال. 

## Native Linux editor (preview)
The native ELF editor and its ELF IDE core do not use the browser, WebView2,
Node, Go, Xlib, dynamically linked libraries or an HTTP server. The window
backend is the byte-exact Burhan-GUI X11 wire/raster provider at the revision
recorded in UPSTREAM, and uses the local OS X11/Xwayland server and Linux
syscalls. The fixed licensed font atlas is part of this preview. The native
compiler build uses the existing Burhan ELF seed and pinned word-core
sources. Xvfb/xdotool are CI-only display tests, not runtime dependencies.
The legacy desktop/browser implementations are retained pending feature and
platform parity; this preview does not replace their packaging or sandbox.
