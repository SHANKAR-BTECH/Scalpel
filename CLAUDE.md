# Scalpel — working memory (v5)

Pitch: "Stop the money. Spare the innocent. Prove you followed the rules."
Proportional fraud-response (hold/block) decision + lifecycle platform for Indian banks and telcos.
Fictional "SDB Bank" + "Telco-A". Solo student project (Tech Mahindra internship). Submit 28 Dec 2026 (hard deadline 30 Dec).

## Working agreement
- Claude writes the code. The user decides and gives it its human voice: README story, video, notices, taste.
- The user wants speed: just build, and give a 1–2 line summary per task. No demos and no people tests (no outreach possible).
- Ask the user for research only by giving ready-to-paste deep-research prompts.
- Pending research prompts:
  - R1 citation audit, R2 form fields, R3 transaction-level cases (given 23 Nov).
  - R4 RBI final directions (on 1 Dec).
  - R5 held-out cases, names and links only (after the `gate-v1` tag).
- NEVER revive the "Asli Kaun?" idea.

## Spine: every decision card shows Allowed? · Right size? · On time?
- **Allowed:**
  - R0 authority × jurisdiction. HC split on BNSS §106 vs §107:
    - Bombay, Kerala and Delhi: police cannot debit-freeze, so route to a Magistrate (§107).
    - Karnataka: police can.
    - No ruling yet: strict default plus a flag.
  - Cross-state cases: strictest applicable rule wins (design choice).
  - Requisition checker (Allahabad 5-point):
    - DEFECTIVE plus strong own signals → bank-initiated exact hold under RBI, and a memo to the IO;
    - DEFECTIVE plus weak signals → memo only.
- **Right size:** tracing per victim and per hop. Default is pro-rata (rolling charge) because nobody is guilty yet; if the police name the holder as accused, `by_role` applies Re Hallett (own money spent first). Both obey the lowest-balance cap: a later clean credit never refills victim money. Who is a wrongdoer comes from the case record, never from the mule score. Headline KPI: Freeze Ratio = held ÷ traced (1× is right-sized; we quote only our own simulated ratios).
- **On time:** a multi-clock engine with regimes RBI_BANK, MHA_POLICE, NPCI_CHARGEBACK, DIGITAL_SUSPENSION, COURT_ORDER and TRAI_UCC. Clocks are YAML data.

## Gate rules R1–R9
- R1: exact hold ≤ traced.
- R2: whole account only as a last resort (mule ≥0.85, ≥2 signals, officer confirmation).
- R3: the regime's own time limit. Only the RBI_BANK regime (a bank's own hold, RBI draft, in force from 1 Apr 2027) has a 60-day cap. Police holds follow the MHA SOP review clocks; court holds last as ordered.
- R4: <₹50k victim fast restoration, shown unverified (press reports it; R1 didn't find it in the SOP text; the SOP's 90-day lift has no ₹50k limit).
- R5: never block 140/1600/1601 series.
- R6: never block a spoofed displayed number.
- R7: SIM/IMEI block needs ≥2 signals incl. ≥1 telecom.
- R8: shields get an exact hold plus notice only.
- R9: an evidence record is required.

Also: a quash-risk checklist, with citations.

