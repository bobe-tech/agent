import { cn } from '@/shared/lib/utils';

// Единое состояние ошибки загрузки данных виджета (role="alert" для скринридеров).
export function LoadError({ message = 'Ошибка загрузки данных', className }: { message?: string; className?: string }) {
  return (
    <p role="alert" className={cn('py-6 text-center text-sm text-danger', className)}>
      {message}
    </p>
  );
}
