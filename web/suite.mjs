// Tests are independent programs. Only an explicit pass marker counts as a pass.
export function discoverTests(files) {
  return files.filter(({ name }) => {
    const base = name.split("/").at(-1);
    return /^(?:اختبار|test)(?:[_-].+)?\.burhan$/u.test(base) || /.+\.test\.burhan$/u.test(base);
  }).slice().sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

export function classifyTest(response) {
  const raw = (typeof response.text === "string" ? response.text : "").trim();
  const passed = (raw.match(/^\s*(?:نجح|PASS)\s*:/gmu) || []).length;
  const failed = (raw.match(/^\s*(?:فشل|FAIL)\s*:/gmu) || []).length;
  const status = response.kind !== "output" || failed ? "failed" : passed ? "passed" : "unreported";
  const diagnostics = raw.split("\n").filter(line => /^\s*(?:فشل|FAIL)\s*:/u.test(line)).join("\n");
  const preview = raw.slice(0, 3000);
  const text = raw.length <= 3000 ? raw
    : preview + "\n[اقتُطعت بقية المخرجات]" + (diagnostics ? "\n" + diagnostics.slice(0, 1000) : "");
  return { status, passed, failed, text };
}

export function formatSuite(results, total, note = "") {
  const count = status => results.filter(result => result.status === status).length;
  const title = `الاختبارات: ${results.length}/${total} · نجح ${count("passed")} · فشل ${count("failed")} · بلا نتيجة ${count("unreported")}`;
  const labels = { passed: "نجح", failed: "فشل", unreported: "لم يعلن نتيجة" };
  const cases = results.map(result => `${labels[result.status]} — ${result.name}` +
    (result.text ? "\n" + result.text : "")).join("\n\n");
  return [title, note, cases].filter(Boolean).join("\n\n");
}
