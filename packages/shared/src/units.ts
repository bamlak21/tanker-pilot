export type VolumeUnit = 'gal' | 'L' | 'bbl';

const GALLONS_PER_LITER = 0.2641720524;
const GALLONS_PER_BARREL = 42;

export function toGallons(quantity: number, unit: VolumeUnit): number {
  if (unit === 'gal') return Math.round(quantity * 100) / 100;
  if (unit === 'L') return Math.round(quantity * GALLONS_PER_LITER * 100) / 100;
  if (unit === 'bbl') return Math.round(quantity * GALLONS_PER_BARREL * 100) / 100;
  return quantity;
}

export function formatMoneyCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}$${(abs / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function celsiusToFahrenheit(c: number): number {
  return (c * 9) / 5 + 32;
}

export function formatLabel(value: string): string {
  return value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
