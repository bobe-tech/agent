-- 005_decisions — журнал торговых решений алготрейдинга (детерминированный, без полей LLM).
CREATE TABLE decisions (
    id             BIGINT GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    pair           varchar(10) NOT NULL,
    ts             TIMESTAMPTZ NOT NULL,
    action         varchar(12) NOT NULL,
    reason         TEXT,
    features       JSONB NOT NULL,
    bid            numeric(38,18),
    ask            numeric(38,18),
    position_id    BIGINT REFERENCES positions(id)
);
CREATE INDEX decisions_pair_ts ON decisions (pair, ts);

COMMENT ON TABLE decisions IS 'Журнал торговых решений алготрейдинга (на каждую свечу): действие, причина, снимок признаков, котировка.';
COMMENT ON COLUMN decisions.id IS 'Идентификатор записи журнала.';
COMMENT ON COLUMN decisions.created_at IS 'Время записи строки в журнал.';
COMMENT ON COLUMN decisions.pair IS 'Торговая пара, например ETH/USDT.';
COMMENT ON COLUMN decisions.ts IS 'Время тика (момент решения стратегии).';
COMMENT ON COLUMN decisions.action IS 'Действие решения: OPEN_LONG/ADD/CLOSE/HOLD.';
COMMENT ON COLUMN decisions.reason IS 'Причина решения (свободный текст).';
COMMENT ON COLUMN decisions.features IS 'Снимок признаков стратегии на момент решения.';
COMMENT ON COLUMN decisions.bid IS 'Котировка продажи (bid) на момент решения.';
COMMENT ON COLUMN decisions.ask IS 'Котировка покупки (ask) на момент решения.';
COMMENT ON COLUMN decisions.position_id IS 'Позиция, к которой относится решение (null для HOLD без позиции).';
