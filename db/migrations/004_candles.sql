-- 004_candles — свечи OHLCV по парам (наполняет крон refresh-candles); API читает только из БД.
CREATE TABLE candles (
    pair       varchar(10) NOT NULL,
    tf         varchar(5)  NOT NULL,
    ts         BIGINT      NOT NULL,
    open       NUMERIC NOT NULL,
    high       NUMERIC NOT NULL,
    low        NUMERIC NOT NULL,
    close      NUMERIC NOT NULL,
    volume     NUMERIC,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (pair, tf, ts)
);
-- Отдельный индекс на (pair,tf,ts) не нужен — PRIMARY KEY уже его покрывает.

COMMENT ON TABLE candles IS 'Свечи OHLCV по парам/таймфреймам (наполняет крон refresh-candles из GeckoTerminal). API и getMarket читают только отсюда.';
COMMENT ON COLUMN candles.pair IS 'Торговая пара.';
COMMENT ON COLUMN candles.tf IS 'Таймфрейм (1h).';
COMMENT ON COLUMN candles.ts IS 'Unix-секунды UTC времени открытия бара.';
COMMENT ON COLUMN candles.open IS 'Цена открытия.';
COMMENT ON COLUMN candles.high IS 'Максимум.';
COMMENT ON COLUMN candles.low IS 'Минимум.';
COMMENT ON COLUMN candles.close IS 'Цена закрытия.';
COMMENT ON COLUMN candles.volume IS 'Объём (может быть null).';
COMMENT ON COLUMN candles.created_at IS 'Время вставки строки.';
COMMENT ON COLUMN candles.updated_at IS 'Время последнего upsert.';
