import Big from 'big.js';
import type { Dec } from './decimal.js';

export interface SizingParams {
  risk_pct: Dec;      // доля эквити на риск (дефолт задаёт вызывающий, обычно 0.01)
  max_leverage?: Dec; // маржинальный кап (дефолт 1 = плечо 1:1)
}

// Размер позиции (база): при движении цены до стопа теряем ровно risk_pct эквити.
// Если стоп настолько узкий, что notional превышает плечо, размер режется капом (риск тогда < 1%).
export function position_size_base(
  equity: Dec, entry: Dec, stop: Dec, params: SizingParams,
): Dec {
  const stop_dist = entry.minus(stop).abs();
  if (stop_dist.lte(0)) return Big(0);
  const risk_usd = equity.times(params.risk_pct);
  let size = risk_usd.div(stop_dist);
  const max_notional = equity.times(params.max_leverage ?? Big(1));
  if (size.times(entry).gt(max_notional)) size = max_notional.div(entry);
  return size;
}
