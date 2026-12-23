# المساهمة | Contributing

- افتح قضية واضحة لوصف السلوك المطلوب أو الخطأ، وأرفق مثالًا صغيرًا قابلًا للتشغيل دون بيانات خاصة.
- حافظ على نواة برهان وملفات المصدر، واستخدم الواجهات الخارجية للتوافق مع المنصة فقط. احترم الأسماء الحرفية وامتدادَي `.برهان` و`.burhan` دون تطبيع مسارات المستخدم.
- لا تعدّل مخرجات HTML أو WASM يدويًا: غيّر المصدر وأعد بناء الأصول المتأثرة باستخدام أدوات البناء الموثّقة في README.
- شغّل `node --test tests/*.test.mjs web/core.test.mjs` و`node wasm/bundle.mjs --check` حيث ينطبقان؛ وإذا تغيّرت النواة، شغّل `node wasm/build-ide-core.mjs --check`.
- أرفق نتيجة التأهيل، وميّز المحاكاة وفحص البنية من التشغيل على جهاز Windows فعلي. لا تُعدّل حزم الإصدارات التاريخية.
- المساهمة الأصلية تحت Apache-2.0؛ اذكر مصدر ورخصة أي مكوّن خارجي واحفظ إشعاراته.

For contributions: provide a minimal reproducible issue, preserve exact Unicode paths, regenerate derived assets, report tests and limits, and preserve third-party licensing and notices. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
