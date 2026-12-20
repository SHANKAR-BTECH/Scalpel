import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { store } from "@/lib/server/store";
import { mb } from "@/lib/server/history";
import { userById } from "@/lib/users";
import { when, count } from "@/lib/format";

export default async function KeptItem({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("officer", "supervisor", "auditor", "telco", "admin");
  const id = Number((await params).id);
  const k = Number.isInteger(id) && id > 0 ? await (await store()).keptGet(id) : null;
  if (!k) notFound();
  return (
    <div className="max-w-[900px]">
      <Link href="/history" className="link inline-flex items-center gap-1 text-[13px]"><ChevronLeft size={14} aria-hidden />History</Link>
      <h1 className="mt-2" data-testid="kept-title">{k.title}</h1>
      <p className="mt-1 text-[13.5px] muted">Kept by {userById(k.owner)?.name ?? k.owner} on {when(k.savedAt, true)} · {count(k.lines.length, "steps")} · {mb(k.bytes)}</p>
      {k.note && <p className="mt-3 card p-3 text-[14px]" data-testid="kept-note">{k.note}</p>}
      <section className="mt-4 card p-4">
        <h2>What was done</h2>
        <ol className="mt-2 space-y-2 text-[13.5px]" data-testid="kept-lines">
          {k.lines.map((l, i) => <li key={i}><span className="muted">{when(l.at)}</span><br />{l.text}</li>)}
        </ol>
        <p className="mt-3 break-all mono text-[11.5px] muted">Copied from record #{k.fromSeq}, fingerprint {k.fromHash}. A copy: the record itself may since have been reset.</p>
      </section>
    </div>
  );
}
