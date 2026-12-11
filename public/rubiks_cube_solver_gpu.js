/* Layer-by-layer Rubik solver. Pure JS core; no Three.js dependency. */
const LayerCube = (() => {
  'use strict';
  const FACES = ['U','R','F','D','L','B'];
  const NORMAL = {U:[0,1,0],R:[1,0,0],F:[0,0,1],D:[0,-1,0],L:[-1,0,0],B:[0,0,-1]};
  const BASE = 24, SIZE = BASE ** 4;
  const key = (p,n) => p.join(',') + '/' + n.join(',');
  const axisOf = n => n.findIndex(v => v !== 0);
  const dot = (a,b) => a.reduce((s,v,i)=>s+v*b[i],0);
  function rotate(v,axis,q) {
    q=(q+4)%4;
    let [x,y,z]=v;
    while(q--) {
      if(axis===0) [y,z]=[-z,y];
      else if(axis===1) [x,z]=[z,-x];
      else [x,y]=[-y,x];
    }
    return [x,y,z];
  }
  function makeModel(N) {
    const m=N-1, stickers=[], index=new Map(), groups=new Map();
    for(let f=0;f<6;f++) {
      const n=NORMAL[FACES[f]], a=axisOf(n);
      for(let i=0;i<N;i++) for(let j=0;j<N;j++) {
        const p=[0,0,0]; p[a]=n[a]*m;
        const b=[0,1,2].filter(x=>x!==a);
        p[b[0]]=2*i-m; p[b[1]]=2*j-m;
        const k=stickers.length;
        stickers.push({p,n,f}); index.set(key(p,n),k);
        const pk=p.join(',');
        if(!groups.has(pk)) groups.set(pk,[]);
        groups.get(pk).push(k);
      }
    }
    const solved=Uint8Array.from(stickers,s=>s.f);
    const moves=new Map();
    function slice(axis,layer,q) {
      const name=`${axis}/${layer}/${(q+4)%4}`;
      if(!moves.has(name)) {
        const perm=Uint16Array.from(stickers, (s,i) =>
          s.p[axis]===layer ? index.get(key(rotate(s.p,axis,q),rotate(s.n,axis,q))) : i);
        moves.set(name,perm);
      }
      return moves.get(name);
    }
    function apply(state,perm) {
      const next=new Uint8Array(state.length);
      for(let i=0;i<state.length;i++) next[perm[i]]=state[i];
      return next;
    }
    function faceMove(token) {
      const n=NORMAL[token[0]], a=axisOf(n), sign=n[a];
      const q=token.endsWith('2') ? 2 : token.endsWith("'") ? sign : -sign;
      return slice(a,sign*m,q);
    }
    return {N,m,stickers,index,groups,solved,slice,apply,faceMove};
  }
  const tokens=FACES.flatMap(f=>[f,f+'2',f+"'"]);
  const inverseToken=t=>t.endsWith('2')?t:t.endsWith("'")?t[0]:t+"'";
  const invert=seq=>seq.slice().reverse().map(inverseToken);
  const encode=a=>((a[0]*24+a[1])*24+a[2])*24+a[3];
  function step(k,t) {
    const a=k%24; k=(k-a)/24;
    const b=k%24; k=(k-b)/24;
    const c=k%24; const d=(k-c)/24;
    return ((t[d]*24+t[c])*24+t[b])*24+t[a];
  }
  function permutations(a) {
    if(!a.length) return [[]];
    return a.flatMap((v,i)=>permutations(a.filter((_,j)=>j!==i)).map(p=>[v,...p]));
  }
  function buildTracker(model,kind) {
    const count=kind==='corner'?3:2;
    const gs=[...model.groups.values()].filter(g=>g.length===count);
    const positions=gs.flat();
    if(positions.length!==24) throw Error('Unexpected piece geometry');
    const bySticker=new Map(positions.map((v,i)=>[v,i]));
    const byMask=new Map();
    const pieces=gs.map(g=>{
      const fs=g.map(i=>model.stickers[i].f);
      const ref=fs.includes(0)?0:fs.includes(3)?3:fs[0];
      const piece={mask:fs.reduce((m,f)=>m|(1<<f),0),ref,
        home:bySticker.get(g[fs.indexOf(ref)]),kind:fs.includes(0)?'top':fs.includes(3)?'bottom':'middle'};
      byMask.set(piece.mask,piece);
      return piece;
    });
    const positionOf = state => {
      const result=new Map();
      for(const g of gs) {
        const fs=g.map(i=>state[i]);
        const mask=fs.reduce((m,f)=>m|(1<<f),0), piece=byMask.get(mask);
        if(!piece || result.has(mask) || !fs.includes(piece.ref)) throw Error('Invalid or duplicate '+kind);
        result.set(mask,bySticker.get(g[fs.indexOf(piece.ref)]));
      }
      return result;
    };
    const group = (which,state) => {
      const ps=pieces.filter(p=>p.kind===which);
      const actual=state?positionOf(state):null;
      if(ps.length!==4) throw Error('Expected four tracked pieces');
      return encode(ps.map(p=>actual?actual.get(p.mask):p.home));
    };
    const transition = perm => Uint8Array.from(positions,i=>bySticker.get(perm[i]));
    const turns=tokens.map(t=>transition(model.faceMove(t)));
    const goals=which=>{
      const ps=pieces.filter(p=>p.kind===which);
      return permutations(ps.map(p=>p.home)).map(encode);
    };
    return {group,transition,turns,goals};
  }
  function pdb(goals,tables) {
    const dist=new Uint8Array(SIZE); dist.fill(255);
    const queue=new Uint32Array(SIZE); let head=0,tail=0;
    for(const g of goals) if(dist[g]===255) {dist[g]=0;queue[tail++]=g;}
    while(head<tail) {
      const s=queue[head++], d=dist[s]+1;
      for(const t of tables) {
        const k=step(s,t);
        if(dist[k]===255) {dist[k]=d;queue[tail++]=k;}
      }
    }
    return {dist,count:tail};
  }
  // Turn the standard beginner-method working U face into physical D,
  // with four choices of front. These are proper 3D rotations, not mirrors.
  function working(seq,yaw) {
    return seq.trim().split(/\s+/).map(t=>{
      const n=rotate(rotate(NORMAL[t[0]],2,2),1,yaw);
      const f=FACES.find(f=>dot(NORMAL[f],n)===1);
      return f+t.slice(1);
    });
  }
  function macros(model,seqs,trackers) {
    const result=[],seen=new Set();
    for(const s of seqs) for(let y=0;y<4;y++) {
      const seq=working(s,y);
      for(const move of [seq,invert(seq)]) {
        const k=move.join(' '); if(seen.has(k)) continue; seen.add(k);
        let p=Uint16Array.from(model.stickers,(_,i)=>i);
        for(const t of move) {const mp=model.faceMove(t);p=Uint16Array.from(p,i=>mp[i]);}
        result.push({seq:move,perm:p,tables:trackers.map(t=>t.transition(p))});
      }
    }
    const lookup=new Map(result.map((m,i)=>[m.seq.join(' '),i]));
    for(const m of result) m.inverse=lookup.get(invert(m.seq).join(' '));
    return result;
  }
  const cache=new Map();
  function prepare(N, supplied=null, collect=null) {
    if(cache.has(N)) return cache.get(N);
    if(N!==2&&N!==3) throw Error('Layer solver supports 2x2 and 3x3');
    const model=makeModel(N), c=buildTracker(model,'corner'), e=N===3?buildTracker(model,'edge'):null;
    const topMacros=e?macros(model,["U","U2","R U R'","R U' R'","R U2 R'","R' U R","R' U' R","R' U2 R"],[c,e]):null;
    if(topMacros && topMacros.some(m=>step(e.group('top'),m.tables[1])!==e.group('top'))) throw Error('Corner macro breaks top cross');
    const cornerTables=topMacros?topMacros.map(m=>m.tables[0]):c.turns;
    function table(name,goals,tables) {
      if(collect){collect.push({name:`${N}:${name}`,digits:4,goals,tables});return null;}
      return supplied?.get(`${N}:${name}`) || pdb(goals,tables);
    }
    const topC=table('topC',c.goals('top'),cornerTables)?.dist;
    const exactC=table('exactC',[c.group('top')],cornerTables)?.dist;
    const exactE=e?table('exactE',[e.group('top')],e.turns)?.dist:null;
    const mid=e?macros(model,["U","U2","U R U' R' U' F' U F","U' L' U L U F U' F'"],[e]):null;
    const midDist=e?table('midDist',[e.group('middle')],mid.map(m=>m.tables[0])):null;
    if(collect)return;
    const last=macros(model,["U","U2","R U R' U R U2 R'","F R U R' U' F'","R U R' U' R' F R2 U' R' U' R U R' F'"],e?[c,e]:[c]);
    // Verify each macro really preserves its locked pieces.
    function locked(m,t,which,ti) {
      const h=t.group(which); return step(h,m.tables[ti])===h;
    }
    if(mid && mid.some(m=>!locked(m,e,'top',0) || c.group('top',model.apply(model.solved,m.perm))!==c.group('top'))) throw Error('Middle macro breaks first layer');
    if(last.some(m=>!locked(m,c,'top',0)||(e&&(!locked(m,e,'top',1)||!locked(m,e,'middle',1))))) throw Error('Last macro breaks previous layers');
    // Build reverse BFS of last-layer states; use macro count, not turn optimality.
    const pack=(a,b)=>a*SIZE+b;
    const goal=pack(c.group('bottom'),e?e.group('bottom'):0);
    const lastMap=new Map([[goal,-1]]), queue=[goal];
    for(let i=0;i<queue.length;i++) {
      const k=queue[i], a=Math.floor(k/SIZE), b=k%SIZE;
      for(const m of last) {
        const next=pack(step(a,m.tables[0]),e?step(b,m.tables[1]):0);
        if(!lastMap.has(next)) {lastMap.set(next,m.inverse);queue.push(next);}
      }
    }
    const result={model,c,e,topC,exactC,exactE,topMacros,mid,midDist,last,lastMap,goal,pack};
    cache.set(N,result);
    return result;
  }
  function solve(N,input) {
    const a=prepare(N), {model,c,e}=a;
    let state=Uint8Array.from(input);
    if(state.length!==model.solved.length) throw Error('Invalid state length');
    const stages=[];
    function stage(name,seq) {
      for(const t of seq) state=model.apply(state,model.faceMove(t));
      stages.push({name,moves:seq.slice()});
    }
    function follow(k,dist,moves,tables) {
      const seq=[];
      if(dist[k]===255) throw Error('Stage lookup cannot reach target');
      while(dist[k]>0) {
        const i=tables.findIndex(t=>dist[step(k,t)]===dist[k]-1);
        if(i<0) throw Error('Stage lookup failed');
        seq.push(...moves[i]); k=step(k,tables[i]);
      }
      return seq;
    }
    const basic=tokens.map(t=>[t]);
    let topSeq=[];
    if(e) {
      topSeq=follow(e.group('top',state),a.exactE,basic,e.turns);
      let crossState=state;
      for(const t of topSeq) crossState=model.apply(crossState,model.faceMove(t));
      topSeq.push(...follow(c.group('top',crossState),a.topC,a.topMacros.map(m=>m.seq),a.topMacros.map(m=>m.tables[0])));
    } else topSeq=follow(c.group('top',state),a.topC,basic,c.turns);
    stage('1. Top face',topSeq);
    if(model.stickers.some((s,i)=>s.f===0&&state[i]!==0)) throw Error('Top face verification failed');
    stage('2. Side T / first layer',follow(c.group('top',state),a.exactC,
      e?a.topMacros.map(m=>m.seq):basic,e?a.topMacros.map(m=>m.tables[0]):c.turns));
    function checkFirst() {
      if(c.group('top',state)!==c.group('top')||(e&&e.group('top',state)!==e.group('top'))) throw Error('First layer verification failed');
    }
    checkFirst();
    if(e) {
      let k=e.group('middle',state), seq=[];
      if(a.midDist.dist[k]===255) throw Error('Middle edges not reachable');
      while(a.midDist.dist[k]>0) {
        const m=a.mid.find(m=>a.midDist.dist[step(k,m.tables[0])]===a.midDist.dist[k]-1);
        if(!m) throw Error('Middle lookup failed');
        seq.push(...m.seq);k=step(k,m.tables[0]);
      }
      stage('3. Middle edges',seq); checkFirst();
      if(e.group('middle',state)!==e.group('middle')) throw Error('Middle layer verification failed');
    } else stage('3. Middle edges (not present)',[]);
    let k=a.pack(c.group('bottom',state),e?e.group('bottom',state):0), seq=[];
    while(k!==a.goal) {
      const i=a.lastMap.get(k);
      if(i===undefined||i<0) throw Error('Last-layer state not reachable');
      const m=a.last[i], x=Math.floor(k/SIZE), y=k%SIZE;
      seq.push(...m.seq);
      k=a.pack(step(x,m.tables[0]),e?step(y,m.tables[1]):0);
    }
    stage('4. Bottom layer',seq);
    if(!state.every((v,i)=>v===model.solved[i])) throw Error('Final solution verification failed');
    return {stages,moves:stages.flatMap(s=>s.moves)};
  }
  // Normalize 3x3 center colors into the original color frame. A slice
  // quarter-turn moves centers; their arrangement is a proper rotation.
  function normalize(model,state) {
    if(model.N!==3&&model.N!==5) return {state:state.slice(),frame:[[1,0,0],[0,1,0],[0,0,1]]};
    const normals=[];
    for(const s of model.stickers) {
      if(s.p.filter(v=>v!==0).length!==1) continue;
      const i=model.index.get(key(s.p,s.n)); normals[state[i]]=s.n;
    }
    const frame=[normals[1],normals[0],normals[2]];
    if(frame.some(n=>!n)) throw Error('Missing centers');
    const transform=v=>[0,1,2].map(j=>v.reduce((sum,x,i)=>sum+x*frame[i][j],0));
    for(let f=0;f<6;f++) if(!normals[f]||dot(transform(NORMAL[FACES[f]]),normals[f])!==1) throw Error('Invalid center frame');
    return {frame,state:Uint8Array.from(model.stickers,s=>state[model.index.get(key(transform(s.p),transform(s.n)))])};
  }
  function toSlice(model,frame,token) {
    const n=NORMAL[token[0]], a=axisOf(n), physical=frame[a].map(v=>v*n[a]), axis=axisOf(physical), sign=physical[axis];
    return {axis,layer:sign*model.m,q:token.endsWith('2')?2:token.endsWith("'")?sign:-sign};
  }

  // 4x4 / 5x5 reduction using isolated three-piece commutators.
  const bigCache=new Map();
  const invSlice=v=>({...v,q:v.q===2?2:-v.q});
  const invertSlices=seq=>seq.slice().reverse().map(invSlice);
  function slicePerm(model,seq) {
    let p=Uint16Array.from(model.stickers,(_,i)=>i);
    for(const v of seq) {const t=model.slice(v.axis,v.layer,v.q);p=Uint16Array.from(p,i=>t[i]);}
    return p;
  }
  function permutationOdd(p) {
    let parity=0;
    for(let i=0;i<p.length;i++)for(let j=i+1;j<p.length;j++)if(p[i]>p[j])parity^=1;
    return parity;
  }
  function prepareBig(N, supplied=null, collect=null) {
    if(bigCache.has(N))return bigCache.get(N);
    if(N!==4&&N!==5)throw Error('Unsupported reduction size');
    const model=makeModel(N), m=model.m, w=m-2;
    const generators=[];
    for(let axis=0;axis<3;axis++)for(let layer=-m;layer<=m;layer+=2)
      for(const q of [1,-1,2])generators.push({axis,layer,q});
    const perms=generators.map(v=>model.slice(v.axis,v.layer,v.q));
    const orbitKey=s=>s.p.map(Math.abs).sort((a,b)=>a-b).join(',');
    function makeOrbit(kind,coords,A,C,B) {
      const orbit=coords.join(','), seed=model.stickers.findIndex(s=>orbitKey(s)===orbit);
      const pos=[seed], ids=new Map([[seed,0]]);
      for(let i=0;i<pos.length;i++)for(const p of perms) {
        const j=p[pos[i]];
        if(!ids.has(j)){ids.set(j,pos.length);pos.push(j);}
      }
      if(pos.length!==24||new Set(pos.map(i=>model.stickers[i].p.join(','))).size!==24)
        throw Error('Unexpected '+kind+' orbit');
      const mate=kind==='wing'?pos.map(i=>model.groups.get(model.stickers[i].p.join(',')).find(j=>j!==i)):null;
      const label=(s,k)=>mate?s[pos[k]]*6+s[mate[k]]:s[pos[k]];
      const b=[C,B,invSlice(C)], seq=[A,...b,invSlice(A),...invertSlices(b)];
      const bp=slicePerm(model,seq);
      const allowed=new Set([...pos,...(mate||[])]);
      if(bp.some((v,i)=>v!==i&&!allowed.has(i)))throw Error('Commutator affects other orbits');
      const support=pos.map((v,i)=>bp[v]!==v?i:-1).filter(i=>i>=0);
      if(support.length!==3)throw Error('Expected isolated three-cycle');
      const a=support[0], bidx=ids.get(bp[pos[a]]), c=ids.get(bp[pos[bidx]]);
      if(ids.get(bp[pos[c]])!==a)throw Error('Invalid three-cycle');
      const encode=(a,b,c)=>(a*24+b)*24+c;
      const decode=k=>[Math.floor(k/576),Math.floor(k/24)%24,k%24];
      const root=encode(a,bidx,c), prev=new Int32Array(24**3), via=new Int16Array(24**3);
      prev.fill(-2);prev[root]=-1;
      const queue=[root], tables=perms.map(p=>pos.map(i=>ids.get(p[i])));
      const name=`${N}:${kind}`;
      if(collect){collect.push({name,digits:3,goals:[root],tables});return null;}
      const gpu=supplied?.get(name);
      if(gpu){
        // Recover a deterministic shortest setup from GPU BFS distances.
        const d=gpu.dist;
        const inverse=generators.map(v=>generators.findIndex(w=>w.axis===v.axis&&w.layer===v.layer&&w.q===(v.q===2?2:-v.q)));
        for(let k=0;k<d.length;k++){
          if(d[k]===255||k===root)continue;
          const [a,b,c]=decode(k);
          let found=false;
          for(let j=0;j<tables.length;j++){
            const t=tables[inverse[j]], parent=encode(t[a],t[b],t[c]);
            if(d[parent]===d[k]-1){prev[k]=parent;via[k]=j;found=true;break;}
          }
          if(!found)throw Error('GPU setup distance lacks a predecessor');
          queue.push(k);
        }
      } else {
        for(let i=0;i<queue.length;i++){
          const k=queue[i], [a,b,c]=decode(k);
          for(let j=0;j<tables.length;j++){
            const t=tables[j], next=encode(t[a],t[b],t[c]);
            if(prev[next]===-2){prev[next]=k;via[next]=j;queue.push(next);}
          }
        }
      }
      if(queue.length!==24*23*22)throw Error('Three-cycle coverage incomplete: '+kind);
      function cycle(a,b,c){
        // Cyclic rotations of a three-cycle have the same effect. Try
        // all three, plus the inverse cycle, to shorten setup turns.
        function simplify(moves){
          const out=[];
          for(const v of moves){
            const last=out[out.length-1];
            if(last&&last.axis===v.axis&&last.layer===v.layer){
              const q=(last.q+v.q+4)%4;out.pop();
              if(q)out.push({...v,q:q===3?-1:q});
            }else out.push(v);
          }
          return out;
        }
        let best=null;
        for(const [x,y,z,reverse] of [[a,b,c,false],[b,c,a,false],[c,a,b,false],
          [a,c,b,true],[c,b,a,true],[b,a,c,true]]){
          const path=[];
          let k=encode(x,y,z);
          while(k!==root){if(prev[k]<0)throw Error('Unreachable three-cycle');path.push(generators[via[k]]);k=prev[k];}
          path.reverse();
          const moves=simplify([...invertSlices(path),...seq,...path]);
          const candidate=reverse?invertSlices(moves):moves;
          if(!best||candidate.length<best.length)best=candidate;
        }
        return best;
      }
      function assignment(state,target){
        const p=Array(24).fill(-1), used=new Set();
        for(let i=0;i<24;i++)if(label(state,i)===label(target,i)){p[i]=i;used.add(i);}
        for(let i=0;i<24;i++)if(p[i]<0){
          const j=pos.findIndex((_,j)=>!used.has(j)&&label(state,i)===label(target,j));
          if(j<0)throw Error('Invalid '+kind+' color inventory');
          p[i]=j;used.add(j);
        }
        if(!mate&&permutationOdd(p)){
          let a=0,b=pos.findIndex((_,i)=>i!==a&&label(state,i)===label(state,a));
          if(b<0)throw Error('No indistinguishable center pair');
          [p[a],p[b]]=[p[b],p[a]];
        }
        return p;
      }
      function repair(state,target,apply) {
        const p=assignment(state,target);
        if(permutationOdd(p))throw Error('Uncorrected '+kind+' parity');
        let count=0;
        while(p.some((v,i)=>v!==i)){
          if(++count>24)throw Error('Cycle decomposition did not converge');
          let best=null;
          function consider(a,b,c){
            const moves=cycle(a,b,c);
            if(!best||moves.length<best.moves.length)best={a,b,c,moves};
          }
          for(let a=0;a<24;a++)if(p[a]!==a&&p[p[a]]!==a)consider(a,p[a],p[p[a]]);
          if(!best){
            const a=p.findIndex((v,i)=>v!==i), b=p[a];
            for(let c=0;c<24;c++)if(c!==a&&c!==b&&p[c]!==c)consider(a,b,c);
          }
          if(!best)throw Error('Odd residual permutation');
          const {a,b,c,moves}=best;
          apply(moves);
          [p[b],p[c],p[a]]=[p[a],p[b],p[c]];
        }
      }
      return {kind,pos,label,assignment,repair,coverage:queue.length};
    }
    const move=(axis,layer,q=1)=>({axis,layer,q});
    const A=move(0,-m), B=move(0,-w);
    const centers=[makeOrbit('diagonal centers',[w,w,m],A,move(1,-w),B)];
    if(N===5)centers.push(makeOrbit('axial centers',[0,w,m],A,move(1,0),B));
    const wing=makeOrbit('wing',[w,m,m],A,move(1,-m),B);
    if(collect)return;
    const result={model,centers,wing};
    bigCache.set(N,result);return result;
  }
  function solveBig(N,input) {
    const {model,centers,wing}=prepareBig(N), m=model.m;
    if(input.length!==model.solved.length)throw Error('Invalid state length');
    // On 5x5 the fixed centers define the reference frame, even after
    // independent middle-slice turns. On 4x4 use the original color frame.
    const normalized=normalize(model,Uint8Array.from(input)), frame=normalized.frame;
    let state=normalized.state, stages=[], active=null;
    function begin(name){active={name,moves:[]};stages.push(active);}
    function apply(seq){
      for(const v of seq){state=model.apply(state,model.slice(v.axis,v.layer,v.q));active.moves.push(v);}
    }
    const small=makeModel(3), virtual=small.solved.slice();
    const scaled=p=>p.map(x=>x===0?0:Math.sign(x)*m);
    // Extract corners and, on 5x5, the genuine middle edge pieces.
    for(let i=0;i<small.stickers.length;i++){
      const s=small.stickers[i], g=small.groups.get(s.p.join(','));
      if(g.length===3||(N===5&&g.length===2)){
        virtual[i]=state[model.index.get(key(scaled(s.p),s.n))];
      }
    }
    if(N===4){
      // Choose a legal virtual edge permutation with the same parity as
      // the actual corners; this determines the wing pairing targets.
      const corners3=[...small.groups.values()].filter(g=>g.length===3);
      const mask=(s,g)=>g.reduce((v,i)=>v|(1<<s[i]),0);
      const homes=corners3.map(g=>mask(small.solved,g));
      const cp=corners3.map(g=>homes.indexOf(mask(virtual,g)));
      if(cp.some(x=>x<0)||new Set(cp).size!==8)throw Error('Invalid corner inventory');
      if(permutationOdd(cp)){
        const gs=[...small.groups.values()].filter(g=>g.length===2&&g.some(i=>small.solved[i]===0));
        const a=gs[0], b=gs[1];
        const au=a.find(i=>small.solved[i]===0), bu=b.find(i=>small.solved[i]===0);
        const av=a.find(i=>i!==au), bv=b.find(i=>i!==bu);
        [virtual[av],virtual[bv]]=[virtual[bv],virtual[av]];
      }
    }
    // Project the virtual edge colors to each wing slot. This fixes the
    // target before manipulating any centers/wings.
    const target=model.solved.slice();
    for(const i of wing.pos){
      const g=model.groups.get(model.stickers[i].p.join(','));
      for(const j of g){
        const s=model.stickers[j], p=s.p.map(v=>Math.abs(v)===m?Math.sign(v)*2:0);
        target[j]=virtual[small.index.get(key(p,s.n))];
      }
    }
    begin('0. Wing parity normalization');
    if(permutationOdd(wing.assignment(state,target))){
      // A noncentral inner quarter-turn is odd on the wing orbit; it
      // does not affect corners, midges or fixed centers. Repair centers next.
      apply([{axis:0,layer:-(m-2),q:1}]);
      if(permutationOdd(wing.assignment(state,target)))throw Error('Wing parity normalization failed');
    }
    const centersSolved=()=>model.stickers.every((s,i)=>model.groups.get(s.p.join(',')).length!==1||state[i]===model.solved[i]);
    begin('1. Solve all center blocks');
    for(const c of centers)c.repair(state,model.solved,apply);
    if(!centersSolved())throw Error('Center verification failed');
    begin('2. Pair all wings with virtual edges');
    wing.repair(state,target,apply);
    if(!centersSolved()||wing.pos.some((_,k)=>wing.label(state,k)!==wing.label(target,k)))throw Error('Edge pairing verification failed');
    // At this point every face sticker agrees with the projected 3x3.
    function projected(s){
      const p=s.p.map(v=>Math.abs(v)===m?Math.sign(v)*2:0);
      return small.index.get(key(p,s.n));
    }
    if(model.stickers.some((s,i)=>state[i]!==virtual[projected(s)]))throw Error('Reduction verification failed');
    const reduced=solve(3,virtual);
    for(const stage of reduced.stages){
      begin('3.'+stage.name);
      apply(stage.moves.map(t=>toSlice(model,[[1,0,0],[0,1,0],[0,0,1]],t)));
      // Verify each stage in the full cube, not only the virtual model.
      const i=reduced.stages.indexOf(stage);
      if(i===0&&model.stickers.some((s,j)=>s.f===0&&state[j]!==0))throw Error('Top face not solved');
      // First/second layer thickness here is the reduced outer edge
      // structure: the middle edges span every non-outer slice.
      if(i===1&&model.stickers.some((s,j)=>s.p[1]===m&&state[j]!==s.f))throw Error('Side T not solved');
      if(i===2&&model.stickers.some((s,j)=>s.p[1]!==-m&&state[j]!==s.f))throw Error('Middle edges not solved');
    }
    if(!state.every((v,i)=>v===model.solved[i]))throw Error('Large cube final verification failed');
    const physical=v=>{
      const dir=frame[v.axis], axis=axisOf(dir), sign=dir[axis];
      return {axis,layer:v.layer*sign,q:v.q===2?2:v.q*sign};
    };
    stages=stages.map(s=>({name:s.name,moves:s.moves.map(physical)}));
    return {stages,moves:stages.flatMap(s=>s.moves)};
  }

  // WebGPU parallel frontier BFS. All tables use unit-cost, reversible moves.
  // The GPU computes exact distances, never guesses or changes the stage goals.
  const gpuShader = `
struct Params { level:u32, jobs:u32, maxSize:u32, pad:u32 };
@group(0) @binding(0) var<storage,read_write> dist:array<atomic<u32>>;
@group(0) @binding(1) var<storage,read> moves:array<u32>;
@group(0) @binding(2) var<storage,read> meta:array<u32>;
@group(0) @binding(3) var<storage,read_write> changed:atomic<u32>;
@group(0) @binding(4) var<uniform> params:Params;

@compute @workgroup_size(128)
fn expand(@builtin(global_invocation_id) id:vec3<u32>) {
  let job=id.y;
  let k=id.x;
  if(job>=params.jobs || k>=params.maxSize){return;}
  let base=job*5u;
  let off=meta[base];
  let size=meta[base+1u];
  let digits=meta[base+2u];
  let start=meta[base+3u];
  let count=meta[base+4u];
  if(k>=size){return;}
  if(atomicLoad(&dist[off+k])!=params.level){return;}
  for(var t=0u;t<count;t++){
    var x=k;
    var next=0u;
    var scale=1u;
    for(var j=0u;j<digits;j++){
      next+=moves[start+t*24u+x%24u]*scale;
      scale*=24u;
      x=x/24u;
    }
    let old=atomicMin(&dist[off+next],params.level+1u);
    if(old==255u){atomicAdd(&changed,1u);}
  }
}
`;
  async function gpuDistances(jobs, gpu=globalThis.navigator?.gpu) {
    if(!gpu)throw Error('WebGPU unavailable');
    if(!jobs.length)return new Map();
    const adapter=await gpu.requestAdapter();
    if(!adapter)throw Error('No WebGPU adapter');
    const device=await adapter.requestDevice();
    const U=globalThis.GPUBufferUsage, M=globalThis.GPUMapMode;
    const buffers=[];
    function buffer(size,usage,data){
      const b=device.createBuffer({size,usage,mappedAtCreation:!!data});
      buffers.push(b);
      if(data){new Uint32Array(b.getMappedRange()).set(data);b.unmap();}
      return b;
    }
    try {
      const meta=[], moves=[], sizes=[];
      let total=0;
      for(const j of jobs){
        const size=24**j.digits;
        meta.push(total,size,j.digits,moves.length,j.tables.length);
        sizes.push(size);total+=size;
        for(const t of j.tables)moves.push(...t);
      }
      const initial=new Uint32Array(total);initial.fill(255);
      jobs.forEach((j,i)=>j.goals.forEach(g=>initial[meta[i*5]+g]=0));
      const dist=buffer(total*4,U.STORAGE|U.COPY_SRC,initial);
      const mv=buffer(moves.length*4,U.STORAGE,new Uint32Array(moves));
      const md=buffer(meta.length*4,U.STORAGE,new Uint32Array(meta));
      const changed=buffer(4,U.STORAGE|U.COPY_SRC|U.COPY_DST);
      const params=buffer(16,U.UNIFORM|U.COPY_DST);
      const countRead=buffer(4,U.MAP_READ|U.COPY_DST);
      const dataRead=buffer(total*4,U.MAP_READ|U.COPY_DST);
      const shader=device.createShaderModule({code:gpuShader});
      if(shader.getCompilationInfo){
        const info=await shader.getCompilationInfo();
        const errors=info.messages.filter(m=>m.type==='error');
        if(errors.length)throw Error(errors.map(m=>m.message).join('; '));
      }
      const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module:shader,entryPoint:'expand'}});
      const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[dist,mv,md,changed,params].map((b,binding)=>({binding,resource:{buffer:b}}))});
      const maxSize=Math.max(...sizes);
      let finished=false;
      for(let level=0;level<254;level++){
        device.queue.writeBuffer(params,0,new Uint32Array([level,jobs.length,maxSize,0]));
        const enc=device.createCommandEncoder();
        enc.clearBuffer(changed);
        const pass=enc.beginComputePass();
        pass.setPipeline(pipeline);pass.setBindGroup(0,bind);
        pass.dispatchWorkgroups(Math.ceil(maxSize/128),jobs.length);
        pass.end();
        enc.copyBufferToBuffer(changed,0,countRead,0,4);
        device.queue.submit([enc.finish()]);
        await countRead.mapAsync(M.READ);
        const count=new Uint32Array(countRead.getMappedRange())[0];
        countRead.unmap();
        if(!count){finished=true;break;}
      }
      if(!finished)throw Error('GPU BFS did not converge');
      const enc=device.createCommandEncoder();
      enc.copyBufferToBuffer(dist,0,dataRead,0,total*4);
      device.queue.submit([enc.finish()]);
      await dataRead.mapAsync(M.READ);
      const raw=new Uint32Array(dataRead.getMappedRange());
      const result=new Map();
      jobs.forEach((j,i)=>{
        const start=meta[i*5], end=start+sizes[i], d=new Uint8Array(sizes[i]);
        let count=0;
        for(let k=start;k<end;k++){
          if(raw[k]>255)throw Error('Invalid GPU distance');
          d[k-start]=raw[k];if(raw[k]!==255)count++;
        }
        if(j.goals.some(g=>d[g]!==0)||count<j.goals.length)throw Error('Invalid GPU goal coverage');
        result.set(j.name,{dist:d,count});
      });
      dataRead.unmap();
      return result;
    } finally {
      for(const b of buffers)b.destroy();
      device.destroy();
    }
  }
  // A single shared warmup prevents duplicate preparation on repeated clicks.
  const warmups=new Map();
  function gpuJobs(N){
    const jobs=[];
    prepare(N<=2?2:3,null,jobs);
    if(N>=4)prepareBig(N,null,jobs);
    return jobs;
  }
  async function prepareGpu(N, compute=gpuDistances){
    if(warmups.has(N))return warmups.get(N);
    const work=(async()=>{
      const start=globalThis.performance?.now() ?? Date.now();
      const small=N<=2?2:3;
      const jobs=gpuJobs(N);
      if(!jobs.length)return {backend:'cached',tables:0,ms:0};
      let backend='cpu',tables=0,reason;
      try{
        if(globalThis.CUBE_SOLVER_GPU===false)throw Error('WebGPU disabled by configuration');
        const result=await compute(jobs);
        // Verify known orbit cardinalities before installing any GPU tables.
        for(const j of jobs){
          const expected=j.digits===3?12144:
            j.name.endsWith(':exactE')?190080:
            j.name.endsWith(':midDist')?26880:136080;
          if(result.get(j.name).count!==expected)
            throw Error(`GPU coverage mismatch for ${j.name}: ${result.get(j.name).count} != ${expected}`);
        }
        prepare(small,result);
        if(N>=4)prepareBig(N,result);
        backend=compute===gpuDistances?'webgpu':'reference';tables=jobs.length;
      }catch(error){
        reason=String(error?.message||error);
        // All standard CPU code remains available, including on non-WebGPU devices.
        prepare(small);
        if(N>=4)prepareBig(N);
      }
      return {backend,tables,ms:(globalThis.performance?.now() ?? Date.now())-start,reason};
    })();
    warmups.set(N,work);
    try{return await work;}finally{warmups.delete(N);}
  }
  // Diagnostic reference for reproducible CPU/GPU table comparisons.
  function cpuDistances(jobs){
    const result=new Map();
    for(const j of jobs){
      const size=24**j.digits,dist=new Uint8Array(size);dist.fill(255);
      const queue=[];
      for(const g of j.goals)if(dist[g]===255){dist[g]=0;queue.push(g);}
      for(let head=0;head<queue.length;head++){
        const k=queue[head];
        for(const t of j.tables){
          let x=k,next=0,scale=1;
          for(let i=0;i<j.digits;i++){next+=t[x%24]*scale;x=Math.floor(x/24);scale*=24;}
          if(dist[next]===255){dist[next]=dist[k]+1;queue.push(next);}
        }
      }
      result.set(j.name,{dist,count:queue.length});
    }
    return result;
  }
  return {makeModel,solve,prepare,normalize,toSlice,rotate,tokens,inverseToken,solveBig,prepareBig,prepareGpu,gpuJobs,gpuDistances,cpuDistances};
})();
if(typeof module!=='undefined'&&module.exports) module.exports=LayerCube;


