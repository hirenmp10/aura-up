import { exerciseById } from '../data/exercises'
import { exerciseTrends, monthlyComparison, personalRecords } from '../engine/analytics'
import type { CoachState } from '../engine/coach'
import { completed, guidance } from '../engine/review'
import { addDays } from '../lib/date'
import type { AiAction, ChatTurn } from '../../supabase/functions/_shared/protocol'

type Insight = {text:string; proposals:AiAction[]}
export const reviewQuestion = /review my (?:last|latest) workout|yesterday.*(?:difficult|hard)|flagged exercises|final two|last two exercises|couldn['’]?t finish/i
export const followUp = /^(?:and |what about|how about|make |explain|compare it|which |same |replace (?:them|it|the)|why|show me the final|what should i focus|include |adapt |i (?:have|only|can|go|train))/i

/** A proposal describes intent. Only the card resolves dates, movements and eligibility. */
export function insight(q:string, state:CoachState, turns:ChatTurn[]):Insight|null {
  const {input,session}=state
  const history = turns.filter(x=>x.role==='user').slice(-5).map(x=>x.text).join(' ')
  const say = (text:string,...proposals:AiAction[])=>({text,proposals})
  const thread = history+' '+q
  if (/cannot|can't|can’t/i.test(q) && /gym/i.test(q) && /saturday/i.test(q)) {
    return say('Review a one-day equipment-free swap.',{type:'plan_week',pattern:'saturday_home',minutes:input.profile.sessionMinutes})
  }
  const weekend = /gym on weekends|gym on (?:the )?weekend/i.test(thread)
  const tubes = /tubes?/i.test(thread)
  if ((/show me the final plan|make each session shorter/i.test(q) || (weekend && /calisthenics/i.test(q) && /weekdays/i.test(q))) && tubes && (weekend || /four days|4 days/i.test(thread))) {
    if (!weekend && !/wednesday/i.test(thread)) return say('Which weekday should I leave free?')
    const minutes = /shorter/i.test(q) ? Math.max(10,input.profile.sessionMinutes-10) : input.profile.sessionMinutes
    return say('Review the available days, equipment and changes to your defaults.',{type:'plan_week',pattern:weekend?'weekend_gym':'home_tubes',minutes})
  }
  if (/^(apply|confirm|accept) (that|it|the change)/i.test(q)) return say('Review the proposal above and use its confirmation button. No change has been made here.')
  if (/replace the second (one|exercise)/i.test(q)) {
    if (!session?.exercises[1] || /previous|yesterday|another|draft/i.test(history)) return say('Which exercise should I replace in today’s workout?')
    const exerciseId = session.exercises[1].exerciseId
    return say(`Review a swap for the second exercise in today’s plan, ${exerciseById(exerciseId).name}.`,{type:'replace_exercise',exerciseId})
  }
  const rating = q.match(/\b(10|15|20|25|30)\s*lbs?\b/i)
  const minutes = q.match(/\b(\d+)\s*min/i)
  // A tube's rating is not a weight. Correct the premise and plan nothing on it.
  if (/tubes?\b/i.test(q) && /\bkgs?\b|kilo|dumbbell/i.test(q) && /equal|equiv|same as|=|convert|right\s*\?|\bis it\b|\blike a\b/i.test(q)) {
    return say(`No. ${rating ? `“${rating[0]}” is` : 'A tube’s rating is'} the maker’s figure at one particular stretch. A tube gives almost nothing when slack and more the further it stretches, so it never matches a fixed dumbbell weight through a rep. I track tube work by rating, reps and effort, never as kilograms. Ask for a tube session and I’ll plan it with the tube itself.`)
  }
  // "I just bought a 15 lb tube" is news, not a request: it needs saving with its grips before anything is planned.
  // "Got my tube with me" means "I have it now", so only buying counts as news.
  if (/\b(?:bought|ordered|purchased|picked up|got (?:a|myself a|my(?:self)?) new)\b/i.test(q) && /tubes?\b/i.test(q) && !minutes && !/\b(?:plan|session|workout|train|routine|give|make|build|use it|what can)\b/i.test(q)) {
    const which = rating ? `the ${rating[1]} lb tube` : 'the tube and its rating'
    return say(`Add ${which} in Profile under Training modes → Resistance Tube, and say whether it has factory grips or compatible handles. Then ask me for a tube session and I’ll plan with it.`)
  }
  if (rating && minutes && /tube/i.test(q) && !/combine|calisthenics|beast/i.test(q)) {
    const n = Number(minutes[1])
    if (n<10 || n>120) return say('How many minutes do you have between 10 and 120?')
    if (/no (?:grips|handles)|without (?:grips|handles)/i.test(q)) return say('Which manufacturer-approved grip is available?')
    return say('Check the proposed single-tube setup. No anchor or stacking is required.',{type:'tube_session',minutes:n,pounds:Number(rating[1])})
  }
  if (/^(?:bro )?make it easier[.!]?$/i.test(q) && !/previous|yesterday|draft/i.test(history)) return say('Review a lighter version of today’s plan.',{type:'modify_today',change:'easier'})
  const logs = completed(input.workouts,input.today)
  if (/what should i focus on next/i.test(q) && /pull[- ]?up/i.test(history)) {
    const day = addDays(input.today,-1)
    const entries = logs.filter(w=>w.date===day && w.practice?.pullup?.assistance)
    const count = entries.flatMap(w=>w.exercises.filter(e=>e.exerciseId==='pullup').flatMap(e=>e.sets.filter(s=>s.done))).length
    const evidence = count ? `Yesterday · ${count} logged assisted pull-up sets.` : 'I cannot confirm assisted sets in yesterday’s log.'
    return say(evidence+' Track assistance and controlled, pain-free lowering with the same setup. Use a rated bar and qualified supervision for unfamiliar equipment. Assisted counts cannot establish readiness for an unassisted rep.')
  }
  if (/personal records|my (?:prs|bests)\b/i.test(q)) {
    const rows = personalRecords(logs).slice(-5)
    return say(rows.length ? rows.map(r=>`${exerciseById(r.exerciseId).name} · ${r.type.replaceAll('_',' ')} ${r.value} · ${r.date}`).join('\n') : 'No personal records logged yet.')
  }
  if (/progress (?:this|last) month|compare it with the previous month/i.test(q)) {
    if (!logs.length) return say('No workouts logged yet, so I can’t tell yet. There is no comparison to make.')
    const rows = monthlyComparison(logs,input.today)
    return say('Rolling 28 days through today vs the preceding 28 days of logs\n'+rows.map(r=>`${r.label} · ${r.current} vs ${r.previous}`).join('\n'))
  }
  if (/which exercise improved most|explain how you calculated that/i.test(q) && /progress|previous month|improved most/i.test(history)) {
    const recent = logs.filter(w=>w.date>=addDays(input.today,-27))
    const best = exerciseTrends(recent).filter(t=>t.changePct!==null && t.changePct>0 && !recent.some(w=>w.practice?.[t.exerciseId]?.assistance))
      .sort((a,b)=>(b.changePct ?? 0)-(a.changePct ?? 0))[0]
    return say(best ? `${exerciseById(best.exerciseId).name} · +${best.changePct}% across ${best.sessions} logged sessions in 28 days. I compare first and last best set scores, using reps or time for unweighted sets and an estimated strength score for weights. This is a log trend, not a technique assessment.` : 'No positive comparable trend with at least three sessions in the last 28 days.')
  }
  const replace = /replace them|ease (?:the )?flagged/i.test(q)
  if (!reviewQuestion.test(q) && !(replace && /final two|last two exercises/i.test(history))) return null
  const yesterday = /yesterday/i.test(q) || (!/my (last|latest) workout/i.test(q) && /yesterday/i.test(history))
  const candidates = yesterday ? logs.filter(w=>w.date===addDays(input.today,-1)) : logs
  const w = candidates.at(-1)
  if (!w) return say(yesterday ? 'I found no completed workout yesterday. Which date do you mean?' : 'No completed workout is recorded yet. Which session do you mean?')
  if (candidates.filter(x=>x.date===w.date).length>1) return say('I see multiple workouts that day. Which session did you mean?')
  const review = guidance(w,input)
  const pair = /final two|last two exercises/i.test(q) || (replace && /final two|last two exercises/i.test(history))
  const facts = pair ? review.facts.slice(-2) : review.facts.slice(-6)
  const text = [`${w.date} · ${w.durationMin} min · ${review.difficulty ? 'workout difficulty '+review.difficulty+'/5' : 'no workout rating'}`,
    ...facts.map(f=>`${exerciseById(f.id)?.name ?? 'Unknown movement'} · ${f.sets} ${f.sets===1?'set':'sets'} · ${f.total} ${f.unit} · ${f.feeling ?? 'no exercise rating'}`)].join('\n')
  if (w.feedback?.discomfort) return say(text+'\n'+review.suggestion)
  if ((pair && facts.length===2 && /replace|difficult|problem|hard|easier/i.test(q)) || (!pair && review.flagged.length)) {
    return say(text+'\nReview the changes before applying them.',{type:'ease_recent',when:yesterday?'yesterday':'last',scope:pair?'final_two':'flagged'})
  }
  return say(text+'\n'+(/difficult|hard|finish/i.test(q) ? 'Which movements were difficult?' : review.suggestion))
}
