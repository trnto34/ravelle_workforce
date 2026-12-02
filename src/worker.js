import {handleApi} from './api.js';
import assets from './generated-assets.js';
export default {async fetch(req,env){
 const url=new URL(req.url),path=url.pathname;
 if(path.startsWith('/api/')){
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  try{const result=await handleApi(req,env);return result instanceof Response?result:new Response(JSON.stringify(result),{headers})}
  catch(e){const msg=String(e.message),conflict=/constraint|unique|valid_write/i.test(msg),status=e.status||(conflict?409:500);
   if(status>=500)console.error('Ravelle API failure',req.method,path.split('/').slice(0,3).join('/'),status);
   return new Response(JSON.stringify({error:e.status?msg:conflict?'This conflicts with an existing record or a recent change. Refresh and check the assignment.':'The workspace could not complete this request. Please try again.'}),{status,headers})}
 }
 if(req.method!=='GET'&&req.method!=='HEAD')return new Response('Method not allowed',{status:405});
 const a=assets[path==='/'||path==='/employee'||path==='/employee/'?'/index.html':path];
 if(!a)return new Response('Not found',{status:404});
 return new Response(req.method==='HEAD'?null:a.binary?Uint8Array.from(atob(a.body),c=>c.charCodeAt(0)):a.body,{headers:{'Content-Type':a.type,'Cache-Control':a.type.startsWith('text/html')?'no-store':'private,max-age=0,must-revalidate','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"}})
}};
