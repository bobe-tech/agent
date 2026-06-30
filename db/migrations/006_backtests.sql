-- 006_backtests — результаты прогонов бэктестов (изолированы от боевой торговли; пишет только модуль backtests).
CREATE TABLE backtests (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    pair                  varchar(10) NOT NULL,
    cadence               varchar(8)  NOT NULL,
    csv_name              TEXT,
    csv_sha256            varchar(64),
    candles_count         INTEGER NOT NULL,
    range_from            TIMESTAMPTZ,
    range_to              TIMESTAMPTZ,
    warmup_bars           INTEGER NOT NULL,
    active_from           TIMESTAMPTZ,
    spread_bps            numeric(12,4) NOT NULL,
    fee_bps               numeric(12,4) NOT NULL,
    slippage_bps          numeric(12,4) NOT NULL,
    start_balance_usd     numeric(38,18) NOT NULL,
    params                JSONB NOT NULL,
    pnl_usd               numeric(38,18),
    pnl_pct               numeric(12,6),
    apr_pct               numeric(12,6),
    return_on_peak_pct    numeric(12,6),
    max_drawdown_pct      numeric(12,6),
    max_drawdown_usd      numeric(38,18),
    trades_total          INTEGER,
    trades_won            INTEGER,
    win_rate_pct          numeric(12,6),
    avg_trade_pnl_usd     numeric(38,18),
    worst_trade_pnl_usd   numeric(38,18),
    avg_adds              numeric(12,6),
    avg_hold_hours        numeric(12,4),
    max_hold_hours        numeric(12,4),
    time_in_market_pct    numeric(12,6),
    max_capital_used_usd  numeric(38,18),
    sharpe                numeric(12,6),
    sortino               numeric(12,6),
    duration_ms           INTEGER
);
CREATE INDEX backtests_pair_created ON backtests (pair, created_at);

COMMENT ON TABLE backtests IS 'Результаты прогонов бэктестов: исходные данные, параметры (JSONB) и свод-метрики отдельными колонками.';
COMMENT ON COLUMN backtests.pair IS 'Торговая пара, например ETH/USDT.';
COMMENT ON COLUMN backtests.cadence IS 'Кадэнс тика: minute (формирующийся H1).';
COMMENT ON COLUMN backtests.csv_name IS 'Имя исходного CSV-файла свечей.';
COMMENT ON COLUMN backtests.csv_sha256 IS 'SHA-256 содержимого CSV (воспроизводимость источника).';
COMMENT ON COLUMN backtests.candles_count IS 'Число минутных свечей в прогоне.';
COMMENT ON COLUMN backtests.range_from IS 'Время первой свечи (весь CSV, включая прогрев).';
COMMENT ON COLUMN backtests.range_to IS 'Время последней свечи.';
COMMENT ON COLUMN backtests.warmup_bars IS 'Число закрытых H1-баров прогрева; метрики считаются по активному периоду (после прогрева).';
COMMENT ON COLUMN backtests.active_from IS 'Время первого активного тика (конец прогрева); NULL — прогрев не закончился.';
COMMENT ON COLUMN backtests.spread_bps IS 'Спред paper-trading (bps).';
COMMENT ON COLUMN backtests.fee_bps IS 'Комиссия paper-trading (bps).';
COMMENT ON COLUMN backtests.slippage_bps IS 'Проскальзывание paper-trading (bps).';
COMMENT ON COLUMN backtests.start_balance_usd IS 'Стартовый баланс USDT.';
COMMENT ON COLUMN backtests.params IS 'Параметры стратегии прогона (включая strategy).';
COMMENT ON COLUMN backtests.pnl_usd IS 'Итоговый PnL (mark-to-market), USDT.';
COMMENT ON COLUMN backtests.pnl_pct IS 'Итоговый PnL, % от стартового баланса.';
COMMENT ON COLUMN backtests.apr_pct IS 'Годовая доходность: (pnl_pct / число дней прогона) * 365.';
COMMENT ON COLUMN backtests.return_on_peak_pct IS 'Доходность на пиковый задействованный капитал, %.';
COMMENT ON COLUMN backtests.max_drawdown_pct IS 'Максимальная просадка кривой equity, %.';
COMMENT ON COLUMN backtests.max_drawdown_usd IS 'Максимальная просадка кривой equity, USDT.';
COMMENT ON COLUMN backtests.trades_total IS 'Число закрытых позиций.';
COMMENT ON COLUMN backtests.trades_won IS 'Число прибыльных закрытых позиций.';
COMMENT ON COLUMN backtests.win_rate_pct IS 'Доля прибыльных сделок, %.';
COMMENT ON COLUMN backtests.avg_trade_pnl_usd IS 'Средний PnL на сделку, USDT.';
COMMENT ON COLUMN backtests.worst_trade_pnl_usd IS 'Худший PnL сделки, USDT.';
COMMENT ON COLUMN backtests.avg_adds IS 'Среднее число усреднений на позицию.';
COMMENT ON COLUMN backtests.avg_hold_hours IS 'Среднее время удержания позиции, часы.';
COMMENT ON COLUMN backtests.max_hold_hours IS 'Максимальное время удержания позиции, часы.';
COMMENT ON COLUMN backtests.time_in_market_pct IS 'Доля тиков с активной позицией, %.';
COMMENT ON COLUMN backtests.max_capital_used_usd IS 'Максимально задействованный капитал, USDT.';
COMMENT ON COLUMN backtests.sharpe IS 'Грубый годовой Sharpe по часовым доходностям equity.';
COMMENT ON COLUMN backtests.sortino IS 'Грубый годовой Sortino по часовым доходностям equity.';
COMMENT ON COLUMN backtests.duration_ms IS 'Время выполнения прогона, мс.';

