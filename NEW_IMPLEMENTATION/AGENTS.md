# AGENTS.md: STRATUM Go → Node.js/TypeScript migration constitution

> Workspace note: Per human decision D5, the Node.js/TypeScript migration lives in `NEW_IMPLEMENTATION/` (alongside `NEW_IMPLEMENTATION/frontend/`), and the original Go codebase in `ORIGINAL_PROJECT/Order-Management-service---go-Microservices/` is strictly read-only.

## 1. Mission

Rebuild the Go microservices application in this repository as Node.js + TypeScript, **changing the implementation technology only**. Keep every microservice, endpoint, gRPC contract, Kafka topic and event, database responsibility, authentication feature, payment integration, notification, frontend capability and infrastructure component functionally equivalent. The original Go code is the source of truth. The full plan is in `NEW_IMPLEMENTATION/docs/migration/PLAN.md`; follow it. This file wins over any conflicting instruction in a prompt unless the human explicitly overrides it in writing in `NEW_IMPLEMENTATION/docs/migration/decisions.md`.

## 2. Evidence rules (anti-fabrication)

1. Evidence hierarchy: runtime behaviour > Go source > README. Cite `path:line` or a saved command output for every claim about the original.
2. Never invent missing details. If something cannot be determined, write `UNKNOWN`, record it in `NEW_IMPLEMENTATION/docs/audit/16-discrepancies.md`, and ask.
3. Tag claims in documentation as VERIFIED (with citation), CLAIM (unverified), or UNKNOWN.
4. Never mark anything complete without saved evidence: test output, a diff report, or a recorded run. "The server starts" is not evidence of completion.
5. If something cannot be done, document the exact blocker (what was tried, error output, options). Never pretend it works and never silently skip a feature.

## 3. Hard prohibitions

- Never delete, edit, reformat or move any file outside `NEW_IMPLEMENTATION/` (except adding to `.gitignore` if approved). The Go tree in `ORIGINAL_PROJECT/` is read-only reference. A guard script enforces this; do not bypass it.
- Never merge services, add new microservices, or replace Kafka or gRPC communication with REST.
- Never share a database between services; never query another service's database.
- Never modify the `.proto` file (checksum-protected), Kafka topic names, event payload shapes, REST routes or response shapes, column names or types.
- Never use mocks or stubs in place of real integrations in runtime code. Test doubles are allowed only inside automated tests. Any dev-only mode that exists in the original (Dev Sandbox login, payment mock) is handled strictly per `decisions.md` D1; if D1 is unanswered, stop and ask.
- Never hardcode credentials. Never copy secret values from the README, `.env` files or git history. Only `.env.example` with placeholders is committed. Never log secrets, tokens, OTPs, passwords or payment secrets.
- Never run destructive commands (`rm -rf` outside build directories, `docker volume prune`, `docker system prune`, `git reset --hard`, force pushes) without explicit human approval.
- Never implement a Category B change (Section 6) without recorded approval.
- Never disable, skip or weaken a test to make it pass.

## 3a. Session protocol

**Start of every session:** read this file, `NEW_IMPLEMENTATION/docs/migration/PLAN.md`, `NEW_IMPLEMENTATION/docs/migration/decisions.md`, `NEW_IMPLEMENTATION/MIGRATION_STATE.md`, and the feature inventory. State in one paragraph where the project stands and which phase you are executing. Do only that phase. **During work:** small steps; run tests after each step; commit after each green step with a conventional message; update `MIGRATION_STATE.md` and inventory rows in the same commit; also update the gitignored root study guide `project_analysis.md` whenever services, APIs, workflows, or migration status change (never commit or stage `project_analysis.md`). **End of every session:** run the phase acceptance checks; write results to `NEW_IMPLEMENTATION/docs/migration/phase-reports/<phase>.md` (what was done, evidence links, failures, open questions, Category A/B items, next steps); tag the commit only if acceptance passes; make a `git bundle` backup; stop.

## 4. Contracts

