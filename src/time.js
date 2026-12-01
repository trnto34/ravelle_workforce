import {Temporal} from '@js-temporal/polyfill';
export const zone='Europe/Sarajevo', minute=60000, day=86400000;
export const localDate=(n)=>Temporal.Instant.fromEpochMilliseconds(n).toZonedDateTimeISO(zone).toPlainDate().toString();
export const addDay=(d,n)=>Temporal.PlainDate.from(d).add({days:n}).toString();
export function localTime(date,time){
 if(!/^\d{4}-\d\d-\d\d$/.test(date)||!/^\d\d:\d\d$/.test(time))throw Error('Enter a valid date and time.');
 try{return Temporal.PlainDateTime.from(date+'T'+time,{overflow:'reject'}).toZonedDateTime(zone,{disambiguation:'reject'}).epochMilliseconds}
 catch{throw Error('This local time is invalid or ambiguous in Europe/Sarajevo. Choose a time outside the clock change.')}
}
export function interval(date,start,end){
 if(start===end)throw Error('Start and end times must differ.');
 const a=localTime(date,start),b=localTime(end<start?addDay(date,1):date,end);
 if(b<=a)throw Error('Shift end must follow its start.');return [a,b];
}
export function measure(row,cfg,now){
 const inc=row.clock_in,out=row.clock_out,active=inc!=null&&out==null;
 const late=inc!=null&&inc>row.start+cfg.grace*minute?Math.ceil((inc-row.start)/minute):0;
 const early=out!=null&&out<row.end?Math.ceil((row.end-out)/minute):0;
 const waiting=inc==null&&now>row.start+cfg.grace*minute;
 let status=out!=null?(early?'EARLY DEPARTURE':'COMPLETED'):active?(late?'LATE':'WORKING'):now>=row.start+cfg.absent*minute?'NO SHOW':waiting?'LATE':'SCHEDULED';
 const arrival=inc==null?null:late?'LATE':'ON TIME';
 return {...row,active,late,early,arrival,status,scheduled:row.end-row.start,actual:inc==null?0:Math.max(0,(out??now)-inc)};
}
