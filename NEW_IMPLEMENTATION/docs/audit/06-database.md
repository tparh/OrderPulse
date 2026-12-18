# S6: Database Audit

> **Major Discrepancy vs README [R]:** None of the services use GORM (`gorm.io/gorm`) or `AutoMigrate`. All four PostgreSQL services use `database/sql` with `github.com/lib/pq v1.12.3` and execute `CREATE TABLE IF NOT EXISTS ...` + `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` at startup.

## 1. Gateway (`gateway/store.go:30-55`)
- **Database:** `gateway` (`postgres://postgres:password@localhost:5435/gateway?sslmode=disable`, `gateway/main.go:76`)
- **Table `users`:**
  - `id SERIAL PRIMARY KEY`
  - `email VARCHAR(255) UNIQUE NOT NULL`
  - `password VARCHAR(255) NOT NULL`
  - `name VARCHAR(255) NOT NULL`
  - `role VARCHAR(50) NOT NULL DEFAULT 'customer'`
  - `is_verified BOOLEAN DEFAULT TRUE`
  - `email_verified_at TIMESTAMPTZ DEFAULT NOW()`
  - `provider VARCHAR(50) DEFAULT 'local'`
  - `provider_id VARCHAR(255)`
  - `avatar_url VARCHAR(500)`

## 2. Orders (`orders/store.go:30-43`)
- **Database:** `orders` (`postgres://postgres:password@localhost:5433/orders?sslmode=disable`, `orders/main.go:88`)
- **Table `orders`:** *(No separate `order_items` table!)*
  - `id SERIAL PRIMARY KEY`
  - `customer_id VARCHAR(255) NOT NULL`
  - `status VARCHAR(255) NOT NULL`
  - `payment_link VARCHAR(255)`
  - `items JSONB`
- **Update semantics (`orders/store.go:80-88`):** `payment_link` and `status` are updated conditionally only when non-empty (`CASE WHEN $1 != '' THEN $1 ELSE ... END`).

## 3. Payments (`payments/store.go:34-44`)
- **Database:** `payments` (`postgres://postgres:password@localhost:5434/payments?sslmode=disable`, `payments/main.go:49`)
- **Table `processed_events`:** *(No `payments` table!)*
  - `event_id VARCHAR(255) PRIMARY KEY`
  - `created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`

## 4. Stock (`stock/store.go:34-73`)
- **Database:** `stock` (`postgres://postgres:password@localhost:5436/stock?sslmode=disable`, `stock/main.go:29`)
- **Table `stock_items`:** *(Not `items` as README claimed)*
  - `id VARCHAR(64) PRIMARY KEY`
  - `name VARCHAR(255) NOT NULL`
  - `quantity INT NOT NULL CHECK (quantity >= 0)`
  - `price_id VARCHAR(128) NOT NULL DEFAULT ''`
  - `price BIGINT NOT NULL DEFAULT 9900` *(minor units / paise, integer)*
  - `created_at TIMESTAMPTZ DEFAULT NOW()`
  - `updated_at TIMESTAMPTZ DEFAULT NOW()`
- **Seed Data (`stock/store.go:50-70`):** Seeds `'1'` (Cheese Burger, qty 20, price 19900), `'2'` (Potato Chips, qty 10, price 9900), `'3'` (Parmesan Truffle Fries, qty 15, price 14900) if table is empty.
- **Locking Strategy (`stock/store.go:164-187`):** Uses `sql.LevelReadCommitted` transaction with atomic conditional `UPDATE stock_items SET quantity = quantity - $1, updated_at = NOW() WHERE id = $2 AND quantity >= $1` and checks `RowsAffected() == 0` (NOT `SELECT ... FOR UPDATE`).
- **Fallback (`stock/store.go:332-342`):** Falls back to `MemoryStore` if Postgres connection fails.
