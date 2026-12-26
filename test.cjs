const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
let now = 100000, dialog = null, nextCount = 0, study = 0, confirm = 0;
const element = (innerText = '') => ({
  innerText, childElementCount: 0, getClientRects: () => [1],
  matches: () => false, isConnected: true,
  addEventListener(k, fn) { const old = this['on'+k]; this['on'+k] = old ? (...args) => {old(...args); fn(...args);} : fn; }
});
function video() {
  const badge = {title:'任务点', getAttribute:()=>null, matches:()=>false};
  const v = { ...element(), badge, tagName:'VIDEO', currentTime:80, duration:100,
    paused:true, ended:false,
    async play() { this.paused=false; this.onplaying(); },
    pause() { this.paused=true; this.onpause(); },
    closest:()=>({contains:x=>x===v,querySelectorAll:()=>[],querySelector:()=>v.badge,matches:()=>false}) };
  return v;
}
const a=video(), b=video();
const media=[a,b];
const next={...element('下一节'),click(){nextCount++;}};
function popup() {
  const button={...element('去学习'),click(){study++;dialog=null;}};
  const ok={...element('下一节'),click(){confirm++;dialog=null;}};
  button.parentElement={...element('当前章节还有任务点未完成，是否去完成？'),querySelectorAll:()=>[ok]};
  dialog=button;
}
const document={...element(), createElement:()=>({...element(),style:{},appendChild(el){this.input=el;}}),body:{appendChild(el){if(el.input)this.speed=el.input;else this.toggle=el;},textContent:"任务点未完成"}, readyState:'complete', querySelector:()=>null,
  querySelectorAll(q) {
    if(q==='video,iframe') return media;
    if(q==='video') return media.filter(x=>x.tagName==='VIDEO');
    if(q==='iframe') return media.filter(x=>x.tagName==='IFRAME');
    if(q.includes('.nextChapter')) return [next];
    if(q.endsWith('span,div') && !q.includes('input') && dialog) return [dialog];
    return [];
  }};
const storage=new Map();
const settings=new Map(), listeners=[];
const ctx={...element(), document,
  GM_getValue:(key,fallback)=>settings.get(key) ?? fallback,
  GM_setValue(key,value){
    const old=settings.get(key);
    settings.set(key,value);
    listeners.forEach(fn=>fn(key,old,value,true));
  },
  GM_addValueChangeListener(key,fn){listeners.push(fn);}, Date:{now:()=>now}, console,
  location:{pathname:'/mycourse/studentstudy'},
  getComputedStyle:()=>({visibility:'visible'}),
  sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  setInterval(fn){ctx.scan=fn;}, setTimeout(fn){fn();}};
ctx.window=ctx.top=ctx;
vm.runInNewContext(fs.readFileSync(__dirname+'/EzClassCleaner.user.js','utf8'),ctx);
function tick(ms=900){ now+=ms;ctx.scan(); }
tick();
a.play();
tick();
assert.equal(a.muted,true);
assert.equal(a.playbackRate,2);
const input=document.body.speed;
function changeSpeed(value) {
  input.valueAsNumber=value;
  input.onchange();
}
for (const rate of [0.5,1,1.25,1.37,2]) {
  changeSpeed(rate);
  assert.equal(a.playbackRate,rate);
  assert.equal(b.defaultPlaybackRate,rate);
  assert.equal(settings.get('playbackSpeed'),rate);
}
for (const invalid of [0.49,2.01,NaN]) {
  changeSpeed(invalid);
  assert.equal(a.playbackRate,2);
  assert.equal(input.value,'2');
}
changeSpeed(1.25);
assert.equal(b.paused,true);
document.hidden=true;
a.pause();
assert.equal(a.paused,false);
document.hidden=false;
a.pause();
tick();
assert.equal(a.paused,true);
a.play();
a.badge.title='任务点已完成';
tick();
assert.ok(a.paused && !b.paused);
assert.equal(b.playbackRate,1.25);
b.ended=true;b.paused=true;b.onended();
tick(2000);
assert.equal(nextCount,0);
tick(1800); assert.equal(nextCount,1);
b.badge.title='任务点已完成';
tick(); tick(1800);
assert.equal(nextCount,1);
popup();
a.badge.title='任务点';
tick();tick(1800);
assert.equal(study,1);
assert.equal(a.paused,false);
a.badge=null;
popup();tick();tick(2000);
assert.equal(confirm,0);
a.badge={title:'任务点已完成',getAttribute:()=>null};
tick();tick(2000);
assert.equal(confirm,1);


const messages=[];
const frame={...element(),tagName:'IFRAME', src:'/knowledge/cards',closest:()=>null,
  contentWindow:{postMessage:m=>messages.push(m.action)}};
media.splice(0,2,frame);
const report=state=>ctx.onmessage({source:frame.contentWindow,origin:'https://mooc1.chaoxing.com',
  data:{channel:'EzClassCleaner/2',action:'status',state}});
popup();
tick();tick(2000);
assert.equal(confirm,1);
report('todo');
tick();tick(2000);
assert.equal(study,2);
assert.ok(messages.includes('start'));
report('done');
tick();tick(2000);
assert.equal(nextCount,2);
assert.ok(messages.includes('stop'));
frame.onload();
popup();tick();tick(2000);
assert.equal(confirm,1);
report('empty');tick();tick(2000);
assert.equal(confirm,2);

