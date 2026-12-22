export function formatSuite(results, total, note = "") {
  const count = status => results.filter(result => result.status === status).length;
  const title = `الاختبارات: ${results.length}/${total} · نجح ${count("passed")} · فشل ${count("failed")} · بلا نتيجة ${count("unreported")}`;
  const labels = { passed: "نجح", failed: "فشل", unreported: "لم يعلن نتيجة" };
  const cases = results.map(result => `${labels[result.status]} — ${result.name}` +
    (result.text ? "\n" + result.text : "")).join("\n\n");
  return [title, note, cases].filter(Boolean).join("\n\n");
}
