import { text } from '../locale';

const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

// Shown in place of a missing reading, as the host does. Labels for assistive technology use words instead.
export const placeholder = '—';

export function shortAddress(address: string) {
  return address.replace(/:22$/, '');
}

export function bytes(value: number, compact = false) {
  let amount = Math.max(0, value);
  let unit = 0;
  // Advance the unit before rounding to four digits in a server row.
  const limit = compact ? 999.5 : 1024;
  while (amount >= limit && unit < units.length - 1) {
    amount /= 1024;
    unit++;
  }
  const digits = unit === 0 || amount >= (compact ? 9.95 : 100) ? Math.round(amount) : amount.toFixed(1);
  return compact ? digits + units[unit][0] : digits + ' ' + units[unit];
}

export function rate(value: number | undefined, compact = false) {
  return value === undefined ? placeholder : bytes(value, compact) + '/s';
}

export function percent(value: number) {
  return Math.round(value) + '%';
}

export function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return text.system.duration(Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60);
}

export type Tone = 'normal' | 'warning' | 'danger';

export function tone(value: number): Tone {
  return value >= 95 ? 'danger' : value >= 85 ? 'warning' : 'normal';
}
