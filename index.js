import 'dotenv/config';
import express from 'express';
import sharp from 'sharp';
import crypto from 'node:crypto';
const {TOKEN,PHONE_ID,VERIFY_TOKEN,APP_SECRET,GRAPH_VERSION}=process.env;
if(!TOKEN||!PHONE_ID||!VERIFY_TOKEN||!APP_SECRET||!GRAPH_VERSION) throw Error('Configure o arquivo .env');
const api=`https://graph.facebook.com/${GRAPH_VERSION}`;
const auth={Authorization:`Bearer ${TOKEN}`};
async function request(url,options={}){const r=await fetch(url,{...options,headers:{...auth,...options.headers}});if(!r.ok)throw Error(`Meta HTTP ${r.status}`);return r;}
async function send(to,body){await request(`${api}/${PHONE_ID}/messages`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to,...body})});}
const say=(to,body)=>send(to,{type:'text',text:{body}});

import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const run=promisify(execFile);
async function upload(bytes,type,name){const form=new FormData();form.append('messaging_product','whatsapp');form.append('file',new Blob([bytes],{type}),name);return (await(await request(api+'/'+PHONE_ID+'/media',{method:'POST',body:form})).json()).id;}
let videoBusy=false;
async function video(m){
 if(videoBusy){await say(m.from,'Estou processando outro vídeo. Tente novamente em instantes.');return;}
 videoBusy=true;let dir;
 try{
 const meta=await(await request(api+'/'+m[m.type].id)).json();
 if(Number(meta.file_size)>16*1024*1024)throw Error('Vídeo grande');
 const bytes=Buffer.from(await(await request(meta.url)).arrayBuffer());
 if(bytes.length>16*1024*1024)throw Error('Vídeo grande');
 dir=await mkdtemp(join(tmpdir(),'sticker-'));
 const input=join(dir,'input'),out=join(dir,'sticker.webp'),audio=join(dir,'audio.mp3');
 await writeFile(input,bytes);
 let sticker;
 for(const [fps,q,d] of [[12,65,6],[10,40,6],[8,25,4],[6,15,3]]){
 await run('ffmpeg',['-nostdin','-y','-threads','1','-i',input,'-t',String(d),'-an','-vf','fps='+fps+',scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=white','-c:v','libwebp_anim','-threads','1','-quality',String(q),'-loop','0',out],{timeout:45000,maxBuffer:1024*1024});
 sticker=await readFile(out);if(sticker.length<=500000)break;
 }
 if(sticker.length>500000)throw Error('Figurinha grande');
 await send(m.from,{type:'sticker',sticker:{id:await upload(sticker,'image/webp','sticker.webp')}});
 try{await run('ffmpeg',['-nostdin','-y','-i',input,'-t','6','-vn','-map','0:a:0','-c:a','libmp3lame','-b:a','64k',audio],{timeout:30000,maxBuffer:1024*1024});}catch{await say(m.from,'Figurinha pronta. Não consegui extrair áudio deste vídeo.');return;}
 await send(m.from,{type:'audio',audio:{id:await upload(await readFile(audio),'audio/mpeg','audio.mp3')}});
 }finally{videoBusy=false;if(dir)await rm(dir,{recursive:true,force:true});}
}

const app=express();
app.get('/webhook',(req,res)=>{if(req.query['hub.mode']==='subscribe'&&req.query['hub.verify_token']===VERIFY_TOKEN)return res.send(req.query['hub.challenge']);res.sendStatus(403);});
const seen=new Set();
app.post('/webhook',express.raw({type:'application/json',limit:'1mb'}),async(req,res)=>{const sig=Buffer.from(req.get('x-hub-signature-256')||'');const expected=Buffer.from('sha256='+crypto.createHmac('sha256',APP_SECRET).update(req.body).digest('hex'));if(sig.length!==expected.length||!crypto.timingSafeEqual(sig,expected))return res.sendStatus(403);let data;try{data=JSON.parse(req.body);}catch{return res.sendStatus(400);}res.sendStatus(200);for(const e of data.entry||[])for(const c of e.changes||[])for(const m of c.value?.messages||[]){if(seen.has(m.id))continue;seen.add(m.id);if(seen.size>10000)seen.delete(seen.values().next().value);try{if(m.type==='image'){const meta=await (await request(`${api}/${m.image.id}`)).json();const bytes=Buffer.from(await (await request(meta.url)).arrayBuffer());if(bytes.length>10*1024*1024)throw Error('Arquivo grande');let sticker;for(const quality of [80,60,40,20]){sticker=await sharp(bytes,{limitInputPixels:25000000}).rotate().resize(512,512,{fit:'contain',background:'#00000000'}).webp({quality}).toBuffer();if(sticker.length<=100000)break;}if(sticker.length>100000)throw Error('Figurinha grande');const form=new FormData();form.append('messaging_product','whatsapp');form.append('file',new Blob([sticker],{type:'image/webp'}),'sticker.webp');const media=await(await request(`${api}/${PHONE_ID}/media`,{method:'POST',body:form})).json();await send(m.from,{type:'sticker',sticker:{id:media.id}});}else if(m.type==='video'||(m.type==='document'&&m.document?.mime_type==='image/gif')){await video(m);}else if(m.type==='audio'){await say(m.from,'Recebi seu áudio! A figurinha com som ainda não está disponível nesta versão.');}else{await say(m.from,'Sticker GO: envie uma foto ou vídeo. Vídeos geram figurinha animada e áudio separado.');}}catch(err){console.error(err.message);try{await say(m.from,'Não consegui processar o arquivo. Tente uma foto ou um vídeo curto.');}catch{}}}});
app.get('/',(_,res)=>res.send('Sticker GO online'));app.listen(process.env.PORT||3000);
