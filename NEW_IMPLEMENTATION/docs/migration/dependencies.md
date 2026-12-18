# Dependencies Log

| Package | Version | Where Used | Native Addon? | Reason |
| --- | --- | --- | --- | --- |
| `@grpc/grpc-js` | `^1.12.6` | `tools/golden-master` | No (pure JS) | gRPC client calls in parity harness |
| `@grpc/proto-loader` | `^0.7.13` | `tools/golden-master` | No (pure JS) | Dynamic loading of `oms.proto` for Go↔Node parity |
| `zod` | `^3.24.2` | `contracts` | No (pure JS) | Runtime schema validation of frozen Kafka event & HTTP contracts |
| `typescript` | `^5.9.3` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | TypeScript compiler (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) |
| `@types/node` | `^24.11.1` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | Node.js 24 LTS type definitions |
| `vitest` | `^5.1.2` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | Unit & integration test runner |
| `eslint` | `^10.17.0` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | Static linting across monorepo workspaces |
| `@eslint/js` | `^10.0.1` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | ESLint core JS recommended rules |
| `typescript-eslint` | `^8.76.0` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | TypeScript ESLint rules & parser |
| `prettier` | `^3.10.3` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | Consistent code formatting |
| `eslint-config-prettier` | `^10.2.0` | `NEW_IMPLEMENTATION` (dev) | No (pure JS) | Disables ESLint formatting rules that conflict with Prettier |
