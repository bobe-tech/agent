import type { DomainPosition } from '../../core/domain/trading/types.js';
import type { CrsiSample } from '../../core/domain/market/types.js';
import type { DecisionJournalEntry } from '../../core/application/ports.js';
import type { TickPoint } from '../engine/types.js';

// Состояние одного прогона в памяти: позиции (по id), окно CRSI-отсчётов (deque), кривая по тикам.
export class MemoryStore {
  private readonly positions = new Map<string, DomainPosition>();
  private seq = 0;
  private crsi_deque: CrsiSample[] = []; // по возрастанию ts
  private readonly tick_points: TickPoint[] = [];

  load_position(pair: string): DomainPosition | null {
    for (const p of this.positions.values()) {
      if (p.pair === pair && p.status === 'active') return p;
    }
    return null;
  }

  // Домен уже посчитал агрегаты через recompute_aggregates — адаптеру остаётся присвоить id и сохранить.
  save_position(position: DomainPosition): DomainPosition {
    const id = position.id ?? `p${++this.seq}`;
    const saved: DomainPosition = { ...position, id };
    this.positions.set(id, saved);
    return saved;
  }

  // Журнал тика: копим живой CRSI для crsi_min следующих тиков.
  append_journal(entry: DecisionJournalEntry): void {
    const crsi = entry.features.crsi;
    if (crsi != null) this.crsi_deque.push({ ts: entry.ts, crsi });
  }

  // Отсчёты CRSI в окне [now-window, now]; старые обрезаются с головы (ts по возрастанию) → амортизированно O(1).
  load_crsi_samples(_pair: string, window_hours: number, now_sec: number): CrsiSample[] {
    const from = now_sec - window_hours * 3600;
    while (this.crsi_deque.length > 0 && this.crsi_deque[0]!.ts < from) this.crsi_deque.shift();
    return this.crsi_deque.filter((s) => s.ts <= now_sec);
  }

  record_tick(point: TickPoint): void {
    this.tick_points.push(point);
  }

  all_positions(): DomainPosition[] {
    return [...this.positions.values()];
  }

  ticks(): TickPoint[] {
    return this.tick_points;
  }
}
