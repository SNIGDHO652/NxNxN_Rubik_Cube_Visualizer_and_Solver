
const L=require('../public/rubiks_cube_solver_gpu.js'), assert=require('node:assert/strict');
(async()=>{
const useReference=process.argv.includes('--reference-tables');
for(const n of [2,3,4,5]){
  const report=await L.prepareGpu(n,useReference?async jobs=>L.cpuDistances(jobs):undefined);
  assert.equal(report.backend,useReference?'reference':'cpu');
  console.log(JSON.stringify({size:n,testMode:useReference?'CPU-generated GPU-format injection':'CPU fallback',...report}));
}
let seed=182317;
function rand(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*n);}
const same=(a,b)=>a.every((v,i)=>v===b[i]);
for(const [n,length] of [[2,40],[3,40],[4,40],[5,40],[4,200],[5,200]]){
 const m=L.makeModel(n);let total=0,max=0,qtotal=0,parity=0,stageTotals=[],start=Date.now();
 for(let j=0;j<100;j++){
  let s=m.solved.slice();
  for(let i=0;i<length;i++)s=m.apply(s,m.slice(rand(3),2*rand(n)-m.m,rand(2)?1:-1));
  if(n<=3){
   const norm=L.normalize(m,s),res=L.solve(n,norm.state);
   for(const t of res.moves){const v=L.toSlice(m,norm.frame,t);s=m.apply(s,m.slice(v.axis,v.layer,v.q));}
   assert(same(L.normalize(m,s).state,m.solved));total+=res.moves.length;max=Math.max(max,res.moves.length);qtotal+=res.moves.reduce((v,t)=>v+((typeof t==='string'?t.endsWith('2'):t.q===2)?2:1),0);
  }else{
   const res=L.solveBig(n,s);parity+=res.stages[0].moves.length;
   for(const [i,stage] of res.stages.entries()){
    for(const v of stage.moves)s=m.apply(s,m.slice(v.axis,v.layer,v.q));
    stageTotals[i]=(stageTotals[i]||0)+stage.moves.length;
    const norm=L.normalize(m,s).state;
    if(i>=1)assert(m.stickers.every((st,k)=>m.groups.get(st.p.join(',')).length!==1||norm[k]===st.f));
    if(i>=2){
     const edges=new Map();
     for(let k=0;k<m.stickers.length;k++){const st=m.stickers[k];if(m.groups.get(st.p.join(',')).length!==2)continue;
      const key=st.p.map(v=>Math.abs(v)===m.m?v:0).join(',')+'/'+st.n.join(',');
      if(edges.has(key))assert.equal(norm[k],edges.get(key));else edges.set(key,norm[k]);
     }
    }
    if(i>=3)assert(m.stickers.every((st,k)=>st.f!==0||norm[k]===0));
    if(i>=4)assert(m.stickers.every((st,k)=>st.p[1]!==m.m||norm[k]===st.f));
    if(i>=5)assert(m.stickers.every((st,k)=>st.p[1]===-m.m||norm[k]===st.f));
   }
   assert(same(L.normalize(m,s).state,m.solved));
   total+=res.moves.length;max=Math.max(max,res.moves.length);qtotal+=res.moves.reduce((v,t)=>v+((typeof t==='string'?t.endsWith('2'):t.q===2)?2:1),0);
  }
 }
 console.log(JSON.stringify({n,length,tests:100,ms:Date.now()-start,mean:total/100,meanQuarterTurns:qtotal/100,max,parity,stages:stageTotals.map(x=>x/100)}));
}

for(const n of [4,5]){const m=L.makeModel(n);assert.equal(L.solveBig(n,m.solved).moves.length,0);}

})().catch(e=>{console.error(e);process.exitCode=1;});
