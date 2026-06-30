import { useOrders } from '@/entities/order';
import { Table, Chip, Skeleton } from '@heroui/react';
import { LoadError } from '@/shared/ui/load-error';
import { EmptyState } from '@/shared/ui/empty-state';
import { StatusChip } from '@/shared/ui/status-chip';
import { formatPrice, formatUsd, formatDateTime } from '@/shared/lib/format';

export type OrderActionFilter = 'all' | 'open' | 'add' | 'close';

// Тип ордера — нейтральный единый бейдж (различается текстом, а не цветом).
const ACTION_LABEL: Record<'open' | 'add' | 'close', string> = {
  open: 'Вход',
  add: 'Усреднение',
  close: 'Закрытие',
};

function actionChip(action: 'open' | 'add' | 'close') {
  return <Chip variant="secondary" size="sm">{ACTION_LABEL[action]}</Chip>;
}

export function OrdersTable({ pair, action = 'all' }: { pair: string | null; action?: OrderActionFilter }) {
  const { data, isLoading, isError } = useOrders(pair);
  const allRows = data?.orders ?? [];
  const rows = action === 'all' ? allRows : allRows.filter((o) => o.action === action);

  if (isError) return <LoadError />;
  if (isLoading) return <Skeleton className="h-40 w-full rounded-lg" />;
  if (rows.length === 0) return <EmptyState />;

  return (
    <Table>
      <Table.ScrollContainer className="max-h-[28rem]">
        <Table.Content aria-label="Ордера" className="min-w-[44rem]">
          <Table.Header>
            <Table.Column isRowHeader>Тип</Table.Column>
            <Table.Column>Статус</Table.Column>
            <Table.Column className="text-right">Объём</Table.Column>
            <Table.Column className="text-right">Сумма (USDT)</Table.Column>
            <Table.Column className="text-right">Цена</Table.Column>
            <Table.Column className="text-right">Время</Table.Column>
            <Table.Column className="text-right">Tx</Table.Column>
          </Table.Header>
          <Table.Body>
            {rows.map((o) => {
              // Показываем исполненные значения; если их нет — берём плановые (requested_*)
              const size = o.filled_size != null && Number(o.filled_size) !== 0
                ? o.filled_size
                : o.requested_size;
              const amount = o.filled_amount != null && Number(o.filled_amount) !== 0
                ? Number(o.filled_amount)
                : null;
              const price = o.filled_price != null ? Number(o.filled_price) : null;

              return (
                <Table.Row key={o.id} id={o.id}>
                  <Table.Cell>{actionChip(o.action)}</Table.Cell>
                  <Table.Cell><StatusChip status={o.status} /></Table.Cell>
                  <Table.Cell className="text-right tabular-nums">
                    {size != null ? Number(size).toFixed(6) : '—'}
                  </Table.Cell>
                  <Table.Cell className="text-right tabular-nums">
                    {amount != null ? formatUsd(amount) : '—'}
                  </Table.Cell>
                  <Table.Cell className="text-right tabular-nums">
                    {price != null ? formatPrice(price) : '—'}
                  </Table.Cell>
                  <Table.Cell className="text-right tabular-nums text-sm">
                    {formatDateTime(o.created_at)}
                  </Table.Cell>
                  <Table.Cell className="text-right">
                    {o.tx_id ? (
                      <a
                        href={`https://bscscan.com/tx/${o.tx_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-xs text-accent underline-offset-2 hover:underline"
                      >
                        {o.tx_id.slice(0, 6)}…{o.tx_id.slice(-4)}
                      </a>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </Table.Cell>
                </Table.Row>
              );
            })}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}
