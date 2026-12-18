# Spike S5: Go↔Node JWT & bcrypt Cross-Verification

## Verdict: **PASS**

## What Was Tested
1. **Go → Node JWT (HS256):** Verified the real Go-issued `AccessToken` and `RefreshToken` captured in `NEW_IMPLEMENTATION/baseline/kafka/sample-messages.txt` (line 8, signed with `baseline_placeholder_jwt_secret_key_for_p0_only`) using both `jose` (`jwtVerify`) and `jsonwebtoken` (`jwt.verify`). Confirmed exact `CustomClaims` (`customer_id`, `role`, `token_type`, `exp`, `nbf`, `iat`).
2. **Node → Node/Go JWT (HS256):** Signed a fresh token with `jose.SignJWT` using identical header (`alg: HS256, typ: JWT`) and `CustomClaims` shape, and verified it with `jsonwebtoken`.
3. **bcrypt Cost-10 Compatibility:** Cross-verified `$2a$10$` (Go `golang.org/x/crypto/bcrypt` prefix) and `$2b$10$` hashes between native `bcrypt` and pure-JS `bcryptjs`.

## Key Findings / Pitfalls for P5 (`packages/auth`)
- Use `jose` for JWT signing/verification (pure JS, standard Web Crypto, TypeScript-native) and `bcrypt` (with `bcryptjs` as pure-JS fallback if native build issues arise; both verified `$2a$10$` and `$2b$10$` identically).
- **Fallback:** `jsonwebtoken` + `bcryptjs`.
