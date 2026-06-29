import { Inbox } from 'lucide-react';

// Единое пустое состояние для таблиц: иконка над текстом, по центру по вертикали и горизонтали.
export function EmptyState({ text = 'Нет данных' }: { text?: string }) {
  return (
    <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 text-muted">
      <Inbox className="size-8 opacity-40" aria-hidden="true" />
      <p className="text-sm">{text}</p>
    </div>
  );
}
