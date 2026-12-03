// @vitest-environment node
/** The 60 typed questions from Plan 3: English, Hinglish and typos. Each gets a record-based answer, or an honest
 *  "can't" with the closest questions. */
import { describe, expect, it } from "vitest";
import { model, W } from "@/lib/server/world";
import { answersFor } from "@/lib/server/ask";
import { understand } from "@/lib/askmatch";
import { aiView } from "@/lib/server/judge";

const m = model();
const c1 = m.cases[0]!;
const mule = m.accounts.get("P01078")!;
const salaried = c1.accounts.map((a) => m.accounts.get(a)!).find((v) => v.a.type === "SALARY" && v.suggested > 0)!;
const build = (v: typeof mule) => {
  const ai = aiView(v, W.now);
  return answersFor(v, c1.id, { choice: ai.suggest, amount: ai.amount }, { now: W.now, network: (ai.network ?? []).map((x) => x.label), clues: ai.clues, clash: ai.clash });
};
const A = build(mule), S = build(salaried);
const payIn = A.find((x) => x.id.startsWith("tx:"))!.id.slice(3);

// [question, expected answer id (null = an honest can't), which account]
const QS: [string, string | null, "A" | "S"][] = [
  ["why", "why", "A"], ["Why?", "why", "A"], ["why this draft", "why", "A"], ["kyun hold kar rahe ho", "why", "A"], ["why hold this one", "why", "A"],
  ["how much should we hold", "amount", "A"], ["kitna paisa hold hoga", "amount", "A"], ["how is the amount worked out", "amount", "A"], ["what is the total", "amount", "A"], ["amout?", "amount", "A"],
  ["who sent the money", "who", "A"], ["paisa kisne bheja", "who", "A"], ["who paid into this account", "who", "A"], ["sender kaun hai", "who", "A"],
  ["when did money come in", "when", "A"], ["paisa kab aaya", "when", "A"], ["what date did it arrive", "when", "A"], ["when was the first payment", "when", "A"],
  ["where did the money go", "out", "A"], ["paisa kahan gaya", "out", "A"], ["where did it go next", "out", "A"], ["was it withdrawn as cash", "out", "A"],
  ["where did the money come from", "path", "A"], ["trace kahan se aaya", "path", "A"], ["show me the trail", "path", "A"],
  [`what is ${payIn}`, `tx:${payIn}`, "A"], [`${payIn}?`, `tx:${payIn}`, "A"], ["what is TP9999999", null, "A"],
  ["is the police request valid", "police", "A"], ["police notice theek hai?", "police", "A"], ["was the magistrate told", "police", "A"], ["polise request ok?", "police", "A"],
  ["what does the mule score say", "score", "A"], ["how confident are you", "sure", "A"], ["mule scroe", "score", "A"],
  ["what would change your mind", "mind", "A"], ["what if I'm wrong about this", "mind", "A"],
  ["why not freeze the whole account", "whole", "A"], ["freeze everything?", "whole", "A"],
  ["who is the holder", "holder", "A"], ["account ka malik kaun hai", "holder", "A"], ["how old is this account", "holder", "A"],
  ["what about the phone", "phone", "A"], ["was the sim swapped", "phone", "A"],
  ["should I hold this", "judge", "A"], ["should i approve", "judge", "A"], ["hold karu ya nahi", "judge", "A"], ["is it right to hold", "judge", "A"],
  ["which victim lost the most", "victims", "A"], ["biggest loss?", "victims", "A"],
  ["what happens if I send it back", "sendback", "A"], ["wapas bhejo toh kya hoga", "sendback", "A"],
  ["what if I don't hold", "nohold", "A"],
  ["is this salary", "salary", "S"], ["is any of this his salry", "salary", "S"], ["tankhwah hai kya", "salary", "S"],
  ["can the holder pay rent", "living", "S"], ["kiraya kaise dega", "living", "S"],
  ["where have you been wrong before", "track", "A"],
  ["what's the weather in Pune", null, "A"],
  ["how sure are you", "sure", "A"], ["what does 2 hops mean", "hops", "A"], ["what is early warning", "early", "A"],
  ["paisa wapas kab milega", "refund", "A"], ["when will victims get their money back", "refund", "A"], ["when does the hold expire", "expire", "A"],
];

describe("Ask Scalpel understands 66 typed questions", () => {
  it("has 66", () => expect(QS.length).toBe(66));
  it("answers each from the record, or says honestly that it can't", () => {
    const wrong: string[] = [];
    for (const [q, want, who] of QS) {
      const r = understand(q, who === "A" ? A : S);
      const got = r.answer?.id ?? null;
      if (got !== want) wrong.push(`${q} → ${got} (want ${want})`);
      if (!r.answer) expect(r.closest.length + (r.note ? 1 : 0)).toBeGreaterThan(0);
    }
    expect(wrong).toEqual([]);
  });
  it("answers cite real record values: no negative minutes, no 'Yes.' opening the police answer", () => {
    for (const x of [...A, ...S]) {
      expect(x.a).not.toMatch(/-\d+ minutes/);
      if (x.id === "police") expect(x.a).not.toMatch(/^Yes\b/);
    }
  });
  it("a 'can't' offers exactly the 3 closest questions", () => {
    const r = understand("tell me a joke", A);
    expect(r.answer).toBeNull();
    expect(r.closest).toHaveLength(3);
  });
});
