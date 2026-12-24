// One-use handoff to a separate, same-origin tab. No wallet credentials or order objects.
(()=>{
 const link=$('practice');
 function prepare(){
  const key=crypto.randomUUID();
  const channel=new BroadcastChannel('vba-snapshot-'+key);
  const wallet=broker.copyState();
  const copy=structuredClone({
   mint,wallet,at:Date.now(),inFlight:broker.busy,watch:watching(),
   usd:amountInput.value,sol:$('solAmount').value,rounds:roundInput.value,
   fields:Object.fromEntries(['selection','pairName','poolInfo','footPair','market','range'].map(id=>[id,$(id).textContent])),
   logo:$('logo').getAttribute('src'),history:wallet?Array.from($('walletLog').children,a=>a.textContent):[],
   state:{coin,pool,leg,venue,feedNote,historyNote,poolLiquidity,quote,opening,dateKey,series,daily,moves,price,delta,historyStamp,queue,tail,coverage,seq,lastSuccess,segments,roundLimit,startingAmount,units,paid,cap,rows,over,position,elapsed,total,fees,switches,realized,first,entry,stake,dir,why,note,pick,reviewAt,waiting,peakAt,rideTrades,lastVote,journal,roundSwaps,startedAt,blockVolume,tape,synced,carry,block,decision,gameId,high,low,capturing,riding,evidence}
  });
  link.href='window-game/?mint='+encodeURIComponent(mint)+'#'+key;
  const timer=setTimeout(()=>channel.close(),30000);
  channel.onmessage=async e=>{
   if(e.data!=='ready')return;
   channel.onmessage=null;
   copy.waitHistory=!!wallet&&!copy.history.length;
   channel.postMessage(copy);
   if(copy.waitHistory){
    try{
     const records=await broker.copyHistory();
     channel.postMessage({records});
    }catch{try{channel.postMessage({records:['History unavailable']})}catch{}}
   }
   clearTimeout(timer);channel.close()
  }
 }
 link.addEventListener('click',prepare);
 link.addEventListener('auxclick',e=>{if(e.button===1)prepare()});
})();
