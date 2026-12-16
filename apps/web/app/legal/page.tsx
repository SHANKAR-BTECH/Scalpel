/** The law behind Scalpel, stated exactly: what each source says, how strong it is, and what Scalpel does with it.
 *  Every line was checked against the source on 30 Nov 2026. */
const ROWS: { title: string; kind: string; says: string; scalpel: string; href: string; source: string }[] = [
  {
    title: "In Re: Victims of Digital Arrest Related to Forged Documents, Supreme Court, 4 Aug 2026", kind: "Supreme Court interim directions (SMW(Crl) No. 3/2025, 2026 SCC OnLine SC 1532) · binding across India",
    says: "Tells the RBI to formally adopt and circulate, within four weeks, its procedure for temporary debit holds on money or accounts linked to mule activity. Tells every State and UT to run the grievance and money-restoration parts of the MHA SOP of 2 Jan 2026. Says courts hearing frozen-account cases should usually send the holder to that grievance route first. Recovered money should reach victims quickly.",
    scalpel: "Shapes every hold as a temporary hold on the traced amount. Gives the account holder a grievance route (the holder's page, where they can explain and ask for a review). Returns held money to victims on an order through the closing step, which Meera signs.",
    href: "https://www.verdictum.in/amp/supreme-court/digital-arrest-scams-interim-directions-rbi-1619172", source: "Verdictum (order text quoted); SCC Online (10 Aug 2026)",
  },
  {
    title: "MHA SOP for NCRP-CFCFRMS, custody, restoration of money and grievance redressal, 2 Jan 2026", kind: "Government procedure (directions under BNSS), not an Act · text checked 30 Nov 2026; the rules engine still marks it unverified until a person signs it off",
    says: "The bank holds the amount equal to the disputed amount received. If the holder contests the hold and no lawful direction arrives within 90 days, the bank removes the hold after checks, on the holder's request and as the police instruct, after telling the police 15 days before; the police may extend once by 90 days. Below ₹50,000, the police can give the money back to the victim under s.106(3) BNSS with senior approval. The SOP text has no ₹50,000 limit on the 90-day rule, although some press reports say there is.",
    scalpel: "Holds the amount, not the whole balance. Puts a 90-day review on every police-requested hold (the bank decides; it is not automatic), with the 15-day notice and one 90-day extension.",
    href: "https://cdnbbsr.s3waas.gov.in/s3ec03936824c0191953647ec609b4f49b/uploads/2026/06/2026061955.pdf", source: "The SOP itself (Para 9.1, 10.1, Section 11, Annexure I)",
  },
  {
    title: "Ritesh Yadav v Reserve Bank of India, Allahabad High Court, Aug 2026", kind: "High Court judgment (binding in Uttar Pradesh)",
    says: "A lien cannot go beyond the identified disputed amount unless there is material linking the rest to the offence. A blanket notice that names no amount is illegal.",
    scalpel: "Refuses a hold above the traced victims' money; a police request that names no amount goes back to the police.",
    href: "https://www.livelaw.in/high-court/allahabad-high-court/cyber-fraud-allahabad-hc-bank-lien-disputed-amount-mha-sop-545790", source: "LiveLaw (14 Aug 2026)",
  },
  {
    title: "Kartik Yogeshwar Chatur v Union of India, Bombay High Court (Nagpur), Nov 2025", kind: "High Court judgment",
    says: "The police cannot debit-freeze an account under section 106 BNSS; under the reporting system, banks may only place the disputed amount under lien.",
    scalpel: "Holds an amount by default. A whole-account hold needs a very high mule score, two warning signs and the officer's own confirmation.",
    href: "https://www.scconline.com/blog/post/2025/12/01/investigating-agency-cannot-debit-freeze-account-u-s-106-bnss-bom-hc/", source: "SCC Online (1 Dec 2025)",
  },
  {
    title: "State of Karnataka v JAR Gold Retail, Karnataka High Court, Aug 2026", kind: "High Court judgment (the courts are split)",
    says: "The police may debit-freeze under section 106 BNSS without the magistrate's prior approval, but must report to the magistrate straight after.",
    scalpel: "Because the High Courts disagree, it checks the safe thing: whether the magistrate has been told. Supervisors see that line on every police request.",
    href: "https://www.barandbench.com/news/litigation/police-need-not-obtain-court-permission-before-freezing-bank-accounts-karnataka-high-court", source: "Bar & Bench (15 Aug 2026); LiveLaw (12 Aug 2026)",
  },
  {
    title: "RBI draft KYC Amendment Directions, 2026 (temporary debit hold)", kind: "Draft for public comment, not in force",
    says: "Proposes holding only the disputed transaction amount, with a whole-account hold as a last resort. Proposed steps: tell the holder within 1 day; the holder has 20 days to explain; the bank decides within 10 days of a reply, or within 30 days of the hold if no reply comes; the hold ends within 60 days unless an authority orders otherwise. Nodal, pool and escrow accounts are left out, and holds start at ₹1,000. Proposed start date: 1 April 2027.",
    scalpel: "Runs these proposed clocks on a bank-initiated hold and labels them proposed. The hold with its 60-day cap applies only from 1 April 2027, as proposed; before that date such a hold is marked contested.",
    href: "https://newsonair.gov.in/rbi-proposes-framework-to-freeze-only-disputed-transaction-amount-in-suspected-cyber-fraud-cases/", source: "News On AIR (14 Sep 2026); timelines from the draft's Annex III on rbi.org.in",
  },
];

const CLAIMS = [
  "Two-person approval (one person proposes a hold, another approves) is good practice in banks. Scalpel does not claim it is an RBI rule.",
  "FRI is DoT's Financial Fraud Risk Indicator: a risk band on a mobile number that banks can see. Banks here see only that band, never call records.",
  "CEIR is DoT's Central Equipment Identity Register, which blocks a stolen or misused handset on every network. Telco-A asks DoT for it; it cannot block nationally itself.",
  "The 90-day line on Telco-A's watch list is Telco-A's own policy, not a law.",
  "The mule-score model and the rules engine are built and tested on simulated data. They are not a certified fraud system.",
  "Nothing here is legal advice, and no screen is an official order.",
];

export default function Legal() {
  return (
    <div className="mx-auto max-w-[900px]">
      <h1 className="mt-1">The law behind Scalpel</h1>
      <p className="mt-2 muted">What each source says, how strong it is, and what Scalpel does with it. Read against the source on 30 Nov 2026. Where the rules engine still marks a source unverified, its card says so.</p>
      <ol className="mt-5 space-y-4" data-testid="legal-sources">
        {ROWS.map((r) => (
          <li key={r.title} className="card p-4">
            <p className="label">{r.kind}</p>
            <h2 className="mt-1 text-[17px]">{r.title}</h2>
            <p className="mt-2 text-[14px]"><b>What it says:</b> {r.says}</p>
            <p className="mt-1 text-[14px]"><b>What Scalpel does:</b> {r.scalpel}</p>
            <p className="mt-2 text-[12.5px] muted">Source: <a className="link" href={r.href} target="_blank" rel="noreferrer">{r.source}</a></p>
          </li>
        ))}
      </ol>
      <section className="mt-6 card p-4" data-testid="not-claimed">
        <h2>What Scalpel does not claim</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px]">{CLAIMS.map((c) => <li key={c}>{c}</li>)}</ul>
      </section>
    </div>
  );
}
