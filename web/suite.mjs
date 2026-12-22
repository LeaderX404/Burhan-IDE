// Frame bounded native results without interpreting the test output.
export async function formatSuite(results, total, note, plan) {
  const fields = [String(total), note,
    ...results.flatMap(result => [result.status, result.name, result.text])];
  let marker = "@burhan-suite-field@";
  while (fields.some(field => field.includes(marker))) marker += "@";
  const report = await plan("suite-v1\n" + marker + "\n" + fields.join("\n" + marker + "\n"));
  const match = /^(ok|failed)\n/u.exec(report);
  if (!match) throw new Error("رد تقرير غير صالح من نواة برهان.");
  return { failed: match[1] === "failed", text: report.slice(match[0].length) };
}
