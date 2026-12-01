import {addDay,localDate,localTime,minute} from './time.js';
export const sampleEmployee='sample-lena';
export async function seed(db,now){
 if(await db.prepare('SELECT id FROM bootstrap WHERE id=1').first())return;
 const stmt=(q,...v)=>db.prepare(q).bind(...v);
 const people=[['lena','Lena Hart','lena.h'],['mila','Mila Kovač','mila.k'],['noah','Noah Jensen','noah.j'],['zoe','Zoe Park','zoe.p'],['ava','Ava Laurent','ava.l'],['theo','Theo Ellis','theo.e'],['nia','Nia Brooks','nia.b'],['leo','Leo Stone','leo.s']];
 const models=['Violet Studio','Luna Social','Aura Collective','Iris Media'];
 const items=[stmt('INSERT OR IGNORE INTO config(id,grace,absent) VALUES(1,5,30)')];
 for(const [id,name,discord] of people)items.push(stmt('INSERT OR IGNORE INTO people(id,name,discord,sample) VALUES(?,?,?,1)','sample-'+id,name,discord));
 models.forEach((name,i)=>items.push(stmt('INSERT OR IGNORE INTO models(id,name,sample) VALUES(?,?,1)','sample-m'+i,name)));
 const today=localDate(now),mid=localTime(today,'00:00'),base=Math.floor(now/minute)*minute;
 function shift(id,p,m,a,b,inc=null,out=null){
  items.push(stmt('INSERT OR IGNORE INTO shifts(id,person,model,start,end,clock_in,clock_out,sample) VALUES(?,?,?,?,?,?,?,1)',id,'sample-'+p,'sample-m'+m,a,b,inc,out));
  for(const [kind,t] of [['Clock-in',inc],['Clock-out',out]])if(t!=null)items.push(stmt('INSERT OR IGNORE INTO events(id,shift,at,kind,actor,detail) VALUES(?,?,?,?,?,?)',id+kind,id,t,kind,'Sample data','Sample attendance record'));
 }
 // The designated test employee can clock in immediately on first use.
 shift('sample-test-shift','lena',0,base-2*minute,base+118*minute);
 shift('sample-live-mila','mila',1,base-68*minute,base+180*minute,base-70*minute);
 shift('sample-live-noah','noah',2,base-52*minute,base+150*minute,base-40*minute);
 shift('sample-live-zoe','zoe',0,base-89*minute,base+80*minute);
 shift('sample-live-ava','ava',3,base-136*minute,base-16*minute,base-138*minute,base-15*minute);
 shift('sample-live-theo','theo',1,base+35*minute,base+275*minute);
 shift('sample-live-nia','nia',2,base+75*minute,base+315*minute);
 shift('sample-live-leo','leo',3,base+150*minute,base+330*minute);
 for(let i=-7;i<=7;i++){
   if(!i)continue;const d=addDay(today,i);
   people.slice(0,4).forEach(([p],j)=>{const start=localTime(d,['09:00','10:00','12:00','14:00'][j]),end=start+4*60*minute;
    if((i===-1&&end>base-150*minute)||(i===1&&start<base+6*60*minute))return;
    shift('sample-'+d+'-'+p,p,(j+7+i)%4,start,end,i<0?start+(j===2?9:-1)*minute:null,i<0?end-(j===1?7:0)*minute:null);
   });
 }
 items.push(stmt('INSERT OR IGNORE INTO bootstrap(id,at) VALUES(1,?)',now));
 // D1 batch is atomic. Chunk-free initialization prevents partially seeded workspaces.
 await db.batch(items);
}
