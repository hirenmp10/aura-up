// Offline traffic model. Supply actual provider prices per million tokens when available.
const number=(key,defaultValue)=>{
  const value=process.env[key]?.trim()
  if(!value) return defaultValue
  if(!Number.isFinite(+value)||+value<0) throw Error('Invalid '+key)
  return +value
}
const input=number('INPUT_PRICE'),output=number('OUTPUT_PRICE')
const inTokens=number('INPUT_TOKENS',1800),outTokens=number('OUTPUT_TOKENS',350)
const local=number('LOCAL_SHARE',0.6)
if(local>1) throw Error('LOCAL_SHARE must be in [0,1]')
const cost=n=>input==null||output==null?'unpriced':(n*(inTokens*input+outTokens*output)/1e6).toFixed(2)
console.log('users,usage,days,per_day_per_user,input_tokens_per_call,output_tokens_per_call,local_fraction,all_remote_calls,routed_calls,all_remote_cost,routed_cost')
for(const users of [5,10,25,50,100]) for(const [usage,daily] of Object.entries({light:5,moderate:15,heavy:30})){
  const total=users*daily*30
  const calls=Math.ceil(total*(1-local))
  console.log([users,usage,30,daily,inTokens,outTokens,local,total,calls,cost(total),cost(calls)].join(','))
}