let notices=0, challenge=null;
ctx.GM_notification = () => notices++;
document.title='课程';
const query=document.querySelectorAll;
document.querySelectorAll=q=>q.startsWith('input,img') ? (challenge ? [challenge] : []) : query(q);
challenge={...element(),placeholder:'请输入图片验证码'};
tick();tick(5000);
assert.equal(notices,1);
assert.equal(document.title,'【请处理验证码】课程');
challenge=null;
tick(3500);
assert.equal(document.title,'课程');
challenge={...element(),innerText:'检测到异常行为，请输入验证码'};
tick();
assert.equal(notices,2);
challenge=null;
tick(4000);

vm.runInNewContext("onmessage({source:{top:window},origin:'https://mooc1.chaoxing.com',data:{channel:'EzClassCleaner/2',action:'captcha'}})",ctx);
tick();
assert.equal(notices,3);
tick(7000);
assert.equal(document.title,'课程');

const control=document.body.toggle;
if (control.textContent === '停止自动学习') control.onclick();
media.length=0;
tick();
assert.equal(control.textContent,'开始自动学习');
const before=nextCount;
control.onclick();
tick();tick(4500);
assert.equal(nextCount,before+1);
control.onclick();

function ppt(done) {
  const root=video();
  Object.assign(root,{tagName:'DIV',scrollTop:0,clientHeight:300,scrollHeight:1200,
    clientWidth:500,contains:x=>x===root,querySelectorAll:()=>[]});
  if(done) root.badge.title='任务点已完成';
  return root;
}
const complete=ppt(true), pending=ppt(false);
const previousQuery=document.querySelectorAll;
document.querySelectorAll=q=>q.startsWith('.ans-ppt') ? [complete,pending] : previousQuery(q);
ctx.getComputedStyle=()=>({visibility:'visible',overflowY:'auto'});
control.onclick();
tick();
assert.equal(complete.scrollTop,0);
assert.equal(pending.scrollTop,900);
pending.scrollHeight=1500;
tick();
assert.equal(pending.scrollTop,1200);
pending.badge.title='任务点已完成';
tick();tick(2000);
assert.equal(nextCount,before+2);
control.onclick();
document.querySelectorAll=previousQuery;
const first=video(), second=video();
media.push(first,second);
control.onclick();
tick();
assert.equal(first.paused,false);
first.ended=true;first.paused=true;first.onended();
tick();
assert.equal(second.paused,false);
control.onclick();
tick();
assert.equal(second.paused,true);

// 微课程外层页面通过 replaceTopicId 整页导航，内层 studentstudy 上报进度。
storage.clear();
let microClicks=0;
function microPage(pathname) {
  const actions=[];
  let loaded=false;
  const link={...element('下一个'),click(){microClicks++;}};
  const child={...element(),tagName:'IFRAME',src:'/mycourse/studentstudy',
    matches:q=>q.includes('#frame_content-wk'),closest:()=>null,
    contentWindow:{postMessage:m=>actions.push(m.action)}};
  const doc={...element(),createElement:document.createElement,body:{textContent:'',appendChild(el){if(el.input)this.speed=el.input;else this.toggle=el;}},readyState:'complete',
    querySelector(q) {
      if(q==='#microTopicId') return element();
      return q==='iframe#frame_content-wk' && loaded ? child : null;
    },
    querySelectorAll(q) {
      if(q==='a.xhandle.next') return [link];
      return loaded && ['iframe','video,iframe'].includes(q) ? [child] : [];
    }};
  const page={...ctx,...element(),document:doc,location:{pathname},onmessage:null,
    setInterval(fn){page.scan=fn;}};
  page.window=page.top=page;
  vm.runInNewContext(fs.readFileSync(__dirname+'/EzClassCleaner.user.js','utf8'),page);
  const step=(ms=900)=>{now+=ms;page.scan();};
  step();
  return {step,actions,button:doc.body.toggle,load(){loaded=true;step();},
    report(state){page.onmessage({source:child.contentWindow,origin:'https://mooc1.chaoxing.com',
      data:{channel:'EzClassCleaner/2',action:'status',state}});step();}};
}
const outer=microPage('/mooc2-ans/wk-view');
outer.button.onclick();
outer.step();outer.step(5000);
assert.equal(microClicks,0);
outer.load();
outer.report('todo');
assert.ok(outer.actions.includes('start'));
outer.report('ended');
outer.step(1800);outer.step(1800);
assert.equal(microClicks,1);
const following=microPage('/mooc2-ans/coursetopic/getintomicrocoursedata');
following.load();
following.report('todo');
assert.ok(following.actions.includes('start'));
following.report('done');
following.step(1800);
assert.equal(microClicks,2);
assert.ok(microPage('/another-layout').button);
const nestedVideo=video();
const nested={...ctx,document:{...document,querySelectorAll:q=>q.startsWith('video')?[nestedVideo]:[]},
  onmessage:null, setInterval(fn){nested.scan=fn;},parent:{postMessage(){}},top:ctx};
nested.window=nested;
vm.runInNewContext(fs.readFileSync(__dirname+'/EzClassCleaner.user.js','utf8'),nested);
nested.scan();
assert.equal(nestedVideo.playbackRate,1.25);
changeSpeed(1.75);
assert.equal(nestedVideo.playbackRate,1.75);
assert.equal(nestedVideo.defaultPlaybackRate,1.75);
console.log('OK');
