import { Viewport } from './viewport.js';

const $ = (id) => document.getElementById(id);
const paths = {
  chevron:'M6 9l6 6 6-6', plus:'M12 4v16M4 12h16', minus:'M4 12h16',
  file:'M6 3h8l4 4v14H6z M14 3v5h4', save:'M4 4h13l3 3v13H4z M8 4v6h8V4 M8 20v-6h8v6',
  open:'M3 18V6h6l2 3h9v2 M3 19l3-7h15l-3 7z',
  download:'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4', play:'M6 3l14 9-14 9z',
  model:'M3 7l9-4 9 4-9 5z M3 7v10l9 5 9-5V7 M12 12v10',
  tree:'M4 4h5v5H4z M14 10h6v4h-6z M14 17h6v4h-6z M6 9v10h8 M6 12h8',
  viewport:'M3 5h18v14H3z M7 15V9m0 6h6',
  pointer:'M5 3l13 10-7 1-3 7z', hand:'M5 12V9a1.5 1.5 0 0 1 3 0v3-6a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v5c0 5-3 7-7 7-3 0-5-1-7-4l-3-4a1.5 1.5 0 0 1 2-1z',
  line:'M5 18L18 5 M2 17h4v4H2z M17 2h4v4h-4z',
  arc:'M3 19C3 9 8 4 19 4 M2 17h4v4H2z M17 2h4v4h-4z',
  circle:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0z M11 12h2',
  fit:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5', undo:'M9 5L4 10l5 5 M4 10h9a6 6 0 0 1 6 6v2',
  redo:'M15 5l5 5-5 5m5-5h-9a6 6 0 0 0-6 6v2', grid:'M4 4h16v16H4z M9 4v16m6-16v16M4 9h16M4 15h16',
  sliders:'M4 7h6m4 0h6M4 17h10m4 0h2M10 4h4v6h-4zm4 10h4v6h-4z',
  settings:'M12 3l3 2 4 1v4l2 2-2 3v3l-4 1-3 2-3-2-4-1v-4l-2-2 2-2V6l4-1z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0z',
  particles:'M6 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0z M14 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0z M22 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0z M10 16a2 2 0 1 1-4 0 2 2 0 1 1 4 0z M18 16a2 2 0 1 1-4 0 2 2 0 1 1 4 0z',
  terminal:'M3 5h18v14H3z M6 9l3 3-3 3m6 0h5',
  outer:'M3 4h18v16H3z', hole:'M3 4h18v16H3z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0z',
  ruler:'M3 16l13-13 5 5L8 21z M12 7l2 2m-5 1 2 2m-5 1 2 2',
  trash:'M4 6h16 M9 6V3h6v3 M7 6l1 14h8l1-14M10 9v8m4-8v8',
  close:'M5 5l14 14M19 5L5 19', check:'M4 12l5 5L20 6',
};

function node(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns,'svg');
  svg.setAttribute('class','icon'); svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const path = document.createElementNS(ns,'path');
  path.setAttribute('d',paths[name]); svg.append(path);
  return svg;
}
document.querySelectorAll('[data-icon]').forEach(e => e.replaceWith(icon(e.dataset.icon)));

function button(text, callback, symbol, cls='') {
  const b = node('button',cls);
  b.type = 'button';
  if (symbol) b.append(icon(symbol));
  b.append(document.createTextNode(text)); b.addEventListener('click',callback);
  return b;
}
const emptyModel = () => ({spacing:0.05,refine:null,layers:null,ghostLayers:{count:0,tags:[]},
  loops:[{kind:'outer',name:'domain',curves:[]}]});
const copy = x => JSON.parse(JSON.stringify(x));
const kindNames = {line:'直线',arc:'圆弧',circle:'整圆',outer:'外环',hole:'孔环'};
let model = emptyModel(), filename = 'untitled.geom', title = '未命名模型';
let currentLoop = 0, currentCurve = -1, tab = 'properties', tool = 'select';
let expanded = new Set([0]), undoStack = [], redoStack = [];
let savedModel = '', viewResult = null, runId = 0, loading = false, logText = '尚未运行粒子生成器。';
let fileLoadId = 0, toastTimer, grid = true;

