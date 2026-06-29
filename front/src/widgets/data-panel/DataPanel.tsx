import { useState } from 'react';
import { Card, Tabs, Select, ListBox, ScrollShadow } from '@heroui/react';
import { PositionsTable, type PositionStatusFilter } from '@/widgets/positions-table';
import { OrdersTable, type OrderActionFilter } from '@/widgets/orders-table';

const POS_STATUS = [
  { value: 'all', label: 'Все' },
  { value: 'active', label: 'Активные' },
  { value: 'completed', label: 'Закрытые' },
  { value: 'cancelled', label: 'Отменённые' },
];

const ORDER_ACTIONS = [
  { value: 'all', label: 'Все' },
  { value: 'open', label: 'Вход' },
  { value: 'add', label: 'Усреднение' },
  { value: 'close', label: 'Закрытие' },
];

export function DataPanel({ pair }: { pair: string | null }) {
  const [tab, setTab] = useState('positions');
  const [posStatus, setPosStatus] = useState<PositionStatusFilter>('all');
  const [orderAction, setOrderAction] = useState<OrderActionFilter>('all');

  return (
    <Card>
      <Tabs selectedKey={tab} onSelectionChange={(k) => setTab(k as string)}>
        <Card.Header>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <ScrollShadow orientation="horizontal" hideScrollBar className="w-fit max-w-full">
              <Tabs.ListContainer className="w-fit">
                <Tabs.List aria-label="Данные">
                  <Tabs.Tab id="positions" className="whitespace-nowrap">
                    Позиции
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab id="orders" className="whitespace-nowrap">
                    Ордера
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs.ListContainer>
            </ScrollShadow>
            {tab === 'positions' && (
              <FilterSelect value={posStatus} onChange={(v) => setPosStatus(v as PositionStatusFilter)} options={POS_STATUS} />
            )}
            {tab === 'orders' && (
              <FilterSelect value={orderAction} onChange={(v) => setOrderAction(v as OrderActionFilter)} options={ORDER_ACTIONS} />
            )}
          </div>
        </Card.Header>
        <Card.Content className="min-h-[320px]">
          {/* px-0: remove the side padding of Tabs.Panel, otherwise it adds up with the padding of Card.Content
              and the tab content (table/lists) ends up narrower than the tabs and Select in the header */}
          <Tabs.Panel id="positions" className="px-0">
            <PositionsTable pair={pair} status={posStatus} />
          </Tabs.Panel>
          <Tabs.Panel id="orders" className="px-0">
            <OrdersTable pair={pair} action={orderAction} />
          </Tabs.Panel>
        </Card.Content>
      </Tabs>
    </Card>
  );
}

function FilterSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <Select value={value} onChange={(v) => v && onChange(v as string)} variant="secondary" aria-label="Фильтр">
      <Select.Trigger className="w-full sm:w-44">
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((o) => (
            <ListBox.Item key={o.value} id={o.value} textValue={o.label}>
              {o.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
