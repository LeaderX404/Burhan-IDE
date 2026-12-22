import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("dialog runner speaks plain-state v1 to the real bundled Burhan program", async () => {
  const replies = [];
  const staticRoot = new URL("../web/", import.meta.url);
  const originalFetch = globalThis.fetch;
  const originalSelf = globalThis.self;
  globalThis.self = { postMessage: event => replies.push(event) };
  globalThis.fetch = async address => {
    const url = new URL(address);
    assert(url.href.startsWith(staticRoot.href));
    return new Response(await readFile(url));
  };
  try {
    await import("../web/runner.mjs");
    await self.onmessage({ data: { type: "init" } });
    assert.deepEqual(replies.pop(), { kind: "ready" });
    let state = "";
    async function say(action, text) {
      await self.onmessage({ data: { type: "dialog", action, state, text } });
      const reply = replies.pop();
      assert.equal(reply.kind, "dialog", reply.text);
      const output = reply.result;
      assert.equal(typeof output.state, "string");
      assert.doesNotMatch(output.state, /[\r\n]/u);
      state = output.state;
      return output;
    }
    async function approved(text) {
      const proposal = await say("command", text);
      assert.equal(proposal.kind, "confirm");
      assert.equal(proposal.output, "");
      assert.equal(proposal.explicit, "");
      return say("reply", "نعم");
    }
    assert.match((await approved("احسب 3 + 5")).output, /8/u);
    assert.match((await approved("ليكن الاسم أحمد")).output, /تم/u);
    assert.match((await approved("ما هو الاسم؟")).output, /أحمد/u);
    assert.equal((await approved("كرر 3 مرات: اطبع مرحبا")).output.trim(), "مرحبا\nمرحبا\nمرحبا");
    assert.match((await approved("كل إنسان فان. سقراط إنسان.")).output, /سقراط فان/u);

    const typo = await say("command", "اكتوب مرحبا");
    assert.equal(typo.kind, "repair");
    assert.equal((await say("reply", "نعم")).kind, "repair");
    const choice = typo.options.find(item => /اكتب|اطبع/u.test(item.label));
    assert.ok(choice, JSON.stringify(typo.options));
    assert.equal((await say("reply", choice.id)).kind, "confirm");
    assert.match((await say("reply", "نعم")).output, /مرحبا/u);
    await say("reset", "");
    assert.equal((await say("command", "اكتوب مرحبا")).kind, "repair");
    for (let i = 0; i < 2; i++) assert.equal((await say("reply", "لا")).kind, "repair");
    assert.equal((await say("reply", "لا")).kind, "error");

    const repair = await say("command", "اسمي أحمد");
    assert.equal(repair.kind, "repair");
    assert(repair.options.some(item => item.id === "1"));
    assert.equal((await say("reply", "1")).kind, "done");
    assert.match((await approved("ما هو الاسم؟")).output, /أحمد/u);
    await say("reset", "");
    assert(!((await approved("ما هو الاسم؟")).output ?? "").includes("أحمد"));

    // The typed transport does not treat a repair choice as execution consent.
    state = "";
    async function typed(action, text, approvedSource = "", expectedKind = "dialog") {
      await self.onmessage({ data: { type: "dialog-typed", action, state, text, approvedSource } });
      const message = replies.pop();
      assert.equal(message.kind, expectedKind, message.text);
      if (message.kind === "dialog") state = message.result.state;
      return message;
    }
    const proposal = await typed("command", 'احصي الحروف في "سلام"');
    assert.equal(proposal.result.kind, "confirm");
    assert.equal(proposal.result.output, "");
    assert.equal(proposal.result.explicit, "");
    assert.equal(proposal.intent.kind, "preview");
    assert.equal(proposal.intent.requiresConfirmation, true);
    assert.equal(proposal.intent.contract.resultType, "صحيح");
    const source = proposal.intent.contract.source;
    assert(source.length > 0);
    const original = state;
    await typed("reply", "نعم", source + " ", "error");
    await typed("reply", "نعم", "", "error");
    assert.equal(state, original);
    const actual = await typed("reply", "نعم", source);
    assert.equal(actual.result.output, "4");
    assert.equal(actual.result.explicit, source);

    state = "";
    assert.equal((await typed("command", "اسمي أحمد")).result.kind, "repair");
    const name = await typed("reply", "2");
    assert.equal(name.result.kind, "confirm");
    assert.equal(name.result.output, "");
    assert.match(name.intent.contract.source, /اسم_شخصي/u);
    assert.equal((await typed("reply", "لا", name.intent.contract.source)).result.kind, "idle");
    assert.equal((await typed("command", "اسمي أحمد")).result.kind, "repair");
    const chosen = await typed("reply", "2");
    assert.equal((await typed("reply", "نعم", chosen.intent.contract.source)).result.output, "تم.");
    const readName = await typed("command", "من أنا؟");
    assert.equal((await typed("reply", "نعم", readName.intent.contract.source)).result.output, "أحمد");

    state = "";
    assert.equal((await typed("command", 'بلاش تدمجيلي "أ" و "ب"')).result.kind, "idle");
    const negative = await typed("reply", "نعم");
    assert.equal(negative.result.kind, "idle");
    assert.equal(negative.result.output, "");
    assert.equal(negative.intent, undefined);
    // Native transaction authorization, not a JavaScript decision.
    state = "";
    async function transaction(action, text, intent, tokenOverride, capabilityOverride) {
      await self.onmessage({ data: { type: "dialog-transaction", action, state, text,
        approvalToken: tokenOverride ?? intent?.approvalToken ?? "",
        capability: capabilityOverride ?? intent?.contract.effect ?? "" } });
      const message = replies.pop();
      assert.equal(message.kind, "dialog", message.text);
      state = message.result.state;
      return message;
    }
    assert.equal((await transaction("command", "اسمي أحمد")).result.kind, "repair");
    const plan = await transaction("reply", "2");
    assert.equal(plan.result.kind, "confirm");
    assert.equal(plan.intent.contract.effect, "كتابة_جلسة");
    assert(plan.intent.changes.some(change => change.after.includes("أحمد")));
    const pendingState = state;
    assert.equal((await transaction("reply", "نعم", plan.intent, "invalid")).result.kind, "confirm");
    assert.equal(state, pendingState);
    assert.equal((await transaction("reply", "نعم", plan.intent, undefined, "عرض")).result.kind, "confirm");
    assert.equal(state, pendingState);
    assert.equal((await transaction("reply", "نعم", plan.intent)).result.kind, "done");
    const restore = await transaction("command", "تراجع");
    assert.equal(restore.intent.contract.effect, "استعادة_جلسة");
    assert.equal(restore.intent.contract.source, "");
    const undone = await transaction("reply", "نعم", restore.intent);
    assert.equal(undone.result.kind, "done");
    assert.equal(undone.result.explicit, "");
    const checkRead = await transaction("command", "من أنا؟");
    assert.equal((await transaction("reply", "نعم", checkRead.intent)).result.kind, "error");

    // Use the actual sovereign worker/compiler, not just the dialogue reducer.
    const typedRun = { type: "run", name: "typed.burhan", backend: "sovereign",
      mode: "app", files: [], input: "" };
    await self.onmessage({ data: { ...typedRun,
      source: "اجعل س: صحيح = 8\nاطبع_سطر س" } });
    const executed = replies.pop();
    assert.equal(executed.kind, "output", executed.text);
    assert.equal(executed.text.trim(), "8");
    await self.onmessage({ data: { ...typedRun, mode: "check",
      source: 'اجعل س: صحيح = "نص"' } });
    const diagnosed = replies.pop();
    assert.equal(diagnosed.kind, "error");
    assert.match(diagnosed.text, /T002/u);
    await self.onmessage({ data: { ...typedRun,
      source: 'اجعل س: قائمة[قاموس[نص، صحيح]] = [{"س":9}]\nاطبع_سطر س[0]["س"]' } });
    const nested = replies.pop();
    assert.equal(nested.kind, "output", nested.text);
    assert.equal(nested.text.trim(), "9");
    await self.onmessage({ data: { ...typedRun,
      source: 'اجعل أ = [1]\nاجعل ب: قائمة[صحيح] = أ\nأضف(أ، "خطأ")\nاطبع_سطر ب' } });
    const alias = replies.pop();
    assert.equal(alias.kind, "error");
    assert.match(alias.text, /T003/u);



  } finally {
    globalThis.fetch = originalFetch;
    if (originalSelf === undefined) delete globalThis.self;
    else globalThis.self = originalSelf;
  }
});
