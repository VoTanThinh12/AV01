require('reflect-metadata')
process.loadEnvFile()
const { NestFactory } = require('@nestjs/core')
const { Controller, Module, Get, Post, Body, BadRequestException } = require('@nestjs/common')
const { Pool } = require('pg')
const mqtt = require('mqtt')
const { randomUUID } = require('node:crypto')
const db = new Pool({host:'127.0.0.1',port:55432,user:'postgres',password:process.env.PLATE_PASSWORD,database:'plates',connectionTimeoutMillis:2000})
db.on('error', console.error)
const query = async (sql,args) => (await db.query(sql,args)).rows
const broker = mqtt.connect('mqtt://127.0.0.1:18883',{clientId:'plate-nest'})
let online = false
broker.on('error',console.error)
broker.on('close',()=>{online=false})
function normalize(value){
  return typeof value==='string' ? value.toUpperCase().replace(/[. -]/g,'') : ''
}
function valid(plate){
  return /^\d{2}[A-Z][A-Z0-9]?\d{4,5}$/.test(plate)
}
async function receive(topic,bytes){
  if(topic==='plate/status'){
    online=bytes.toString()==='online'
    return
  }
  const p=JSON.parse(bytes)
  if(!/^[a-f0-9-]{36}$/.test(p.id)) return
  if(topic==='plate/gate'){
    if(['open','closed'].includes(p.state)){
      await query(`UPDATE scans SET gate=$2,confirmed=now() WHERE id=$1
        AND gate <> 'closed' AND ($2='closed' OR decision='allow')`,[p.id,p.state])
    }
    return
  }
  const plate=normalize(p.plate)
  const age=Date.now()-p.at
  if(!Number.isFinite(age)||age< -1000||age>5000) return
  await query(`INSERT INTO scans(id,plate,camera,decision,expires)
    SELECT $1,$2,$3,CASE WHEN NOT $4 THEN 'review'
    WHEN EXISTS(SELECT FROM vehicles WHERE plate=$2 AND active) THEN 'allow'
    ELSE 'deny' END,to_timestamp($5/1000.0) ON CONFLICT DO NOTHING`,
    [p.id,plate,p.camera==='Demo'?'Demo':'USB-01',valid(plate),p.at+5000])
  await sendPending()
}
let publishing=false
async function sendPending(){
  if(publishing||!broker.connected||!online)return
  publishing=true
  try{
    const rows=await query("SELECT id,decision,expires FROM scans WHERE gate='pending' AND expires>now()")
    for(const row of rows){
      broker.publish('plate/decision',JSON.stringify({id:row.id,decision:row.decision,until:+row.expires}),{qos:1})
    }
  }finally{publishing=false}
}
class Dashboard{
  async overview(){
    const [vehicles,scans,stats,gate]=await Promise.all([
      query('SELECT * FROM vehicles ORDER BY plate'),
      query('SELECT * FROM scans ORDER BY created DESC LIMIT 200'),
      query("SELECT count(*)::int total,count(*) FILTER(WHERE decision='allow')::int allowed FROM scans WHERE created>=date_trunc('day',now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'"),
      query("SELECT 1 FROM scans WHERE gate='open' AND confirmed>now()-interval '5 seconds' LIMIT 1")
    ])
    return {vehicles,scans,...stats[0],mqtt:broker.connected,online,open:!!gate.length}
  }
  async vehicle(body){
    const plate=normalize(body?.plate)
    if(!valid(plate)||typeof body.active!=='boolean')throw new BadRequestException('Biển số không hợp lệ')
    const owner=String(body.owner||'').trim().slice(0,80)
    await query('INSERT INTO vehicles VALUES ($1,$2,$3) ON CONFLICT (plate) DO UPDATE SET owner=$2,active=$3',[plate,owner,body.active])
    return {plate}
  }
  async simulate(body){
    const plate=normalize(body?.plate)
    if(!valid(plate)||!online||!broker.connected)throw new BadRequestException('Kiểm tra biển số và Node-RED')
    const id=randomUUID()
    const response=await fetch('http://127.0.0.1:1881/scan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,plate,camera:'Demo'}),signal:AbortSignal.timeout(2000)})
    if(response.status!==202)throw new Error('Node-RED')
    return {id}
  }
  async frame(body){
    if(typeof body?.jpeg!=='string'||body.jpeg.length>900000)throw new BadRequestException()
    const r=await fetch('http://127.0.0.1:8768/ocr',{method:'POST',headers:{Origin:'https://core.cira-core.com','Content-Type':'application/json'},body:JSON.stringify({crops:[body]}),signal:AbortSignal.timeout(2500)})
    if(!r.ok)throw new BadRequestException()
    return (await r.json()).texts[0]
  }
}
Controller()(Dashboard)
for(const name of ['overview','vehicle','simulate','frame']){
  const proto=Dashboard.prototype
  if(name!=='overview') Body()(proto,name,0)
  const route=name==='overview'?Get:Post
  route(name)(proto,name,Object.getOwnPropertyDescriptor(proto,name))
}
class AppModule{}
Module({controllers:[Dashboard]})(AppModule)
async function start(){
  await query(`CREATE TABLE IF NOT EXISTS vehicles(plate text PRIMARY KEY,owner text NOT NULL,active boolean NOT NULL);
    CREATE TABLE IF NOT EXISTS scans(id uuid PRIMARY KEY,created timestamptz DEFAULT now(),plate text,camera text,
      decision text,expires timestamptz,gate text DEFAULT 'pending',confirmed timestamptz);
    CREATE INDEX IF NOT EXISTS scan_time ON scans(created DESC);`)
  broker.on('message',(topic,data)=>receive(topic,data).catch(console.error))
  const subscribe=()=>broker.subscribe(['plate/scan','plate/gate','plate/status'],{qos:1})
  broker.on('connect',subscribe)
  if(broker.connected)subscribe()
  setInterval(()=>sendPending().catch(console.error),900)
  const app=await NestFactory.create(AppModule)
  app.useBodyParser('json',{limit:'1mb'})
  await app.listen(3101,'127.0.0.1')
}
start().catch(error=>{console.error(error);process.exit(1)})
