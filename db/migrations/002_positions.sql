-- 002_positions — торговые позиции (агрегат филов из orders). Одна active LONG и одна active SHORT на пару.
CREATE TABLE positions (
    id                BIGINT GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    pair              varchar(10) NOT NULL,
    side              varchar(5) NOT NULL,
    status            varchar(10) NOT NULL DEFAULT 'active',
    status_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    opened_size       numeric(38,18),
    opened_amount     numeric(38,18) NOT NULL,
    opened_price      numeric(38,18),
    closed_size       numeric(38,18),
    closed_amount     numeric(38,18),
    closed_price      numeric(38,18),
    realized_pnl_usd  numeric(38,18),
    realized_pnl_pct  numeric(12,6),
    reason            TEXT,
    force_closed      BOOLEAN NOT NULL DEFAULT FALSE,
    regime_at_entry   varchar(12),
    features_at_entry JSONB,
    expected_move_pct numeric(12,6),
    params_version    INTEGER NOT NULL REFERENCES params(version),
    error             BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX positions_one_active_per_side ON positions (pair, side) WHERE status='active';
CREATE INDEX positions_pair_status ON positions (pair, status);
CREATE INDEX positions_status_at ON positions (status_at);

COMMENT ON TABLE positions IS 'Торговые позиции (агрегат филов из orders). Одна active LONG и одна active SHORT на пару.';
COMMENT ON COLUMN positions.id IS 'Идентификатор позиции.';
COMMENT ON COLUMN positions.created_at IS 'Время открытия позиции (первый ордер).';
COMMENT ON COLUMN positions.pair IS 'Торговая пара, напр. ETH/USDT.';
COMMENT ON COLUMN positions.side IS 'Направление: LONG/SHORT (сейчас торгуем только LONG).';
COMMENT ON COLUMN positions.status IS 'active (открыта) / completed (закрыта полностью) / cancelled (отменена/ошибка).';
COMMENT ON COLUMN positions.status_at IS 'Время последней смены статуса (для closed = время закрытия).';
COMMENT ON COLUMN positions.opened_size IS 'Суммарно базовой монеты на входе = SUM(filled_size) по open+add completed.';
COMMENT ON COLUMN positions.opened_amount IS 'Суммарно USDT вложено = SUM(filled_amount) по open+add completed.';
COMMENT ON COLUMN positions.opened_price IS 'Средняя цена входа = opened_amount/opened_size.';
COMMENT ON COLUMN positions.closed_size IS 'Базовой монеты на закрытии = SUM(filled_size) по close completed.';
COMMENT ON COLUMN positions.closed_amount IS 'USDT-поток закрытия = SUM(filled_amount) по close completed.';
COMMENT ON COLUMN positions.closed_price IS 'Средняя цена закрытия = closed_amount/closed_size.';
COMMENT ON COLUMN positions.realized_pnl_usd IS 'Реализованный PnL, USDT (формула цен; для LONG = closed_amount-opened_amount).';
COMMENT ON COLUMN positions.realized_pnl_pct IS 'Реализованный PnL, % от opened_amount.';
COMMENT ON COLUMN positions.reason IS 'Причина закрытия/заметка (свободный текст).';
COMMENT ON COLUMN positions.force_closed IS 'Принудительное/аномальное закрытие (финиш хакатона/ликвидация).';
COMMENT ON COLUMN positions.regime_at_entry IS 'Реликт эпохи ИИ: режим рынка на входе. Алготрейдингом не заполняется (NULL).';
COMMENT ON COLUMN positions.features_at_entry IS 'Реликт эпохи ИИ: снимок индикаторов на входе. Алготрейдингом не заполняется (NULL).';
COMMENT ON COLUMN positions.expected_move_pct IS 'Расчётный тейк-профит на входе (tp_mult*hv), %.';
COMMENT ON COLUMN positions.params_version IS 'Версия активных параметров на входе.';
COMMENT ON COLUMN positions.error IS 'Позиция в ошибке (на паузе для ручного разбора): свод сумм свопа не удалось получить из блокчейна. Остаётся active, но агент её не ведёт.';
