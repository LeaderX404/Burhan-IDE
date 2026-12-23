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
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSelf === undefined) delete globalThis.self;
    else globalThis.self = originalSelf;
  }
});
