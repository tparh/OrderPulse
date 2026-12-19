# P7 orders service — complete

## Delivered

- Implemented the PostgreSQL-backed `OrderService`, including stock validation, order creation, lookup, update, and customer/all-order listing.
- Preserved Go’s database-then-publish dual-write ordering and `orders-service-group` lifecycle consumer for `order.paid`, `order.cancelled`, `order.failed`, `order.stock_failed`, and `order.refunded`.
- Preserved Go-to-Node Kafka interoperability by serializing `Item.Price` as a JSON integer for `order.created`; protobuf gRPC continues to use its string int64 representation.

## Evidence

- `npm run build` — passed.
- `npm test` — passed: 17 files, 25 tests.
- `npm run lint` — passed.
- Orders PostgreSQL Testcontainers test — passed.
- Mixed stack: replaced `orders-go` with healthy `orders-node` on port 2000; active Consul service discovery contains one passing Node instance.
- Golden-master parity — four passes, each 24 checks and zero differences (three consecutive pre-restart and one after a controlled `SIGKILL`/restart recovery check).

## Notes

- The first swap exposed Go Kafka JSON compatibility for `Item.Price`: Go expects a JSON number while Node’s protobuf loader represents int64 as a string. The orders Kafka producer now converts that field only at the JSON event boundary.
- Two stale stopped-Go Consul registrations from prior stack activity were removed before final parity so Go callers routed solely to the active Node instance. One test-generated `paid` order left by that stale-routing failure was corrected to `ready` before the clean parity series.
- No frontend source or frontend integration work was performed; that remains P8.

## Next step

Human review gate, then P7 `payments` only.
