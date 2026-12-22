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

import { compareReports, confirmReport } from '../src/science/report'
import { preview } from '../src/science/plan'
import { initial } from '../src/store/useStore'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
const today = '2026-12-21'
const make = (lines: string) => confirmReport(parseReport(lines, 'PDF'), true, today)
const baseline = make('Date 2026-12-16\nModel: One\nBody mass | 75 | kg\nBody fat rate | 20 %')
const latest = make('Measurement Date 2026-12-21 17:00\nDevice: One\nWt (kg)\n74\nPBF 18 %\nWaist girth 840 mm')
it('synthetic devices with table, stacked, and imperial readings', () => {
  expect(latest.values).toEqual({ Weight: '74', 'Body fat': '18', Waist: '84' })
  expect(parseReport('Scale: Two\nBody wt 150 pounds | Stature 70 inches | Basal metabolism 6276 kJ', 'OCR').values).toEqual(
    { Weight: '68.04', Height: '177.8', BMR: '1500' },
  )
  expect(parseReport('Weight | Height | 72 kg | 170 cm').values.Weight).toBeUndefined()
  expect(parseReport('Weight\n70–75 kg').values).toEqual({})
})
it('orders change by date and avoids cross-device estimate comparisons', () => {
  expect(compareReports(latest, baseline, today).join()).toContain('-2 percentage points')
  expect(compareReports({ ...latest, device: 'Two' }, baseline, today)).toEqual(['Weight · 75 → 74 kg (-1 kg)'])
  expect(compareReports(latest, latest, today)).toEqual([])
})
it('uses confirmed inputs without changing plans, blocks contraindications and stale reports', () => {
  const check = {
    date: today,
    sleepHours: 8,
    sleepQuality: 5,
    energy: 5,
    soreness: 1,
    stress: 1,
    motivation: 5,
    painAreas: [],
    redFlag: false,
  }
  const data = { ...initial, profile: { ...DEFAULT_PROFILE }, checkIns: [check] }
  const plan = preview(data, latest, today, true)!
  expect(plan.menu.meals.length).toBeGreaterThan(0)
  expect(plan.session?.exercises.length).toBeGreaterThan(0)
  expect(data.profile.weightKg).toBe(70)
  expect(preview(data, baseline, today, true)).toBeNull()
  expect(preview(data, latest, today, false)).toBeNull()
  expect(preview({ ...data, profile: { ...DEFAULT_PROFILE, age: 16 } }, latest, today, true)).toBeNull()
  expect(preview({ ...data, checkIns: [{ ...check, redFlag: true }] }, latest, today, true)).toBeNull()
  expect(preview({ ...data, checkIns: [] }, latest, today, true)?.session).toBeNull()
  expect(
    preview(
      {
        ...data,
        checkIns: [{ ...check, energy: 1, soreness: 5, sleepHours: 2, stress: 5, motivation: 1, sleepQuality: 1 }],
      },
      latest,
      today,
      true,
    )?.session,
  ).toBeNull()
})
it('limits ambiguous pound transcription to OCR and keeps the uncorrected text',()=>{
 const r=parseReport('Body weight 150 Ib','OCR')
 expect(r.values.Weight).toBe('68.04')
 expect(r.originals[0]).toMatchObject({raw:'Body weight 150 Ib',confidence:'low'})
 expect(parseReport('Body weight 150 Ib','text').values).toEqual({})
})
