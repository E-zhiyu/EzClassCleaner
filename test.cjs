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
const document={...element(), body:{textContent:"任务点未完成"}, readyState:'complete', querySelector:()=>null,
  querySelectorAll(q) {
    if(q==='video,iframe') return media;
    if(q==='video') return media.filter(x=>x.tagName==='VIDEO');
    if(q==='iframe') return media.filter(x=>x.tagName==='IFRAME');
    if(q.includes('.nextChapter')) return [next];
    if(q.endsWith('span,div') && !q.includes('input') && dialog) return [dialog];
    return [];
  }};
const storage=new Map();
const ctx={...element(), document, Date:{now:()=>now}, console,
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
b.ended=true;b.paused=true;b.onended();
tick(2000);
assert.equal(nextCount,0);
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
console.log('OK');