CREATE TABLE backtest_positions (
    id                BIGINT GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
    backtest_id       BIGINT NOT NULL REFERENCES backtests(id) ON DELETE CASCADE,
    pair              varchar(10) NOT NULL,
    side              varchar(5) NOT NULL,
    status            varchar(10) NOT NULL,
    opened_size       numeric(38,18),
    opened_amount     numeric(38,18),
    opened_price      numeric(38,18),
    closed_size       numeric(38,18),
    closed_amount     numeric(38,18),
    closed_price      numeric(38,18),
    realized_pnl_usd  numeric(38,18),
    realized_pnl_pct  numeric(12,6),
    adds_count        INTEGER NOT NULL DEFAULT 0,
    opened_at         TIMESTAMPTZ,
    closed_at         TIMESTAMPTZ
);
CREATE INDEX backtest_positions_backtest ON backtest_positions (backtest_id);

COMMENT ON TABLE backtest_positions IS 'Позиции прогона бэктеста (зеркало боевой positions, без FK на params).';
COMMENT ON COLUMN backtest_positions.backtest_id IS 'Прогон, к которому относится позиция.';
COMMENT ON COLUMN backtest_positions.pair IS 'Торговая пара.';
COMMENT ON COLUMN backtest_positions.side IS 'Направление позиции (LONG).';
COMMENT ON COLUMN backtest_positions.status IS 'active/completed/cancelled.';
COMMENT ON COLUMN backtest_positions.opened_size IS 'Базовой монеты на входе.';
COMMENT ON COLUMN backtest_positions.opened_amount IS 'USDT вложено на входе.';
COMMENT ON COLUMN backtest_positions.opened_price IS 'Средняя цена входа.';
COMMENT ON COLUMN backtest_positions.closed_size IS 'Базовой монеты на закрытии.';
COMMENT ON COLUMN backtest_positions.closed_amount IS 'USDT-поток закрытия.';
COMMENT ON COLUMN backtest_positions.closed_price IS 'Средняя цена закрытия.';
COMMENT ON COLUMN backtest_positions.realized_pnl_usd IS 'Реализованный PnL, USDT.';
COMMENT ON COLUMN backtest_positions.realized_pnl_pct IS 'Реализованный PnL, %.';
COMMENT ON COLUMN backtest_positions.adds_count IS 'Число усреднений (add) в позиции.';
COMMENT ON COLUMN backtest_positions.opened_at IS 'Время первого входа (open).';
COMMENT ON COLUMN backtest_positions.closed_at IS 'Время закрытия (close).';

