import {validIdentity} from '../public/identity-rules.js';
import {requireClub as check,screening} from './club-names.js';

export function validateIdentity(value){
  check(validIdentity(value),'Check club details, kit colours and initials.');
  for(const label of [value.shortName,value.nickname,value.initials]){
    check(!label || !screening(label,''),'Choose a different short name, nickname or abbreviation.');
  }
  return value;
}
export function matchIdentity(c){
  return c.identity?{shortName:c.identity.initials,identity:c.identity}:{shortName:c.handle.slice(0,3).toUpperCase()};
}
