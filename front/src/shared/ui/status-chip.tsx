import { Chip } from '@heroui/react';

// Единый бейдж статуса для таблиц позиций и ордеров.
// Паттерн HeroUI "Statuses": вариант soft + семантический цвет, подпись с заглавной буквы.
// active = открыта/в процессе (warning), completed = завершена (success), cancelled = отменена (danger).
const STATUS_CHIP: Record<'active' | 'completed' | 'cancelled', { label: string; color: 'warning' | 'success' | 'danger' }> = {
  active: { label: 'Активна', color: 'warning' },
  completed: { label: 'Закрыта', color: 'success' },
  cancelled: { label: 'Отменена', color: 'danger' },
};

export function StatusChip({ status }: { status: 'active' | 'completed' | 'cancelled' }) {
  const s = STATUS_CHIP[status];
  return (
    <Chip variant="soft" color={s.color} size="sm">
      <Chip.Label>{s.label}</Chip.Label>
    </Chip>
  );
}
