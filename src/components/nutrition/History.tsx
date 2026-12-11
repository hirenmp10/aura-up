import { dayLabel, todayKey } from '../../lib/date'
import { estimateNutrition } from '../../nutrition/estimate'
import { dailyNutrition, weeklyNutrition } from '../../nutrition/summary'
import { useStore } from '../../store/useStore'
import { Card, ProgressBar, SectionTitle } from '../ui'

export function NutritionHistory() {
  const { food, water, targets, profile, nutritionPrefs } = useStore()
  const today = todayKey()
  const days = dailyNutrition(food, water, today).reverse()
  const week = weeklyNutrition(food, water, today)
  const showCalories = estimateNutrition(profile!, nutritionPrefs).showCalories

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Card>
        <SectionTitle title="Last 7 days" />
        {week.loggedDays ? (
          <p className="text-sm">
            Average on {week.loggedDays} logged day{week.loggedDays > 1 ? 's' : ''}:{showCalories && ` ${week.avgKcal} kcal,`} {week.avgProtein} g protein.
          </p>
        ) : <p className="text-sm text-fog">No food logged in the last 7 days.</p>}
        <p className="text-sm text-fog">{week.avgWaterMl ? `Water: ${week.avgWaterMl} ml on average over ${week.waterDays} day${week.waterDays > 1 ? 's' : ''}.` : 'No water logged.'}</p>
      </Card>
      <Card>
        <SectionTitle title="Daily log" />
        <ul className="space-y-3">
          {days.map((d) => (
            <li key={d.date}>
              <p className="flex justify-between gap-2 text-sm">
                <b>{dayLabel(d.date)}</b>
                <span className="text-fog">{d.entries ? `${showCalories ? `${Math.round(d.kcal)} kcal · ` : ''}${Math.round(d.protein)} g protein` : 'Nothing logged'}</span>
              </p>
              <div className="mt-1 flex items-center gap-2">
                <div className="flex-1"><ProgressBar value={d.waterMl} max={targets.waterMl} color="#4fd8f5" /></div>
                <span className="w-16 text-right text-xs text-fog">{d.waterMl} ml</span>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