async function api(url, body) {
  const response = await fetch(url, body === undefined ? {} : {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '请求失败');
  return data;
}
function toast(text) {
  $('notice').textContent = text; $('notice').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => {$('notice').hidden=true;}, 3700);
}
function status(text, state='') {
  $('status').textContent=text; $('lamp').className='lamp '+state;
}
function hint(text) { $('hint').textContent=text || '单击选择边界 · 滚轮缩放 · 中键平移'; }
const viewport = new Viewport($('viewport'),{
  onPick:(li,ci) => { if (li >= 0) choose(li,ci); },
  onMove:(x,y) => { $('coords').textContent=Number.isFinite(x+y) ? 'X '+x.toFixed(4)+'　Y '+y.toFixed(4) : 'X —　Y —'; },
  onHint:hint,onZoom:ratio=>{$('zoom-value').textContent=Math.round(ratio*100)+'%';},
  onDraw:(kind,values)=>addDrawnCurve(kind,values),
  onCancel:()=>setTool('select'),
});
const loop = () => model.loops[currentLoop];
const curve = () => loop()?.curves[currentCurve];
const allTags = () => [...new Set(model.loops.flatMap(l=>l.curves.map(c=>c.tag)))];
const invalidName = value => !value.trim() || /[\s#]/.test(value);
const metric = n => Number.isFinite(n) ? Number(n.toPrecision(6)).toString() : '—';
function ends(c) {
  if (c.kind==='line') return [c.values.slice(0,2),c.values.slice(2,4)];
  const [x,y,r,start,sweep]=c.values;
  const point=angle=>[x+r*Math.cos(angle*Math.PI/180),y+r*Math.sin(angle*Math.PI/180)];
  return c.kind==='circle' ? [point(0),point(0)] : [point(start),point(start+sweep)];
}
const closeTo=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<=1e-10 * Math.max(1,...a.map(Math.abs),...b.map(Math.abs));
function closed(l) {
  if (!l || !l.curves.length) return false;
  return l.curves.every((c,i)=>closeTo(ends(c)[1],ends(l.curves[(i+1)%l.curves.length])[0]));
}
function curveLength(c) {
  const v=c.values;
  return c.kind==='line'?Math.hypot(v[2]-v[0],v[3]-v[1]):
    v[2]*(c.kind==='circle'?2*Math.PI:Math.abs(v[4])*Math.PI/180);
}
function snapshot() { return {model:copy(model),li:currentLoop,ci:currentCurve}; }
function historyButtons() {
  $('undo').disabled=!undoStack.length;$('redo').disabled=!redoStack.length;
  $('unsaved').hidden=JSON.stringify(model)===savedModel;
}
function invalidate() {
  runId++;loading=false;viewResult=null;
  viewport.setPoints([]); $('download').disabled=true;
  $('generate').disabled=false;$('generate').lastElementChild.textContent='生成粒子';
  updateCounts();status('待生成','pending');
}
function change(mutate) {
  const before=snapshot();
  mutate();
  if (JSON.stringify(before.model)===JSON.stringify(model)) return;
  undoStack.push(before);if (undoStack.length>80) undoStack.shift();redoStack=[];
  invalidate();refresh();
}
function history(backward) {
  const take=backward?undoStack:redoStack, give=backward?redoStack:undoStack;
  if (!take.length) return;
  give.push(snapshot()); const s=take.pop();model=s.model; currentLoop=s.li;currentCurve=s.ci;
  expanded.add(currentLoop); setTool('select');invalidate();refresh();
}
function refresh() {
  if (!loop()) {currentLoop=model.loops.length?0:-1;currentCurve=-1;}
  if (!curve()) currentCurve=-1;
  viewport.setModel(model); viewport.setSelection(currentLoop,currentCurve);
  $('filename').textContent=filename;$('model-name').textContent=title;
  renderTree();renderInspector();historyButtons();
}
function choose(li,ci=-1) {
  if (!model.loops[li]) return;
  if (tool!=='select') setTool('select');
  currentLoop=li;currentCurve=ci;expanded.add(li);tab='properties';
  viewport.setSelection(li,ci);renderTree();renderInspector();
}
function renderTree() {
  const tree=$('tree');tree.replaceChildren();
  model.loops.forEach((l,li)=>{
    const row=node('div','tree-line'+(li===currentLoop&&currentCurve<0?' active':''));
    const toggle=button('',()=>{expanded.has(li)?expanded.delete(li):expanded.add(li);renderTree();},'chevron','tree-toggle');
    toggle.setAttribute('aria-expanded',expanded.has(li));toggle.setAttribute('aria-label','展开或收起 '+l.name);
    const label=button('',()=>choose(li),l.kind,'tree-label');
    label.append(node('span','name',l.name));label.title=kindNames[l.kind]+' · '+l.name;
    row.append(toggle,label,node('span','tree-count',l.curves.length));tree.append(row);
    if (expanded.has(li)) l.curves.forEach((c,ci)=>{
      const line=node('div','tree-line edge-line'+(li===currentLoop&&ci===currentCurve?' active':''));
      const pick=button('',()=>choose(li,ci),c.kind,'tree-label');
      pick.append(node('span','name',c.tag));pick.title=kindNames[c.kind]+' · '+c.tag;
      line.append(pick);tree.append(line);
    });
  });
}
function setTool(t) {
  tool=t;
  const l=loop(), last=l?.curves.at(-1);
  viewport.setTool(t,{loopKind:l?.kind||'outer',start:last&&!closed(l)?ends(last)[1]:null});
  document.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('selected',b.dataset.tool===t));
  if (t==='select') hint();
}
function activateTool(t) {
  if (['line','arc','circle'].includes(t)) {
    if (!loop() || closed(loop()) || (t==='circle'&&loop().curves.length)) {
      loopDialog(t);return;
    }
  }
  setTool(t);
}
function addDrawnCurve(kind,values) {
  const l=loop();if(!l || closed(l)) {setTool('select');return;}
  if (kind==='circle') values=[...values.slice(0,3),l.kind==='outer'?'ccw':'cw'];
  if (!validValues(kind,values)) {toast('几何尺寸无效，请重新取点');return;}
  const tag=nextName(kind,allTags());
  change(()=>{l.curves.push({kind,tag,values,sampling:null});currentCurve=l.curves.length-1;tab='properties';});
  if (closed(l) || kind==='circle') setTool('select');
}
function nextName(prefix,used) {
  let i=1;while(used.includes(prefix+'_'+i)) i++;
  return prefix+'_'+i;
}
function updateCounts() {
  const c=viewResult?.counts;
  for (const [id,n] of [['total-count',viewResult?.total],['fluid-count',c?.interior],
    ['boundary-count',c?c.boundary+c.corner:null],['ghost-count',c?.ghost]]) {
    $(id).textContent=n==null?'—':n.toLocaleString('en-US');
  }
}
async function generate() {
  if(loading) return;
  const id=++runId;
  loading=true;$('generate').disabled=true;$('generate').lastElementChild.textContent='生成中…';
  status('正在生成','pending');
  try {
    const result=await api('/api/generate',{model});
    if (id!==runId) return;
    viewResult=result;logText=result.log || '生成完成。';viewport.setPoints(result.points);
    updateCounts();renderInspector();$('download').disabled=false;status('生成完成');
    if (result.previewCount<result.total) hint('视图显示 '+result.previewCount.toLocaleString()+' 个抽样点，导出包含全部粒子');
  } catch(error) {
    if (id!==runId) return;
    logText=error.message;status('生成失败','error');showLog('生成失败');
  } finally {
    if (id===runId) {loading=false;$('generate').disabled=false;$('generate').lastElementChild.textContent='生成粒子';}
  }
}
function download(url,name) {
  const a=node('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
}
async function save() {
  try {
    const source=JSON.stringify(model), name=filename;
    const {text}=await api('/api/export',{model});
    const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    download(url,name);setTimeout(()=>URL.revokeObjectURL(url),3000);
    if(filename===name) savedModel=source; historyButtons();toast('几何文件已导出');
  } catch(e){toast(e.message);}
}
function loadModel(next,name,label) {
  model=next;filename=name;title=label;currentLoop=model.loops.length>1?1:0;
  currentCurve=loop()?.curves.length?0:-1;expanded=new Set([currentLoop]);
  undoStack=[];redoStack=[];tab='properties';savedModel=JSON.stringify(model);logText='尚未运行粒子生成器。';
  setTool('select');invalidate();refresh();viewport.fit();
}
function mayReplace() {
  return !savedModel || savedModel===JSON.stringify(model) || confirm('当前模型包含未保存的编辑。继续打开其他模型？');
}
async function loadExample(example,initial=false) {
  if(!initial&&!mayReplace()) return;
  const id=++fileLoadId;
  try {
    const result=await api('/api/examples/'+encodeURIComponent(example.id));
    if (id!==fileLoadId) return;
    loadModel(result.model,example.id+'.geom',example.name); await generate();
  } catch(e){if(id===fileLoadId){status('载入失败','error');toast(e.message);}}
}
function closeMenus() {document.querySelectorAll('.menu').forEach(m=>m.hidden=true);}
const dialog=$('dialog');
function modal(heading,content,actions=[]) {
  if(dialog.open) dialog.close();
  const head=node('div','dialog-head');head.append(node('h2','',heading),
    button('',()=>dialog.close(),'close','icon-btn'));
  head.lastChild.setAttribute('aria-label','关闭对话框');
  const body=node('div','dialog-body');body.append(content);
  const foot=node('div','dialog-footer');
  foot.append(button(actions.length?'取消':'关闭',()=>dialog.close(),null,'outline'),...actions);
  $('dialog-content').replaceChildren(head,body,foot);dialog.showModal();
}
function showLog(heading='运行日志') {
  const pre=node('pre','',logText);modal(heading,pre);
}
function field(label,control,wide=false) {
  const box=node('label','field'+(wide?' wide':''));
  box.append(node('span','',label),control);control.setAttribute('aria-label',label);
  return box;
}
function input(type,value,commit) {
  const ctl=node('input');ctl.type=type;ctl.value=value??'';
  if(type==='number') ctl.step='any';
  if(commit) ctl.addEventListener('change',()=>{
    const v=type==='number'?ctl.valueAsNumber:ctl.value.trim();
    if(type==='number'&&!Number.isFinite(v)){toast('请输入有效数值');renderInspector();return;}
    commit(v);
  });
  return ctl;
}
function select(options,value,commit) {
  const ctl=node('select');
  for(const [v,t] of options) {const o=node('option','',t);o.value=v;ctl.append(o);}
  ctl.value=value;if(commit) ctl.addEventListener('change',()=>commit(ctl.value));return ctl;
}
function makeGroup(name,symbol,container=$('inspector')) {
  const g=node('section','group'), h=node('h3');h.append(icon(symbol),document.createTextNode(name));
  g.append(h);container.append(g);return g;
}
function entity(symbol,name,description) {
  const e=node('div','entity'),s=node('span'),d=node('div');s.append(icon(symbol));
  d.append(node('strong','',name),node('small','',description));e.append(s,d);$('inspector').append(e);
}
function readout(key,value) {
  const e=node('div','readout');e.append(node('span','',key),node('b','',value));return e;
}
function loopDialog(requestedTool=null) {
  const newKind=model.loops.some(l=>l.kind==='outer')?'hole':'outer';
  const name=input('text',nextName(newKind==='hole'?'hole':'domain',model.loops.map(l=>l.name)));
  const fields=node('div','fields');
  fields.append(field('类型',select([[newKind,kindNames[newKind]]],newKind),true),field('轮廓名称',name,true));
  const submit=button('创建轮廓',()=>{
    const value=name.value.trim();
    if(invalidName(value)||model.loops.some(l=>l.name===value)){toast('请输入不重复且不含空格或 # 的轮廓名称');name.focus();return;}
    change(()=>{model.loops.push({kind:newKind,name:value,curves:[]});currentLoop=model.loops.length-1;currentCurve=-1;
      tab='properties';expanded.add(currentLoop);});
    dialog.close();setTool(requestedTool||'select');
  },'plus','primary');
  modal('添加'+kindNames[newKind],fields,[submit]);name.focus();name.select();
}
const paramNames={line:['起点 X','起点 Y','终点 X','终点 Y'],arc:['圆心 X','圆心 Y','半径 R','起始角 (°)','扫角 (°)'],circle:['圆心 X','圆心 Y','半径 R','方向']};
function validValues(kind,values) {
  if(!values.slice(0,kind==='circle'?3:undefined).every(Number.isFinite))return false;
  if(kind==='line')return Math.hypot(values[2]-values[0],values[3]-values[1])>0;
  return values[2]>0 && (kind==='circle'?['cw','ccw'].includes(values[3]): values[4]!==0&&Math.abs(values[4])<=360);
}
function paramControls(kind,values,onParam) {
  const f=node('div','fields');
  paramNames[kind].forEach((name,i)=>{
    const ctrl=kind==='circle'&&i===3?select([['ccw','逆时针'],['cw','顺时针']],values[i],v=>onParam(i,v)):
      input('number',values[i],v=>onParam(i,v));
    f.append(field(name,ctrl,kind==='arc'&&i===4));
  });
  return f;
}
function curveDialog() {
  const l=loop();if(!l){loopDialog();return;}
  if(closed(l)){toast('此轮廓已闭合。可编辑已有曲线，或新增孔环。');return;}
  const section=node('div'),f=node('div','fields');
  let kind='line';
  const autoName=k=>nextName(k,allTags());
  const tag=input('text',autoName(kind)),start=l.curves.length?ends(l.curves.at(-1))[1]:[0,0];
  const defaults=k=>k==='line'?[...start,start[0]+1,start[1]]: k==='arc'?[start[0],start[1]-1,1,90,l.kind==='outer'?90:-90]:[...start,1,l.kind==='outer'?'ccw':'cw'];
  let values=defaults(kind);const paramPane=node('div','group');
  function renderParams(){paramPane.replaceChildren(paramControls(kind,values,(i,v)=>{values[i]=v;}));}
  f.append(field('曲线类型',select(Object.keys(paramNames).map(k=>[k,kindNames[k]]),kind,k=>{
    if(tag.value===autoName(kind))tag.value=autoName(k);
    kind=k;values=defaults(k);renderParams();
  }),true),field('边界标签',tag,true));renderParams();section.append(f,paramPane);
  modal('添加曲线 · '+l.name,section,[button('添加',()=>{
    if(invalidName(tag.value)||!validValues(kind,values)){toast('请检查边界标签、半径、端点或扫角');return;}
    if(kind==='circle'&&l.curves.length){toast('整圆独立构成一个闭合轮廓');return;}
    change(()=>{l.curves.push({kind,tag:tag.value.trim(),values,sampling:null});currentCurve=l.curves.length-1;expanded.add(currentLoop);tab='properties';});
    dialog.close();setTool('select');
  },'plus','primary')]);
}
function closeLoop() {
  const l=loop();if(!l?.curves.length||closed(l))return;
  const a=ends(l.curves.at(-1))[1],b=ends(l.curves[0])[0];
  if(closeTo(a,b)){toast('首尾已连接，请检查中间接点');return;}
  change(()=>{l.curves.push({kind:'line',tag:nextName('line',allTags()),values:[...a,...b],sampling:null});});
}
function reverseLoop() {
  const l=loop();if(!l?.curves.length)return;
  change(()=>{
    l.curves.reverse();
    for(const c of l.curves){
      const v=c.values;
      if(c.kind==='line')c.values=[v[2],v[3],v[0],v[1]];
      else if(c.kind==='arc')c.values=[...v.slice(0,3),v[3]+v[4],-v[4]];
      else c.values=[...v.slice(0,3),v[3]==='cw'?'ccw':'cw'];
    }
  });
}
function editParam(index,value) {
  const c=curve(),l=loop(),old=ends(c),next=c.values.slice();next[index]=value;
  if(!validValues(c.kind,next)){toast('几何尺寸无效，请检查端点、半径和扫角');renderInspector();return;}
  change(()=>{
    c.values=next;
    // Straight incident segments can follow a moved vertex without changing order.
    if(l.curves.length>1){
      const n=l.curves.length,prev=l.curves[(currentCurve+n-1)%n],after=l.curves[(currentCurve+1)%n];
      const points=ends(c);
      if(prev.kind==='line'&&closeTo(ends(prev)[1],old[0])) prev.values.splice(2,2,...points[0]);
      if(after.kind==='line'&&closeTo(ends(after)[0],old[1])) after.values.splice(0,2,...points[1]);
    }
  });
}
function renameTag(v) {
  if(invalidName(v)){toast('标签不可为空或包含空格、#');renderInspector();return;}
  change(()=>{
    const c=curve(),old=c.tag;c.tag=v;
    if(!allTags().includes(old)) {
      if(model.refine?.tag===old) model.refine.tag=v;
      for(const opt of [model.layers,model.ghostLayers])
        if(opt)opt.tags=[...new Set(opt.tags.map(t=>t===old?v:t))];
    }
  });
}
function setSampling(mode) {
  const c=curve(),len=curveLength(c);
  change(()=>{c.sampling=mode==='auto'?null:{mode,value:mode==='count'?
    Math.max(minIntervals(c),Math.round(len/model.spacing)):model.spacing};});
}
function minIntervals(c) {
  return c.kind==='circle'?4:c.kind==='arc'?Math.max(1,Math.ceil(Math.abs(c.values[4])/90)):1;
}
function renderEntity(){
  const c=curve(),l=loop(),pane=$('inspector');
  if(!l){pane.append(button('添加外环',()=>loopDialog(),'plus','outline'));return;}
  if(!c){
    entity(l.kind,l.name,kindNames[l.kind]+' · '+(closed(l)?'已闭合':'待闭合')+' · '+l.curves.length+' 条边');
    const g=makeGroup('轮廓属性','sliders');g.append(field('轮廓名称',input('text',l.name,v=>{
      if(invalidName(v)){toast('请输入不含空格的名称');renderInspector();return;}
      change(()=>{l.name=v;});
    })));
    const cmds=makeGroup('轮廓操作',l.kind),rows=node('div','row-actions');
    const add=button('输入曲线',curveDialog,'plus'), finish=button('连接首尾',closeLoop,'line');
    const reverse=button('反转方向',reverseLoop,'undo');
    add.disabled=closed(l); finish.disabled=closed(l)||!l.curves.length;reverse.disabled=!l.curves.length;
    rows.append(add,finish,reverse);cmds.append(rows);
    const remove=button('删除轮廓',()=>{
      if(l.kind==='outer'&&model.loops.length>1){toast('请先移除孔环，再删除外环');return;}
      if(confirm('删除轮廓 '+l.name+' 及其全部曲线？'))change(()=>{model.loops.splice(currentLoop,1);currentLoop=Math.min(currentLoop,model.loops.length-1);currentCurve=-1;expanded=new Set([currentLoop]);});
    },'trash','danger');rows.append(remove);
    cmds.append(node('p','help',l.kind==='outer'?'外环按逆时针连接。可在视图区绘制，也可输入曲线坐标。':'孔环按顺时针连接。整圆可单独构成一个孔环。'));return;
  }
  entity(c.kind,c.tag,kindNames[c.kind]+' · '+kindNames[l.kind]+' / '+l.name);
  const info=makeGroup('几何参数','sliders');
  info.append(field('边界标签',input('text',c.tag,renameTag),true));
  const pf=paramControls(c.kind,c.values,editParam);pf.style.marginTop='9px';info.append(pf);
  const g=makeGroup('边界离散','ruler'),f=node('div','fields');
  f.append(field('采样方式',select([['auto','跟随全局间距场'],['count','指定参考粒子数'],['spacing','指定边界粒子间距']],c.sampling?.mode||'auto',setSampling),true));
  if(c.sampling){
    const count=c.sampling.mode==='count';
    f.append(field(count?'参考粒子数 N':'边界粒子间距 h',input('number',c.sampling.value,v=>{
      if(v<=0 || (count&&(!Number.isSafeInteger(v)||v<minIntervals(c)||v>2147483647))){
        toast(count?'参考粒子数应为整数，此曲线至少需要 '+minIntervals(c)+' 段':'间距必须大于 0');renderInspector();return;
      }
      change(()=>{c.sampling.value=v;});
    }),true));
    if(count) f.append(node('small','field-note',c.kind==='circle'?'整圆分为 N 段，输出 N 个独立边界点。':
      '沿边分 N 段，含两端共 N+1 个位置。终点由下一条边输出。'));
  }
  g.append(f);const len=readout('曲线长度',metric(curveLength(c)));len.style.marginTop='10px';g.append(len);
  const measured=viewResult?.edgeCounts?.find(([li,ci])=>li===currentLoop&&ci===currentCurve);
  if(measured?.[2]>0)g.append(readout('实际边界点数',String(measured[2])),readout('平均弧长间距',metric(curveLength(c)/measured[2])));
  const actions=node('div','row-actions');actions.append(button('所属轮廓',()=>choose(currentLoop),l.kind),button('删除此边',()=>{
    if(confirm('删除曲线 '+c.tag+'？'))change(()=>{l.curves.splice(currentCurve,1);currentCurve=-1;});
  },'trash','danger'));pane.append(actions);
}

function check(label,value,commit){
  const el=node('label','checks'),control=node('input');control.type='checkbox';control.checked=value;
  control.addEventListener('change',()=>commit(control.checked));el.append(control,document.createTextNode(label));return el;
}
function numberField(label,value,accept,commit,wide=false){
  return field(label,input('number',value,v=>{
    if(!accept(v)){toast('请检查“'+label+'”的数值');renderInspector();return;}
    change(()=>commit(v));
  }),wide);
}
function tagEditor(group,allowAll){
  const e=node('div','field wide'),list=group.tags;
  const label=list.length?list.join(', '):'全部边界';
  const pick=button(label,()=>{
    const tags=allTags();
    if(!tags.length){toast('请先添加几何曲线');return;}
    const content=node('div','tag-choices');
    const selected=new Set(allowAll&&!list.length?tags:list);
    for(const t of tags)content.append(check(t,selected.has(t),on=>{
      if(on)selected.add(t);else selected.delete(t);
    }));
    modal('选择边界标签',content,[button('应用',()=>{
      const choices=tags.filter(t=>selected.has(t));
      if(!choices.length){toast('请至少选择一个边界标签');return;}
      change(()=>{group.tags=allowAll&&choices.length===tags.length?[]:choices;});dialog.close();
    },'check','primary')]);
  },null,'tag-picker');
  pick.title=label;pick.setAttribute('aria-label','选择边界标签：'+label);
  e.append(node('span','','边界标签'),pick);return e;
}
function renderGeneration(){
  entity('particles','生成参数','作用于整个模型');
  const global=makeGroup('目标间距','ruler');
  global.append(numberField('全局 / 远场间距 h',model.spacing,v=>v>0&&(!model.refine||v>=model.refine.near),
    v=>{model.spacing=v;},true));
  const sizing=makeGroup('局部加密与贴壁层','sliders');
  sizing.append(check('启用加密和近壁层',!!model.refine,enabled=>{
    const tag=curve()?.tag||allTags()[0];
    if(enabled&&!tag){toast('先为模型添加一条曲线');renderInspector();return;}
    change(()=>{model.refine=enabled?{tag,near:model.spacing/2,plateau:model.spacing*2,width:model.spacing*6}:null;
      model.layers=enabled?{count:2,tags:[tag]}:null;});
  }));
  if(model.refine){
    const r=model.refine,l=model.layers,f=node('div','fields');
    const tags=[...new Set([r.tag,...allTags()])];
    f.append(field('加密参考边界',select(tags.map(t=>[t,t]),r.tag,v=>change(()=>{r.tag=v;})),true),
      numberField('近壁间距',r.near,v=>v>0&&v<=model.spacing,v=>{r.near=v;}),
      numberField('细区宽度',r.plateau,v=>v>=0,v=>{r.plateau=v;}),
      numberField('过渡带宽度',r.width,v=>v>0,v=>{r.width=v;}),
      numberField('流体侧层数',l.count,v=>v>0&&Number.isSafeInteger(v),v=>{l.count=v;}),
      tagEditor(l,false));
    sizing.append(f);
  }
  const ghost=makeGroup('域外虚拟粒子','circle');
  ghost.append(check('生成虚拟粒子',model.ghostLayers.count>0,enabled=>change(()=>{
    model.ghostLayers={count:enabled?3:0,tags:[]};
  })));
  if(model.ghostLayers.count>0){
    const g=model.ghostLayers,f=node('div','fields');
    f.append(numberField('虚拟层数 N',g.count,v=>v>0&&Number.isSafeInteger(v),v=>{g.count=v;},true),
      tagEditor(g,true));ghost.append(f);
  }
}
function renderInspector(){
  $('prop-tab').setAttribute('aria-selected',tab==='properties');
  $('gen-tab').setAttribute('aria-selected',tab==='generation');
  $('inspector').replaceChildren();if(tab==='generation')renderGeneration();else renderEntity();
}
function newDocument(){
  if(!mayReplace())return;
  const name=input('text','untitled');
  modal('新建模型',field('文件名',name,true),[button('创建',()=>{
    let value=name.value.trim().replace(/\.geom$/i,'');
    if(!value||/[<>:"/\\|?*\x00-\x1f]/.test(value)){toast('请输入有效的文件名');return;}
    fileLoadId++;loadModel(emptyModel(),value+'.geom',value);dialog.close();choose(0);
  },'plus','primary')]);name.focus();name.select();
}
function openFile(){ if(mayReplace()) {$('geom-file').value='';$('geom-file').click();} }
const actions={new:newDocument,open:openFile,save, 'add-loop':()=>loopDialog()};
document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('click',()=>{closeMenus();actions[b.dataset.action]();}));
document.querySelectorAll('[data-menu]').forEach(b=>b.addEventListener('click',()=>{
  const el=$(b.dataset.menu), open=el.hidden;closeMenus();el.hidden=!open;
}));
document.addEventListener('click',e=>{if(!e.target.closest('.menu-anchor'))closeMenus();});
document.querySelectorAll('[data-tool]').forEach(b=>b.addEventListener('click',()=>activateTool(b.dataset.tool)));
$('prop-tab').onclick=()=>{tab='properties';renderInspector();};
$('gen-tab').onclick=()=>{tab='generation';renderInspector();};
$('undo').onclick=()=>history(true);$('redo').onclick=()=>history(false);
$('generate').onclick=generate;$('download').onclick=()=>{if(viewResult)download(viewResult.vtkUrl,filename.replace(/\.geom$/i,'')+'.vtk');};
$('zoom-out').onclick=()=>viewport.zoom(1/1.25);$('zoom-in').onclick=()=>viewport.zoom(1.25);
$('fit').onclick=()=>viewport.fit();
function visibility(){
  viewport.setOptions({grid,geometry:$('show-geometry').checked,boundary:$('show-geometry').checked,
    interior:$('show-interior').checked,ghosts:$('show-ghosts').checked});
}
$('grid').onclick=()=>{grid=!grid;$('grid').setAttribute('aria-pressed',grid);visibility();};
['show-interior','show-geometry','show-ghosts'].forEach(id=>$(id).onchange=visibility);
$('log-btn').onclick=()=>showLog();
$('geom-file').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  const id=++fileLoadId;
  try{
    const data=await api('/api/import',{text:await file.text()});
    if(id===fileLoadId)loadModel(data.model,file.name,file.name.replace(/\.geom$/i,''));
  }catch(err){if(id===fileLoadId){logText=err.message;showLog('打开文件失败');}}
};
document.addEventListener('keydown',e=>{
  if(dialog.open)return;
  const typing=e.target.closest('input,select,textarea,[contenteditable=true]'),key=e.key.toLowerCase();
  if(e.ctrlKey||e.metaKey){
    const funcs={s:save,o:openFile,n:newDocument,z:()=>history(!e.shiftKey),y:()=>history(false)};
    if(funcs[key]&&(!typing||['s','o'].includes(key))){e.preventDefault();funcs[key]();}return;
  }
  if(key==='escape'){closeMenus();setTool('select');return;}
  if(typing||e.altKey)return;
  const shortcuts={v:'select',h:'pan',l:'line',a:'arc',c:'circle'};
  if(shortcuts[key]){e.preventDefault();activateTool(shortcuts[key]);}
  else if(key==='f'){e.preventDefault();viewport.fit();}
});
window.addEventListener('beforeunload',e=>{
  if(savedModel&&JSON.stringify(model)!==savedModel){e.preventDefault();e.returnValue='';}
});
async function start(){
  hint();refresh();
  try{
    const {examples}=await api('/api/examples');
    const menu=$('sample-menu');
    for(const ex of examples)menu.append(button(ex.name,()=>{closeMenus();loadExample(ex);},'model'));
    const example=examples.find(ex=>ex.id==='complex_ghosts')||examples[0];
    if(example)await loadExample(example,true);
    else loadModel(emptyModel(),'untitled.geom','未命名模型');
  }catch(err){status('连接失败','error');logText=err.message;toast('无法连接本地工作台服务：'+err.message);}
}
start();
