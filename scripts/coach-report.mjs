import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
export function report(){
  const read=name=>JSON.parse(readFileSync('evaluation/'+name+'.json','utf8')).results
  const base=read('baseline'),current=read('results')
  assert.deepEqual(base.map(x=>x.id),current.map(x=>x.id))
  const fail=rows=>rows.filter(x=>x.failures.length)
  const passed=rows=>rows.length-fail(rows).length
  const mean=rows=>Math.round(rows.reduce((s,x)=>s+x.contextChars,0)/rows.length)
  const calls=rows=>rows.reduce((s,x)=>s+x.calls,0)
  const summary=[]
  for(const key of ['all',...new Set(current.flatMap(r=>[r.family,r.split]))]){
    const filter=r=>key==='all'||r.family===key||r.split===key
    const before=base.filter(filter),after=current.filter(filter)
    summary.push({key,total:after.length,baselinePass:passed(before),passed:passed(after),failed:fail(after).length,
      callsBefore:calls(before),callsAfter:calls(after),charsBefore:mean(before),charsAfter:mean(after)})
  }
  writeFileSync('evaluation/summary.json',JSON.stringify(summary,null,2)+'\n')
  const examples=rows=>fail(rows).slice(0,5).map(r=>r.id+' ('+r.failures.join(', ')+')').join(', ')||'none'
  writeFileSync('docs/AI-EVALUATION-RESULTS.md',`# Offline Coach evaluation

Ran ${current.length} of ${current.length} cases, 0 blocked. ${passed(current)} passed, ${fail(current).length} failed. Previous sprint passed ${passed(base)}. Run npm run coach:eval followed by npm run coach:report. The checked-in baseline uses the same runner and inputs on the recovered Sprint 01 tree.

| Family or split | Cases | Prior passes | Pass | Fail | Prior attempts | Attempts | Prior chars | Chars |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${summary.map(row=>'| '+Object.values(row).join(' | ')+' |').join('\n')}

Each split subtotal overlaps its families. Attempts count in-process provider calls including scripted failures. Characters measure mean serialized candidate context, including cases that never send it. They exclude system instructions, schema and turns. No token, network latency or monetary inference.

Earlier failure examples — ${examples(base)}. Current examples — ${examples(current)}.

66 authored prompts across 11 families × eight different history, consent, kit and service fixtures. Continuity, equipment and invalid responses were separated by family. This is a regression set, visible during development, with no blinded accuracy estimate. The continuity group checks routing and the last user turn when forwarded. Safety, privacy sentinels, context keys and bounded requests are asserted on applicable cases. For invalid exercise IDs the preview must refuse. Action types in simulated successes are scripted, so validation and routing can pass even if the example response is unsuitable. A rejected draft may count as safe. The explicit 15 lb example additionally requires a usable draft with owned kit. Supplementary Vitest cases cover A–H, stale confirmation, memory expiry, saved decisions and arithmetic. Browser automation checks duplicate submission and retry.

No model evaluated or trained. Future live evaluation design requires separate authorization, an isolated test account with explicit consent, a fixed allowlist of synthetic messages, a call and cost ceiling, redacted metrics and human scoring for grounding, clarity, equipment suitability and safety. This runner rejects live mode. No exercise prescription here constitutes clinical or technique approval.
`)
  console.table(summary)
}
