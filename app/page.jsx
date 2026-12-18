'use client'
import {useState,useEffect,useRef} from 'react'
import {ScanLine,Video,CarFront,History,Plus,Search,Play,Square,Radio,MonitorPlay,ArrowUpRight,Pencil,ShieldCheck,Activity} from 'lucide-react'

const tabs=['Giám sát','Danh sách xe','Lịch sử']
const icons=[Video,CarFront,History]
const labels={allow:'Cho phép',deny:'Từ chối',review:'Cần kiểm tra'}
const time=s=>new Date(s).toLocaleString('vi-VN')
async function request(path,data){
  const response=await fetch('/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'})
  if(!response.ok)throw Error((await response.json()).message||'Không thể kết nối')
  return response.json()
}
function Camera(){
  const video=useRef(),overlay=useRef()
  const [on,setOn]=useState(false),[info,setInfo]=useState(''),[error,setError]=useState('')
  useEffect(()=>{
    if(!on)return
    const v=video.current, canvas=document.createElement('canvas'),box=overlay.current
    const ctx=box.getContext('2d')
    let stream,closed=false,busy=false,start=0,frames=0,next=0,ms=0,timer
    async function scan(){
      busy=true
      try{
        canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height)
        const result=await request('frame',{width:canvas.width,height:canvas.height,jpeg:canvas.toDataURL('image/jpeg',.92).split(',')[1]})
        if(closed)return
        ms=result.ms
        setError('')
        clearTimeout(timer)
        const clear=()=>ctx.clearRect(0,0,box.width,box.height)
        clear()
        timer=setTimeout(clear,350)
        for(const p of result.plates){
          const [x,y,r,b]=p.box
          ctx.strokeStyle=ctx.fillStyle='#52ffc2'
          ctx.lineWidth=3
          ctx.font='bold 20px monospace'
          ctx.strokeRect(x,y,r-x,b-y)
          ctx.fillText(p.text||'?',x,Math.max(y-6,20))
        }
      }catch{if(!closed)setError('Mất kết nối AI')}
      finally{busy=false}
    }
    function draw(now){
      if(closed)return
      if(!start)start=now
      frames++
      if(now-start>=1000){
        setInfo(Math.round(frames*1000/(now-start))+' FPS · '+ms+' ms')
        start=now
        frames=0
      }
      if(now>=next&&!busy){next=now+120;scan()}
      v.requestVideoFrameCallback(draw)
    }
    async function begin(){
      try{
        stream=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480,frameRate:{ideal:30}}})
        if(closed){stream.getTracks().forEach(t=>t.stop());return}
        const track=stream.getVideoTracks()[0]
        if(track.getCapabilities?.().exposureMode?.includes('continuous')){
          await track.applyConstraints({advanced:[{exposureMode:'continuous'}]}).catch(()=>{})
        }
        if(closed)return
        v.srcObject=stream
        await v.play()
        if(closed)return
        const k=640/Math.max(v.videoWidth,v.videoHeight)
        canvas.width=box.width=Math.round(k*v.videoWidth)
        canvas.height=box.height=Math.round(k*v.videoHeight)
        v.requestVideoFrameCallback(draw)
      }catch{if(!closed){setError('Kiểm tra quyền camera hoặc đóng CiRA');setOn(false)}}
    }
    begin()
    return ()=>{
      closed=true
      clearTimeout(timer)
      stream?.getTracks().forEach(t=>t.stop())
      v.srcObject=null
      ctx.clearRect(0,0,box.width,box.height)
    }
  },[on])
  return <section className="camera">
    <video ref={video} muted playsInline hidden={!on}/><canvas ref={overlay}/>
    <div className="camtop"><span><Radio size={16}/> USB-01</span><span>{on?info:'Camera tắt'}</span></div>
    {!on&&<ScanLine className="target" size={84} strokeWidth={1}/>}
    <div className="controls">{error&&<small>{error}</small>}<button onClick={()=>{setInfo('');setError('');setOn(!on)}}>{on?<Square/>:<Play/>}{on?'Tắt camera':'Bật camera'}</button></div>
  </section>
}
export default function Page(){
  const [data,set]=useState({vehicles:[],scans:[]}),[tab,go]=useState(0),[q,search]=useState('')
  const [modal,edit]=useState(null),[error,warn]=useState(''),[offline,down]=useState(true)
  useEffect(()=>{
    let done=false,timer
    async function refresh(){
      try{const result=await request('overview');if(!done){set(result);down(false)}}
      catch{down(true)}
      if(!done)timer=setTimeout(refresh,800)
    }
    refresh()
    return ()=>{done=true;clearTimeout(timer)}
  },[])
  function open(m){edit(m);warn('')}
  async function submit(e){
    e.preventDefault()
    const form=Object.fromEntries(new FormData(e.currentTarget))
    try{
      await request(modal.mode,{...form,active:form.active==='on'})
      open(null)
    }catch(err){warn(err.message)}
  }
  const ok=!offline&&data.online&&data.mqtt
  const list=(tab===1?data.vehicles:data.scans).filter(r=>(r.plate+' '+(r.owner||'')).toLowerCase().includes(q.toLowerCase()))
  const last=data.scans[0]
  return <>
    <header><strong><ScanLine/>GateView</strong><nav>{tabs.map((t,i)=>{const Icon=icons[i];return <button key={t} className={i===tab?'selected':''} onClick={()=>{go(i);search('')}}><Icon/>{t}</button>})}</nav>
    <a target="_blank" href="http://127.0.0.1:1881/editor/" rel="noreferrer">Node-RED <ArrowUpRight/></a></header>
    <main>
    <div className="heading"><div><small>CỔNG 01　/　MÔ PHỎNG</small><h1>{tab?tabs[tab]:'Giám sát trực tiếp'}</h1></div>
    <button className="primary" onClick={()=>open(tab===1?{mode:'vehicle',active:true}:{mode:'simulate'})}>{tab===1?<Plus/>:<MonitorPlay/>}{tab===1?'Thêm xe':'Thử biển số'}</button></div>
    {!tab&&<div className="grid"><Camera/><aside>
      <section className="gate"><div className="row"><b>Trạng thái cổng</b><span className={ok?'allow':'deny'}>{ok?'Trực tuyến':'Mất kết nối'}</span></div>
      <div className={'road '+(ok&&data.open?'opened':'')}><div className="pole"/><div className="arm"/><div className="light"/></div>
      <div className="row"><h2>{!ok?'Chưa xác nhận':data.open?'Đang mở':'Đang đóng'}</h2><b>{last?.plate||'—'}</b></div></section>
      <section className="metrics"><div><Activity/> Lượt hôm nay<h2>{data.total??'—'}</h2></div><div><ShieldCheck/> Cho phép<h2>{data.allowed??'—'}</h2></div></section>
      <div className="status">{[['MQTT',data.mqtt],['Node-RED',data.online],['PostgreSQL',true]].map(([title,v])=><small key={title}><i className={v&&!offline?'green':''}/>{title}</small>)}</div>
    </aside></div>}
    <section className="table"><div className="row"><b>{tab===1?'Xe đã đăng ký':tab?'200 lượt gần nhất':'Lượt quét gần đây'}</b>
    {tab?<label className="search"><Search/><input placeholder="Tìm kiếm" value={q} onChange={e=>search(e.target.value)}/></label>:<button onClick={()=>go(2)}>Xem lịch sử <ArrowUpRight/></button>}</div>
    <div className="scroll"><table><thead><tr>{(tab===1?['Biển số','Chủ xe','Quyền','']:['Thời gian','Biển số','Nguồn','Quyết định','Cổng']).map(t=><th key={t}>{t}</th>)}</tr></thead>
    <tbody>{list.slice(0,tab?undefined:5).map(r=>tab===1?<tr key={r.plate}><td><b>{r.plate}</b></td><td>{r.owner||'—'}</td><td>{r.active?'Đang cấp':'Đã khóa'}</td><td><button onClick={()=>open({...r,mode:'vehicle'})}><Pencil/>Sửa</button></td></tr>:<tr key={r.id}><td>{time(r.created)}</td><td><b>{r.plate||'—'}</b></td><td>{r.camera}</td><td><span className={r.decision}>{labels[r.decision]}</span></td><td>{r.gate==='closed'?'Đóng':r.gate==='open'&&Date.now()-Date.parse(r.confirmed)<5000?'Mở':'Chưa xác nhận'}</td></tr>)}</tbody></table></div>
    {(!list.length||offline)&&<p>{offline?'Đang kết nối NestJS…':q?'Không có kết quả':tab===1?'Chưa đăng ký xe':'Chưa có lượt quét'}</p>}</section></main>
    {modal&&<div className="shade"><form onSubmit={submit}><h2>{modal.mode==='simulate'?'Thử biển số':modal.plate?'Cập nhật xe':'Thêm xe'}</h2>
    <label>Biển số<input name="plate" required autoFocus defaultValue={modal.plate} readOnly={!!modal.plate} placeholder="59A-123.45"/></label>
    {modal.mode==='vehicle'&&<><label>Chủ xe<input name="owner" defaultValue={modal.owner} maxLength={80}/></label><label><input type="checkbox" name="active" defaultChecked={modal.active}/> Cho phép qua cổng</label></>}
    {error&&<p>{error}</p>}<div className="row"><button type="button" onClick={()=>open(null)}>Hủy</button><button className="primary">{modal.mode==='vehicle'?'Lưu':'Gửi qua MQTT'}</button></div></form></div>}
  </>
}
