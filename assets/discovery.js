// One snapshot per click. Selection writes only the mint field.
(()=>{
 'use strict';
 const sol='So11111111111111111111111111111111111111112';
 const key=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
 const byId=id=>document.getElementById(id);
 const button=byId('discover'),status=byId('d-status'),lists=[byId('d-small'),byId('d-large')];
 const tabs=[byId('d-tab-small'),byId('d-tab-large')];
 function selectTab(index){
  tabs.forEach((tab,i)=>{
   tab.setAttribute('aria-selected',String(i===index));
   tab.tabIndex=i===index?0:-1;
   lists[i].hidden=i!==index
  });
  byId('d-scroll').scrollTop=0
 }
 tabs.forEach((tab,i)=>{
  tab.onclick=()=>selectTab(i);
  tab.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
   e.preventDefault();
   const next=e.key==='Home'?0:e.key==='End'?1:1-i;
   selectTab(next);tabs[next].focus()
  }
 });
 const compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1,roundingMode:'trunc'});
 const dollars=n=>n==null?'—':'$'+compact.format(n);
 const number=n=>n==null||n===''||!Number.isFinite(+n)?null:+n;
 const percent=n=>n==null?'—':Number(n.toFixed(4))+'%';
 const endpoint=kind=>'https://'+kind+'.datapi.meteora.ag/pools';
 const wait=ms=>new Promise(done=>setTimeout(done,ms));
 async function get(url){
  const response=await fetch(url,{signal:AbortSignal.timeout(7000),priority:'low'});
  if(!response.ok)throw Error('Market data unavailable');
  return response.json()
 }
 async function pools(kind){
  const params=new URLSearchParams({page:'1',page_size:'500',sort_by:'volume_30m:desc',filter_by:'is_blacklisted=false && tvl>0'});
  let response;
  try{response=await get(endpoint(kind)+'?'+params)}
  catch{response=await get(endpoint(kind)+'?page_size=500')}
  if(!Array.isArray(response.data))throw Error('Pool list unavailable');
  return response.data.flatMap(p=>{
   const x=p?.token_x,y=p?.token_y;
   const token=x?.address===sol?y:y?.address===sol?x:null;
   if(!token||typeof token.address!=='string'||!key.test(token.address)||token.address===sol||!key.test(p.address)||p.is_blacklisted)return [];
   const cap=number(token.market_cap),liquidity=number(p.tvl),volume=number(p.volume?.['30m']);
   if(!(liquidity>0&&volume>0))return [];
   const base=number(p.pool_config?.base_fee_pct),dynamic=number(p.dynamic_fee_pct);
   const known=base!=null&&dynamic!=null;
   // DAMM v2 can expose a schedule instead of a current dynamic rate.
   const fees=number(p.fees?.['30m']);
   const fee=known?Math.min(kind==='dlmm'?10:100,base+dynamic):fees==null?null:100*fees/volume;
   return [{kind,pool:p.address,mint:token.address,symbol:token.symbol||token.address.slice(0,6),
    cap,liquidity,volume,fee,average:!known}]
  })
 }
 function groups(data){
  return [true,false].map(small=>data.filter(p=>p.cap>0&&(p.cap<1e6)===small))
 }
 function unique(data){
  const seen=new Set();
  return data.filter(p=>{if(seen.has(p.mint))return false;seen.add(p.mint);return true})
 }
 // Request the actual pool address. A different venue's token totals would distort rankings.
 async function activity(batch){
  const result=await get('https://api.dexscreener.com/latest/dex/pairs/solana/'+batch.map(p=>p.pool).join(','));
  if(!Array.isArray(result.pairs))throw Error('Activity unavailable');
  const pairs=new Map(result.pairs.map(p=>[p.pairAddress,p]));
  for(const p of batch){
   const q=pairs.get(p.pool);
   if(!q||q.chainId!=='solana')continue;
   const base=q.baseToken?.address===p.mint;
   if(!base&&q.quoteToken?.address!==p.mint)continue;
   if(base){
    if(!(p.cap>0))p.cap=number(q.marketCap);
    if(q.info?.imageUrl?.startsWith('https://'))p.logo=q.info.imageUrl
   }
   const buys=number(q.txns?.m5?.buys),sells=number(q.txns?.m5?.sells);
   p.tpm=buys==null||sells==null?null:(buys+sells)/5;
   p.vol5=number(q.volume?.m5)
  }
 }
 async function swings(p,end){
  const url=endpoint(p.kind)+'/'+p.pool+'/ohlcv?timeframe=5m&start_time='+(end-1800)+'&end_time='+end;
  const {data}=await get(url);
  // RMS of five-minute log returns. Reciprocal SOL pairs have the same volatility.
  const samples=data.filter(c=>c.open>0&&c.close>0&&c.volume>0);
  if(!samples.length)return;
  p.volatility=100*Math.sqrt(samples.reduce((sum,c)=>sum+Math.log(c.close/c.open)**2,0)/samples.length)
 }
 // Discount activity in shallow pools relative to the entered order, without excluding any mint.
 function depth(p,size){
  return p.liquidity/(p.liquidity+2*size)
 }
 function rank(data,small,size){
  const weights=small?[40,30,20,10]:[10,25,30,35];
  const metrics=['volatility','tpm','fee','liquidity'];
  const complete=data.filter(p=>metrics.every(k=>p[k]!=null)&&p.vol5!=null);
  for(const p of complete){
   const points=metrics.map(k=>{
    if(k!=='fee'&&p[k]===0)return 0;
    const better=complete.filter(q=>k==='fee'?q[k]<p[k]:q[k]>p[k]).length;
    const ties=complete.filter(q=>q[k]===p[k]).length;
    return 1-(better+ties/2)/complete.length
   });
   p.score=Math.round(depth(p,size)*points.reduce((n,v,i)=>n+weights[i]*v,0))
  }
  return data.sort((a,b)=>(a.fee??Infinity)-(b.fee??Infinity)||(b.score??-1)-(a.score??-1)||b.volume-a.volume)
 }
 function node(tag,cls,text){
  const el=document.createElement(tag);el.className=cls;
  if(text!=null)el.textContent=text;
  return el
 }
 function card(p,index){
  const row=node('button','d-token');row.type='button';row.title=p.mint;
  const head=node('span','d-pair'),icon=node('span','d-icon',p.symbol.slice(0,1));
  if(p.logo){
   const img=node('img','');img.alt='';img.referrerPolicy='no-referrer';
   img.onerror=()=>{icon.textContent=p.symbol.slice(0,1)};img.src=p.logo;icon.replaceChildren(img)
  }
  head.append(node('small','',p.fee==null?'—':'#'+(index+1)),icon,node('b','d-symbol',p.symbol),
   node('b','d-score',p.score==null?'Unranked':'Score '+p.score));
  const grid=node('span','d-metrics');
  for(const [label,value] of [['Market cap',dollars(p.cap)],[p.average?'Fee · 30m avg':'Swap fee',percent(p.fee)],['Liquidity',dollars(p.liquidity)],
   ['5m volume',dollars(p.vol5)],['Volatility',percent(p.volatility)],['Trades/min',p.tpm==null?'—':compact.format(p.tpm)]]){
   const cell=node('span','');cell.append(node('small','',label),node('b','',value));grid.append(cell)
  }
  const foot=node('span','d-foot');
  foot.append(node('span','',p.kind==='dlmm'?'DLMM':'DAMM v2'),node('span','',p.mint.slice(0,6)+'…'+p.mint.slice(-5)));
  row.append(head,grid,foot);
  row.onclick=()=>{
   const field=byId('coin');
   field.value=p.mint;
   field.selectedPool={mint:p.mint,venue:p.kind,pool:p.pool};
  };
  return row
 }
 async function discover(){
  if(button.disabled)return;
  const size=Math.max(0,number(byId('startingAmount').value)??0);
  button.disabled=true;button.textContent='Scanning…';status.textContent='Checking Meteora SOL pools…';
  for(const list of lists)list.replaceChildren();
  byId('d-scroll').scrollTop=0;
  try{
   const results=await Promise.allSettled(['dlmm','damm-v2'].map(pools));
   const all=results.flatMap(r=>r.status==='fulfilled'?r.value:[]).sort((a,b)=>b.volume-a.volume);
   if(results.every(r=>r.status==='rejected'))throw Error('No sources');
   // Shortlist by 30m turnover separately so large caps cannot crowd out small caps.
   const shortlist=groups(all).flatMap(group=>unique(group).slice(0,20));
   shortlist.push(...unique(all.filter(p=>!(p.cap>0))).slice(0,20));
   status.textContent='Checking recent trades and price movement…';
   const batches=[];
   for(let i=0;i<shortlist.length;i+=15)batches.push(activity(shortlist.slice(i,i+15)));
   await Promise.allSettled(batches);
   const sections=groups(shortlist).map(group=>unique(group.filter(p=>p.tpm!==0).sort((a,b)=>
    (b.tpm??-1)*depth(b,size)-(a.tpm??-1)*depth(a,size)||b.volume-a.volume)).slice(0,10));
   const candidates=sections.flat(),end=Math.floor(Date.now()/1000);
   // Four requests per batch, below Meteora's per-second limit.
   for(let i=0;i<candidates.length;i+=4){
    if(i)await wait(550);
    await Promise.allSettled(candidates.slice(i,i+4).map(p=>swings(p,end)))
   }
   sections.forEach((group,i)=>{
    const nodes=rank(group,i===0,size).map(card);
    lists[i].replaceChildren(...(nodes.length?nodes:[node('span','d-empty','No matching active pools in this scan.')]))
   });
   const ranked=candidates.filter(p=>p.score!=null).length;
   const missing=results.map((r,i)=>r.status==='rejected'?['DLMM','DAMM v2'][i]:null).filter(Boolean);
   status.textContent=ranked+' ranked · '+candidates.length+' tokens · '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+
    (missing.length?' · '+missing.join(', ')+' unavailable':'')+(ranked<candidates.length?' · Incomplete data shown unranked.':'')
  }catch{status.textContent='Market data unavailable. Press Discover to try again.'}
  finally{button.disabled=false;button.textContent='Discover'}
 }
 button.onclick=discover
})();
