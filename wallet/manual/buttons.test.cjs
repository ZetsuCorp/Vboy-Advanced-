// Run with Node 24. No RPC, keys, or transactions.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'buttons.ts'),'utf8');
const controller=fs.readFileSync(path.join(__dirname,'../../assets/vboy.js'),'utf8');
const assert=require('node:assert/strict');
const strip=require('node:module').stripTypeScriptTypes;
const key=x=>({toBase58:()=>x});
class BN{constructor(x){this.n=Number(x)}muln(v){return new BN(this.n*v)}divn(v){return new BN(Math.floor(this.n/v))}isZero(){return !this.n}}
let base='TOKEN',quote='PAY',way,seen;
const mock=p=>{
if(p.includes('bn.js'))return {default:BN};
if(p.includes('pump-swap'))return {OnlinePumpAmmSdk:class{swapSolanaState(k){assert.equal(k.toBase58(),'POOL');return {pool:{baseMint:key(base),quoteMint:key(quote)}}}},supportsTradeV2:()=>true,buyQuoteInput:()=>({base:new BN(100)}),PUMP_AMM_SDK:{buyExactQuoteInV2Instructions(s,n,m){assert.equal(m.n,99);assert.equal(n.n,42);way='buy';return [1]},sellBaseInput(s,n,p){assert.equal(n.n,42);assert.equal(p,1);way='sell';return [1]}}};
if(p.includes('kit'))return {address:x=>x,createNoopSigner:x=>x,createSolanaRpc:x=>x};
if(p.includes('token-2022'))return {fetchMint:()=>({})};
if(p.includes('dlmm'))return {default:{create:()=>({lbPair:{tokenXMint:base,tokenYMint:quote},getBinArrayForSwap:()=>[],swapQuote(n,y,b){assert.equal(b,50);assert.equal(y,base===seen);return {minOutAmount:20n,consumedInAmount:n}},swap(a){assert.equal(a.inToken,seen);assert.equal(a.inAmount,42n);assert.equal(a.minOutAmount,20n);return {instructions:[]}}})}};
if(p.includes('cp-amm'))return {SwapMode:{ExactIn:0},getTokenProgram:x=>x,CpAmm:class{fetchPoolState(){return {tokenAMint:base,tokenBMint:quote}}getQuote2(q){assert.equal(q.inputTokenMint,seen);assert.equal(q.amountIn,42n);assert.equal(q.slippage,50);return {minimumAmountOut:20n}}swap2(q){assert.equal(q.minimumAmountOut,20n);assert.equal(q.inputTokenMint,seen);return {instructions:[]}}}};
throw Error(p)};
const {manualInstructions,PUMP_AMM}=new Function('mock',strip(src).replace(/^import .+$/gm,'').replaceAll('export ','').replaceAll('await import(','await mock(')+';return {manualInstructions,PUMP_AMM}')(mock);
(async()=>{for(const program of ['dlmm','damm',PUMP_AMM])for(const buying of [true,false]){
seen=buying?'PAY':'TOKEN';const ctx={program,buying,DLMM_ID:'dlmm',DAMM_ID:'damm',size:42n,connection:{},owner:key('USER'),poolKey:key('POOL'),token:'TOKEN',sol:'PAY',decimals:6,clock:{data:Buffer.alloc(40)},bps:50,token2022:true};
base='TOKEN';await manualInstructions(ctx);if(program===PUMP_AMM)assert.equal(way,buying?'buy':'sell');
base='MISMATCH';await assert.rejects(manualInstructions(ctx),/does not match/);
}console.log('6 mocked swaps + 6 mismatches passed')})()
const dispatch=new Function('direct','buying',`
const mint='TOKEN',pool='POOL',venue='test',check=(t)=>{if(!t)throw Error()},unlocked=()=>true,
 vboyWallet={session:2,holding:()=>({raw:234n,d:6}),submit:body=>body};
${controller.slice(controller.indexOf('function sendOrder'),controller.indexOf('// Reports follow'))}
return sendOrder({buying,token:mint,lamports:123n,session:2},direct)`);
for(const direct of [true,false])for(const buying of [true,false]){
 const body=dispatch(direct,buying);
 assert.equal(body.manual,direct?true:undefined);
 assert.equal(body.pool,'POOL');
 assert.equal(body.mint,'TOKEN');
 assert.equal(body.action,buying?'buy-token':'sell-token');
 assert.equal(buying?body.lamports:body.inputTokenRaw,buying?'123':'234');
}
console.log('4 controller cases passed');
