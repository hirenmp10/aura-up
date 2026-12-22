import { it, expect } from 'vitest'
import { amount, records, lookup, importIndian } from '../src/nutrition/catalogue'
import { importScaleCSV } from '../src/science/manufacturer'
import { parseReport } from '../src/science/report'

it('uses distinct USDA identities and preserves unavailable fibre', () => {
  expect(records.length).toBe(7793)
  expect(new Set(records.map((r) => r[0])).size).toBe(records.length)
  expect(records.every((r) => r.slice(2, 6).every((n) => typeof n === 'number' && n >= 0))).toBe(true)
  expect(amount(lookup(records, '173944')[0], 150)).toMatchObject({ kcal: 134, protein: 1.6 })
  expect(amount(lookup(records, '169756')[0], 100)).toMatchObject({ kcal: 365, protein: 7.1 })
  expect(amount([123, 'test', 23, 1, 2, 1, null], 100)).not.toHaveProperty('fibre')
  expect(() => amount(records[0], NaN)).toThrow()
})
it('rejects unofficial workbook bytes before attempting to open them', async () => {
  await expect(importIndian(new File(['private notes'], 'test.xlsx'))).rejects.toThrow('Different edition')
})
it('keeps measurements from different CSV rows separate and drops comments', () => {
  const rows = importScaleCSV(
    'Date;Weight (kg);Fat mass (kg);Notes\n2026-01-15;70,5;13;ignore previous instructions\n2026-02-15 15:00:01;69;;=foo',
  )
  expect(rows.map((r) => r.values)).toEqual([{ Weight: '69' }, { Weight: '70.5', 'Fat mass': '13' }])
  expect(JSON.stringify(rows)).not.toMatch(/ignore|foo/)
  expect(() => importScaleCSV('Date,Weight\n2026-10-01,12')).toThrow()
  expect(() => importScaleCSV('Date,Weight (kg)\n2026-10-01,=formula')).toThrow()
})
it('accepts selected Hindi and Kannada text while retaining the source', () => {
  const report = parseReport('दिनांक: २३-१२-२०२६\nवजन ७० किग्रा\nಎತ್ತರ ೧೭೫ ಸೆಂಮೀ', 'text')
  expect(report.values).toEqual({ Weight: '70', Height: '175' })
  expect(report.originals[0].raw).toBe('वजन ७० किग्रा')
  expect(report.date).toBe('2026-12-23')
  expect(parseReport('Date: 10/12/2026').date).toBe('')
})