## Assure
- §63 BSA evidence pack (SHA-256 + Merkle root) and an in-browser `/verify` page. Certificate template: docs/templates/bsa-s63-certificate.md (draft, to be checked against the Act's Schedule).
- Fairness report.
- Effective-dated, versioned policies with a rule-change diff.
- Court Replay: 8 dev / 10 held-out, outcome-blind, held-out NOT from rulings seen in the reports.
- A "Where Scalpel loses" page.
- DPDP controls: masking, reveal-with-reason, retention with a legal-hold deferral.

## Constraints
- Money in integer paise.
- IST calendar days; deadlines end 23:59:59.999 IST; Day 0 = event day.
- Fake MSISDN `+91 0XXXX XXXXX`; IMEI prefix `00`.
- Banner "Simulation with fictional data. Not legal advice."
- Watermark "SIMULATION – NOT AN OFFICIAL ORDER".
- Free tiers only.
- Gate and Scorer never read `truth.json`.
- Citations not yet verified are labelled "unverified".

## Stack
- pnpm workspaces; TypeScript.
- `packages/engine` (Vitest, fast-check, zod 4, js-yaml).
- `apps/web`: Next.js, Tailwind, Prisma, Neon, Vercel.
- `pipeline/` (Python: sim + LightGBM/SHAP, capped at 1.5 days).

## Status
- Engine core (23 Nov): money, time, jurisdiction, policy (+YAML), trace, requisition, gate, score, lifecycle, audit, campaign.
- Phase 1 (23 Nov, branch `phase-1-engine`): CI workflow; `restoration` and `fairness` modules; golden cases (`test/golden.test.ts`); every Gate check and request finding lists `unverified` sources. 79 tests green, tsc clean.
- Fix found by golden tests: police-only quash risks (Q5–Q7) now apply only under the MHA_POLICE regime, not after a bank-initiated RBI hold.
- R1–R3 folded in (24 Nov, branch `phase-1-task5-research`): 12 of 15 sources verified; MHA SOP and TRAI corrected but unverified; Kartik Chatur read by Shankar and verified (24 Nov); 15.12x dropped (not found); HC overlay dates are the real ruling dates; NCRP number = 14 digits; real-case golden tests 7–9.
- Phase 2 (23 Nov, branch `phase-2-sim-ai`, plan `docs/superpowers/plans/2026-11-23-phase-2-sim-ai.md`): fake worlds (v1 practice, five v2 test worlds locked before training, noisy v2 variants), `packages/sim-runner` (runs the engine on a world: holds 0/A/B/C + officer's to-do orders), AI = logistic regression (primary) + LightGBM with calibrated mule score and 3 plain reasons, grader + `pipeline/RESULTS.md`, demo world in `pipeline/demo/` (contains the phase 1 story). One command: `cd pipeline && .venv/bin/python -m scalpel_sim.all`. Tests: engine 84, sim-runner 18, pipeline 76.
- Phase 2 result (simulated, under stated assumptions, after the final-review fixes): Scalpel's order beats the warning-sign rule (97.8% vs 87.0% of best possible rescue, v2 pooled, K=10) at drain ratios 1/2/5/10× and both noise levels; it is NEVER ahead of "biggest amount first" (worse in 8 of 24 settings, e.g. K=5: 92.5% vs 94.8%). Two-number headline always shown together: Freeze Ratio + victim money missed. Axe ratio on v2 is our simulated 15.22× (held ÷ real victim money). v1 and v2 are both "too easy" for logistic (v2 AUC 1.00; LightGBM 0.88), so AI numbers are an upper bound. Each hour of delay on a mule: ₹11,644 of real victim money leaves; exact hold's securable amount drops ₹894. 2 of 136 suggested whole freezes on v2 were on innocent accounts.
- Phase 3 (24 Nov, branch `phase-3-proof-screens`, plan `docs/superpowers/plans/2026-11-24-phase-3-proof-screens.md`): static Next.js site in `apps/web` reading only `apps/web/data/demo.json` (written by `scalpel_grade.demo_export`, run at the end of `scalpel_sim.all`). Pages: Headline, Replay (4 lanes: do nothing / whole freeze / exact hold biggest-first / Scalpel), Hold memo (engine badges cite verified sources only, clocks, contest section, demo roles with two-person approval, one A4 page), Who first? (order chart + v3). Cut: portal, Hindi, telco console, login (screens only; rules kept). Split-payment world v3 pre-registered in `pipeline/configs/v3_split.lock`: result +0.3 points over biggest-first, below the +2 pass mark, so "not earned"; biggest-case rule did badly (42.2%). Tests: engine 92, sim-runner 26, pipeline 92, web 23 + Playwright 16.
- Declutter + layout round (26 Dec): graphs redrawn with a key (no 3D or replay inside role pages); Imran answers "Linked / Not linked", defined on the page; one decision form per alert (`AlertDesk`). `e2e/layout.ts` fails the build when text overlaps, is cut or spills.
- Web: `cd apps/web && npx next dev` (or `npx -y pnpm@10.28.0 --filter web dev`); `npx playwright test --trace off` after `npx next build`.
- Python: `pipeline/.venv` via uv (Python 3.12). Only `scalpel_grade` and `scalpel_sim` (world builder) touch truth; the runner refuses world folders with extra files.
- Laptop has no global pnpm: use `npx -y pnpm@10.28.0`.

## Timeline
Plan: `docs/ARCHITECTURE.md` (section 10). Dates are flexible; Shankar prefers moving on when a task is done.
| Date | Milestone |
|---|---|
| 7 Dec | `gate-v1` |
| 16 Dec | MVP |
| 22 Dec | Freeze |
| 28 Dec | Submit |

## Cut order
1. P2 items
2. Hindi
3. Rule diff
4. CAMARA mocks
5. Comparator
