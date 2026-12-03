-- ============================================================================
-- Vise Protocol — Production PostgreSQL 16 + TimescaleDB Schema
-- Compatible with Ponder Event Indexer (Mainnet / Unichain / Base)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS timescaledb;

-- 1. Registered Uniswap v4 Pools with ViseHook
CREATE TABLE IF NOT EXISTS pools (
    pool_id             VARCHAR(66) PRIMARY KEY,
    chain_id            INTEGER NOT NULL,
    ens_name            VARCHAR(255) UNIQUE NOT NULL,
    hook_address        VARCHAR(42) NOT NULL,
    base_currency       VARCHAR(42) NOT NULL,
    quote_currency      VARCHAR(42) NOT NULL,
    quote_is_currency1  BOOLEAN NOT NULL,
    base_symbol         VARCHAR(16) NOT NULL,
    quote_symbol        VARCHAR(16) NOT NULL,
    base_decimals       SMALLINT NOT NULL,
    quote_decimals      SMALLINT NOT NULL,
    fee_tier            INTEGER NOT NULL,
    tick_spacing        INTEGER NOT NULL,
    twap_window_sec     INTEGER NOT NULL,
    min_sigma_x18       NUMERIC(38, 0) NOT NULL,
    min_premium_quote   NUMERIC(38, 0) NOT NULL,
    current_tick        INTEGER NOT NULL,
    twap_tick           INTEGER NOT NULL,
    ewma_vol_x18        NUMERIC(38, 0) NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. LP Out-of-Range Liquidity Slots
CREATE TABLE IF NOT EXISTS liquidity_slots (
    slot_id               BIGINT PRIMARY KEY,
    pool_id               VARCHAR(66) NOT NULL REFERENCES pools(pool_id),
    lp_owner              VARCHAR(42) NOT NULL,
    tick_lower            INTEGER NOT NULL,
    tick_upper            INTEGER NOT NULL,
    strike_tick           INTEGER NOT NULL,
    strike_price_quote    NUMERIC(36, 18) NOT NULL,
    liquidity             NUMERIC(38, 0) NOT NULL,
    option_side           VARCHAR(4) NOT NULL CHECK (option_side IN ('CALL', 'PUT')),
    is_locked             BOOLEAN NOT NULL DEFAULT FALSE,
    active_option_id      BIGINT,
    total_premium_earned  NUMERIC(38, 0) NOT NULL DEFAULT 0, -- Always in quote_currency
    status                VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'WITHDRAWN')),
    created_tx_hash       VARCHAR(66) NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_slots_pool_avail
    ON liquidity_slots (pool_id, is_locked, option_side)
    WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_slots_lp_owner
    ON liquidity_slots (lp_owner, status);

-- 3. 0DTE Option Positions
CREATE TABLE IF NOT EXISTS options (
    option_id             BIGINT PRIMARY KEY,
    slot_id               BIGINT NOT NULL REFERENCES liquidity_slots(slot_id),
    pool_id               VARCHAR(66) NOT NULL REFERENCES pools(pool_id),
    buyer_address         VARCHAR(42) NOT NULL,
    buyer_ens_node        VARCHAR(66),
    buyer_ens_name        VARCHAR(255),
    option_type           VARCHAR(4) NOT NULL CHECK (option_type IN ('CALL', 'PUT')),
    strike_tick           INTEGER NOT NULL,
    collateral_currency   VARCHAR(42) NOT NULL,
    collateral_amount     NUMERIC(38, 0) NOT NULL,
    premium_paid_quote    NUMERIC(38, 0) NOT NULL,
    lp_premium_share      NUMERIC(38, 0) NOT NULL,
    protocol_fee          NUMERIC(38, 0) NOT NULL,
    keeper_bounty         NUMERIC(38, 0) NOT NULL,
    settle_in_quote       BOOLEAN NOT NULL DEFAULT FALSE,
    created_at            TIMESTAMPTZ NOT NULL,
    expiry_at             TIMESTAMPTZ NOT NULL,
    status                VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SETTLED_ITM', 'SETTLED_OTM')),
    settlement_twap_tick  INTEGER,
    buyer_payoff          NUMERIC(38, 0),
    lp_return             NUMERIC(38, 0),
    settled_by            VARCHAR(42),
    buy_tx_hash           VARCHAR(66) NOT NULL,
    settle_tx_hash        VARCHAR(66),
    settled_at            TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_options_expiry_active
    ON options (expiry_at ASC)
    WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_options_buyer
    ON options (buyer_address, created_at DESC);

-- 4. ENSv2 Agent Registry & Policy Cache
CREATE TABLE IF NOT EXISTS agent_identities (
    ens_node              VARCHAR(66) PRIMARY KEY,
    ens_name              VARCHAR(255) UNIQUE NOT NULL,
    owner_address         VARCHAR(42) NOT NULL,
    agent_wallet          VARCHAR(42) NOT NULL,
    erc8004_registry_ref  TEXT,
    mcp_endpoint          TEXT,
    max_premium_usd       NUMERIC(18, 2),
    ensip31_preference    TEXT,
    total_hedges          INTEGER NOT NULL DEFAULT 0,
    total_premium_usd     NUMERIC(24, 2) NOT NULL DEFAULT 0,
    last_synced_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. TimescaleDB Hypertable: Volatility & Liquidity Telemetry
CREATE TABLE IF NOT EXISTS pool_telemetry (
    time                  TIMESTAMPTZ NOT NULL,
    pool_id               VARCHAR(66) NOT NULL,
    spot_tick             INTEGER NOT NULL,
    twap_tick             INTEGER NOT NULL,
    ewma_vol_x18          NUMERIC(38, 0) NOT NULL,
    locked_liquidity      NUMERIC(38, 0) NOT NULL,
    available_oor_slots   INTEGER NOT NULL DEFAULT 0
);

SELECT create_hypertable('pool_telemetry', 'time', if_not_exists => TRUE);

CREATE INDEX IF NOT EXISTS idx_telemetry_pool_time
    ON pool_telemetry (pool_id, time DESC);
