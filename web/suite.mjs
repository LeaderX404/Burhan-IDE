export function formatSuite(results, total, note = "") {
  const count = status => results.filter(result => result.status === status).length;
  const title = `الاختبارات: ${results.length}/${total} · نجح ${count("passed")} · فشل ${count("failed")} · بلا نتيجة ${count("unreported")}`;
  const labels = { passed: "نجح", failed: "فشل", unreported: "لم يعلن نتيجة" };
  const cases = results.map(result => `${labels[result.status]} — ${result.name}` +
    (result.text ? "\n" + excerpt(result.text) : "")).join("\n\n");
  return [title, note, cases].filter(Boolean).join("\n\n");
}

function excerpt(text) {
  const raw = text.trim();
  if (raw.length <= 3000) return raw;
  const failures = raw.split("\n").filter(line => /^\s*(?:فشل|FAIL)\s*:/u.test(line)).join("\n");
  return raw.slice(0, 3000) + "\n[اقتُطعت بقية المخرجات]" + (failures ? "\n" + failures.slice(0, 1000) : "");
}
