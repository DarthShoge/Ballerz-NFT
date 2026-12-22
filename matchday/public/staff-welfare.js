export function responseTerms(member,state,choice){
  return {contract:member.contract,name:member.name,choice,request:state.request,
    version:String(state.version),ends:String(member.ends),happiness:String(state.happiness),
    oldWage:String(member.wage),newWage:String(choice==='raise'?state.requestedWage:choice==='release'?0:member.wage)};
}
