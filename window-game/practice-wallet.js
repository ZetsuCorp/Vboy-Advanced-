'use strict';
const practiceWallet=(()=>{
 const wallet=document.getElementById('wallet');
 const field=id=>wallet.querySelector('#'+id);
 const initial=1000000000n;
 const newBook=()=>({sol:String(initial),positions:{},history:[]});
 let book=newBook();
 function metadata(){return {mode:'Simulated SOL',initial_sol:1}}
 function format(n,d){
  const digits=n.toString().padStart(d+1,'0');
  if(!d)return digits;
  const tail=digits.slice(-d).replace(/0+$/,'');
  return digits.slice(0,-d)+(tail?'.'+tail:'')
 }
 function balances(mint){
  const pos=book.positions[mint];
  return {SOL:format(BigInt(book.sol),9),[mint]:pos?format(BigInt(pos.units),pos.decimals):'0'}
 }
 function drawHistory(){
  const log=document.getElementById('walletLog');log.replaceChildren();
  for(const line of book.history){
   const row=document.createElement('div');row.textContent=line;log.append(row)
  }
  if(!book.history.length)log.textContent='No simulated trades yet.'
 }
 const toSOL=n=>String(Number(n)/1e9)+' SOL';
 let rate=0;
 const dollars=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:Math.abs(value)<0.01?6:4});
 function display(){
  const sol=format(BigInt(book.sol),9);
  field('walletSOL').textContent=sol+' SOL';
  field('walletUSD').textContent=rate>0?'≈ '+dollars(Number(sol)*rate):'USD unavailable'
 }
 function reset(){book=newBook();display();drawHistory()}
 function applyFill(mint,coin,mintDecimals,buying,count,delta){
   const held=BigInt(book.positions[mint]?.units||0);
   const next=held+(buying?count:-count);
   // Fund any practice shortfall without counting practice credit as trading profit.
   const remaining=BigInt(book.sol)+delta;
   if(remaining<0n)book.history.unshift('Practice credit +'+toSOL(-remaining));
   book.sol=String(remaining<0n?0n:remaining);
   book.positions[mint]={units:String(next),decimals:mintDecimals};
   const signature='SIM-'+(book.history.length+1);
   const line=new Date().toLocaleString()+' · '+(buying?'BUY ':'SELL ')+format(count,mintDecimals)+' '+coin+' · '+(buying?'−':'+')+toSOL(buying?-delta:delta);
   book.history.unshift(line);
   display();drawHistory();
   return {signature,line}
 }
 async function refresh(){
  const price=await window.VHouseMarketData.solPrice();
  if(!Number.isFinite(price)||price<=0)throw Error('SOL price unavailable.');
  rate=price;display();return rate
 }
 field('funds').textContent='FAKE SOL';
 field('refresh').hidden=false;
 display();
 return {metadata,balances,refresh,reset,applyFill,
  position:mint=>book.positions[mint],
  bind(handler){field('refresh').onclick=handler}
 }
})();
