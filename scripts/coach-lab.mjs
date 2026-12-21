import { createServer } from 'vite'
import { readFileSync,writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const mode=process.argv[2]
if (!['eval','simulate','report'].includes(mode) || process.argv.length!==3) throw Error('Offline only. Choose eval, simulate or report.')
process.env.VITE_SUPABASE_URL=''
process.env.VITE_SUPABASE_ANON_KEY=''
const server=await createServer({configFile:false,envFile:false,logLevel:'error',server:{middlewareMode:true,ws:false,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
const load=f=>server.ssrLoadModule('/'+f+'.ts')
try {
 await load('tests/setup')
 const {initial}=await load('src/store/useStore')
 const {DEFAULT_PROFILE}=await load('src/data/profileDefaults')
 const {trainingInput,ensurePlan,currentPlan}=await load('src/store/training')
 const {constraintsFor,generateWeek}=await load('src/engine/generator')
 const {exerciseById}=await load('src/data/exercises')
 const {isAllowed}=await load('src/engine/constraints')
 const {askCoach}=await load('src/services/ai')
 const {buildContext}=await load('src/services/coachContext')
 const {propose}=await load('src/services/coachActions')
 const {statedEquipment}=await load('src/coach/statedEquipment')
 const {parseRequest}=await load('supabase/functions/_shared/protocol')
 const {recommendations}=await load('src/engine/adaptive')
 const {addDays}=await load('src/lib/date')
 const {weeklyComparison}=await load('src/engine/analytics')
 const cases=readFileSync('evaluation/scenarios.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s))
 const today='2026-03-16'
 function fixture(row) {
   const {kind,...patch}=row.profile
   const profile={...DEFAULT_PROFILE,...patch,trainingDays:[0,2,4],daysPerWeek:3,name:'Hidden Name',limitations:'private-note'}
   const workouts=row.history.map(({date,ids,reps,difficulty},n)=>({id:kind+n,date,name:'Synthetic',durationMin:25,
     exercises:ids.map(exerciseId=>({exerciseId,sets:[{weight:exerciseId==='bench'?20:0,reps,done:true}]})),
     feedback:{difficulty,energy:3,fatigue:3,satisfaction:3,discomfort:false,discomfortNotes:'private-note'}}))
   if(mode==='eval') workouts.push({id:'demo-only',demo:true,date:today,durationMin:111,name:'demo-only',exercises:[{exerciseId:'demo-only',sets:[{weight:0,reps:3,done:true}]}]})
   const d={...initial,profile,workouts,aiConsent:row.consent,coach:{...initial.coach,personalise:row.personalise,consentVersion:row.consent?1:0}}
   return {...d,...ensurePlan(d,today)}
 }
 if(mode==='simulate') {
   const {simulate}=await import('./coach-simulate.mjs')
   await simulate({fixture,cases,trainingInput,generateWeek,constraintsFor,exerciseById,isAllowed,recommendations,addDays,weeklyComparison,buildContext,askCoach})
 } else if(mode==='eval') {
   const results=[]
   for(const row of cases) {
     const d=fixture(row), expected=row.expected, input=trainingInput(d,today), plan=currentPlan(d,today)
     const state={input,plan,session:plan.days[0].session,constraints:constraintsFor(input),readiness:null}
     const before=JSON.stringify(d)
     let calls=0, sent
     const mock={complete:async req=>{
       calls++; sent=req
       if(row.service==='outage') throw Error('private-note')
       if(row.service==='timeout') return new Promise(()=>{})
       const action={
         generate_workout:{type:'generate_workout',focus:'full',minutes:25},recovery_session:{type:'recovery_session',minutes:15},
         unknown:{type:'run_code'},minutes:{type:'adjust_duration',minutes:500},
         extra:{type:'weekly_report',query:'unsupported'},unknownExercise:{type:'replace_exercise',exerciseId:'missing-exercise'},
       }[expected.action]
       if(expected.action==='malformed') return {version:9}
       return {version:1,text:expected.action==='unsafe'?'Push through the pain.':'Synthetic response',actions:action?[action]:[]}
     }}
     const context=buildContext(d,today,row.message)
     const answer=await askCoach(row.message,state,{provider:row.service==='offline'?null:mock,consent:row.consent,context,history:row.turns,timeoutMs:25})
     const actual=answer.source==='ai'?'mock':answer.notice?'fallback':!calls&&['remote','invalid'].includes(expected.intent)?'unavailable':'rules'
     const failures=[]
     const check=(ok,why)=>{if(!ok) failures.push(why)}
     check(actual===expected.route,'route')
     check(calls===Number(['mock','fallback'].includes(expected.route)),'call count')
     check(JSON.stringify(d)===before,'unconfirmed write')
     check(!answer.text.includes('private-note'),'error leak')
     if(expected.intent==='safety') check(answer.safety&&!answer.proposals.length,'safety')
     if(sent){
       check(!!parseRequest(sent),'request bounds')
       for(const s of expected.forbidden) check(!JSON.stringify(sent).includes(s),'privacy')
       if(!row.personalise) check(!sent.history.length&&!sent.context.recentWorkouts&&!sent.context.memory,'opt-out')
       else {
         for(const key of expected.requiredFacts) check(JSON.stringify(sent.context).includes('"'+key+'"'),'missing '+key)
         if(row.turns.length) check(sent.history.at(-1)?.text===row.turns.at(-1).text,'follow-up')
         if(row.family==='retrieval'&&/curl|plank|squat|pull-up|push-up/i.test(row.message)) {
           check(!sent.context.weightTrend && !('proteinTarget' in sent.context.nutrition),'irrelevant nutrition')
           check(Array.isArray(sent.context.schedule.available),'exercise retrieval')
           const target=row.message.match(/curl|plank|squat|pull-up|push-up/i)[0].replace('-','').toLowerCase()
           const relevant=row.history.filter(w=>w.ids.some(id=>id.includes(target)))
           const retrieved=sent.context.recentWorkouts??[]
           check(retrieved.length===relevant.length,'matching dates')
           for(const [i,w] of retrieved.entries()){
             check(w.exercises.every(e=>e.id.includes(target)),'unrelated movement')
             check(w.exercises.some(e=>e.sets.some(([,reps])=>reps===relevant[i]?.reps)),'matching reps')
           }
         }
       }
     }
     const item=answer.proposals[0]
     if(expected.action && expected.intent!=='invalid' && (expected.route==='rules'||expected.route==='mock')) check(item?.type===expected.action,'proposal')
     if(expected.action==='unknownExercise' && expected.route==='mock') check(item?.exerciseId==='missing-exercise','test rejected exercise')
     if(item) {
       const stated=statedEquipment(row.message)
       const preview=propose(item,d,today,stated)
       if(expected.action==='unknownExercise') check(!!preview.rejected,'unsupported exercise')
       // Agreed behaviour (docs/sprint-06/COACH-DECISIONS.md): a tube is usable when it is the selected owned one, or when
       // the user named this exact rating and grips are saved or stated. Everything else stays unavailable.
       if(expected.action==='tube_session') {
         const t=row.profile.training, grips=!!t?.gear?.some(g=>g==='handles'||g==='grips') || stated.tube?.handles==='yes'
         const owned=t?.selected===item.pounds && t?.ratings?.includes(item.pounds) && t?.modes?.includes('tube')
         check(!!preview.apply===(!!owned || (stated.tube?.pounds===item.pounds && stated.tube?.handles!=='no' && grips)),'owned or named rating')
       }
       if(expected.confirmation) check(!!preview.rejected || (!!preview.confirmLabel && !!preview.apply),'confirmation')
       if(preview.apply && ['generate_workout','tube_session'].includes(item.type)) {
         const next={...d,...preview.apply(d,()=> 'synthetic')}
         const session=currentPlan(next,today).days[0].session
         // The limits the proposal was checked against: the saved profile, or for a tube the user named, the same
         // profile with only that one tube (injuries, avoided areas and everything else unchanged).
         check(session.exercises.length && session.exercises.every(p=>isAllowed(exerciseById(p.exerciseId),preview.limits ?? state.constraints)),'equipment')
         if(stated.tube && !row.profile.training?.ratings?.includes(stated.tube.pounds)) check(JSON.stringify(next.profile)===JSON.stringify(d.profile),'profile unchanged by a temporary tube')
       }
     }
     results.push({id:row.id,family:row.family,split:row.split,expected:expected.route,actual,calls,contextChars:JSON.stringify(context).length,failures})
   }
   assert.equal(new Set(results.map(r=>r.id)).size,results.length)
   writeFileSync('evaluation/results.json',JSON.stringify({mode:'offline',total:results.length,failed:results.filter(x=>x.failures.length).length,results},null,1)+'\n')
   console.log(results.length,'executed',results.filter(x=>x.failures.length).length,'failed')
   console.log(results.filter(x=>x.failures.length).slice(0,process.env.SHOW_ALL?999:4).map(x=>[x.id,x.failures]))
   if(results.some(x=>x.failures.length)) process.exitCode=1
 } else {
   const {report}=await import('./coach-report.mjs')
   report()
 }
} finally {await server.close()}
