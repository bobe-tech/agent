-- 003_orders — журнал сделок (филов). Источник истины по деньгам; агрегаты positions пересчитываются из completed-ордеров.
CREATE TABLE orders (
    id             BIGINT GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    position_id    BIGINT NOT NULL REFERENCES positions(id),
    pair           varchar(10) NOT NULL,
    side           varchar(5) NOT NULL,
    action         varchar(5) NOT NULL,
    status         varchar(10) NOT NULL DEFAULT 'active',
    status_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    requested_size     numeric(38,18),
    requested_amount   numeric(38,18),
    requested_price    numeric(38,18),
    filled_size      numeric(38,18) NOT NULL DEFAULT 0,
    filled_amount    numeric(38,18) NOT NULL DEFAULT 0,
    filled_price     numeric(38,18),
    tx_id          TEXT,
    params_version INTEGER NOT NULL REFERENCES params(version),
    reason         TEXT
);
CREATE UNIQUE INDEX orders_one_active_per_position ON orders (position_id) WHERE status='active';
CREATE INDEX orders_position_id ON orders (position_id);
CREATE INDEX orders_pair_action ON orders (pair, action);
CREATE INDEX orders_status_at ON orders (status_at);
CREATE UNIQUE INDEX orders_tx_id_unique ON orders (tx_id) WHERE tx_id IS NOT NULL;

COMMENT ON TABLE orders IS 'Журнал сделок (филов). Источник истины по деньгам; агрегаты positions пересчитываются из completed-ордеров.';
COMMENT ON COLUMN orders.id IS 'Идентификатор ордера.';
COMMENT ON COLUMN orders.created_at IS 'Время создания ордера (интента, до свопа).';
COMMENT ON COLUMN orders.position_id IS 'Позиция, к которой относится ордер.';
COMMENT ON COLUMN orders.pair IS 'Торговая пара (денорм. для фильтра без join).';
COMMENT ON COLUMN orders.side IS 'Сторона позиции (денорм.).';
COMMENT ON COLUMN orders.action IS 'open (первая нога) / add (усреднение) / close (закрытие).';
COMMENT ON COLUMN orders.status IS 'active (интент создан) / completed (своп прошёл) / cancelled (не прошёл/отменён).';
COMMENT ON COLUMN orders.status_at IS 'Время последней смены статуса.';
COMMENT ON COLUMN orders.requested_size IS 'Желаемый объём базовой монеты.';
COMMENT ON COLUMN orders.requested_amount IS 'Желаемая сумма USDT.';
COMMENT ON COLUMN orders.requested_price IS 'Желаемая цена.';
COMMENT ON COLUMN orders.filled_size IS 'Фактически исполнено базовой монеты (из чека свопа).';
COMMENT ON COLUMN orders.filled_amount IS 'Фактически исполнено USDT (из чека свопа).';
COMMENT ON COLUMN orders.filled_price IS 'Фактическая цена = filled_amount/filled_size.';
COMMENT ON COLUMN orders.tx_id IS 'Хэш транзакции свопа (null в paper).';
COMMENT ON COLUMN orders.params_version IS 'Версия параметров на момент ордера.';
COMMENT ON COLUMN orders.reason IS 'Для cancelled-ордеров / заметки.';
COMMENT ON INDEX orders_tx_id_unique IS 'Один tx_id — один ордер (защита от двойного fill одной транзакцией). Частичный: только где tx_id не NULL.';
