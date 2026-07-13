import Big from 'big.js';

// Единый десятичный тип SMC: не-целые значения (деньги/цены/размеры/коэффициенты/статистика) — Big.js, без float.
export type Dec = Big;

// Построить Big из строки/числа/Big (строки CSV передавать как есть, без промежуточного Number()).
export function dec(x: string | number | Big): Big {
  return Big(x);
}

// Строка ровно с 8 знаками (bcmath scale=8) — для снапшотов/сериализации.
export function s8(x: Big): string {
  return x.toFixed(8);
}
