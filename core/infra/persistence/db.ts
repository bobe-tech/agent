// TS-обёртка над пулом/исполнителем из core/db.js (порт Задачи 7 не дублирует логику —
// тонкий ре-экспорт существующего JS-модуля через объявление типов core/db.d.ts).
// infra МОЖЕТ импортировать pg/db; домен — нет.
export {
  createPool,
  getPool,
  getExecutor,
  query,
  withTransaction,
  transaction,
} from '../../db.js';
export type { QueryResultLike } from '../../db.js';
