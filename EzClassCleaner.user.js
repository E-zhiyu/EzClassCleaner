// ==UserScript==
// @name         EzClassCleaner
// @namespace    local.ezclasscleaner
// @version      1.4.0
// @description  学习通视频倍速、后台播放和章节连续播放
// @match        *://*.chaoxing.com/*
// @run-at       document-start
// @grant        GM_notification
// ==/UserScript==

(() => {
  'use strict';
  if (!/studentstudy|studycourse|course\/study|\/knowledge\/|\/ananas\/|\/video\/|\/mycourse\/study/i.test(location.pathname)) return;


  const initialized = new WeakSet();
  function muteOnce(video) {
    if (initialized.has(video)) return;
    video.muted = true;
    initialized.add(video);
  }

  // 在轮询发现播放器之前处理自动播放，以及同一元素更换视频源的情况。
  window.addEventListener('loadstart', ({ target }) => {
    if (target.tagName !== 'VIDEO') return;
    initialized.delete(target);
    muteOnce(target);
  }, true);
  window.addEventListener('play', ({ target }) => {
    if (target.tagName === 'VIDEO') muteOnce(target);
  }, true);

  const speed = 2;
  const channel = 'EzClassCleaner/2';
  const pending = 'EzClassCleaner.next';
  const seen = new WeakSet();
  const finished = new WeakSet();
  const clicked = new WeakSet();
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const all = selector => Array.from(document.querySelectorAll(selector));
  const label = el => (el.innerText || el.value || '').replace(/\s/g, '');
  const videos = () => all('video').filter(visible);

  for (const type of ['blur', 'visibilitychange', 'webkitvisibilitychange']) {
    window.addEventListener(type, event => {
      if ((event.target === window || event.target === document) &&
          (videos().some(v => !v.paused) || frames().length)) event.stopImmediatePropagation();
    }, true);
  }

  // 保留页面内部移动及手动暂停。
  function handleExit(event) {
    if (event.relatedTarget != null || (event.pointerType && event.pointerType !== 'mouse')) return;
    const playing = videos().some(v => !v.paused && !v.ended);
    // 外层课程页面可能只有跨域播放器框架。
    const embedded = all('iframe').some(frame => visible(frame) &&
      (/knowledge\/cards|\/video\/|\/ananas\/modules\/movie/i.test(frame.src) ||
       frame.matches('#iframe,#frame_content,#iframeKnowledge,iframe[worktype="video"]')));
    if (playing || embedded) event.stopImmediatePropagation();
  }

  for (const type of ['mouseout', 'mouseleave', 'pointerout', 'pointerleave']) {
    window.addEventListener(type, handleExit, true);
  }

  function play(video) {
    muteOnce(video);
    video.playbackRate = speed;
    video.play().catch(error => console.warn('[EzClassCleaner] 请手动点击播放', error));
  }

  let previousFrame = null;
  function nextChapter() {
    const current = document.querySelector('.posCatalog_active, .currents, .catalog_active, [aria-current="page"]');
    const entries = all('.posCatalog_select');
    const index = entries.findIndex(el => current && (el.contains(current) || current.contains(el)));
    const next = all('button,a,[role="button"],.nextChapter,.prev_next.next,.jb_btn')
      .find(el => visible(el) && /^(下一节|下一章|下一章节)[>›»]?$/.test(label(el)) &&
        !el.matches(':disabled,.disabled,[aria-disabled="true"]')) ||
      (index >= 0 && entries[index + 1]);
    if (!next) return console.info('[EzClassCleaner] 未找到下一节或已到末尾');
    rememberNavigation();
    previousFrame = frames()[0];
    if (previousFrame) previousFrame.addEventListener("load", () => { previousFrame = null; }, { once: true });
    next.click();
  }


  const children = new WeakMap();
  const retry = new WeakSet();
  const stopped = new WeakSet();
  const endedAt = new WeakMap();
  let running = false, confirmedPending = false;
  let navigating = false;
  let selected = null;
  let lastCommand = 0;
  let stableSince = 0;
  let lastState = '';
  let dialogSince = 0;
  let dialogNode = null;
  const frameSelector = '#iframe,#frame_content,#iframeKnowledge,iframe[worktype="video"],iframe[data-module="video"]';
  const isMedia = el => el.tagName === 'VIDEO';
  const frames = () => all('iframe').filter(el =>
    /knowledge\/cards|\/video\/|\/ananas\/modules\/movie/i.test(el.src) || el.matches(frameSelector));
  function items() {
    const known = new Set(frames());
    return all('video,iframe').filter(el => isMedia(el) || known.has(el));
  }

  // 仅检查与当前视频关联的任务容器，不读取整章的汇总文字。
  function marker(el) {
    const box = el.closest('.ans-attach-ct,.ans-video,.ans-module,[data-jobid],.video-task');
    if (!box || items().filter(node => box.contains(node)).length !== 1) return null;
    const badge = box.querySelector('.ans-job-icon,.ans-job-icon-clear,[title*="任务点"],[aria-label*="任务点"],.task-point');
    const plain = !badge && Array.from(box.querySelectorAll('span,div,i,em')).find(node =>
      !node.childElementCount && /^任务点(已完成|未完成)?$/.test(label(node)));
    if (plain) return label(plain) === '任务点已完成' ? 'done' : 'todo';
    const text = badge && [badge.title, badge.getAttribute('aria-label'), badge.textContent].join('').replace(/\s/g, '');
    if (text && /任务点未完成|任务点未通过/.test(text)) return 'todo';
    if (text && /任务点已完成/.test(text)) return 'done';
    if (box.matches('.ans-job-finished') || badge?.matches('.ans-job-finished')) return 'done';
    return badge || box.matches('.ans-job-unfinished') ? 'todo' : null;
  }

  function send(target, action, state) {
    target?.postMessage({channel, action, state}, '*');
  }
  function signalPlaying() {
    if (window === top) running = true;
    else send(parent, 'playing');
  }
  function rememberNavigation() {
    navigating = true;
    sessionStorage.setItem(pending, String(Date.now()));
  }

  function stop(el) {
    if (!el) return;
    if (!isMedia(el)) return send(el.contentWindow, 'stop');
    retry.delete(el);
    stopped.add(el);
    if (!el.paused) el.pause();
  }
  function start(el) {
    if (selected !== el) {
      stop(selected);
      selected = el;
      lastCommand = 0;
    }
    if (!isMedia(el)) {
      if (Date.now() - lastCommand > 1500) {
        send(el.contentWindow, 'start', marker(el) || (confirmedPending ? 'todo' : 'unknown'));
        lastCommand = Date.now();
      }
      return;
    }
    if (!el.paused) { lastCommand = Date.now(); return; }
    if (lastCommand && !el.ended) return;
    if (el.ended) {
      if (!endedAt.has(el)) endedAt.set(el, Date.now());
      if (Date.now() - endedAt.get(el) < 8000) return;
      el.currentTime = 0;
      endedAt.delete(el);
    }
    lastCommand = Date.now();
    stopped.delete(el);
    play(el);
  }

  window.addEventListener('message', event => {
    if (event.data?.channel !== channel || !/^https?:\/\/([\w-]+\.)*chaoxing\.com$/.test(event.origin)) return;
    const {action, state} = event.data;
    if (action === 'captcha' && window === top && event.source && event.source !== window) {
      try {
        if (event.source.top === window) challengeFrames.set(event.source, Date.now());
      } catch { /* 子框架已关闭 */ }
      return;
    }
    if (window !== top && event.source === parent) {
      if (action === 'start') { running = true; confirmedPending = state === 'todo'; }
      if (action === 'stop') {
        running = false;
        stop(selected);
        videos().forEach(stop);
        selected = null;
      }
      return;
    }
    const frame = frames().find(el => el.contentWindow === event.source);
    if (!frame) return;
    if (action === 'playing') {
      if (finished.has(frame) && status(frame) === 'done') stop(frame);
      else signalPlaying();
    }
    if (action === 'status' && ['todo','unknown','done','empty'].includes(state)) {
      children.set(frame, {state, time: Date.now()});
    }
  });

  function status(el) {
    const own = marker(el);
    if (own) return own;
    if (isMedia(el)) return 'unknown';
    const report = children.get(el);
    return report && Date.now() - report.time < 6000 ? report.state : 'unknown';
  }

  function getDialog() {
    if (!/任务点\s*未完成/.test(document.body?.textContent || '')) return null;
    const buttons = all('button,a,[role="button"],span,div').filter(el =>
      el.childElementCount < 2 && visible(el) && label(el) === '去学习');
    for (const button of buttons) {
      let box = button.parentElement;
      while (box && box !== document.body) {
        if (/当前章节还有任务点未完成/.test(label(box))) {
          const next = Array.from(box.querySelectorAll('button,a,span,div,[role="button"]'))
            .find(el => visible(el) && label(el) === '下一节');
          if (next) return {box, button, next};
        }
        box = box.parentElement;
      }
    }
    return null;
  }

  function coordinate() {
    const list = items();
    const states = list.map(status);
    const index = states.findIndex(s => s === 'todo' || s === 'unknown');
    const state = index >= 0 ? states[index] : states.includes('done') ? 'done' :
      document.readyState === 'complete' && !/\/video\/|\/modules\/movie/i.test(location.pathname) ? 'empty' : 'unknown';
    if (window !== top) send(parent, 'status', state);
    const key = states.join(',') + state;
    if (lastState !== key) {
      lastState = key;
      stableSince = Date.now();
    }
    const dialog = getDialog();
    if (dialog?.box !== dialogNode) {
      if (dialogNode) clicked.delete(dialogNode);
      dialogNode = dialog?.box;
      dialogSince = Date.now();
    }
    if (dialog && clicked.has(dialog.box)) return;
    if (dialog) {
      if (Date.now() - Math.max(dialogSince, stableSince) < 1600) return;
      if (state === 'unknown') return;
      clicked.add(dialog.box);
      if (state === 'todo') {
        navigating = false;
        running = true;
        sessionStorage.removeItem(pending);
        dialog.button.click();
        lastCommand = 0;
      } else {
        rememberNavigation();
        dialog.next.click();
        return;
      }
    }
    if (!running || navigating) return;
    for (let i = 0; i < list.length; i++) {
      if (states[i] === 'done' && !finished.has(list[i])) {
        finished.add(list[i]);
        stop(list[i]);
      } else if (states[i] !== 'done') finished.delete(list[i]);
    }
    if (index >= 0) {
      const el = list[index];
      if (!confirmedPending && state === 'unknown' && isMedia(el) && el.ended) return;
      start(el);
    } else if (state === 'done' && window === top && Date.now() - stableSince >= 1600) {
      running = false;
      nextChapter();
    }
  }
  function recover(video) {
    if (!retry.has(video) || stopped.has(video) || video.ended || !video.paused ||
        finished.has(video) || !video.isConnected || video.error ||
        document.querySelector('.ans-videoquiz:not([style*="display: none"]),.vjs-modal-dialog:not(.vjs-hidden)')) return;
    retry.delete(video);
    play(video);
  }
  function bind(video) {
    if (seen.has(video)) return;
    seen.add(video);
    const configure = () => {
      finished.delete(video);
      stopped.delete(video);
      retry.delete(video);
      endedAt.delete(video);
      muteOnce(video);
      video.defaultPlaybackRate = video.playbackRate = speed;
    };
    const playing = () => {
      stopped.delete(video);
      retry.delete(video);
      endedAt.delete(video);
      signalPlaying();
    };
    configure();
    video.addEventListener('loadstart', configure);
    video.addEventListener('loadedmetadata', configure);
    video.addEventListener('playing', playing);
    video.addEventListener('pause', () => {
      if (document.hidden && !stopped.has(video) && !video.ended && video.currentTime > 0) {
        retry.add(video);
        setTimeout(() => recover(video), 350);
      }
    });
    video.addEventListener('ended', () => endedAt.set(video, Date.now()));
    if (!video.paused) playing();
  }
  // 只检查可见提示和控件，不读取输入值或验证码图片内容。
  const prefix = '【请处理验证码】';
  let alerted = false;
  let lastChallenge = 0;
  const challengeFrames = new Map();
  function hasChallenge() {
    const controls = all('input,img,iframe,canvas,[role="dialog"],.layui-layer,.modal,[id*="captcha" i],[class*="captcha" i]');
    if (controls.some(el => {
      if (!visible(el)) return false;
      const hints = [el.id, el.className, el.placeholder, el.alt, el.title,
        el.getAttribute?.('aria-label'), el.getAttribute?.('src')].join(' ');
      if (/短信|手机验证码|邮箱验证码/.test(hints)) return false;
      if (/captcha|verifycode|validatecode|vcodeimg|图[片形]验证码|请输入验证码/i.test(hints)) return true;
      return /异常行为|行为异常|异常操作|安全验证|请输入.{0,6}验证码|图[片形]验证码/.test(el.innerText || '') &&
        /验证码|验证图片/.test(el.innerText || '');
    })) return true;
    if (!/验证码/.test(document.body?.textContent || '')) return false;
    return all('p,span,div,label').some(el => el.childElementCount === 0 &&
      /请输入.{0,4}(图片|图形)?验证码|异常行为.{0,30}验证码/.test(el.textContent || '') &&
      !/短信|手机|邮箱/.test(el.textContent || '') && visible(el));
  }

  function checkChallenge() {
    const local = hasChallenge();
    const now = Date.now();
    if (window !== top) {
      if (local) send(top, 'captcha');
      return local;
    }
    for (const [source, time] of challengeFrames) {
      if (now - time > 3000 || source.closed) challengeFrames.delete(source);
    }
    if (local || challengeFrames.size) {
      lastChallenge = now;
      if (!document.title.startsWith(prefix)) document.title = prefix + document.title;
      if (!alerted) {
        alerted = true;
        try {
          GM_notification({
            title: 'EzClassCleaner · 学习通',
            text: '检测到验证码，请返回课程页面手动完成验证。',
            timeout: 15000,
            onclick: () => window.focus()
          });
        } catch (error) {
          console.warn('[EzClassCleaner] 系统通知不可用，请查看标签页标题', error);
        }
      }
      return true;
    }
    if (alerted && now - lastChallenge < 3000) return true;
    if (alerted && document.title.startsWith(prefix)) document.title = document.title.slice(prefix.length);
    if (alerted) lastCommand = 0;
    alerted = false;
    return false;
  }

  function scan() {
    if (checkChallenge()) return;
    for (const video of all('video')) {
      bind(video);
      recover(video);
    }
    for (const frame of frames()) {
      if (seen.has(frame)) continue;
      seen.add(frame);
      frame.addEventListener('load', () => {
        children.delete(frame);
        finished.delete(frame);
        stableSince = Date.now();
        lastCommand = 0;
      });
    }
    const skip = all('button,a,input[type="button"],[role="button"],.skip,.skipBtn,span,div')
      .find(el => el.childElementCount === 0 && !clicked.has(el) &&
        /^(跳过答题|跳过此题|稍后作答|暂不作答|跳过)$/.test((el.textContent || el.value || '').replace(/\s/g, '')) &&
        visible(el) && !el.matches(':disabled,.disabled') &&
        el.closest('[class*="quiz"],[class*="question"],[class*="answer"],.ans-videoquiz,.video-js,[role="dialog"]'));
    if (skip) {
      clicked.add(skip);
      skip.click();
      const paused = videos().find(v => v.paused && !v.ended && !finished.has(v) && v.currentTime > 0);
      if (paused) setTimeout(() => !finished.has(paused) && play(paused), 400);
    }


    if (window === top && !previousFrame?.isConnected && (!navigating || previousFrame !== undefined) &&
        Date.now() - Number(sessionStorage.getItem(pending)) < 60000 && !getDialog()) {
      sessionStorage.removeItem(pending);
      running = true;
      navigating = false;
      selected = null;
      stableSince = Date.now();
    }
    coordinate();
  }
  window.addEventListener('pageshow', scan);
  document.addEventListener('resume', scan);
  setInterval(scan, 800);
})();
