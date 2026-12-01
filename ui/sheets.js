import {makeRevenueExport} from './revenue-export.js';
import ExcelJS from 'exceljs';
const columns=['Date','Employee','Discord Username','Model','Start Time','End Time'];
const fields=['date','employee','discord','model','start','end'];
export function parseCSV(text){
 const rows=[];let row=[],cell='',quoted=false,closed=false;text=text.replace(/^\uFEFF/,'');
 for(let i=0;i<text.length;i++){const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else{quoted=false;closed=true}}else cell+=c;continue}
  if(c==='"'&&!cell&&!closed){quoted=true;continue}
  if(c===','){row.push(cell);cell='';closed=false;continue}
  if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';closed=false;continue}
  if(c==='"'||closed)throw Error('Invalid CSV quoting.');cell+=c;
 }
 if(quoted)throw Error('Unclosed quotation mark in CSV.');if(cell||row.length||closed){row.push(cell);rows.push(row)}return rows;
}
function inspectZip(buffer){const dv=new DataView(buffer);let sum=0,count=0;
 for(let i=0;i+46<=dv.byteLength;i++){if(dv.getUint32(i,true)!==0x02014b50)continue;sum+=dv.getUint32(i+24,true);count++;i+=45+dv.getUint16(i+28,true)+dv.getUint16(i+30,true)+dv.getUint16(i+32,true)}
 if(!count||count>750||sum>16*1024*1024)throw Error('Workbook is damaged or too large to expand safely.');
}
function val(v,k){if(v instanceof Date)return ['start','end'].includes(k)?v.toISOString().slice(11,16):v.toISOString().slice(0,10);if(typeof v==='number'&&['start','end'].includes(k)&&v>=0&&v<1){const m=Math.round(v*1440);return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')}if(typeof v==='object'&&v!==null)throw Error('Use plain text, dates and times in the schedule.');return String(v??'').trim()}
export async function parseFile(file){if(!file||file.size>2097152)throw Error('Choose a CSV or XLSX file under 2 MiB.');
 let grid=[];if(/\.csv$/i.test(file.name))grid=parseCSV(await file.text());else if(/\.xlsx$/i.test(file.name)){const buf=await file.arrayBuffer();inspectZip(buf);const w=new ExcelJS.Workbook();await w.xlsx.load(buf);const sh=w.worksheets[0];if(!sh||sh.rowCount>151||sh.columnCount>30)throw Error('Use one sheet with up to 150 data rows and 30 columns.');sh.eachRow(row=>grid.push(row.values.slice(1)))}else throw Error('Choose an .xlsx or .csv file.');
 if(grid.length<2||grid.length>151)throw Error('Include a header and 1–150 schedule rows.');
 const h=grid.shift().map(v=>String(v||'').trim().toLowerCase());const idx=columns.map(c=>h.indexOf(c.toLowerCase()));
 if(idx.some(i=>i<0))throw Error('Include these headers: '+columns.join(', ')+'.');
 return grid.filter(r=>r.some(v=>v!=null&&v!=='')).map(r=>Object.fromEntries(fields.map((k,i)=>[k,val(r[idx[i]],k)])));
}
const escapeFormula=s=>typeof s==='string'&&/^[\s]*[=+@-]/.test(s)?"'"+s:s;
export async function makeExport(grid,format){
 const clean=grid.map(r=>r.map(escapeFormula));
 if(format==='csv')return new Blob(['\uFEFF'+clean.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const wb=new ExcelJS.Workbook(),sh=wb.addWorksheet('Attendance');sh.addRows(clean);sh.getRow(1).font={bold:true};sh.columns.forEach(c=>c.width=22);
 return new Blob([await wb.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
if(typeof window!=='undefined')window.RavelleSheets={parseFile,makeExport,makeRevenueExport};