CREATE TABLE backtest_orders (
    id              BIGINT GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
    backtest_id     BIGINT NOT NULL REFERENCES backtests(id) ON DELETE CASCADE,
    position_id     BIGINT NOT NULL REFERENCES backtest_positions(id) ON DELETE CASCADE,
    pair            varchar(10) NOT NULL,
    side            varchar(5) NOT NULL,
    action          varchar(5) NOT NULL,
    status          varchar(10) NOT NULL,
    requested_size  numeric(38,18),
    requested_amount numeric(38,18),
    requested_price numeric(38,18),
    filled_size     numeric(38,18),
    filled_amount   numeric(38,18),
    filled_price    numeric(38,18),
    ts              TIMESTAMPTZ
);
CREATE INDEX backtest_orders_backtest ON backtest_orders (backtest_id);
CREATE INDEX backtest_orders_position ON backtest_orders (position_id);

COMMENT ON TABLE backtest_orders IS 'Ордера прогона бэктеста (зеркало боевой orders).';
COMMENT ON COLUMN backtest_orders.backtest_id IS 'Прогон, к которому относится ордер.';
COMMENT ON COLUMN backtest_orders.position_id IS 'Позиция прогона.';
COMMENT ON COLUMN backtest_orders.pair IS 'Торговая пара.';
COMMENT ON COLUMN backtest_orders.side IS 'Сторона позиции.';
COMMENT ON COLUMN backtest_orders.action IS 'open/add/close.';
COMMENT ON COLUMN backtest_orders.status IS 'filled/pending/cancelled.';
COMMENT ON COLUMN backtest_orders.requested_size IS 'Желаемый объём базы.';
COMMENT ON COLUMN backtest_orders.requested_amount IS 'Желаемая сумма USDT.';
COMMENT ON COLUMN backtest_orders.requested_price IS 'Желаемая цена.';
COMMENT ON COLUMN backtest_orders.filled_size IS 'Исполнено базы.';
COMMENT ON COLUMN backtest_orders.filled_amount IS 'Исполнено USDT.';
COMMENT ON COLUMN backtest_orders.filled_price IS 'Фактическая цена.';
COMMENT ON COLUMN backtest_orders.ts IS 'Время ордера (момент тика).';

CREATE TABLE backtest_ticks (
    id               BIGINT GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
    backtest_id      BIGINT NOT NULL REFERENCES backtests(id) ON DELETE CASCADE,
    ts               TIMESTAMPTZ NOT NULL,
    action           varchar(12) NOT NULL,
    equity_usd       numeric(38,18) NOT NULL,
    mark             numeric(38,18) NOT NULL,
    in_market        BOOLEAN NOT NULL,
    capital_used_usd numeric(38,18) NOT NULL,
    crsi             numeric(12,6),
    hv               numeric(12,6),
    dv               numeric(12,6),
    adx_mult         numeric(12,6),
    live_close       numeric(38,18),
    high_24h         numeric(38,18)
);
CREATE INDEX backtest_ticks_backtest_ts ON backtest_ticks (backtest_id, ts);

COMMENT ON TABLE backtest_ticks IS 'Кривая по тикам прогона: equity, mark, признаки. Самая объёмная таблица.';
COMMENT ON COLUMN backtest_ticks.backtest_id IS 'Прогон.';
COMMENT ON COLUMN backtest_ticks.ts IS 'Время тика (ts минуты).';
COMMENT ON COLUMN backtest_ticks.action IS 'Действие решения на тике.';
COMMENT ON COLUMN backtest_ticks.equity_usd IS 'Equity mark-to-market: USDT + base*mark.';
COMMENT ON COLUMN backtest_ticks.mark IS 'Цена минуты (close).';
COMMENT ON COLUMN backtest_ticks.in_market IS 'Была ли активная позиция после тика.';
COMMENT ON COLUMN backtest_ticks.capital_used_usd IS 'Вложено в активную позицию, USDT.';
COMMENT ON COLUMN backtest_ticks.crsi IS 'Живой CRSI на тике.';
COMMENT ON COLUMN backtest_ticks.hv IS 'Часовая волатильность (ATR%).';
COMMENT ON COLUMN backtest_ticks.dv IS 'Дневная волатильность (ATR%).';
COMMENT ON COLUMN backtest_ticks.adx_mult IS 'Множитель порогов по ADX.';
COMMENT ON COLUMN backtest_ticks.live_close IS 'Живая цена (close формирующегося бара).';
COMMENT ON COLUMN backtest_ticks.high_24h IS 'Максимум за окно входа.';
