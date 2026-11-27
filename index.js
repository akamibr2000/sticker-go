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
const app=express();
app.get('/webhook',(req,res)=>{if(req.query['hub.mode']==='subscribe'&&req.query['hub.verify_token']===VERIFY_TOKEN)return res.send(req.query['hub.challenge']);res.sendStatus(403);});
const seen=new Set();
app.post('/webhook',express.raw({type:'application/json',limit:'1mb'}),async(req,res)=>{const sig=Buffer.from(req.get('x-hub-signature-256')||'');const expected=Buffer.from('sha256='+crypto.createHmac('sha256',APP_SECRET).update(req.body).digest('hex'));if(sig.length!==expected.length||!crypto.timingSafeEqual(sig,expected))return res.sendStatus(403);let data;try{data=JSON.parse(req.body);}catch{return res.sendStatus(400);}res.sendStatus(200);for(const e of data.entry||[])for(const c of e.changes||[])for(const m of c.value?.messages||[]){if(seen.has(m.id))continue;seen.add(m.id);if(seen.size>10000)seen.delete(seen.values().next().value);try{if(m.type==='image'){const meta=await (await request(`${api}/${m.image.id}`)).json();const bytes=Buffer.from(await (await request(meta.url)).arrayBuffer());if(bytes.length>10*1024*1024)throw Error('Arquivo grande');let sticker;for(const quality of [80,60,40,20]){sticker=await sharp(bytes,{limitInputPixels:25000000}).rotate().resize(512,512,{fit:'contain',background:'#00000000'}).webp({quality}).toBuffer();if(sticker.length<=100000)break;}if(sticker.length>100000)throw Error('Figurinha grande');const form=new FormData();form.append('messaging_product','whatsapp');form.append('file',new Blob([sticker],{type:'image/webp'}),'sticker.webp');const media=await(await request(`${api}/${PHONE_ID}/media`,{method:'POST',body:form})).json();await send(m.from,{type:'sticker',sticker:{id:media.id}});}else if(m.type==='audio'){await say(m.from,'Recebi seu áudio! A figurinha com som ainda não está disponível nesta versão.');}else{await say(m.from,'Sticker GO: envie uma foto para criar sua figurinha automaticamente. Vídeos e figurinhas sonoras ainda não estão disponíveis.');}}catch(err){console.error(err.message);try{await say(m.from,'Não consegui processar o arquivo. Tente outra imagem.');}catch{}}}});
app.get('/',(_,res)=>res.send('Sticker GO online'));app.listen(process.env.PORT||3000);
