import { describe, expect, it } from 'vitest';
import { toGallons, formatMoneyCents, celsiusToFahrenheit, formatLabel } from './units.js';

describe('units', () => {
  it('converts liters and barrels to gallons', () => {
    expect(toGallons(1000, 'gal')).toBe(1000);
    expect(toGallons(100, 'bbl')).toBe(4200);
    expect(toGallons(3785.41, 'L')).toBeCloseTo(1000, 0);
  });

  it('formats cents cleanly', () => {
    expect(formatMoneyCents(122000)).toBe('$1,220.00');
    expect(formatMoneyCents(-550)).toBe('-$5.50');
  });

  it('converts Celsius to Fahrenheit', () => {
    expect(celsiusToFahrenheit(0)).toBe(32);
    expect(celsiusToFahrenheit(18.3)).toBeCloseTo(64.94, 1);
  });

  it('formats enum labels without underscores', () => {
    expect(formatLabel('heating_oil')).toBe('Heating Oil');
    expect(formatLabel('PENDING_APPROVAL')).toBe('Pending Approval');
    expect(formatLabel('IN_REPAIR')).toBe('In Repair');
  });
});
