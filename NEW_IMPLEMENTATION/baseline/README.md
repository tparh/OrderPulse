# Runtime Baseline (R1–R8) — Blocked Pending Docker Desktop

## Status
**BLOCKED** during Phase 0 execution on 2026-12-18.

## Command Attempted
```powershell
docker info --format "{{.ServerVersion}}"
```

## Error Output
```
error during connect: Get "http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.51/info": open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.
```

## Remaining Steps Once Docker Desktop Is Running
- **R1:** Start Go stack from `ORIGINAL_PROJECT/Order-Management-service---go-Microservices/docker-compose.dev.yml` with fresh placeholder secrets.
- **R2:** Capture `pg_dump --schema-only --no-owner` for `gateway`, `orders`, `payments`, `stock` into `NEW_IMPLEMENTATION/baseline/schema/*.sql`.
- **R3:** Capture Kafka topic/consumer-group descriptions and sample messages with headers into `NEW_IMPLEMENTATION/baseline/kafka/`.
- **R4:** Export Consul catalog into `NEW_IMPLEMENTATION/baseline/consul.json`.
- **R5:** Capture Redis `SCAN`/`TYPE`/`TTL`/`GET` outputs into `NEW_IMPLEMENTATION/baseline/redis/`.
- **R6:** Record full order lifecycle HTTP/gRPC/Kafka/DB exchanges into `NEW_IMPLEMENTATION/baseline/recordings/`.
- **R7:** Export one complete Jaeger trace into `NEW_IMPLEMENTATION/baseline/trace.json`.
- **R8:** Capture local SMTP sink email bodies/subjects into `NEW_IMPLEMENTATION/baseline/mail/`.
