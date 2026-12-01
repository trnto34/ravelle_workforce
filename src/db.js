import {interval,measure,minute,localDate,addDay,localTime} from './time.js';
export class Problem extends Error{constructor(status,msg){super(msg);this.status=status}}
export function fail(code,msg){throw new Problem(code,msg)}
export const clean=(val,max=100)=>String(val??'').trim().slice(0,max);
export function required(v,label,max=100){if(typeof v!=='string'||!v.trim()||v.trim().length>max)fail(422,'Enter a valid '+label+'.');return v.trim()}
export const stmt=(db,q,...v)=>db.prepare(q).bind(...v);
export const all=async(db,q,...p)=>(await stmt(db,q,...p).all()).results;
export const one=async(db,q,...p)=>await stmt(db,q,...p).first();
export const guard=(db,query,...v)=>stmt(db,'INSERT INTO write_guard(id,ok) SELECT 1,CASE WHEN ('+query+') THEN 1 ELSE 0 END ON CONFLICT(id) DO UPDATE SET ok=excluded.ok',...v);
export function event(db,shift,kind,at,actor,detail){return stmt(db,'INSERT INTO events(id,shift,at,kind,actor,detail) VALUES(?,?,?,?,?,?)',crypto.randomUUID(),shift,at,kind,actor,detail)}
export const config=db=>one(db,'SELECT grace,absent FROM config WHERE id=1');
export const joined='SELECT s.*,p.name AS employee,p.discord,m.name AS model_name FROM shifts s JOIN people p ON p.id=s.person JOIN models m ON m.id=s.model';
export async function rows(db,{from,to,person=null,model=null,overlap=false},now,cfg){
 const clauses=['s.cancelled=0'],args=[];
 if(from!=null){clauses.push(overlap?'(s.end>? OR (s.clock_in IS NOT NULL AND s.clock_out IS NULL) OR s.clock_out>=?)':'s.start>=?');args.push(from);if(overlap)args.push(from)}
 if(to!=null){clauses.push('s.start<?');args.push(to)}
 if(person){clauses.push('s.person=?');args.push(person)}if(model){clauses.push('s.model=?');args.push(model)}
 const list=await all(db,joined+' WHERE '+clauses.join(' AND ')+' ORDER BY s.start,s.id',...args);
 return list.map(r=>measure(r,cfg,now));
}
export function noShowStmt(db,t,threshold,person=null){
 const filter=person?' AND s.person=?':'';
 return stmt(db,`INSERT OR IGNORE INTO events(id,shift,at,kind,actor,detail)
 SELECT 'no-show:'||s.id||':'||s.start,s.id,s.start+?,'NO SHOW','Attendance rules','No clock-in at the configured threshold.'
 FROM shifts s WHERE s.cancelled=0 AND s.clock_in IS NULL AND s.start+?<=?`+filter,threshold*minute,threshold*minute,t,...(person?[person]:[]));
}
export function bounds(first,last){
 try{const a=localTime(first,'00:00'),b=localTime(addDay(last,1),'00:00');if(b<=a||b-a>367*86400000)throw Error();return {from:a,to:b}}
 catch{fail(422,'Choose a date range of up to one year.')}
}
export function shiftValues(input){
 try{const [start,end]=interval(input.date,input.start,input.end);return {person:required(input.person,'employee'),model:required(input.model,'model'),start,end}}
 catch(e){fail(422,e.message)}
}
export function checks(db,s,except=''){
 return [guard(db,'EXISTS(SELECT 1 FROM people WHERE id=? AND active=1) AND EXISTS(SELECT 1 FROM models WHERE id=? AND active=1)',s.person,s.model),
 guard(db,'NOT EXISTS(SELECT 1 FROM shifts WHERE person=? AND cancelled=0 AND start<? AND end>? AND id<>?)',s.person,s.end,s.start,except)]
}
export function createSql(db,s,id=crypto.randomUUID()){
 return [...checks(db,s),stmt(db,'INSERT INTO shifts(id,person,model,start,end) VALUES(?,?,?,?,?)',id,s.person,s.model,s.start,s.end)];
}
export async function employeeClock(db,person,action,now,cfg,actor,expected=null){
 const active=await one(db,'SELECT * FROM shifts WHERE person=? AND clock_in IS NOT NULL AND clock_out IS NULL',person);
 let shift;
 if(action==='in'){
  if(active)fail(409,'You are already clocked in.');
  shift=await one(db,'SELECT * FROM shifts WHERE person=? AND cancelled=0 AND clock_in IS NULL AND end>? AND start<=? ORDER BY start LIMIT 1',person,now,now+30*minute);
  if(!shift)fail(409,'Clock-in opens 30 minutes before your next scheduled shift.');
 }else{if(!active)fail(409,'You do not have a shift in progress.');shift=active}
 if(expected!==null && expected!==shift.id)fail(409,'The active assignment changed. Refresh the workspace before recording a time.');
 await db.batch([guard(db,'EXISTS(SELECT 1 FROM people WHERE id=? AND active=1)',person),guard(db,'EXISTS(SELECT 1 FROM shifts WHERE id=? AND cancelled=0 AND revision=?)',shift.id,shift.revision),
 noShowStmt(db,now,cfg.absent,person),stmt(db,'UPDATE shifts SET '+(action==='in'?'clock_in':'clock_out')+'=?,revision=revision+1 WHERE id=?',now,shift.id),
 event(db,shift.id,action==='in'?'Clock-in':'Clock-out',now,actor,'Recorded in the employee portal.')]);
 return {ok:true,id:shift.id};
}
export function totals(rs){return {scheduled:rs.reduce((v,r)=>v+r.scheduled,0),actual:rs.reduce((v,r)=>v+r.actual,0),late:rs.filter(r=>r.late>0).length,noShow:rs.filter(r=>r.status==='NO SHOW').length,early:rs.filter(r=>r.early>0).length,completed:rs.filter(r=>r.clock_out!=null).length}}

