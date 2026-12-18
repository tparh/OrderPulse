# Dependencies Log

| Package | Version | Where Used | Native Addon? | Reason |
| --- | --- | --- | --- | --- |
| `@grpc/grpc-js` | `^1.12.6` | `tools/golden-master` | No (pure JS) | gRPC client calls in parity harness |
| `@grpc/proto-loader` | `^0.7.13` | `tools/golden-master` | No (pure JS) | Dynamic loading of `oms.proto` for Go↔Node parity |
| `zod` | `^3.24.2` | `contracts` | No (pure JS) | Runtime schema validation of frozen Kafka event & HTTP contracts |
