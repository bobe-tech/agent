-- 001_params — версионируемые параметры стратегии на пару (вся конфигурация в config JSONB).
CREATE TABLE params (
    version    INTEGER GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
    pair       varchar(10) NOT NULL,
    is_active  BOOLEAN NOT NULL DEFAULT FALSE,
    source     varchar(20) NOT NULL DEFAULT 'seed',
    reason     TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    config     JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE UNIQUE INDEX params_one_active ON params (pair) WHERE is_active;

COMMENT ON TABLE params IS 'Версионируемые параметры стратегии НА ПАРУ; ровно одна активная версия на пару (вся конфигурация в config JSONB).';
COMMENT ON COLUMN params.version IS 'PK, автоинкремент с 1001 — номер версии параметров (сквозной по всем парам).';
COMMENT ON COLUMN params.pair IS 'Торговая пара версии (напр. ETH/USDT).';
COMMENT ON COLUMN params.is_active IS 'Активная версия для пары — ровно одна на пару (unique-индекс params_one_active).';
COMMENT ON COLUMN params.source IS 'Источник версии: seed | reflection | human | rollback.';
COMMENT ON COLUMN params.reason IS 'Обоснование версии.';
COMMENT ON COLUMN params.created_at IS 'Время создания версии.';
COMMENT ON COLUMN params.config IS 'JSONB-конфигурация стратегии: strategy, side_mode, sizes_usd, tp_mult, adx_lo/hi, avg1_depth_mult_lo/hi, avg2_depth_mult, max_adds, crsi_buy/crsi_sell (на пару), crsi_rsi_period/crsi_streak_period/crsi_rank_period, crsi_prev_max_age_min, hackathon_end.';