- **gRPC:** `NEW_IMPLEMENTATION/contracts/proto/oms.proto` is a byte-for-byte copy of the original with a checksum test. Keep `package api;`. Same service names, RPC names, message names, field numbers and types. Same status codes for the same errors.
- **Kafka:** same topic names, key choice, header names, JSON field names, casing, number and timestamp formats, consumer group IDs, start-offset behaviour and commit semantics. Derive schemas from captured messages, not imagination. Match the producer partitioner to the original. Consumers tolerate unknown fields.
- **HTTP:** same routes, methods, status codes, response bodies and error shape, CORS and auth behaviour. The frontend must work unmodified.
- **Database:** Node services attach to the same schemas the Go services created. Introspect; do not redesign. Do not run migrations from Node services while any Go service still owns the schema. Only additive service-local tables (`processed_events`, `outbox`) are permitted.
- Any suspected contract change: stop, document the compatibility impact, ask.

## 5. Technology decisions

Node.js: the Active LTS line verified at nodejs.org at the start of P3, recorded in `decisions.md`. TypeScript strict. Express (current major), Zod, `@grpc/grpc-js` with generated types, Kafka client per the P4 spike (S2), database layer per spike S3, `ioredis`, OpenTelemetry SDK, `pino`, Vitest, Testcontainers, Playwright. Before adding any dependency: check it is maintained (recent releases), pin an exact version for anything with native code, and record it in `NEW_IMPLEMENTATION/docs/migration/dependencies.md` with the reason. No dependency that is not needed.

## 6. Change classification

- **Category A:** invisible to clients and other services; no change to contracts, auth rules, business outcomes or happy-path behaviour; may improve failure-path robustness. Allowed, but logged in `NEW_IMPLEMENTATION/docs/migration/category-a-log.md`, usually in P9.
- **Category B:** changes a contract, authorization rule, business outcome or documented behaviour (including stricter validation than the original and any security behaviour change). **Forbidden until approved.** Log in `NEW_IMPLEMENTATION/docs/migration/category-b-decisions.md` with: what, why, impact on API/events/data/frontend, options, recommendation.
- When unsure which category applies, treat it as B.

## 7. Code standards

TypeScript `strict`, `noUncheckedIndexedAccess`, no unjustified `any`. Layering per service: `transport` (HTTP, gRPC, Kafka handlers) → `domain` (rules) → `infra` (DB, Redis, clients). Validate environment at startup with Zod and fail fast. Structured JSON logging with redaction and trace correlation. Typed domain errors mapped to the same HTTP and gRPC codes the original produced. Every outbound call has a timeout or deadline. Consumers: process then commit, bounded concurrency, idempotent. Graceful shutdown in this order: Consul deregistration, stop accepting work, drain consumers and commit, flush producers, close DB and Redis, flush telemetry. Money is never a JavaScript float. Every migrated function carries a traceability comment: `// Go: <path>:<line> | Inventory: <ID>`.

## 8. Definition of "complete" for a service

All its inventory rows are `PARITY_PASSED`; unit, integration, contract and parity tests pass; the **swap test** passes in the mixed stack (Node container replaces the Go container, parity suite and frontend smoke test green); failure injection shows no lost or double-applied business effect; documentation for the service is written; the phase report links the evidence.

## 9. Stop-and-ask conditions

Stop and ask the human when: a decision in `decisions.md` is unanswered; a contract change appears necessary; a test cannot pass without weakening it; the Go behaviour is ambiguous; a spike fails; a required secret or account is missing; a phase has taken twice its expected effort; you are about to run a destructive command; or you find evidence that contradicts this plan or the README.

## 10. Phase roadmap

P0 audit and runtime baseline → P1 parity harness → P2 contracts freeze → P3 monorepo foundation → P4 risk spikes S1 to S5 → P5 shared packages → P6 infrastructure and Docker → P7 service swaps in order stock, cart, orders, payments, kitchen, notification, gateway (verify order against the audited dependency map) → P8 frontend integration → P9 observability and hardening → P10 full-Node verification → P11 documentation and release. Current phase is recorded in `MIGRATION_STATE.md`. Do not start a phase before its predecessor's acceptance is recorded and the human has approved at gates.