/* Drop-in replacement for the original application JavaScript.
 * Requires the original HTML #cube-container and THREE global.
 */
if (typeof document !== 'undefined') {
const container = document.getElementById('cube-container');

const instructions = document.createElement('div');
instructions.textContent = "Instructions : R=Layer selection from right; F=Layer selection from front; T=Layer selection from top; A= Anticlockwise turn of selected layer; C= Clockwise turn of selected layer. Press arrow keys to change camera angle.";
instructions.style.position = 'absolute';
instructions.style.bottom = '10px';
instructions.style.left = '10px';
instructions.style.color = 'white';
instructions.style.backgroundColor = 'rgba(0, 0, 0, 0.6)';
instructions.style.padding = '10px';
instructions.style.borderRadius = '5px';
document.body.appendChild(instructions);

const slider = document.createElement('input');
slider.type = 'range';
slider.min = '2';
slider.max = '5';
slider.value = '3';
slider.style.position = 'absolute';
slider.style.top = '10px';
slider.style.left = '10px';
document.body.appendChild(slider);

const sliderLabel = document.createElement('div');
sliderLabel.textContent = `Cube Size: ${slider.value}`;
sliderLabel.style.position = 'absolute';
sliderLabel.style.top = '40px';
sliderLabel.style.left = '10px';
sliderLabel.style.color = 'white';
document.body.appendChild(sliderLabel);

const actions = document.createElement('div');
actions.style.position = 'absolute';
actions.style.top = '70px';
actions.style.left = '10px';
actions.style.display = 'flex';
actions.style.gap = '8px';
document.body.appendChild(actions);

const solveButton = document.createElement('button');
solveButton.textContent = 'Solve';
solveButton.style.padding = '10px';
solveButton.style.backgroundColor = '#ff5722';
solveButton.style.color = 'white';
solveButton.style.border = 'none';
solveButton.style.borderRadius = '5px';
solveButton.style.cursor = 'pointer';
const resetButton = solveButton.cloneNode(false);
resetButton.textContent = 'Reset';
actions.append(solveButton, resetButton);
resetButton.addEventListener('click', generateCube);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer();
renderer.setSize(window.innerWidth, window.innerHeight);
container.appendChild(renderer.domElement);
camera.position.set(6, 6, 8);
camera.lookAt(0, 0, 0);

const colors = { F:0xffa500, B:0xff0000, L:0x00ff00, R:0x0000ff, T:0xffffff, D:0xffff00 };
let N = parseInt(slider.value, 10);
let model, cubeState;
let cubeGroup = new THREE.Group();
let selectedLayer = null, selectedFace = null, clickCount = 0;
let playing = false, timer = null, playbackId = 0;
const EPSILON = 0.01;
const originalColors = new Map();
const axisMap = {F:2,R:0,T:1,B:2,L:0,D:1};
const axisNames = ['X','Y','Z'];

const initialMapping = () => ({
    F:new THREE.Vector3(0,0,1), B:new THREE.Vector3(0,0,-1),
    L:new THREE.Vector3(-1,0,0), R:new THREE.Vector3(1,0,0),
    T:new THREE.Vector3(0,1,0), D:new THREE.Vector3(0,-1,0)
});
let faceMapping = initialMapping();
const arrowGroup = new THREE.Group();
function createArrow(direction,color) {
    return new THREE.ArrowHelper(direction.clone(),new THREE.Vector3(0,0,0),6,color,1,0.7);
}
const arrows = {R:createArrow(faceMapping.R,0x0000ff),T:createArrow(faceMapping.T,0xffffff),F:createArrow(faceMapping.F,0xffa500)};
Object.values(arrows).forEach(arrow=>arrowGroup.add(arrow));
scene.add(arrowGroup);
function updateArrows() {
    arrows.R.setDirection(faceMapping.R.clone());
    arrows.T.setDirection(faceMapping.T.clone());
    arrows.F.setDirection(faceMapping.F.clone());
}
function rotateCube(axis,clockwise) {
    const rotationMatrix = new THREE.Matrix4()[`makeRotation${axis.toUpperCase()}`](clockwise?Math.PI/2:-Math.PI/2);
    cubeGroup.applyMatrix4(rotationMatrix);
    Object.values(faceMapping).forEach(v=>v.applyMatrix4(rotationMatrix).round());
    updateArrows();
}
function createPiece(x,y,z) {
    const geometry = new THREE.BoxGeometry(0.95,0.95,0.95);
    const materials = [colors.R,colors.L,colors.T,colors.D,colors.F,colors.B].map(color=>new THREE.MeshBasicMaterial({color}));
    const cubePiece = new THREE.Mesh(geometry,materials);
    cubePiece.position.set(x,y,z);
    originalColors.set(cubePiece.id,materials.map(mat=>mat.color.clone()));
    return cubePiece;
}
function stopPlayback() {
    playbackId++;
    playing=false;
    if(timer!==null) clearTimeout(timer);
    timer=null;
}
function generateCube() {
    stopPlayback();
    scene.remove(cubeGroup);
    cubeGroup.children.forEach(piece=>{
        piece.geometry.dispose();
        piece.material.forEach(mat=>mat.dispose());
    });
    originalColors.clear();
    cubeGroup = new THREE.Group();
    model = LayerCube.makeModel(N);
    cubeState = model.solved.slice();
    selectedLayer=null; selectedFace=null; clickCount=0;
    faceMapping=initialMapping(); updateArrows();
    const offset=(N-1)/2;
    for(let x=0;x<N;x++) for(let y=0;y<N;y++) for(let z=0;z<N;z++)
        cubeGroup.add(createPiece(x-offset,y-offset,z-offset));
    scene.add(cubeGroup);
}
slider.addEventListener('input',()=>{
    N=parseInt(slider.value,10);
    sliderLabel.textContent=`Cube Size: ${slider.value}`;
    generateCube();
});
function getLayerIndex(count) {return (N-1)/2-(count-1);}
function isInLayer(piece,axis,layer) {
    return Math.abs(2*piece.position.getComponent(axis)-layer)<EPSILON;
}
function highlightLayer() {
    const axis=axisMap[selectedFace];
    cubeGroup.children.forEach(cube=>{
        const isHighlighted=selectedFace!==null&&selectedLayer!==null&&isInLayer(cube,axis,2*selectedLayer);
        cube.material.forEach((mat,i)=>{
            mat.color.copy(originalColors.get(cube.id)[i]);
            if(isHighlighted) mat.color.lerp(new THREE.Color(0x000000),0.2);
        });
    });
}
function handleLayerSelection(face) {
    if(playing) return;
    if(selectedFace===face) clickCount=(clickCount%N)+1;
    else {selectedFace=face;clickCount=1;}
    selectedLayer=getLayerIndex(clickCount);
    highlightLayer();
}
function deselectLayer() {
    selectedLayer=null;selectedFace=null;
    highlightLayer();
}
// Single authoritative move operation. Logical state uses exact sticker
// permutations; visual meshes use the same axis, slice and turn.
function applySlice(axis,layer,q) {
    if(q!==1&&q!==-1) throw Error('Expected a quarter turn');
    const nextState=model.apply(cubeState,model.slice(axis,layer,q));
    const matrix=new THREE.Matrix4()[`makeRotation${axisNames[axis]}`](q*Math.PI/2);
    cubeGroup.children.forEach(cube=>{
        if(!isInLayer(cube,axis,layer)) return;
        cube.applyMatrix4(matrix);
        cube.position.multiplyScalar(2).round().multiplyScalar(0.5);
        cube.quaternion.normalize();
    });
    cubeState=nextState;

}
function rotateSelectedLayer(clockwise) {
    if(playing||selectedFace===null||selectedLayer===null) return;
    // Retain original application's C/A positive/negative axis convention.
    applySlice(axisMap[selectedFace],2*selectedLayer,clockwise?1:-1);
}
document.addEventListener('keydown',event=>{
    switch(event.key.toUpperCase()) {
        case 'ARROWUP': rotateCube('x',true);break;
        case 'ARROWDOWN': rotateCube('x',false);break;
        case 'ARROWLEFT': rotateCube('y',true);break;
        case 'ARROWRIGHT': rotateCube('y',false);break;
        case 'F':case 'R':case 'T':handleLayerSelection(event.key.toUpperCase());break;
        case 'C':rotateSelectedLayer(true);break;
        case 'A':rotateSelectedLayer(false);break;
        case 'ESCAPE':deselectLayer();break;
    }
});
function getSolution() {
    if(N<=3) {
        const normalized=LayerCube.normalize(model,cubeState);
        const result=LayerCube.solve(N,normalized.state);
        const steps=[];
        for(const stage of result.stages) {
            console.info(stage.name,stage.moves.join(' '));
            for(const token of stage.moves) {
                const m=LayerCube.toSlice(model,normalized.frame,token);
                if(m.q===2) steps.push({...m,q:1},{...m,q:1});
                else steps.push(m);
            }
        }
        return steps;
    }
    const result=LayerCube.solveBig(N,cubeState);
    const steps=[];
    for(const stage of result.stages) {
        console.info(stage.name,stage.moves.length+' slice turns');
        for(const m of stage.moves) {
            if(m.q===2) steps.push({...m,q:1},{...m,q:1});
            else steps.push(m);
        }
    }
    return steps;
}
function isSolved(state) {
    if(N===3||N===5) {
        const normalized=LayerCube.normalize(model,state).state;
        return normalized.every((v,i)=>v===model.solved[i]);
    }
    return state.every((v,i)=>v===model.solved[i]);
}
function validateSolution(steps) {
    let simulated=cubeState.slice();
    for(const m of steps) simulated=model.apply(simulated,model.slice(m.axis,m.layer,m.q));
    return isSolved(simulated);
}
function visualizeSolutionSteps(steps) {
    if(!steps.length) return;
    const id=++playbackId;
    let stepIndex=0;
    playing=true;
    function applyNextStep() {
        if(id!==playbackId) return;
        if(stepIndex>=steps.length) {
            playing=false;timer=null;
            if(!isSolved(cubeState)) console.error('Playback ended in an unsolved state');
            return;
        }
        const m=steps[stepIndex++];
        selectedFace=['R','T','F'][m.axis];selectedLayer=m.layer/2;
        applySlice(m.axis,m.layer,m.q);
        deselectLayer();
        if(stepIndex===steps.length) {
            playing=false;timer=null;
            if(!isSolved(cubeState)) console.error('Playback ended in an unsolved state');
        } else timer=setTimeout(applyNextStep,1000);
    }
    applyNextStep();
}
solveButton.addEventListener('click',async()=>{
    stopPlayback();
    deselectLayer();
    const id=playbackId;
    try {
        if(isSolved(cubeState)) return;
        playing=true;
        const report=await LayerCube.prepareGpu(N);
        if(id!==playbackId)return;
        console.info('Solver lookup backend:',report);
        const steps=getSolution();
        if(!validateSolution(steps)) throw Error('Solution failed verification');
        playing=false;
        visualizeSolutionSteps(steps);
    } catch(error) {
        if(id!==playbackId)return;
        playing=false;
        console.error(error);
        alert('Solution could not be found for the current cube state.');
    }
});
let isDragging=false;
let previousMousePosition={x:0,y:0};
container.addEventListener('mousedown',event=>{
    isDragging=true;
    previousMousePosition={x:event.clientX,y:event.clientY};
});
container.addEventListener('mousemove',event=>{
    if(isDragging) {
        const deltaMove={x:event.clientX-previousMousePosition.x,y:event.clientY-previousMousePosition.y};
        camera.position.x-=deltaMove.x*0.01;
        camera.position.y+=deltaMove.y*0.01;
        camera.lookAt(0,0,0);
        previousMousePosition={x:event.clientX,y:event.clientY};
    }
});
container.addEventListener('mouseup',()=>{isDragging=false;});
generateCube();
function animate() {
    requestAnimationFrame(animate);
    renderer.render(scene,camera);
}
animate();
}
