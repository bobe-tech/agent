# BoBe Agent

> Детерминированный алготрейдинг на TypeScript: `(свечи, состояние пары, параметры) → решение`,
> исполняемое через абстракцию биржи с paper-trading адаптером `TestExchange`.

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-%E2%89%A512-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**BoBe Agent** — торговый движок, реализующий стратегию **no-stop DCA** (усреднение без стопа
с динамическим, масштабируемым по волатильности тейк-профитом), только в **LONG**. Решения
полностью детерминированы: при одинаковых входных данных результат всегда одинаков, без LLM
и без случайности. Торговля исполняется через порт `Exchange`; в комплекте paper-trading
адаптер `TestExchange` для прогона на исторических/синтетических данных.

- 📈 **Описание стратегии** → раздел [Стратегия](#стратегия) (полный алгоритм no-stop DCA)
- 🖥️ **Веб-дашборд** → наблюдение только на чтение (React + Fastify), см. [Веб-дашборд](#веб-дашборд)
- ⚙️ **Установка / запуск / тесты** → ниже

## Оглавление

- [Архитектура](#архитектура)
- [Стратегия](#стратегия)
- [Установка](#установка)
- [Запуск (CLI)](#запуск-cli)
- [Веб-дашборд](#веб-дашборд)
- [Тесты](#тесты)
- [Стек](#стек)
- [Дисклеймер](#-дисклеймер)
- [Лицензия](#-лицензия)

## Архитектура

Ядро `core/` построено по DDD + гексагональной архитектуре. Домен ничего не знает про БД,
сеть и HTTP — ввод-вывод вынесен в `infra`/`cli`/`api`.

```
core/
  domain/        — чистая логика (без pg/fetch/fs):
    market/      — типы, индикаторы, признаки (compute_features)
    trading/     — агрегаты позиции/ордеров, инварианты (net>0)
    strategy/    — порт Strategy, реестр, стратегия no-stop-dca
    exchange/    — порт Exchange, OrderRequest
  application/   — сервис тика (trade-tick) и порты репозиториев/журнала
  infra/         — адаптеры:
    exchange/    — TestExchange (paper-trading)
    market-data/ — Binance klines (публичный data-host)
    persistence/ — Postgres-репозитории (свечи, позиции, журнал решений)
  cli/           — Node-команды: refresh-candles, tick, install-seed
  config.ts      — загрузчик списка торговых пар (из config/app.json; в тестах config/test.json)

config/ — пары: app.json (боевые) и test.json (виртуальная TEST/USDT для тестов); выбор по NODE_ENV
api/    — REST API на Fastify + TypeScript (читает БД), импортирует core/
front/  — SPA на React + Vite + Tailwind v4 + HeroUI (дашборд)
```

**Абстракция биржи.** Домен зависит только от порта `Exchange` (`core/domain/exchange/types.ts`):
получить котировку, выставить/отменить ордер, отдать состояние позиции. В комплекте —
`TestExchange` (`core/infra/exchange/test-exchange.ts`), paper-trading адаптер с виртуальной парой
`TEST/USDT` для прогона на исторических и синтетических данных. Порт оставляет задел под реальные
биржи (например, Binance/HTX): новый адаптер подключается без изменений в домене.

**Поток тика.** CLI `tick` берёт активные параметры и состояние пары, считает признаки рынка из
свечей (`compute_features`), спрашивает стратегию о решении `(OPEN_LONG | ADD | CLOSE | HOLD)` и
исполняет его через `Exchange`. Каждое решение — вместе с входными признаками и обоснованием —
пишется в журнал `decisions`, чтобы любой тик можно было воспроизвести и разобрать.

## Стратегия

Детерминированный алгоритм усреднения без стопа: на вход — свечи, состояние пары и параметры,
на выходе одно решение `(OPEN_LONG | ADD | CLOSE | HOLD)`. Никакой случайности и внешних подсказок:
при одинаковых входных данных результат всегда одинаков. Торгуем только в **LONG** (покупка и
последующая продажа), шорт запрещён.

Реализация: [`core/domain/strategy/no-stop-dca.ts`](core/domain/strategy/no-stop-dca.ts); признаки
рынка считаются в [`core/domain/market/features.ts`](core/domain/market/features.ts).

### Признаки рынка

На каждом тике из H1-свечей вычисляются:

- `live_close` — текущая (незакрытая) цена.
- `high_24h` — максимум цены за `high_window_hours` часов (по умолчанию 24).
- `crsi` — Connors RSI; `crsi_min` — минимум CRSI за окно `crsi_window_hours` часов
  (минимум сохранённых живых отсчётов за это окно).
- `hv` — часовая волатильность (ATR в процентах на H1).
- `dv` — дневная волатильность (ATR в процентах на дневном таймфрейме).
- `adx` и производный множитель `adx_mult` — масштабируют пороги по силе тренда:
  при `adx > adx_mult_threshold` берётся `adx_mult_hi`, иначе `adx_mult_lo`.

**Warmup.** Пока индикаторы не прогреты (`hv`, `dv`, `adx_mult`, `live_close`, `crsi` ещё `null`),
стратегия возвращает HOLD. Для прогрева нужно ≈400 закрытых H1-баров.

### CRSI-кроссинг

Многие сигналы требуют «кроссинга вверх»: окно CRSI опускалось ниже уровня `crsi_buy`, а текущее
значение вернулось на уровень или выше него — `crsi_min < crsi_buy ≤ crsi`. Это фильтр
перепроданности: входим/усредняемся на отскоке, а не на проливе.

### Вход в позицию (OPEN_LONG)

Когда открытой позиции нет, открываем LONG при одновременном выполнении двух условий:

1. Просадка от максимума: `(high_24h − live_close) / high_24h · 100 ≥ hv · adx_mult`.
2. Произошёл CRSI-кроссинг вверх через `crsi_buy`.

Размер первой покупки — `sizes_usd[0]` (USD), цена входа — `ask`.

### Усреднение (ADD)

Пока число добавлений меньше `max_adds`, при просадке цены ниже средней входим лесенкой:

- Просадка от средней: `(opened_price − live_close) / opened_price · 100`.
- Порог шага `avg1` (первое усреднение): `dv · adx_mult`.
- Порог шага `avg2` (второе усреднение, глубже): `avg2_atr_mult · dv · adx_mult`.
- Дополнительно требуется CRSI-кроссинг вверх.

Размер шага — `sizes_usd[1]` для avg1 и `sizes_usd[2]` для avg2, цена — `ask`. Усреднение
взаимоисключимо с закрытием: срабатывает только когда цена ниже средней.

### Тейк-профит без стопа (CLOSE)

Стоп-лосса нет — в убыток позицию не закрываем. Закрываем по достижении цели:

- Целевая цена: `tp_price = opened_price · (1 + hv · adx_mult / 100)`.
- Условие: `bid ≥ tp_price` **И** позицию можно закрыть прибыльно (инвариант `net > 0`).

Цена выхода — `bid`. Инвариант `net > 0` (`can_close_profitably` в
[`core/domain/trading/position.ts`](core/domain/trading/position.ts)) гарантирует, что после
комиссий чистый результат положителен; если он не выполнен — остаёмся в позиции (HOLD) и ждём
более высокой цены.

### Параметры стратегии

Параметры хранятся в таблице `params`, поле `config` (JSONB), по одной активной записи на пару.
Первичный посев — командой `npm run install:seed` (см. `core/cli/install-seed.ts`).

| Параметр | Назначение | Значение по умолчанию |
| --- | --- | --- |
| `strategy` | имя стратегии | `no-stop-dca` |
| `side_mode` | направление (только long) | `long` |
| `sizes_usd` | размеры покупок: вход, avg1, avg2 (USD) | `[20, 30, 50]` |
| `max_adds` | максимум усреднений | `2` |
| `adx_mult_threshold` | порог ADX для выбора множителя | `30` |
| `adx_mult_lo` | множитель порогов при слабом тренде | `1` |
| `adx_mult_hi` | множитель порогов при сильном тренде | `1.3` |
| `avg2_atr_mult` | усилитель порога второго усреднения | `3` |
| `crsi_buy` | уровень CRSI-кроссинга (калибруется по паре) | напр. `19.7` для ETH/USDT |
| `crsi_window_hours` | окно поиска минимума CRSI | `3` |
| `high_window_hours` | окно максимума для просадки входа | `24` |
| `crsi_rsi_period` | период RSI внутри CRSI | `3` |
| `crsi_streak_period` | период streak-RSI внутри CRSI | `2` |
| `crsi_rank_period` | период перцентиль-ранга внутри CRSI | `100` |

Уровни `crsi_buy` задаются индивидуально для каждой пары (в `install-seed.ts`, словарь `CRSI_BUY`),
так как уровень перепроданности у разных активов различается.

## Установка

**Требования:** PostgreSQL **≥ 12**, Node.js **≥ 22**; в PATH — `node`, `psql`.

1. `createdb bobe_agent` — создать БД.
2. `cp .env.example .env` и заполнить: `DB_*` (подключение к PostgreSQL), `DB_TEST_*` (для
   DB-тестов), при необходимости `BINANCE_API_BASE`, `CANDLES_KEEP_DAYS`, параметры API.
3. `npm ci` — зависимости проекта (единый `node_modules` в корне).
4. `bash db/migrate.sh bobe_agent` — применить миграции (идемпотентно; `--status` — что применено).
5. `npm run install:seed` — посеять параметры всех пар из `config/app.json` и прогреть свечи (1h).
   Тестовая пара `TEST/USDT` здесь НЕ сеется — её отдельно поднимает vitest globalSetup для тестов.

## Запуск (CLI)

```bash
npm run candles:refresh   # обновить 1h-свечи всех пар в таблице candles (источник — Binance)
npm run tick              # один торговый тик (решение + исполнение + запись в журнал decisions)
npm run install:seed      # первичный посев параметров + прогрев свечей
```

## Веб-дашборд

Дашборд — наблюдение за движком только на чтение (без аутентификации, тёмная тема): выбор пары,
свечной график (TradingView lightweight-charts) с линией средней цены входа открытых позиций,
таблицы позиций и ордеров, параметры стратегии и PnL по паре/портфелю.

Монорепо, единый корневой `package.json`/`node_modules`:
- `api/` — REST API на Fastify + TypeScript (порт `3001`), читает БД.
- `front/` — SPA на React + Vite + TypeScript + Tailwind v4 + HeroUI (порт `5173`), ходит в API.

Свечи дашборд читает **из БД** (таблица `candles`); её наполняет `npm run candles:refresh`
(1h по всем парам) — единственный путь, обращающийся к Binance. 4h/1d ресемплятся из 1h на чтении.

### Разработка (автоперезапуск)
```bash
npm ci          # зависимости (включая UI)
npm run dev     # API (:3001) + front (:5173) одновременно, оба с автоперезагрузкой
```
Или раздельно:
```bash
npm run api:dev    # API на :3001 (tsx watch — перезапуск при правках api/core)
npm run front:dev  # front на :5173 (Vite HMR), прокси /api → :3001
```
Открыть в браузере: **http://localhost:5173**. Порт API — `API_PORT`; CORS-allowlist для прода —
`CORS_ORIGINS=https://example.com,...`. Логи API пишутся в stdout и в `logs/api.log`
(`LOG_LEVEL`, `API_LOG_FILE`); 5xx наружу — общим сообщением (`API_DEBUG=true` — отдавать текст).

### Сборка (прод)
```bash
npm run front:build    # статика в front/dist/
npm run front:preview  # локальный предпросмотр собранной статики
```
В проде: отдавать `front/dist/` любым static-сервером/CDN, проксируя `/api/*` на запущенный
`npm run api:start`.

## Тесты

```bash
npm test               # vitest: core + api + front
npm run test:core      # vitest: домен/инфра core (часть тестов требует тестовую БД)
npm run test:api       # vitest: маршруты API (fastify.inject + тестовая БД)
npm run test:front     # vitest + RTL + MSW: компоненты/виджеты фронта
npm run test:e2e       # Playwright: адаптивность desktop/tablet/mobile
npm run test:all       # typecheck (api/front) + typecheck:core + core + api + front
npm run test:db:reset  # применить миграции к тестовой БД (DB_TEST_DATABASE)
```

> **Тестовая БД** (нужна для `api` и DB-тестов): `createdb bobe_agent_test && npm run test:db:reset`.
> Параметры подключения — `DB_TEST_*` в `.env` (см. `.env.example`). Защита в `tests/db.js`
> падает, если имя БД не содержит `test`, чтобы автотесты физически не могли тронуть боевую БД.
> Каждый DB-тест выполняется в транзакции с безусловным ROLLBACK (изоляция, без мусора).

## Стек

Node.js ≥ 22 · TypeScript 5 (strict, NodeNext) · vitest (тесты core/api/front) · Fastify (API) ·
PostgreSQL (pg) · Big.js (деньги) · pino (логи) · Binance (OHLCV) ·
React + Vite + Tailwind v4 + HeroUI (lightweight-charts, React Query) на фронте.

## ⚠️ Дисклеймер

Проект экспериментальный, предоставляется **только в образовательных и исследовательских
целях**. Это **не финансовый совет** и не гарантия прибыли. Торговля криптовалютами несёт
существенный риск вплоть до **полной потери** капитала; стратегия no-stop DCA по своей природе
удерживает убыточные позиции без стоп-лосса. Используйте только средства, потерю которых можете
себе позволить, и только после изучения стратегии и кода. Вы несёте полную ответственность за
любое использование этого ПО и за соблюдение законов своей юрисдикции. Авторы ответственности
не несут. **Используйте на свой риск.**

## 📄 Лицензия

Распространяется по [лицензии MIT](LICENSE).
