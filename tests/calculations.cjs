// Run with node tests/calculations.cjs. No packages or network required.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const js = html.match(/<script>([\s\S]+?)<\/script>/)[1];
const boot = js.lastIndexOf("// Boot");
assert.ok(boot>0);
const stub = { addEventListener() {} };
const context = { document:{ querySelectorAll:()=>[], getElementById:()=>stub }, matchMedia:()=>stub };
const api = vm.runInNewContext(js.slice(0,boot) +
  "\n({state,defaults,desk,CHAR_CATALOG,PAIR_META,MATRIX_BY_PAIR,ALL_REF,RAT,applyPreset,"+
  "solveUserBox,recommended,validRefPair,buildDynamicAlfCandidates,isolatedComparison,"+
  "trialScore,equalOutputWindow,alfCalc,detCalc,cindCalc,SOLO_NOSTUN,tinsleySub,replacements})",context);
const {state,desk} = api;
const close = (x,y) => assert.ok(Math.abs(x-y)<1e-7, x+" vs "+y);

close(api.alfCalc({}).score,100);
close(api.cindCalc({}).score,100);
close(api.detCalc({}).total_raw,api.SOLO_NOSTUN.total_raw);
close(api.ALL_REF["C-1"].score,179.97918112421932);
close(api.ALL_REF["D-A1"].score+api.ALL_REF["C-1"].score,480.75530306528367);

// Independent factor ratios for both teams: same Morgane/Firtho, different gear carrier.
let sensitivity = 0;
for (const level of [0,1,2,5]) for(const crit of ["mid","max"])
for (const healer of [0,2]) for(const morg of [0,1,2]) {
  Object.assign(state.psyche,{gucia:level,alfCrit:crit,firtho:healer,morgane:morg});
  const {AM1,AC1} = api.isolatedComparison();
  for(const isGu of [true,false]) for(const seance of [true,false]) for(let stacks=0;stacks<=8;stacks++) {
    const p=crit==="mid" ? 0.672:.82;
    const pr=Math.min(1,p+.18+(healer===2 ? 0.12:0));
    const attack=(2.5+.25-.015*(8-stacks)+(isGu ? 0.58+(level===5 ? 0.10:0):.56))/2.5;
    const damage=(2.05+(isGu?(level>=2 ? 0.10:0):.15))/2.05;
    const amp=isGu?1.20:1.24;
    const critMult=2.475+.192+(seance ? 0.202:0)+(isGu && level>=1 ? 0.24:0)+(morg>=1 ? 0.36:0);
    const expected=100*attack*damage*amp*(.17+.83*(1+pr*critMult)/(1+p*2.475)*(morg===2?1.05:1));
    const team=isGu?AM1:AC1;
    close(api.trialScore(team,stacks,seance),expected);
    if(stacks===8 && seance) close(team.score,expected);
    sensitivity++;
  }
}
state.psyche={...api.defaults};
const {AM1,AC1}=api.isolatedComparison();
close(AM1.score,238.62480464195642);
close(AC1.score,237.98851896415968);
close(api.trialScore(AC1,8,false),227.20723624809023);
close(api.equalOutputWindow(AM1.score,AC1.score,12),11.968002370310927);
assert.equal(AM1.members.join(","),"gucia,firtho,morgane");
const at1=api.buildDynamicAlfCandidates().find(x=>x.id==="AT1");
close(at1.sub,api.tinsleySub(27,{u_atk:at1.A-2.5,u_l3:.12,u_res_cr:.30,u_res_cd:.192}));
close(at1.score,api.RAT["A-T1"].score);

let staticRows=0;
for(const group of Object.values(api.MATRIX_BY_PAIR)) for(const box of Object.values(group))
for(const row of box.rows) {
  const a=api.ALL_REF[row.k1], b=api.ALL_REF[row.k2];
  assert.ok(api.validRefPair(a,b), row.code);
  assert.ok(box.preview || !(a.preview||b.preview));
  staticRows++;
}
assert.ok(!api.validRefPair(api.ALL_REF["D-B1"],api.RAT["A-G2"]));

let rosters=0, entries=0, presets=0, swaps=0;
for(const [pair,meta] of Object.entries(api.PAIR_META)) for(const preview of [false,true]) {
  state.pair=pair;
  state.includePreview=preview;
  state.psyche.allowNoHeal=false;
  for(const [key] of meta.presets) {
    api.applyPreset(key);
    const options=api.solveUserBox();
    assert.ok(options.length);
    presets++;
    for(const option of options)for(const k of ["t1","t2"])for (const removed of option[k].members) {
      for(const {id,p,type} of api.replacements(option,options,k,removed)) {
        if(!p)continue;
        assert.ok(options.includes(p) && p[k].members.includes(id) && !p[k].members.includes(removed));
        assert.equal(p[k].members.filter(x=>option[k].members.includes(x)).length,2);
        const other=k==="t1"?"t2":"t1";
        if(type==="单人替换")assert.equal(p[other].id,option[other].id);
        if(type==="两队互换")assert.ok(option[other].members.every(x=>p[other].members.includes(x===id?removed:x)));
        swaps++;
      }
    }
  }
  const pool=api.CHAR_CATALOG.filter(c=>preview||!c.previewOnly).map(c=>c.id);
  for(const allow of [false,true]) for(let mask=0;mask<(1<<pool.length);mask++) {
    state.psyche.allowNoHeal=allow;
    state.owned=new Set(pool.filter((_,i)=>mask & (1<<i)));
    const pairs=api.solveUserBox();
    for(const [i,p] of pairs.entries()) {
      const ids=[...p.t1.members,...p.t2.members];
      assert.equal(new Set(ids).size,6);
      assert.ok(ids.every(id=>state.owned.has(id)));
      assert.ok(allow||p.bothSustain);
      assert.ok(Number.isFinite(p.total) && (!i||p.total<=pairs[i-1].total));
    }
    desk.preferGucia=false;
    assert.equal(api.recommended(pairs),pairs[0]||null);
    desk.preferGucia=true;
    const pick=api.recommended(pairs);
    const eligible=pairs.filter(p=>p.t2.dps==="alf" && p.t2.members.includes("gucia"));
    assert.equal(pick,eligible[0]||pairs[0]||null);
    rosters++;
    entries+=pairs.length;
  }
}
assert.equal(rosters,18432);
assert.equal(presets,26);
console.log({sensitivity,staticRows,presets,swaps,rosters,entries});
