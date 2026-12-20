import {writeFileSync} from 'node:fs'

export async function simulate({fixture,cases,trainingInput,generateWeek,constraintsFor,exerciseById,isAllowed,recommendations,addDays,weeklyComparison,buildContext,askCoach}) {
  const stats={seed:427,users:24,weeks:10,generated:0,completed:0,partial:0,missed:0,rest:0,edited:0,deleted:0,recommendations:0,byKind:{},invalid:0,failures:[]}
  let seed=stats.seed
  const random=()=> (seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296
  for(let user=0;user<stats.users;user++){
    const d=fixture(cases[user%8])
    d.workouts=[]
    const owner='user-'+user+'-'
    const consent=d.aiConsent
    for(let week=0;week<stats.weeks;week++){
      const today=addDays('2026-03-16',week*7)
      const check=(ok,reason)=>{if(!ok)stats.failures.push({user,week,reason})}
      if(week===3) d.profile.trainingDays=[1,3,5]
      if(week===5) d.profile.goal='strength'
      if(week===6) d.coach={...d.coach,personalise:false}
      if(week===7) d.exercisePrefs={...d.exercisePrefs,avoided:['pushup']}
      if(user%3===0) d.profile.availableEquipment=week%2?['dumbbells','bench']:[]
      if(user%4===0) d.profile.sessionMinutes=20
      if(week===8 && user%2===0) d.profile.training={modes:['calisthenics'],gear:[],gymDays:[],ratings:[]}
      const input=trainingInput(d,today)
      const plan=generateWeek(input)
      const logs=[]
      for(const day of plan.days){
        if(day.type!=='training'){stats.rest++; continue}
        stats.generated++
        const moves=day.session.exercises
        const limits=constraintsFor(input,day.date)
        if(!moves.length||new Set(moves.map(m=>m.exerciseId)).size!==moves.length||moves.some(m=>!isAllowed(exerciseById(m.exerciseId),limits))){
          stats.invalid++; check(false,'empty, duplicate or unavailable movement')
        }
        if((week>=3&&week<=5&&user%5===0)||random()<.17){stats.missed++;continue}
        const partial=random()<.22 && moves.length>1
        if(partial) stats.partial++
        else stats.completed++
        const difficulty=random()<.35?5:2
        logs.push({id:owner+day.date,date:day.date,durationMin:partial?10:day.session.minutes,name:'Synthetic',
          exercises:(partial?moves.slice(0,1):moves).map(m=>({exerciseId:m.exerciseId,sets:Array.from({length:partial?1:m.sets},()=>({weight:m.weightKg??0,reps:m.reps,done:true}))})),
          ...(user%4!==1 && {feedback:{difficulty,fatigue:difficulty,energy:3,satisfaction:3,discomfort:false}})})
      }
      if(week===2 && logs.length){logs[0].durationMin=19;stats.edited++}
      if(week===4 && logs.length){logs.pop();stats.deleted++}
      d.workouts=[...d.workouts,...logs]
      const end=addDays(today,6)
      const [count,time,sets]=weeklyComparison(d.workouts,end)
      check(count.current===logs.length && time.current===logs.reduce((a,w)=>a+w.durationMin,0) &&
        sets.current===logs.flatMap(w=>w.exercises.flatMap(e=>e.sets)).length,'history totals')
      const snapshot=JSON.stringify([d,plan])
      const now=trainingInput(d,end)
      const items=recommendations(now,plan)
      stats.recommendations+=items.length
      for(const r of items){
        stats.byKind[r.kind]=(stats.byKind[r.kind]??0)+1
        check(!!r.why,'missing reason')
        if(r.kind==='overload'){
          const prior=now.workouts.filter(w=>w.exercises.some(e=>e.exerciseId===r.exerciseId)).slice(-2)
          check(prior.length===2 && prior.every(w=>w.feedback && w.feedback.difficulty<=3 && w.feedback.fatigue<=3),'unearned progression')
          const moves=prior.at(-1)?.exercises.find(e=>e.exerciseId===r.exerciseId)
          const base=Math.min(...(moves?.sets.map(s=>s.reps)??[]))
          check(!r.reps || r.reps<=base+(exerciseById(r.exerciseId).measure==='sec'?5:1),'excessive jump')
        }
        if(r.replacementId) check(isAllowed(exerciseById(r.replacementId),constraintsFor(now)),'unavailable swap')
      }
      const context=buildContext(d,end,'Compare my last workouts')
      check(d.aiConsent===consent && (week<6 || !d.coach.personalise),'privacy changed')
      check(!JSON.stringify(context).includes('user-') && (d.coach.personalise||!context.recentWorkouts),'identity or opt out')
      const answer=await askCoach('Compare it with the previous month',{input:now,plan,constraints:constraintsFor(now),readiness:null},{provider:null,consent:false,history:[{role:'user',text:'Show my progress this month'}]})
      check(answer.source!=='ai' && JSON.stringify([d,plan])===snapshot,'automatic mutation')
      check(d.workouts.every(w=>w.id.startsWith(owner)) && new Set(d.workouts.map(w=>w.id)).size===d.workouts.length,'mixed or duplicate records')
    }
  }
  writeFileSync('evaluation/simulation.json',JSON.stringify(stats,null,2)+'\n')
  writeFileSync('docs/TRAINING-SIMULATION-RESULTS.md',`# Virtual training histories

Run npm run coach:simulate. Seed ${stats.seed}. ${stats.users} synthetic profiles over ${stats.weeks} weeks each.

| Measure | Count |
| --- | ---: |
${Object.entries(stats).filter(([,n])=>typeof n==='number').map(([k,n])=>'| '+k+' | '+n+' |').join('\n')}
| Failed assertions | ${stats.failures.length} |

Drafts by kind — ${JSON.stringify(stats.byKind)}. Counts include repeated suggestions across weeks. Completed and partial are separate, before deletion. Missed means no synthetic log. Rest counts scheduled days off.

Eight profile templates vary venue, experience, mode and consent. The runner changes time, equipment, goal, schedule, preferences and sharing. Some histories include three weeks off or missing feedback. It checks movement eligibility, nonempty sessions, uniqueness, weekly count, minutes and sets after edits and deletions, draft reasons, two manageable ratings before increases, bounded rep increments and eligible swaps, unchanged plans and logs after suggestions and an offline follow-up, and identity and opt-out boundaries. Results cover generated plans and synthetic logs, without automatic acceptance. They cannot establish long-term progression safety, adherence, cross-device sync or physiological benefit. See evaluation/simulation.json for individual failures.
`)
  console.log(JSON.stringify({...stats,failures:stats.failures.slice(0,3)}))
  if(stats.failures.length) process.exitCode=1
}
