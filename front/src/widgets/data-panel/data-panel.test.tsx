import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { type ReactNode } from 'react';
import { server } from '@/test/msw';
import { DataPanel } from './index.js';

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

beforeEach(() => {
  server.use(
    http.get('/api/positions', () => HttpResponse.json({ positions: [] })),
    http.get('/api/orders', () => HttpResponse.json({ orders: [] })),
    http.get('/api/market/:p/price', () => HttpResponse.json({ pair: 'ETH/USDT', bid: 2599, ask: 2601, mid: 2600, ts: 1 })),
  );
});

it('shows tabs and positions by default', async () => {
  render(wrap(<DataPanel pair="ETH/USDT" />));
  expect(screen.getByRole('tab', { name: 'Позиции' })).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Ордера' })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText('Нет данных')).toBeInTheDocument());
});

it('switching to the "Orders" tab requests orders', async () => {
  let ordersRequested = false;
  server.use(
    http.get('/api/orders', () => {
      ordersRequested = true;
      return HttpResponse.json({ orders: [] });
    }),
  );
  render(wrap(<DataPanel pair="ETH/USDT" />));
  await userEvent.click(screen.getByRole('tab', { name: 'Ордера' }));
  await waitFor(() => expect(ordersRequested).toBe(true));
});
