import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { type ReactNode } from 'react';
import { server } from '@/test/msw';
import { PositionsTable } from './positions-table/index.js';
import { OrdersTable } from './orders-table/index.js';

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

const ethPosition = {
  id: '1', pair: 'ETH/USDT', side: 'LONG', status: 'active',
  created_at: '2026-06-19T10:00:00Z', status_at: null,
  opened_size: '0.008', opened_amount: '20', opened_price: '2500',
  closed_size: null, closed_amount: null, closed_price: null,
  realized_pnl_usd: null, realized_pnl_pct: null,
  reason: null, force_closed: false,
  regime_at_entry: 'RANGE', expected_move_pct: null, params_version: 1,
};

const priceHandler = http.get('/api/market/:p/price', () =>
  HttpResponse.json({ pair: 'ETH/USDT', bid: 110, ask: 112, mid: 111, ts: 1 }),
);

it('PositionsTable renders a position with a side badge', async () => {
  server.use(http.get('/api/positions', () => HttpResponse.json({ positions: [ethPosition] })), priceHandler);
  render(wrap(<PositionsTable pair="ETH/USDT" status="all" />));
  await waitFor(() => expect(screen.getByText('Лонг')).toBeInTheDocument());
});

it('PositionsTable filters by status (completed will not show active)', async () => {
  server.use(http.get('/api/positions', () => HttpResponse.json({ positions: [ethPosition] })), priceHandler);
  render(wrap(<PositionsTable pair="ETH/USDT" status="completed" />));
  await waitFor(() => expect(screen.getByText('Нет данных')).toBeInTheDocument());
});

it('PositionsTable marks LONG at bid and SHORT at ask', async () => {
  const longPos = {
    ...ethPosition,
    id: 'long-1', side: 'LONG' as const, status: 'active',
    opened_price: '100', opened_amount: '100',
  };
  const shortPos = {
    ...ethPosition,
    id: 'short-1', side: 'SHORT' as const, status: 'active',
    opened_price: '100', opened_amount: '100',
  };
  server.use(
    http.get('/api/positions', () => HttpResponse.json({ positions: [longPos, shortPos] })),
    http.get('/api/market/:p/price', () => HttpResponse.json({ pair: 'ETH/USDT', bid: 110, ask: 90, mid: 100, ts: 1 })),
  );
  render(wrap(<PositionsTable pair="ETH/USDT" status="active" />));
  // LONG marked at bid: 110/100 − 1 = +10%. SHORT marked at ask: 1 − 90/100 = +10%.
  // A swapped bid/ask would flip one row to −10%, failing the length-2 assertions below.
  await waitFor(() => expect(screen.getAllByText('+$10.00')).toHaveLength(2));
  expect(screen.getAllByText('(+10.00%)')).toHaveLength(2);
});

const openOrder = {
  id: 'ord-1',
  created_at: '2026-06-19T10:00:00Z',
  position_id: 'pos-1',
  pair: 'ETH/USDT',
  side: 'LONG' as const,
  action: 'open' as const,
  status: 'completed' as const,
  status_at: '2026-06-19T10:01:00Z',
  requested_size: '0.008',
  requested_amount: '20',
  requested_price: '2500',
  filled_size: '0.008',
  filled_amount: '20.10',
  filled_price: '2512.50',
  tx_id: '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
  params_version: 1,
  reason: null,
};

const addOrder = {
  ...openOrder,
  id: 'ord-2',
  action: 'add' as const,
  status: 'active' as const,
  filled_size: null,
  filled_amount: null,
  filled_price: null,
  tx_id: null,
};

it('OrdersTable renders an order with the Entry badge and amount', async () => {
  server.use(http.get('/api/orders', () => HttpResponse.json({ orders: [openOrder] })));
  render(wrap(<OrdersTable pair="ETH/USDT" action="all" />));
  await waitFor(() => expect(screen.getByText('Вход')).toBeInTheDocument());
  await waitFor(() => expect(screen.getByText('$20.10')).toBeInTheDocument());
});

it('OrdersTable filters by action on the client (add will not show open)', async () => {
  server.use(http.get('/api/orders', () => HttpResponse.json({ orders: [openOrder] })));
  render(wrap(<OrdersTable pair="ETH/USDT" action="add" />));
  await waitFor(() => expect(screen.getByText('Нет данных')).toBeInTheDocument());
});

it('OrdersTable shows both orders when action=all', async () => {
  server.use(http.get('/api/orders', () => HttpResponse.json({ orders: [openOrder, addOrder] })));
  render(wrap(<OrdersTable pair="ETH/USDT" action="all" />));
  await waitFor(() => expect(screen.getByText('Вход')).toBeInTheDocument());
  await waitFor(() => expect(screen.getByText('Усреднение')).toBeInTheDocument());
});

it('OrdersTable shows a BscScan link when tx_id is present', async () => {
  server.use(http.get('/api/orders', () => HttpResponse.json({ orders: [openOrder] })));
  render(wrap(<OrdersTable pair="ETH/USDT" action="all" />));
  await waitFor(() => {
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', `https://bscscan.com/tx/${openOrder.tx_id}`);
  });
});
