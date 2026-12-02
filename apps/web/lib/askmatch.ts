/**
 * Ask Scalpel's question reader (rule-based, runs in the browser). It works out what is asked (why, who, when, how
 * much, where, should I, what if) and what it is about (a payment id, a person, the salary, the police request, the
 * phone), forgives typos against the record's own words, and reads common Hinglish words. Then it picks the answer
 * the server worked out from the record. It never writes an answer itself.
 */
export interface AskAnswer { id: string; q: string; keys: string[]; a: string; intent?: Intent[]; hidden?: boolean }
export type Intent = "why" | "who" | "when" | "much" | "where" | "should" | "whatif" | "what";

/** Hinglish words to their meaning ("" = a filler word, dropped). */
const HINGLISH: Record<string, string> = {
  kahan: "where", kaha: "where", kidhar: "where", kitna: "how much", kitne: "how much", kitni: "how much",
  paisa: "money", paise: "money", paison: "money", rupaye: "money", rupay: "money", kyun: "why", kyu: "why", kyon: "why", kiu: "why",
  kaun: "who", kisne: "who sent", kiska: "whose", kiski: "whose", kab: "when", kya: "what", gaya: "went", gaye: "went", gya: "went",
  aaya: "came", aya: "came", aaye: "came", bhejo: "send", bheja: "sent", bhejna: "send", wapas: "back", vapas: "back", milega: "get", milegi: "get", milenge: "get", lautega: "back", rok: "hold",
  roko: "hold", rokna: "hold", rokun: "hold", chahiye: "should", karun: "should", karu: "should", sahi: "right", galat: "wrong",
  tankhwah: "salary", pagaar: "salary", khata: "account", malik: "holder", agar: "if", kiraya: "rent", ghar: "rent", kharcha: "bills",
  hai: "", ka: "", ki: "", ke: "", ko: "", se: "", ne: "", mein: "", toh: "", yeh: "", ye: "", hua: "", tha: "", ho: "", bhai: "",
};

/** Question words that alone say little about what is asked: they count half (unless the question is that short). */
const WEAK = new Set(["how", "who", "why", "what", "where", "when", "if", "only", "all", "own", "from", "out", "after", "number", "full", "time", "money", "account", "this", "hold", "freeze"]);
/** Everyday words never "corrected" into a record word ("account" is not a typo of "amount"). */
const COMMON = new Set(["account", "accounts", "money", "about", "there", "their", "these", "those", "which", "would", "could", "should", "after", "before", "other",
  "holder", "payment", "payments", "today", "really", "please", "think", "right", "wrong", "still", "every", "where", "when", "what", "have", "been", "does",
  "with", "from", "that", "your", "will", "just", "them", "they", "then", "than", "into", "some", "more", "most", "much", "many", "also", "only", "over", "here",
  "like", "this", "first", "last", "show", "tell", "know", "need", "want", "give", "take", "make", "open", "case", "bank", "nahi", "kaise", "dega", "theek"]);

const PAY_ID = /\b([a-z]{2,4}\d{4,})\b/i;

/** The words of a question, lower case, Hinglish read as English. */
export function wordsOf(q: string): string[] {
  return q.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9₹\s]/g, " ").split(/\s+/).filter(Boolean)
    .flatMap((w) => (w in HINGLISH ? HINGLISH[w]!.split(" ") : [w])).filter(Boolean);
}

/** What is asked, from the question words. */
export function intentOf(words: string[]): Intent | null {
  const s = ` ${words.join(" ")} `;
  if (/ how much | how many | amount | total /.test(s)) return "much";
  if (/ (should|shall|must) (i|we) | do i | can i (hold|approve|agree|release|send)| is it (right|ok|safe)| approve\b| ok to /.test(s)) return "should";
  if (/ what if | if i | what happens | happens if | what would happen /.test(s)) return "whatif";
  if (/ why /.test(s)) return "why";
  if (/ who | whose /.test(s)) return "who";
  if (/ when | what time | what date | date /.test(s)) return "when";
  if (/ where /.test(s)) return "where";
  if (/ what /.test(s)) return "what";
  return null;
}

function edits(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
  }
  return d[a.length]![b.length]!;
}

/** A typo fixed against the record's own words ("salry" → "salary"), or the word as it was. */
export function fixWord(w: string, vocab: Set<string>): string {
  if (vocab.has(w) || COMMON.has(w) || w.length < 4 || /\d/.test(w)) return w;
  const limit = w.length >= 7 ? 2 : 1;
  let best = w, top = limit + 1;
  for (const v of vocab) {
    if (v[0] !== w[0] || v.length < 4) continue;
    const e = edits(w, v);
    if (e < top) { best = v; top = e; }
  }
  return best;
}

/** A topic word (phone, salary, police, rent…) counts 2, a bare question word 0.5, and what is asked (why, who,
 *  when…) adds 1 to answers of that kind. An answer needs at least one word of its own, so "what is the weather"
 *  never matches on "what" alone. */
function scoreOf(x: AskAnswer, words: string[], intent: Intent | null, short: boolean): number {
  const hits = x.keys.filter((k) => words.some((w) => w === k || (k.length >= 4 && w.startsWith(k)) || (w.length >= 5 && k.startsWith(w))))
    .reduce((t, k) => t + (WEAK.has(k) && !short ? 0.5 : 2), 0);
  if (hits === 0) return 0;
  return hits + (intent && x.intent?.includes(intent) ? 1 : 0);
}

export interface Match { answer: AskAnswer | null; closest: AskAnswer[]; note?: string }

/** The answer to a typed question, or an honest "can't" with the 3 closest questions. */
export function understand(question: string, answers: AskAnswer[]): Match {
  const vocab = new Set(answers.flatMap((x) => x.keys.flatMap((k) => k.split(/\s+/))));
  const raw = wordsOf(question);
  const words = raw.map((w) => fixWord(w, vocab));
  const intent = intentOf(words);
  const short = words.length <= 2;
  // A payment id named in the question decides it.
  const pid = question.match(PAY_ID)?.[1]?.toLowerCase();
  if (pid) {
    const hit = answers.find((x) => x.keys.includes(pid));
    if (hit) return { answer: hit, closest: [] };
    return { answer: null, closest: [], note: `${pid.toUpperCase()} is not a payment in this account's record.` };
  }
  let best: AskAnswer | null = null, top = 0;
  const ranked: { x: AskAnswer; s: number }[] = [];
  for (const x of answers) {
    const s = scoreOf(x, words, intent, short);
    ranked.push({ x, s });
    if (s > top) { best = x; top = s; }
  }
  if (top >= 1.5 && best) return { answer: best, closest: [] };
  const closest = ranked.filter((r) => !r.x.hidden && r.s > 0).sort((a, b) => b.s - a.s).map((r) => r.x);
  const fill = answers.filter((x) => !x.hidden && !closest.includes(x));
  return { answer: null, closest: [...closest, ...fill].slice(0, 3) };
}

/** Back-compatible: just the answer, or null. */
export function matchAnswer(question: string, answers: AskAnswer[]): AskAnswer | null {
  return understand(question, answers).answer;
}
