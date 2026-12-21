import {types} from './recruit-profiles.js';

// #274. A test-only comparison, with two reports in each weekly bundle.
export const rates=fee=>({job:fee,week:fee*18/10,season:fee*2*52*8/10});
export const instructions={
  duty:'advise',term:'job',player:'',skill:'passing',rest:'0',minutes:'180',
  position:'any',role:'any',trait:'any',age:'35',budget:'100000'
};
export const filters={
  position:['any','GK','DF','MF','FW'],role:['any',...Object.values(types).flat().map(([role])=>role)],
  trait:['any',...new Set(Object.values(types).flat().flatMap(([,keys])=>keys.split(' ').slice(0,2)))],
  age:['19','21','23','26','35'],budget:['0','100000','300000'],
  minutes:['90','180','270'],rest:['0','1','2','3','4','5','6','7']
};
export function quote(offer,choices){
  const {term}=choices;
  const maximum=rates(offer.fee)[term];
  return {...offer.terms,...choices,maximum:String(maximum)};
}
