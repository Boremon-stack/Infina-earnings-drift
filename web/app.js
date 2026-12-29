'use strict';
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const offline=!!window.snapshot, view=$('#view');
if(offline){
  document.body.classList.add('offline');
  $('.brand').href='#upcoming';
}
let data,hist,symbol='RELIANCE',range=5,filter='all',search='',sector='',windowDays=0,requestId=0,watching=false;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(v,n=2)=>v==null?'—':v.toLocaleString('en-IN',{minimumFractionDigits:n,maximumFractionDigits:n});
const cash=v=>v==null?'—':'₹'+fmt(v), pct=v=>v==null?'—':(v>0?'+':'')+fmt(v)+'%';
const tone=v=>v>0?'pos':v<0?'neg':'';
const colored=v=>'<span class="'+tone(v)+'">'+pct(v)+'</span>';
const date=d=>d?new Date(d.slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric'}):'—';
const dt=d=>d?date(d)+' '+d.slice(11,16):'—';
const route=()=>location.hash.slice(1).split('/')[0]||'upcoming';
function updateDataStamp(stockHistory=null){
  const el=$('#data-update');
  if(!el||!data)return;
  let stamps,title;
  if(stockHistory){
    const h=stockHistory;
    stamps=[h.earningsAt,h.dailyAt,h.minutesAt];
    title='Earnings: '+dt(h.earningsAt)+' · Daily prices: '+dt(h.dailyAt)+' · Intraday: '+dt(h.minutesAt)+' IST';
  }else{
    stamps=[data.lastDataUpdated,data.seed,...Object.values(data.indices),...data.members.map(m=>m.capAt),...data.rows.map(r=>r.at)];
    if(offline)for(const h of Object.values(window.snapshot.history))stamps.push(h.earningsAt,h.dailyAt,h.minutesAt);
    title='Most recent recorded successful data fetch. Individual sources may have older update dates.';
  }
  const at=stamps.filter(t=>typeof t==='string'&&t.length>=16).sort().pop();
  el.textContent='Data last updated: '+(at?dt(at)+' IST':'Not available');
  el.title=title;el.hidden=false;
}
const indices=r=>r.indices.length?r.indices.map(n=>'Nifty '+n).join(' · '):data.names.length===Object.keys(data.indices).length?'No match in these 20':'Unverified';
const indexLabel=(index,sector)=>index.startsWith('Nifty ')?esc(index)+'<small>'+esc(sector)+'</small>':esc(sector);
const label=r=>indexLabel(indices(r),r.group);
const option=(v,t,selected)=>'<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(t)+'</option>';
const metric=(name,num,desc)=>'<div class="metric"><span>'+name+'</span><strong>'+num+'</strong><small>'+desc+'</small></div>';
const note=t=>'<div class="note">'+t+'</div>';
const tabs=(id,list,value)=>'<div class="tabs" id="'+id+'">'+list.map(([key,t])=>'<button type="button" data-value="'+key+'" class="'+(key===value?'on':'')+'" aria-pressed="'+(key===value)+'">'+t+'</button>').join('')+'</div>';
const bindTabs=(id,fn)=>$$('#'+id+' button').forEach(b=>b.onclick=()=>fn(b.dataset.value));
const heading=(title,text,right='')=>'<div class="split"><div><h2>'+title+'</h2>'+(text?'<p class="sub">'+text+'</p>':'')+'</div>'+right+'</div>';
const rowAction=(selector,fn)=>$$(selector).forEach(tr=>{
  tr.onclick=()=>fn(tr);
  tr.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fn(tr)}};
});
function error(e){$('#error').textContent=e.message;$('#error').hidden=false}
async function api(path,body){
  if(offline){
    if(path.startsWith('history'))return window.snapshot.history[decodeURIComponent(path.split('=')[1])];
    if(path==='overview')return window.snapshot.data;
    throw Error('Run Start Infina.command to edit or refresh data.');
  }
  const res=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  const j=await res.json();if(!res.ok)throw Error(j.error);return j;
}
function progress(st){
  const el=$('#progress');
  el.hidden=!offline;
  el.textContent=offline?'Offline snapshot · Research only. Open Start Infina.command for settings, index membership, market caps and fresh Yahoo data.':
    st.phase+(st.running&&st.total?' · '+st.done+' / '+st.total:'')+(st.errors?' · '+st.errors+' source issues. '+st.lastError:'');
  const refreshButton=$('#refresh');
  refreshButton.title=st.errors||st.running?el.textContent:'Refresh data';
  refreshButton.innerHTML='<span aria-hidden="true">↻</span> '+(st.running?'Refreshing…':'Refresh data');
  $$('.live').forEach(b=>b.disabled=!!st.running);
}
async function monitor(){
  if(watching||offline)return;
  watching=true;
  try{
    let st,previousPhase="",lastUpdate=0;
    do{
      await new Promise(r=>setTimeout(r,2200));
      st=await api('status');progress(st);
      if(st.running && route()==='upcoming' && (st.phase!==previousPhase || Date.now()-lastUpdate>30000)
         && !view.contains(document.activeElement) && window.scrollY<150 && !$('.scroll')?.scrollTop){
        previousPhase=st.phase;lastUpdate=Date.now();
        const next=await api('overview');
        if(route()==='upcoming'){
          data=next;upcoming();updateDataStamp();
        }
      }
    }while(st.running);
    if(route()!=='settings')await load();
    else {data=await api('overview');progress(st);updateDataStamp();if($('#coverage'))$('#coverage').textContent='Refresh complete. Reopen Settings to see the latest coverage.'}
  }catch(e){error(e)}finally{watching=false}
}
async function refresh(mode){
  try{$('#error').hidden=true;progress(await api('refresh',{mode,symbol}));monitor()}catch(e){error(e)}
}
$('#refresh').onclick=()=>refresh('all');
$('#dismiss').onclick=()=>$('#detail').close();
$('#detail').onclick=e=>{if(e.target===$('#detail')&&e.clientX<$('#detail').getBoundingClientRect().left)$('#detail').close()};
async function load(){
  data=await api('overview');
  render();progress(data.status);if(data.status.running)monitor();
}
function render(){
  requestId++;
  chartObserver?.disconnect();
  const tab=route();
  updateDataStamp();
  $$('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+tab));
  if(tab==='explorer')explorer();
  else if(tab==='portfolio')portfolio();
  else if(tab==='settings')settings();
  else if(tab==='strategy')strategy();
  else upcoming();
  progress(data.status);
}
window.addEventListener('hashchange',()=>{if(data){render();window.scrollTo(0,0)}});
function upcoming(){
  const members=new Map(data.members.map(r=>[r.symbol,r]));
  const list=data.rows.filter(e=>members.get(e.symbol)?.status==='Eligible');
  view.innerHTML=heading('Upcoming results','')+
    '<div class="tools"><input type="search" id="search" placeholder="Search symbol or company" aria-label="Search symbol or company" value="'+esc(search)+'"><select id="sector" aria-label="Sector or index">'+option('','All sectors & indices',sector)+data.names.map(n=>option(n,n,sector)).join('')+'</select>'+
    '<select id="period" aria-label="Date range">'+[[0,'All upcoming'],[7,'Next 7 days'],[30,'Next 30 days'],[90,'Next 90 days']].map(([k,v])=>option(k,v,windowDays)).join('')+'</select><button class="spacer" id="csv">Export CSV ↓</button></div>'+
    '<div id="results" style="margin-top:14px"></div><section class="recent-signals" id="recent-signals" aria-label="Recent buy signals"></section>';
  function draw(){
    const rows=list.filter(e=>{
      const r=members.get(e.symbol);
      return (r.symbol+' '+r.name).toLowerCase().includes(search.trim().toLowerCase())&&
        (!sector||r.indices.includes(sector)||r.group===sector)&&(!windowDays||Date.parse(e.time.slice(0,10))-Date.parse(data.today)<windowDays*86400000);
    });
    $('#results').innerHTML='<div class="sheet"><div class="scroll"><table><thead><tr><th>Stock</th><th>Company</th><th>Expected · IST</th><th class="num">EPS estimate</th><th>Nifty index / sector</th><th></th></tr></thead><tbody>'+
      rows.map(e=>{const r=members.get(e.symbol);return '<tr tabindex="0" data-s="'+esc(e.symbol)+'"><td class="stock">'+esc(e.symbol)+'</td><td class="company">'+esc(r.name)+'</td><td>'+date(e.time)+'<small>'+e.time.slice(11)+'</small></td><td class="num">'+(e.estimate==null?'<span class="muted">Not available</span>':cash(e.estimate))+'</td><td>'+label(r)+'</td><td>↗</td></tr>'}).join('')+
      '</tbody></table>'+(rows.length?'':'<div class="empty">No matching dates. Check your filters or data coverage.</div>')+'</div><div class="footrow">'+rows.length+' announcements</div></div>';
    rowAction('tr[data-s]',tr=>location.hash='explorer/'+encodeURIComponent(tr.dataset.s));
    $('#csv').onclick=()=>csv('upcoming',rows.map(e=>({...e,...members.get(e.symbol)})));
  }
  $('#search').oninput=e=>{search=e.target.value;draw()};
  $('#sector').onchange=e=>{sector=e.target.value;draw()};
  $('#period').onchange=e=>{windowDays=+e.target.value;draw()};draw();
  recentSignals();
}
let recentDays=10,recentCache=null;
function recentSignalRows(result,days){
  const start=shiftDate(result.end,1-days);
  return result.reports.flatMap(h=>h.events
    .filter(e=>e.matched&&e.session&&result.cutoff&&e.session>=start&&e.session<=result.cutoff)
    .map(e=>({stock:h.stock,event:e})))
    .sort((a,b)=>b.event.session.localeCompare(a.event.session)||a.stock.symbol.localeCompare(b.stock.symbol));
}
function recentSignals(){
  const section=$('#recent-signals'),snapshot=data;
  const end=snapshot.today,start=shiftDate(end,-29);
  section.innerHTML=heading('Recent buy signals','',
    '<form class="recent-controls" id="recent-form"><select id="recent-days" aria-label="Signal lookback period">'+
    Array.from({length:30},(_,i)=>option(i+1,'Last '+(i+1)+(i===0?' day':' days'),recentDays)).join('')+
    '</select><button class="dark recent-check" type="submit" id="recent-check">Check signals <span aria-hidden="true">→</span></button></form>')+
    '<div class="recent-feedback" id="recent-feedback" role="status" aria-live="polite"></div>'+
    '<div id="recent-report" aria-live="polite"><p class="sub">Checking stored earnings and prices…</p></div>';
  const form=section.querySelector('#recent-form'),input=section.querySelector('#recent-days'),button=section.querySelector('#recent-check');
  const feedback=section.querySelector('#recent-feedback'),output=section.querySelector('#recent-report');
  let result=null,appliedDays=null,checkedText='';
  function status(message,state,title=''){
    feedback.textContent=message;feedback.dataset.state=state;feedback.title=title;
  }
  function draw(){
    const rows=recentSignalRows(result,appliedDays);
    const headers=['Stock','Nifty index / sector','Results date','Entry date','Est. EPS','Actual EPS','Surprise','Gap up','11:30','D1 close','Entry','Stop','Target','Outcome','Signal'];
    output.innerHTML='<p class="sub recent-meta">'+date(shiftDate(result.end,1-appliedDays))+' – '+date(result.end)+'</p>'+
      '<div class="sheet"><div class="scroll"><table><thead><tr>'+headers.map((t,i)=>'<th class="'+(i>=4&&i<=12?'num':'')+'">'+t+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map(({stock:r,event:e})=>'<tr tabindex="0" data-recent-symbol="'+esc(r.symbol)+'"><td class="stock">'+esc(r.symbol)+'<small>'+esc(r.name)+'</small></td><td>'+label(r)+'</td><td>'+date(e.date)+'</td><td>'+date(e.session)+'<small>'+esc(e.method)+'</small></td>'+
        [fmt(e.estimate),fmt(e.actual),colored(e.surprise),colored(e.gap),colored(e.checkPct),colored(e.closePct),cash(e.entry),cash(e.stop),cash(e.target)].map(v=>'<td class="num">'+v+'</td>').join('')+
        '<td class="'+tone(e.returnPct)+'">'+esc(e.outcome)+'</td><td><span class="pill '+(e.verified?'pos':'')+'">'+(e.verified?'Signal':'Replay')+'</span></td></tr>').join('')+
      '</tbody></table>'+(rows.length?'':'<div class="empty">No qualifying buy signals in this period.</div>')+'</div></div>';
    rowAction('#recent-report tr[data-recent-symbol]',tr=>location.hash='explorer/'+encodeURIComponent(tr.dataset.recentSymbol));
  }
  input.onchange=()=>{
    if(+input.value!==appliedDays)status('Period changed · Check signals to apply','pending');
    else if(result)status(checkedText,'done','Latest covered session: '+date(result.cutoff));
  };
  form.onsubmit=e=>{e.preventDefault();run(true)};
  async function run(manual){
    const days=+input.value;
    if(!Number.isInteger(days)||days<1||days>30)return;
    input.disabled=button.disabled=true;
    button.innerHTML='<span class="recent-spinner" aria-hidden="true"></span>Checking…';
    status('Checking '+(offline?'saved snapshot':'local market data')+'…','loading');
    // A manual check re-evaluates the latest saved data; it does not request Yahoo.
    if(manual||!recentCache||recentCache.snapshot!==snapshot){
      const request=Promise.resolve().then(()=>offline?offlinePortfolio(start,end):api('portfolio?start='+encodeURIComponent(start)+'&end='+encodeURIComponent(end)));
      recentCache={snapshot,request};
      request.catch(()=>{if(recentCache?.request===request)recentCache=null});
    }
    try{
      const value=await recentCache.request;
      if(!section.isConnected)return;
      result=value;appliedDays=recentDays=days;draw();
      const time=new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit'});
      checkedText='✓ Checked '+(offline?'saved snapshot':'local data')+' · '+time+' IST';
      status(checkedText,'done','Latest covered session: '+date(result.cutoff));
    }catch(e){
      if(!section.isConnected)return;
      status('Check failed · Try again','error');
      if(!result)output.innerHTML='<p class="sub">Signals could not be loaded.</p>';
      else status('Check failed · Showing previous results','error');
    }finally{
      if(section.isConnected){
        input.disabled=button.disabled=false;
        button.innerHTML='Check signals <span aria-hidden="true">→</span>';
      }
    }
  }
  run(false);
}
async function explorer(){
  const id=requestId;
  let requested='';try{requested=decodeURIComponent(location.hash.split('/')[1]||'')}catch{}
  const all=data.members.slice().sort((a,b)=>a.status.localeCompare(b.status)||a.symbol.localeCompare(b.symbol));
  const stock=all.find(x=>x.symbol===requested)||
    all.find(x=>x.symbol===symbol&&x.status==='Eligible')||all.find(x=>x.status==='Eligible')||all.find(x=>x.symbol===symbol)||all[0];
  if(!stock){view.innerHTML=note('No eligible or pending records available. Refresh the universe.');return}
  symbol=stock.symbol;
  view.innerHTML=heading('Stock explorer','','<button id="one" class="live">↻ Refresh stock</button>')+
    '<div class="tools"><input type="search" id="lookup" placeholder="Find a stock" aria-label="Find a stock"><select class="stockpicker" id="pick" aria-label="Select stock"></select>'+
    '<div class="spacer">'+tabs('range',[[2,'2Y'],[5,'5Y'],[0,'All']],range)+'</div></div>'+
    '<div id="report"><p>Reading '+esc(symbol)+'…</p></div>';
  function fill(q){
    const list=all.filter(x=>(x.symbol+' '+x.name).toLowerCase().includes(q.toLowerCase()));
    $('#pick').innerHTML=(!q?'':option('',list.length?'Choose a match ('+list.length+')':'No matches',''))+
      list.map(x=>option(x.symbol,x.symbol+' — '+x.name+(x.status==='Pending'?' · Pending':''),q?'':symbol)).join('');
    return list;
  }
  fill('');
  $('#lookup').oninput=e=>fill(e.target.value);
  $('#lookup').onkeydown=e=>{if(e.key==='Enter'){const m=fill(e.target.value)[0];if(m)location.hash='explorer/'+encodeURIComponent(m.symbol)}};
  $('#pick').onchange=e=>{if(e.target.value)location.hash='explorer/'+encodeURIComponent(e.target.value)};
  $('#one').onclick=()=>refresh('stock');
  bindTabs('range',v=>{range=+v;render()});
  try{
    const result=await api('history?symbol='+encodeURIComponent(symbol));
    if(id!==requestId)return;
    hist=result;report();
  }catch(e){if(id===requestId){$('#report').innerHTML='';error(e)}}
}
let stockInvestmentAmount=10000;
function report(){
  const h=hist,r=h.stock;
  const first=new Date(data.today);first.setUTCFullYear(first.getUTCFullYear()-range);
  const cut=range?first.toISOString().slice(0,10):'';
  const events=h.events.filter(e=>e.date>=cut), prices=h.prices.filter(p=>p[0]>=cut);
  const matches=events.filter(e=>e.matched), signals=matches.filter(e=>e.verified);
  const tally=name=>matches.filter(e=>e.outcome===name).length;
  updateDataStamp(h);
  $('#report').innerHTML=heading(esc(r.name),esc(r.symbol)+' · '+esc(r.group)+(r.indices.length?' · Nifty index: '+esc(indices(r)):'')+'<br>Full market cap '+(r.cap==null?'unavailable':'₹'+fmt(r.cap,0)+' Cr'))+
    '<div class="summary" style="margin-top:21px">'+metric('Results',events.length,events.filter(e=>e.estimate==null).length+' lack estimates')+
    metric('Rule matches',matches.length,signals.length+' with prior EPS and eligible today')+
    metric('Targets / stops',tally('Target hit')+' / '+tally('Stop hit'),'Includes historical replays')+
    metric('Open',tally('Open'),(tally('Ambiguous')+tally('Incomplete'))+' unresolved')+'</div>'+
    (r.status==='Pending'?note('Eligibility pending. See Settings for pending checks.'):'')+
    '<div class="chart"><div class="split"><h3>'+esc(symbol)+' · Closing price</h3><span class="micro">INR / Daily</span></div><div class="plot">'+(prices.length?'<canvas aria-label="Daily close and earnings dates"></canvas><div class="tip" hidden></div>':'<p class="empty">Daily prices unavailable</p>')+'</div><div class="legend"><span><b class="pos">▲</b> EPS beat</span><span><b class="neg">▼</b> EPS miss</span><span>● Within band</span><span>○ Rule match</span><span>+ EPS unavailable</span></div></div>'+
    '<div class="split"><h3>Results history</h3><div class="row"><select id="filter" aria-label="Filter results">'+[['all','All results'],['matches','Rule matches'],['verified','Signals only'],['closed','Target or stop hit'],['close','Close fallback'],['missing','Missing estimates']].map(([k,t])=>option(k,t,filter)).join('')+'</select><button id="export">Export CSV ↓</button></div></div><p class="sub">Select a row for the rule checks. Scroll across for exits and reasons.</p><div id="history"></div><section id="stock-investment" class="stock-investment" aria-label="Stock investment simulation"></section>';
  if(prices.length)chart(prices,events,h.settings.beat);
  $('#filter').onchange=e=>{filter=e.target.value;table()};table();
  stockInvestment(h,events,range);
  function table(){
    const rows=events.filter(e=>({all:true,matches:e.matched,verified:e.verified,closed:e.returnPct!=null,close:e.method==='Close',missing:e.estimate==null})[filter]);
    const headers=['Results · IST','Est. EPS','Actual EPS','Surprise','Gap up','11:30','D1 close','Decision','Outcome','Entry','Stop','Target','Exit price','Return','D1 session','Exit / issue date','Reason'];
    $('#history').innerHTML='<div class="history sheet"><div class="scroll"><table><thead><tr>'+headers.map((t,i)=>'<th class="'+([1,2,3,4,5,6,9,10,11,12,13].includes(i)?'num':'')+'">'+t+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map((e,i)=>'<tr tabindex="0" data-i="'+i+'"><td class="stock">'+date(e.date)+'<small>'+e.time.slice(11)+'</small></td>'+
      [fmt(e.estimate),fmt(e.actual)+(e.epsBasis==='Review required'?'<small>Review required</small>':''),colored(e.surprise),colored(e.gap),colored(e.checkPct),colored(e.closePct)].map(v=>'<td class="num">'+v+'</td>').join('')+
      '<td><span class="pill '+(e.verified?'pos':'')+'">'+e.decision+'</span></td><td class="'+tone(e.returnPct)+'">'+e.outcome+'</td><td class="num">'+cash(e.entry)+(e.entry?'<small>'+e.method+'</small>':'')+'</td>'+
      [e.stop,e.target,e.exit].map(v=>'<td class="num">'+cash(v)+'</td>').join('')+'<td class="num">'+colored(e.returnPct)+'</td><td>'+date(e.session)+'</td><td>'+dt(e.exitTime)+'</td><td>'+esc(e.reason)+'</td></tr>').join('')+
      '</tbody></table>'+(rows.length?'':'<div class="empty">No results in this selection. Try All or refresh this stock.</div>')+'</div></div>';
    rowAction('tr[data-i]',tr=>detail(rows[+tr.dataset.i]));
    $('#export').onclick=()=>csv(symbol,rows.map(e=>({symbol,index:indices(r),sector:r.group,eligibility:r.status,capCr:r.cap,...h.settings,...e})));
  }
}
function stockInvestmentRows(h,events,amount){
  const lastClose=h.prices.find(p=>p[0]===h.through)?.[1];
  return events.filter(e=>e.matched).map(e=>{
    const closed=e.outcome==='Target hit'||e.outcome==='Stop hit';
    const open=e.outcome==='Open';
    const price=closed?e.exit:open&&h.through>=e.session?lastClose:null;
    const pnl=Number.isFinite(price)&&price>0&&Number.isFinite(e.entry)&&e.entry>0?
      amount*(price/e.entry-1):null;
    return {outcome:e.outcome,verified:e.verified,pnl};
  });
}
function stockInvestment(h,events,years){
  const scopeLabel=years?'Last '+years+' years':'All available results';
  $('#stock-investment').innerHTML=heading('Investment simulation','What if you invested a fixed amount in '+esc(h.stock.symbol)+' at every qualifying entry?')+
    '<div class="panel stock-investment-panel"><div class="split stock-investment-controls">'+
    '<label for="stock-investment-amount">Investment per signal (₹)<input id="stock-investment-amount" type="number" min="1" max="1000000000" step=".01" required value="'+stockInvestmentAmount+'"></label>'+
    '<div class="sub">'+scopeLabel+' · Valued through '+date(h.through)+'</div></div>'+
    '<div id="stock-investment-result" aria-live="polite"></div>'+
    '</div>';
  const input=$('#stock-investment-amount'),output=$('#stock-investment-result');
  function draw(){
    if(!input.validity.valid||!Number.isFinite(input.valueAsNumber)){
      output.innerHTML='<p class="sub">Enter a valid investment amount of at least ₹1.</p>';
      return;
    }
    const amount=input.valueAsNumber;
    stockInvestmentAmount=amount;
    const rows=stockInvestmentRows(h,events,amount),valued=rows.filter(r=>r.pnl!=null);
    const closed=valued.filter(r=>r.outcome==='Target hit'||r.outcome==='Stop hit');
    const open=valued.filter(r=>r.outcome==='Open');
    const sum=list=>list.reduce((n,r)=>n+r.pnl,0);
    const pnl=sum(valued),allocation=amount*rows.length,valuedAllocation=amount*valued.length;
    const unresolved=rows.length-valued.length;
    const profit=rows.length&&!valued.length?null:pnl;
    const money=n=>n==null?'—':(n>0?'+':'')+cash(n);
    output.innerHTML='<div class="summary stock-investment-summary">'+
      metric('Signals included',rows.length,rows.filter(r=>!r.verified).length+' historical replays')+
      metric('Total allocated',cash(allocation),cash(amount)+' per entry')+
      metric(unresolved?'Valued P&amp;L':'Gross P&amp;L','<span class="'+tone(profit)+' investment-value">'+money(profit)+'</span>',unresolved?unresolved+' unresolved · excluded':'Realised '+cash(sum(closed))+' · Open '+cash(sum(open)))+
      metric(unresolved?'Return on valued capital':'Gross return','<span class="'+tone(pnl)+' investment-value">'+pct(valuedAllocation?pnl/valuedAllocation*100:null)+'</span>',valuedAllocation?cash(valuedAllocation)+' valued allocation':'No valued entries')+'</div>'+
      '<div class="portfolio-status">'+[['Target hit',closed.filter(r=>r.outcome==='Target hit').length],['Stop hit',closed.filter(r=>r.outcome==='Stop hit').length],['Open',open.length],['Unresolved',unresolved]].map(([label,n])=>'<div><span>'+label+'</span><strong>'+n+'</strong></div>').join('')+'</div>';
  }
  input.oninput=draw;draw();
}
function detail(e){
  const c=hist.settings;
  const check=(v,k)=>v==null?'Unavailable':pct(v)+(v>=k?' · Pass':' · Fail');
  const fields=[
    ['Eligibility',hist.stock.status+' · Current universe'],['Nifty index',indices(hist.stock)],
    ['Announcement (IST)',dt(e.time)],['Latest Yahoo estimate / reported',cash(e.providerEstimate)+' / '+cash(e.providerActual??(e.epsBasis?null:e.actual))],
    ['Selected EPS pair',cash(e.estimate)+' / '+cash(e.actual)],['Selected Yahoo record',e.epsSourceAt?dt(e.epsSourceAt)+' IST':'Latest calendar'],
    ['Observed Yahoo pairs',(e.epsObservedPairs||[]).map(([a,b])=>cash(a)+' / '+cash(b)).join(' · ')||'Not recorded'],
    ['Fiscal quarter',date(e.epsQuarter)],['Estimate source',e.epsEstimateSource||'Yahoo calendar'],
    ['Estimate used',cash(e.estimate)],['Captured before result',e.captured?dt(e.captured)+' IST':'Unverified'],
    ['EPS surprise ≥ '+c.beat+'%',check(e.surprise,c.beat)],['Next session',date(e.session)],
    ['Previous close',cash(e.previous)],['Opening gap ≥ '+c.gap+'%',cash(e.open)+' · '+check(e.gap,c.gap)],
    ['11:30 IST',cash(e.check)+' · '+check(e.checkPct,c.gap)],
    ['Session close',cash(e.close)+' · '+pct(e.closePct)],['Entry rule',e.method==='Close'?'Close fallback':e.method],
    ['Announcement low',cash(e.d0low)],['Entry / stop / target',[e.entry,e.stop,e.target].map(cash).join(' / ')],
    ['Outcome',e.outcome],['Exit or unresolved bar',dt(e.exitTime)],['Exit / gross return',cash(e.exit)+' · '+pct(e.returnPct)]
  ];
  $('#evidence').innerHTML='<div class="micro">'+esc(symbol)+' / '+date(e.date)+'</div><h2>'+e.decision+'</h2><p>'+esc(e.reason)+'</p><dl>'+fields.map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>'+(e.epsFiling?'<p class="sub"><a href="'+esc(e.epsFiling)+'" target="_blank" rel="noopener">Company filing ↗</a></p>':'');
  $('#detail').showModal();$('#detail').scrollTop=0;
}
let chartObserver;
function chart(prices,events,beat){
  const canvas=$('canvas'),ctx=canvas.getContext('2d'),tip=$('.tip');
  const map=new Map(events.map(e=>[e.date,e])),values=prices.map(p=>p[1]);
  let min=Math.min(...values),max=Math.max(...values),pad=Math.max(1,(max-min)*.08);min-=pad;max+=pad;
  let width,height,hover=-1;
  const x=i=>68+(width-86)*i/Math.max(1,prices.length-1);
  const y=v=>10+(max-v)/(max-min)*(height-43);
  function paint(){
    const dpr=Math.min(devicePixelRatio||1,2);
    width=canvas.clientWidth;height=canvas.clientHeight;
    if(width<100)return;
    canvas.width=width*dpr;canvas.height=height*dpr;ctx.scale(dpr,dpr);
    ctx.font='11px Helvetica,Arial';ctx.fillStyle='#b3b3af';ctx.textAlign='right';
    for(let i=0;i<5;i++){
      const v=min+(max-min)*i/4;
      ctx.fillText(fmt(v,0),58,y(v)+4);ctx.strokeStyle='#313130';ctx.beginPath();ctx.moveTo(68,y(v));ctx.lineTo(width-18,y(v));ctx.stroke();
    }
    ctx.textAlign='center';
    const n=Math.max(1,Math.floor((width-100)/120));
    for(let i=0;i<=n;i++){
      const j=Math.round(i*(prices.length-1)/n);ctx.fillText(date(prices[j][0]).slice(3),Math.min(width-30,x(j)),height-7);
    }
    ctx.beginPath();ctx.strokeStyle='#edece7';ctx.lineWidth=1.35;
    prices.forEach((p,i)=>ctx.lineTo(x(i),y(p[1])));ctx.stroke();
    prices.forEach(([d,v],i)=>{
      const e=map.get(d);if(!e)return;
      const a=x(i),b=y(v),s=e.surprise;
      ctx.beginPath();ctx.fillStyle='#aaa9a6';
      if(s==null){ctx.strokeStyle='#b4b4b0';ctx.moveTo(a-3,b);ctx.lineTo(a+3,b);ctx.moveTo(a,b-3);ctx.lineTo(a,b+3);ctx.stroke()}
      else if(Math.abs(s)>=beat){
        const dir=s>=0?1:-1;ctx.fillStyle=dir>0?'#86d2b6':'#ff796e';
        ctx.moveTo(a,b-5*dir);ctx.lineTo(a+4.5,b+4*dir);ctx.lineTo(a-4.5,b+4*dir);ctx.fill();
      }else{ctx.arc(a,b,3,0,Math.PI*2);ctx.fill()}
      if(e.matched){ctx.beginPath();ctx.strokeStyle='#fa554b';ctx.arc(a,b,8,0,Math.PI*2);ctx.stroke()}
    });
    if(hover>=0){
      const a=x(hover),[d,v]=prices[hover],e=map.get(d);
      ctx.strokeStyle='#888884';ctx.beginPath();ctx.moveTo(a,8);ctx.lineTo(a,height-26);ctx.stroke();
      ctx.fillStyle='#fa554b';ctx.beginPath();ctx.arc(a,y(v),3,0,Math.PI*2);ctx.fill();
      tip.hidden=false;tip.textContent=date(d)+' · '+cash(v)+(e?'\nEPS '+pct(e.surprise)+' · '+e.decision:'');
      tip.style.left=Math.max(0,Math.min(width-tip.offsetWidth,a+10))+'px';
    }
  }
  canvas.onpointermove=e=>{
    const a=e.clientX-canvas.getBoundingClientRect().left;
    hover=Math.max(0,Math.min(prices.length-1,Math.round((a-68)/(width-86)*(prices.length-1))));
    paint();
  };
  canvas.onpointerleave=()=>{hover=-1;tip.hidden=true;paint()};
  canvas.onclick=()=>{const event=map.get(prices[hover]?.[0]);if(event)detail(event)};
  chartObserver?.disconnect();chartObserver=new ResizeObserver(paint);chartObserver.observe(canvas);paint();
}
function csv(name,rows){
  if(!rows.length)return;
  const keys=Array.from(new Set(rows.flatMap(Object.keys)));
  const quote=v=>{
    let s=String(v??'');if(typeof v==='string'&&/^[=+@\-]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  };
  const str=[keys,...rows.map(r=>keys.map(k=>r[k]))].map(row=>row.map(quote).join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+str],{type:'text/csv;charset=utf-8'}));a.download='Infina-'+name+'-'+data.today+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
let portfolioAmount=10000,portfolioDays=30,portfolioStart='',portfolioEnd='',lastPortfolioCoverage=null;
const shiftDate=(d,n)=>{const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)};
function offlinePortfolio(start,end){
  const eligible=data.members.filter(s=>s.status==='Eligible'), histories=eligible.map(s=>window.snapshot.history[s.symbol]).filter(Boolean);
  let cutoff=null;
  const sessions=data.sessions||null;
  if(sessions)cutoff=sessions.filter(d=>d<=end).at(-1)||null;
  else for(const h of histories)for(const [d] of h.prices)if(d<=end&&(!cutoff||d>cutoff))cutoff=d;
  const scan=shiftDate(start,-7);
  return {start,end,cutoff,settings:data.settings,eligible:eligible.length,
    calendarCount:histories.filter(h=>h.events.length).length,
    reports:histories.map(h=>({stock:h.stock,events:h.events.filter(e=>e.date>=scan&&e.date<=end),
      close:h.prices.find(p=>p[0]===cutoff)?.[1]??null,through:h.through})).filter(h=>h.events.length)};
}
function portfolioRows(result, amount){
  const rows=[];
  for(const h of result.reports){
    for(const e of h.events){
      if(!e.matched||!e.session||e.session<result.start||!result.cutoff||e.session>result.cutoff)continue;
      const ended=e.exitTime&&e.exitTime.slice(0,10)<=result.cutoff;
      let outcome='Open',price=null,valuedOn=result.cutoff;
      if(ended){
        outcome=e.outcome;price=e.exit??null;valuedOn=e.exitTime;
      }else if(h.close!=null&&h.close>0){
        price=h.close;
      }else{
        outcome='Unpriced open';
      }
      if(!(price>0))price=null;
      const ret=price==null?null:(price/e.entry-1)*100;
      rows.push({symbol:h.stock.symbol,company:h.stock.name,index:indices(h.stock),sector:h.stock.group,
        resultDate:e.date,verified:e.verified,epsBasis:e.epsBasis||'Unverified Yahoo basis',entryDate:e.session,entry:e.entry,method:e.method,
        stop:e.stop,target:e.target,outcome,price,valuedOn,allocation:amount,
        pnl:ret==null?null:amount*ret/100,returnPct:ret});
    }
  }
  return rows.sort((a,b)=>a.entryDate.localeCompare(b.entryDate)||a.symbol.localeCompare(b.symbol));
}
function portfolio(){
  const id=requestId;
  portfolioEnd=portfolioEnd||data.today;
  portfolioStart=portfolioStart||shiftDate(portfolioEnd,1-portfolioDays);
  view.innerHTML=heading('Backtest Portfolio','See what the PEAD strategy would have returned by allocating a fixed amount to every qualifying entry.')+
    '<form id="portfolio-form" class="panel portfolio-controls"><div class="portfolio-fields">'+
    '<label>Investment per signal (₹)<input type="number" name="amount" min="1" max="1000000000" step=".01" required value="'+portfolioAmount+'"></label>'+
    '<label>Period<select name="period">'+[[30,'Last 30 days'],[40,'Last 40 days'],[60,'Last 60 days'],[90,'Last 90 days'],[365,'Last 365 days'],[0,'Custom dates']].map(([k,t])=>option(k,t,portfolioDays)).join('')+'</select></label>'+
    '<label>Entry from<input required type="date" name="start" max="'+esc(data.today)+'" value="'+esc(portfolioStart)+'"></label>'+
    '<label>Through<input required type="date" name="end" max="'+esc(data.today)+'" value="'+esc(portfolioEnd)+'"></label>'+
    '<button class="dark" type="submit">Run backtest</button></div></form>'+
    '<div id="portfolio-report" aria-live="polite"><p class="sub">Reading historical signals…</p></div>';
  const form=$('#portfolio-form'),f=form.elements;
  let version=0;
  f.period.onchange=()=>{if(+f.period.value){f.end.value=data.today;f.start.value=shiftDate(data.today,1-+f.period.value)}};
  f.start.onchange=f.end.onchange=()=>f.period.value='0';
  form.onsubmit=e=>{e.preventDefault();run()};
  async function run(){
    if(!form.reportValidity())return;
    portfolioAmount=+f.amount.value;portfolioDays=+f.period.value;portfolioStart=f.start.value;portfolioEnd=f.end.value;
    const amount=portfolioAmount,start=portfolioStart,end=portfolioEnd,seq=++version;
    const output=$('#portfolio-report');
    if(start>end||(Date.parse(end)-Date.parse(start))/86400000>3652){
      output.innerHTML=note('Choose a valid range of up to ten years.');return;
    }
    output.innerHTML='<p class="sub">Checking the existing strategy against stored data…</p>';
    try{
      const result=offline?offlinePortfolio(start,end):await api('portfolio?start='+encodeURIComponent(start)+'&end='+encodeURIComponent(end));
      if(id!==requestId||seq!==version)return;
      show(result,amount);
    }catch(e){if(id===requestId&&seq===version)output.innerHTML=note(esc(e.message)+' · If Infina was already running, restart the local server.')}
  }
  function show(result,amount){
    const rows=portfolioRows(result,amount);
    const valued=rows.filter(r=>r.pnl!=null),closed=valued.filter(r=>r.outcome==='Target hit'||r.outcome==='Stop hit');
    const open=valued.filter(r=>r.outcome==='Open'),sum=list=>list.reduce((n,r)=>n+r.pnl,0);
    const pnl=sum(valued),allocated=amount*rows.length,pricedAllocation=amount*valued.length,unknown=rows.length-valued.length;
    const totalReturn=pricedAllocation?pnl/pricedAllocation*100:null;
    const c=result.settings,unverified=rows.filter(r=>!r.verified).length;
    const unavailable=result.reports.reduce((n,h)=>n+h.events.filter(e=>e.decision==='Unavailable'&&
      (e.session?e.session>=result.start&&e.session<=(result.cutoff||''):e.date>=result.start&&e.date<=result.end)).length,0);
    lastPortfolioCoverage={start:result.start,end:result.end,cutoff:result.cutoff,calendarCount:result.calendarCount,eligible:result.eligible,unavailable};
    const moneyColor=n=>n==null?'—':'<span class="'+tone(n)+'">'+(n>0?'+':'')+cash(n)+'</span>';
    $('#portfolio-report').innerHTML='<p class="sub portfolio-meta">Entries '+date(result.start)+' – '+date(result.end)+'</p>'+
      '<p class="sub">Current rules: EPS ≥ '+fmt(c.beat)+'% · Opening gap ≥ '+fmt(c.gap)+'% · Target '+(c.mode==='fixed'?fmt(c.fixed)+'%':fmt(c.multiple)+'R')+' · Stop at announcement-day low</p>'+
      '<div class="summary portfolio-summary">'+metric('Signals included',rows.length,(rows.length-unverified)+' verified · '+unverified+' historical replays found')+
      metric('Total allocated',cash(allocated),cash(amount)+' per independent entry')+
      metric(unknown?'Valued P&L':'Gross P&L',moneyColor(rows.length?valued.length?pnl:null:0),unknown?unknown+' unresolved · excluded from P&L':'Realised '+cash(sum(closed))+' · Open '+cash(sum(open)))+
      metric(unknown?'Return on valued capital':'Gross return',colored(totalReturn),pricedAllocation?cash(pricedAllocation)+' valued allocation':'No valued positions')+'</div>'+
      '<div class="portfolio-status">'+['Target hit','Stop hit','Open','Unresolved'].map(o=>'<div><span>'+o+'</span><strong>'+ (o==='Unresolved'?unknown:rows.filter(r=>r.outcome===o&&r.pnl!=null).length)+'</strong></div>').join('')+'</div>'+
      '<div class="split"><h3>Trade ledger</h3><button id="portfolio-csv" '+(!rows.length?'disabled':'')+'>Export CSV ↓</button></div>'+
      '<div class="history sheet"><div class="scroll"><table><thead><tr>'+['Stock','Nifty index / sector','Signal','Entry date','Entry','Stop','Target','Outcome','Exit / mark date','Exit / mark','Allocation','Gross P&L','Return'].map((t,i)=>'<th class="'+([4,5,6,9,10,11,12].includes(i)?'num':'')+'">'+t+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map(r=>'<tr tabindex="0" data-s="'+esc(r.symbol)+'"><td class="stock">'+esc(r.symbol)+'<small>'+esc(r.company)+'</small></td><td>'+indexLabel(r.index,r.sector)+'</td><td><span class="pill '+(r.verified?'pos':'')+'">'+(r.verified?'Signal':'Replay')+'</span></td><td>'+date(r.entryDate)+'<small>'+esc(r.method)+'</small></td>'+
       [r.entry,r.stop,r.target].map(v=>'<td class="num">'+cash(v)+'</td>').join('')+'<td>'+esc(r.outcome)+'</td><td>'+dt(r.valuedOn)+'</td><td class="num">'+cash(r.price)+'</td><td class="num">'+cash(r.allocation)+'</td><td class="num">'+moneyColor(r.pnl)+'</td><td class="num">'+colored(r.returnPct)+'</td></tr>').join('')+
      '</tbody></table>'+(rows.length?'':'<div class="empty">No matching entries in this range. Try a longer period or review data coverage.</div>')+'</div><div class="footrow">'+rows.length+' entries · '+valued.length+' valued · '+unknown+' unresolved</div></div>';
    $('#portfolio-csv').onclick=()=>csv('portfolio',rows.map(r=>({...r,periodStart:result.start,periodEnd:result.end,valuationSession:result.cutoff,...c})));
    rowAction('tr[data-s]',tr=>location.hash='explorer/'+encodeURIComponent(tr.dataset.s));
  }
  run();
}

function settings(){
  const c=data.settings,pending=data.members.filter(m=>m.status==='Pending').sort((a,b)=>a.symbol.localeCompare(b.symbol));
  const field=(k,t,min,max,desc)=>'<label>'+t+'<input required type="number" min="'+min+'" max="'+max+'" step="0.01" name="'+k+'" value="'+c[k]+'"><small>'+desc+'</small></label>';
  view.innerHTML='<div class="reading">'+heading('Settings','Changes recalculate every result the next time you open a stock.')+
    '<form class="panel"><h3>Signal conditions</h3><div class="fields">'+
    field('beat','Minimum EPS surprise (%)',0,10000,'Requires a positive estimate.')+
    field('gap','Minimum gap up (%)',0,10000,'Applies at the open and confirmation.')+
    '</div><h3>Profit target</h3><div class="fields"><label>Target mode<select name="mode">'+option('fixed','Fixed percentage',c.mode)+option('risk','Risk multiple',c.mode)+'</select><small>Stop always uses the announcement-day low.</small></label>'+
    field('fixed','Profit above entry (%)',.01,10000,'Applied to the entry price.')+
    field('multiple','Reward per unit of risk (R)',.01,6,'Up to 6R. Risk = entry − stop.')+
    '</div><div class="row live"><button class="dark" type="submit">Save settings</button><button type="button" id="reset">Restore defaults</button><span role="status" id="saved"></span></div></form>'+
    '<div class="panel"><h3>Data coverage</h3><p>Nifty 500 · '+(data.members.length+data.excluded)+' equities in the NSE file. '+data.excluded+' below ₹10,000 crore, '+pending.length+' pending checks. '+data.coverage+' stocks have Yahoo calendar data.</p>'+
    '<p id="coverage">Sector indices · '+Object.keys(data.indices).length+' of 20 loaded. Seed snapshot '+dt(data.seed)+' IST. The full refresh updates membership, market caps, calendars and prices. It can take several minutes.</p>'+
    '<div class="row live"><button id="universe">Refresh universe</button><button id="all">Refresh all data</button></div>'+
    '<details style="margin-top:20px"><summary>Index source dates</summary><dl>'+data.names.map(x=>'<dt>Nifty '+x+'</dt><dd>'+dt(data.indices[x])+'</dd>').join('')+'</dl></details></div>'+
    '<div class="panel"><h3>Data sources</h3><dl>'+
    '<dt>Stock prices (daily &amp; intraday)</dt><dd>NSE equities via Yahoo Finance (yfinance)</dd>'+
    '<dt>Upcoming &amp; historical results dates</dt><dd>Yahoo Finance (yfinance)</dd>'+
    '<dt>Estimated &amp; reported EPS</dt><dd>Yahoo Finance (yfinance)</dd>'+
    '<dt>Consolidated EPS checks</dt><dd>Company financial results filings, where reviewed</dd>'+
    '<dt>Market capitalisation</dt><dd>Yahoo Finance (yfinance)</dd>'+
    '<dt>Nifty 500 &amp; sector index membership</dt><dd>Official NSE archives / Nifty Indices</dd>'+
    '</dl></div>'+
    '<div class="panel"><h3>Pending eligibility checks</h3><p>'+(
      pending.length?pending.length+' stocks have missing or out-of-date market cap or membership data. They are excluded from Upcoming results, Recent buy signals and Backtest Portfolio until eligible. Refresh universe to recheck.':'All listed stocks have completed eligibility checks.')+'</p>'+
    (pending.length?'<details style="margin-top:16px"><summary>View '+pending.length+' pending '+(pending.length===1?'stock':'stocks')+'</summary><dl>'+
      pending.map(m=>'<dt><a href="#explorer/'+encodeURIComponent(m.symbol)+'">'+esc(m.symbol)+' ↗</a></dt><dd>'+esc(m.name)+'</dd>').join('')+'</dl></details>':'')+'</div></div>';
  const form=$('form'),f=form.elements;
  function mode(){f.multiple.parentElement.hidden=f.mode.value!=='risk';f.fixed.parentElement.hidden=f.mode.value!=='fixed'}
  f.mode.onchange=mode;mode();
  if(offline){Array.from(f).forEach(el=>el.disabled=true);return}
  $('#reset').onclick=()=>{Object.entries(data.defaults).forEach(([k,v])=>f[k].value=v);mode();$('#saved').textContent='Save to apply defaults.'};
  form.onsubmit=async e=>{
    e.preventDefault();
    try{data.settings=await api('settings',Object.fromEntries(new FormData(form)));$('#saved').textContent='Settings saved.'}catch(e){error(e)}
  };
  $('#universe').onclick=()=>refresh('universe');$('#all').onclick=()=>refresh('all');
}
function strategy(){
  const c=data.settings;
  const rules=[
    ['Eligible universe','We check the current NSE Nifty 500 equity list and require full market capitalisation of at least ₹10,000 crore from Yahoo in INR. Checks older than seven days move to Pending. The history uses the current universe, so it can have survivorship bias. Sector descriptions and verified membership in the 20 selected Nifty indices are separate. Multiple memberships can appear.'],
    ['Earnings surprise','Surprise = (reported EPS − estimated EPS) ÷ estimated EPS × 100. A long setup needs at least '+c.beat+'% with positive estimated EPS. The chart marks beats and misses at ±'+c.beat+'%. Missing figures stay unavailable. A Yahoo calendar date can change and may differ from the exchange filing.'],
    ['Timing of estimates','For each result, we use the last estimate saved before the announcement day for that exact date. Without one, we display the estimate in Yahoo’s historical record and label matching trades Replay. A signal requires both a prior snapshot and current eligibility. This verifies the estimate capture, not historical index membership or the accounting basis. A materially different saved estimate is withheld pending review.'],
    ['EPS accounting basis','The Yahoo calendar does not label standalone or consolidated EPS. When company filings establish the consolidated actual and an archived Yahoo pair matches it, we prefer that pair. The estimate basis is not independently guaranteed. Materially conflicting pairs without reviewed evidence are unavailable and never enter the backtest. Otherwise, consistent Yahoo calendar pairs are used without assuming their accounting basis.'],
    ['Gap and confirmation','We use the first trading session after the result date, regardless of the announcement time. The opening price must be at least '+c.gap+'% above the previous close. The five-minute bar ending at 11:30 IST must meet the same threshold. This is a checkpoint, not a requirement that every earlier tick stayed above it. Entry uses the noon bar’s open.'],
    ['When intraday data is missing','If the checkpoint or noon bar is unavailable, the opening test still applies. A known failed checkpoint disqualifies the trade. Otherwise the session must close at least '+c.gap+'% above the same previous close and the simulated entry is that close. This is an idealised fill. Daily data is used after 16:00 IST.'],
    ['Risk and exit','Stop = the low on the announcement date. A missing low, including a non-trading date, or a stop at or above entry prevents a trade. Target = '+(c.mode==='fixed'?'entry × (1 + '+c.fixed+' / 100).':'entry + '+c.multiple+' × (entry − stop).')+' Later openings below the stop exit at the open. Targets fill at the target even on a gap above.'],
    ['Reading outcomes','For noon entries we check bars from noon onward. Close entries start exit checks the following session. If both levels trade in one bar, finer data resolves the order where possible. Otherwise the exit is ambiguous. A gap in required price history is incomplete. Open means neither level was reached through the last covered session. Repeated signals stay independent. Returns exclude fees, slippage, dividends and sizing.'],
    ['Investment simulation','All qualifying rule matches in the selected stock history are included, regardless of the table filter. Each entry uses an independent fixed allocation with fractional exposure and no compounding. Open trades use the latest covered close; unresolved trades are excluded from P&amp;L and return. Returns are before transaction costs. Pending stocks can be inspected in Stock explorer as historical simulations.'],
    ['Backtest portfolio calculation','Each entry independently uses the exact selected rupee allocation (fractional model exposure on split-adjusted prices). No capital limit, reinvestment or compounding. Gross P&amp;L = allocation × (exit or closing mark ÷ entry − 1). Open trades use the closing price on the last covered market session at or before the end date. Exits after that date are ignored. Ambiguous stops/targets, missing prices and other unresolved positions are excluded from valued P&amp;L and its denominator. Brokerage, taxes, slippage and dividends are not included.'],
    ['Backtest coverage','Only currently eligible stocks are included. Historical replays use Yahoo estimates without verified pre-announcement timing. Conflicting EPS pairs are excluded pending review; other calendar pairs may have unverified accounting basis. Universe membership is current, not point-in-time. '+(lastPortfolioCoverage?'Last backtest ('+date(lastPortfolioCoverage.start)+' – '+date(lastPortfolioCoverage.end)+', valued through '+date(lastPortfolioCoverage.cutoff)+'): '+lastPortfolioCoverage.calendarCount+' of '+lastPortfolioCoverage.eligible+' eligible stocks had Yahoo calendar records; '+lastPortfolioCoverage.unavailable+' result records could not be evaluated.':'Run Backtest Portfolio to see coverage for the selected period here.')],
    ['Coverage and sources','Yahoo Finance via yfinance supplies scheduled dates, estimates, reported EPS, full market caps and price bars. We use split-adjusted OHLC without dividend adjustment. The seed uses observed NSE equity sessions and refreshes add Nifty 50 trading dates. Yahoo can revise records, limit intraday history or omit stocks. Confirm critical dates against official filings. <a href="https://www.niftyindices.com/indices/equity/sectoral-indices" target="_blank" rel="noopener">Nifty sector indices ↗</a>']
  ];
  view.innerHTML='<div class="reading">'+heading('Strategy','Post-earnings announcement drift · Long positions only','<a class="dark" href="#settings">Edit rules</a>')+
    '<div class="rules">'+rules.map(([k,v],i)=>'<article class="rule"><div class="micro">0'+(i+1)+'</div><div><h3>'+k+'</h3><p>'+v+'</p></div></article>').join('')+'</div></div>';
}
load().catch(error);
