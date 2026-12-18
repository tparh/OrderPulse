# Spike S1: Consul + `@grpc/grpc-js`

## Verdict: **PASS**

## What Was Tested
1. **Consul Registration & TTL Heartbeat:** Registered two Node gRPC instances (`spike-stock-1` on `:32001`, `spike-stock-2` on `:32002`) via Consul HTTP API (`PUT /v1/agent/service/register`) with `TTL: "5s"`, `Timeout: "1s"`, `DeregisterCriticalServiceAfter: "10s"`, and a 1s heartbeat loop (`PUT /v1/agent/check/pass/service:<id>`), matching Go `common/discovery/consul/consul.go:30-62`.
2. **Custom `grpc-js` Resolver + Round-Robin:** Registered a custom `consul` resolver via `grpc.experimental.registerResolver('consul', ConsulResolver)` (note: `registerResolver`, `statusOrFromValue`, and `statusOrFromError` live under `grpc.experimental` in `@grpc/grpc-js` `^1.12.6`, not top-level exports) and dialed `consul:///spike-stock` with `loadBalancingConfig: [{ round_robin: {} }]`.
3. **Instance Removal:** Deregistered `spike-stock-1` mid-run; the 500ms resolver poll updated the subchannel set and subsequent RPCs routed cleanly to `node-2` with zero errors.
4. **Go Interoperability:** Discovered the live Go `stock` container registered in Consul (`stock-8198295674562670740` at `stock:2002`) and invoked `api.StockService/GetItems` from Node `@grpc/grpc-js` using `NEW_IMPLEMENTATION/contracts/proto/oms.proto`, receiving the seeded items (`Cheese Burger`, `Potato Chips`).

## Key Findings / Pitfalls for P5 (`packages/discovery`, `packages/grpc-kit`)
- Use `grpc.experimental.registerResolver`, `grpc.experimental.statusOrFromValue`, and `grpc.experimental.statusOrFromError` in `@grpc/grpc-js`.
- `oms.proto` uses PascalCase field names (`Items`, `ID`, `Name`, `Quantity`, `PriceID`, `Price`); `@grpc/proto-loader` preserves them as PascalCase even with `keepCase: false`. In P5, `ts-proto` codegen will generate typed interfaces directly from `oms.proto`.
- **Fallback:** If `grpc.experimental.registerResolver` ever breaks in a future `@grpc/grpc-js` minor release, fall back to Go's own one-shot Consul discovery pattern (`GET /v1/health/service/<name>?passing=true` + random/round-robin selection per dial/call).
