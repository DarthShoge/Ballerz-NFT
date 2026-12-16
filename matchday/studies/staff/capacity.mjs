// Build synthetic examples once. Only the derived limits reach the offline page.
import {DatabaseSync} from 'node:sqlite';
import {trainingLoad,clubLimit,playerLimit} from '../../src/training-load.js';

export function loadCases(){
  const db=new DatabaseSync(':memory:');
  try {
    const load=trainingLoad(db);
    const reserve=db.prepare('INSERT INTO focused_sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    function capture(){
      const remaining=load.remaining('sol',1);
      return {club:load.slots('vale',1),player:remaining,rest:load.absent('sol',1),
        weight:remaining?load.weight('sol',1):null};
    }
    // A prior completed session follows Sol into this club. A second local
    // session for a different player is already reserved in every example.
    reserve.run('old','sol','sol',1,'parent','prior','first','finishing','old','completed',100,1);
    reserve.run('current','kit','kit',1,'vale','demo','current','passing','local','reserved',null,2);
    const ready=capture();
    db.exec("INSERT INTO training_absences VALUES ('sol',1,'protected rest')");
    const rest=capture();
    db.exec('DELETE FROM training_absences');
    for(let i=1;i<playerLimit;i++){
      reserve.run('prior-'+i,'sol','sol',1,'parent','prior','first','passing','loan','reserved',null,3);
    }
    const player=capture();
    db.exec("UPDATE focused_sessions SET status='cancelled' WHERE club='parent' AND status='reserved'");
    for(let i=1;i<clubLimit;i++){
      reserve.run('other-'+i,'person-'+i,'mint-'+i,1,'vale','demo','current','passing','local','reserved',null,4);
    }
    return {ready,rest,player,club:capture()};
  } finally {
    db.close();
  }
}
