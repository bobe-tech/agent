import { useNavigate } from 'react-router-dom';
import { Button, Typography } from '@heroui/react';

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div
      className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center"
      data-testid="not-found-root"
    >
      {/* Декоративный "404" — визуальный масштаб h1, aria-hidden, чтобы единственным заголовком был настоящий <h1> ниже.
          Классы типографики HeroUI на нативных тегах, так как render-проп Typography не может заменить элемент. */}
      <div aria-hidden className="typography typography--h1 text-muted">
        404
      </div>
      <h1 className="typography typography--h4">Страница не найдена</h1>
      <Typography.Paragraph color="muted" className="max-w-md">
        Запрашиваемая страница не существует или была перемещена.
      </Typography.Paragraph>
      <Button variant="secondary" onPress={() => navigate('/')}>
        Вернуться на дашборд
      </Button>
    </div>
  );
}
