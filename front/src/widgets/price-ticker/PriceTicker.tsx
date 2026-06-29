import { usePrice } from '@/entities/market';
import { formatPrice } from '@/shared/lib/format';
import { Skeleton } from '@heroui/react';

// Живая котировка twak по выбранной паре: две строки мелким шрифтом — Бид (цена продажи, зелёный) над
// Аск (цена покупки, красный). Нереализованный PnL дашборда оценивает LONG по бид, SHORT по аск.
export function PriceTicker({ pair }: { pair: string | null }) {
  const { data, isLoading, isError } = usePrice(pair);
  if (!pair) return null;
  if (isError) return <span className="text-sm text-danger">—</span>;
  if (isLoading || !data) return <Skeleton className="h-8 w-24 rounded-lg" />;

  return (
    <div className="flex flex-col gap-0.5 text-sm leading-tight tabular-nums">
      <span className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase text-muted">Бид</span>
        <span className="text-emerald-500">{formatPrice(data.bid)}</span>
      </span>
      <span className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase text-muted">Аск</span>
        <span className="text-red-500">{formatPrice(data.ask)}</span>
      </span>
    </div>
  );
}
