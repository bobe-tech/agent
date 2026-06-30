import type { TickRepositories } from '../../core/application/ports.js';
import type { MemoryStore } from './memory-store.js';

// Memory-реализация порта TickRepositories поверх состояния прогона.
export function make_memory_repos(store: MemoryStore): TickRepositories {
  return {
    load_position: async (pair) => store.load_position(pair),
    save_position: async (position) => store.save_position(position),
    append_journal: async (entry) => { store.append_journal(entry); },
    load_crsi_samples: async (pair, window_hours, now_sec) => store.load_crsi_samples(pair, window_hours, now_sec),
  };
}
