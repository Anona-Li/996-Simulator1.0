// 音频管理器
class AudioManager {
  constructor() {
    this.audioElements = {};
    this.currentBGM = null;
    this.isFishing = false;
    this.initAudioElements();
  }

  initAudioElements() {
    // 预加载所有音频文件
    const audioFiles = {
      bgm01: 'sound/bgm01.mp3',
      fishingbgm01: 'sound/fishingbgm01.MP3',
      fishingbgm02: 'sound/fishingbgm02.MP3',
      bossbgm01: 'sound/bossbgm01.OGG',
      bossbgm02: 'sound/bossbgm02.OGG',
      clicks: 'sound/clicks.OGG',
      keyboardClicks: 'sound/keyboard clicks.WAV',
      endOfDay: 'sound/end of the day.OGG',
      randomEvents: 'sound/random events.OGG',
      citynight: 'sound/citynight.OGG',
      tips: 'sound/Tips.OGG'
    };

    Object.entries(audioFiles).forEach(([key, src]) => {
      const audio = new Audio(src);
      audio.preload = 'auto';
      audio.loop = key.startsWith('bgm') || key.startsWith('fishingbgm') || key.startsWith('bossbgm');
      this.audioElements[key] = audio;
    });
  }

  // 播放BGM
  playBGM(type = 'bgm01') {
    // 停止当前BGM
    if (this.currentBGM && this.currentBGM !== type) {
      this.audioElements[this.currentBGM].pause();
      this.audioElements[this.currentBGM].currentTime = 0;
    }

    // 播放新的BGM
    this.currentBGM = type;
    this.audioElements[type].play().catch(e => console.log('音频播放失败:', e));
  }

  // 停止BGM
  stopBGM() {
    if (this.currentBGM) {
      this.audioElements[this.currentBGM].pause();
      this.audioElements[this.currentBGM].currentTime = 0;
      this.currentBGM = null;
    }
  }

  // 播放音效（不循环）
  playSFX(sfxName, volume = null) {
    const audio = this.audioElements[sfxName];
    if (audio) {
      // 保存原始音量
      const originalVolume = audio.volume;
      // 如果指定了音量，则使用指定音量，否则使用原始音量
      if (volume !== null) {
        audio.volume = volume;
      }
      audio.currentTime = 0;
      audio.play().catch(e => console.log('音效播放失败:', e));
      // 播放完成后恢复原始音量（仅对非循环音效）
      if (!audio.loop) {
        audio.addEventListener('ended', () => {
          audio.volume = originalVolume;
        }, { once: true });
      }
    }
  }

  // 开始摸鱼BGM
  startFishingBGM() {
    this.isFishing = true;
    const fishingBGM = Math.random() < 0.5 ? 'fishingbgm01' : 'fishingbgm02';
    this.playBGM(fishingBGM);
  }

  // 停止摸鱼BGM，回到正常BGM
  stopFishingBGM() {
    this.isFishing = false;
    this.playBGM('bgm01');
  }

  // 设置音量
  setVolume(volume) {
    Object.values(this.audioElements).forEach(audio => {
      audio.volume = volume;
    });
  }
}

// 创建全局音频管理器实例
const audioManager = new AudioManager();

// 设置默认音量
audioManager.setVolume(0.3); // 30%音量，避免过于吵闹

// 核心游戏逻辑
(() => {
  const ONE_DAY_SECONDS = 4 * 60; // 4分钟=一天（秒）
  const WORK_TARGET_CLICKS = 100; // 每日点击总量

  // 状态
  const state = {
    day: 1, // 从1开始，1..5为周一..周五
    secondsLeft: ONE_DAY_SECONDS,
    clicksToday: 0,
    mood: 100,
    money: 800,
    isFishing: false,
    bossVisible: false,
    // per-minute/random event control
    lastMinuteMark: -1,
    lockEventOrBoss: false,
    lastEventMinute: -1,
    // fishing/boss
    fishAccumSec: 0,
    bossAccumSec: 0,
    bossActiveWindowId: null,
    dailyCaught: 0,
    weeklyCaught: 0,
    // performance
    weeklyBasePerf: 0, // 累计每日绩效（0-50）
    weeklyExtraPerf: 0, // 加班额外绩效（每次+2，最高20）
    dailyPenaltyPerf: 0, // 当日扣绩效（被抓摸鱼-1/次）
    overtimeOfferedDay: 0,
    // mood streak
    lowMoodDaysStreak: 0, // 连续<60天数
    dayEnded: false, // 当日是否已结算
    workDoneNotified: false, // 当日工作完成提示是否已显示
    pausedForEvent: false, // 随机事件期间暂停计时/摸鱼/老板
    currentBossVariant: 'boss', // 'boss' | 'boss01' 当前出现的boss形象
    gameEnded: false, // 游戏是否已结束（显示结局页面）
  };

  // UI 引用
  const clockEl = document.getElementById('clock');
  const moodBar = document.getElementById('moodBar');
  const perfBar = document.getElementById('perfBar');
  const moodVal = document.getElementById('moodVal');
  const perfVal = document.getElementById('perfVal');
  const moneyVal = document.getElementById('moneyVal');
  const workProgress = document.getElementById('workProgress');
  const workProgressPct = document.getElementById('workProgressPct');
  const keyboardBtn = document.getElementById('keyboardBtn');
  const fishToggle = document.getElementById('fishToggle');
  const fishPanel = document.getElementById('fishPanel');
  const fishClose = document.getElementById('fishClose');
  const bossEl = document.getElementById('boss');
  const modal = document.getElementById('eventModal');
  const eventTitle = document.getElementById('eventTitle');
  const eventDesc = document.getElementById('eventDesc');
  const opt1 = document.getElementById('eventOpt1');
  const opt2 = document.getElementById('eventOpt2');
  const toast = document.getElementById('toast');
  const startOverlay = document.getElementById('startOverlay');
  const startBtn = document.getElementById('startBtn');
  const daycycleOverlay = document.getElementById('daycycleOverlay');
  const daycycleNight = document.getElementById('daycycleNight');
  const daycycleMorning = document.getElementById('daycycleMorning');

  // 随机事件表
  const events = [
    {
      title: '同事求助',
      desc: '同事让你帮忙修个小bug',
      a: { label: '帮一把', mood:+2, perf:-3, money:+0 },
      b: { label: '婉拒', mood:-2, perf:+2, money:+0 },
    },
    {
      title: '外卖到了',
      desc: '加奶茶补充快乐',
      a: { label: '点！', mood:+10, perf:-5, money:-25 },
      b: { label: '忍住', mood:+0, perf:+1, money:+0 },
    },
    {
      title: '加急需求',
      desc: '老板突然来个加急任务',
      a: { label: '硬刚', mood:-8, perf:+10, money:+0 },
      b: { label: '拖一拖', mood:+2, perf:-6, money:+0 },
    },
    {
      title: '抽卡放松',
      desc: '花点钱快乐一下？小心上头!',
      a: { label: '十连！', mood:+14, perf:-8, money:-60 },
      b: { label: '克制', mood:+1, perf:+0, money:+0 },
    },
  ];

  function clamp(n, min, max){ return Math.max(min, Math.min(max, n)); }
  function formatTime(sec){ const m = Math.floor(sec/60).toString().padStart(2,'0'); const s = (sec%60).toString().padStart(2,'0'); return `${m}:${s}`; }
  // 将实时秒映射为游戏内 09:00-18:00 的时间显示
  function formatWorkdayClock(secondsLeft){
    const elapsed = ONE_DAY_SECONDS - secondsLeft; // 实际已过秒
    const ingameSeconds = 9 * 3600 + Math.floor(elapsed * 135); // 4分钟映射9小时 => 每秒135秒
    const h = Math.floor(ingameSeconds / 3600);
    const m = Math.floor((ingameSeconds % 3600) / 60);
    return `${h.toString().padStart(2,'0')}:${m.toString().padStart(2,'0')}`;
  }
  function weekdayName(day){
    const d = ((day-1) % 5) + 1; // 1..5
    return ['','周一','周二','周三','周四','周五'][d];
  }
  function showToast(text, type = 'info'){
    const toastTitle = document.getElementById('toastTitle');
    const toastDesc = document.getElementById('toastDesc');
    const toastClose = document.getElementById('toastClose');
    
    if (toastTitle && toastDesc) {
      if (type === 'warning') {
        toastTitle.textContent = '小心老板！';
        toastDesc.textContent = text;
      } else if (type === 'success') {
        toastTitle.textContent = '工作完成！';
        toastDesc.textContent = text;
      } else if (type === 'mood') {
        toastTitle.textContent = '开始摸鱼！';
        toastDesc.textContent = text;
      } else {
        toastTitle.textContent = '提示';
        toastDesc.textContent = text;
      }
    }
    
    // 暂停游戏时间
    state.pausedForEvent = true;
    
    toast.classList.remove('hidden');
    
    // 播放提示音效
    audioManager.playSFX('tips', 0.6);
    
    // 绑定关闭按钮事件
    if (toastClose) {
      toastClose.onclick = () => {
        toast.classList.add('hidden');
        // 恢复游戏时间
        state.pausedForEvent = false;
      };
    }
  }

  // 居中提示
  function showCenterToast(text, type = 'info'){
    const toastTitle = document.getElementById('toastTitle');
    const toastDesc = document.getElementById('toastDesc');
    const toastClose = document.getElementById('toastClose');
    
    if (toastTitle && toastDesc) {
      if (type === 'warning') {
        toastTitle.textContent = '小心老板！';
        toastDesc.textContent = text;
      } else if (type === 'success') {
        toastTitle.textContent = '工作完成！';
        toastDesc.textContent = text;
      } else if (type === 'mood') {
        toastTitle.textContent = '开始摸鱼！';
        toastDesc.textContent = text;
      } else {
        toastTitle.textContent = '提示';
        toastDesc.textContent = text;
      }
    }
    
    // 暂停游戏时间
    state.pausedForEvent = true;
    
    toast.classList.add('center');
    toast.classList.remove('hidden');
    
    // 播放提示音效
    audioManager.playSFX('tips', 0.6);
    
    // 绑定关闭按钮事件
    if (toastClose) {
      toastClose.onclick = () => {
        toast.classList.add('hidden');
        toast.classList.remove('center');
        // 恢复游戏时间
        state.pausedForEvent = false;
      };
    }
  }

  // 心情UI抖动
  function shakeMoodUI(){
    const moodContainer = moodVal?.parentElement; // div.nstat
    if(!moodContainer) return;
    moodContainer.classList.add('shake-ui');
    setTimeout(()=> moodContainer.classList.remove('shake-ui'), 2000);
  }

  function render(){
    clockEl.textContent = `第${state.day}天 ${weekdayName(state.day)} ${formatWorkdayClock(state.secondsLeft)}`;
    if(moodBar){ moodBar.style.width = `${clamp(state.mood,0,100)}%`; }
    if(moodVal){ moodVal.textContent = clamp(state.mood,0,100).toFixed(0); }
    const dailyProgress = state.clicksToday / WORK_TARGET_CLICKS; // 0..1
    const cappedProgress = clamp(dailyProgress, 0, 1);
    const dailyBasePerf = Math.round((cappedProgress * 10 - state.dailyPenaltyPerf) * 10) / 10; // 一位小数，允许负数
    const shownPerf = Math.max(0, dailyBasePerf); // 显示时保持0以上
    if(perfVal){ perfVal.textContent = shownPerf.toFixed(1); }
    if(moneyVal){ moneyVal.textContent = state.money.toFixed(1); }
    if(workProgress){ workProgress.style.width = `${cappedProgress*100}%`; }
    if(workProgressPct){ workProgressPct.textContent = `${Math.round(cappedProgress*100)}%`; }
    if(bossEl){ bossEl.style.display = state.bossVisible ? 'block' : 'none'; }
    if(fishPanel){ fishPanel.classList.toggle('hidden', !state.isFishing); }
  }

  // 运行时探测老板图片，避免文件名/格式不匹配
  (function setupBossImage(){
    if(!bossEl) return;
    const candidates = [
      'img/ui/ui-boss.png.png',
      'img/ui/ui-boss.png',
      'img/ui/ui-boss.webp',
      'img/ui/ui-boss.jpg',
      'img/ui/ui-boss.jpeg',
    ];
    (function tryNext(i){
      if(i>=candidates.length) return;
      const url = candidates[i];
      const img = new Image();
      img.onload = () => { bossEl.style.backgroundImage = `url('${url}')`; };
      img.onerror = () => tryNext(i+1);
      img.src = url;
    })(0);
  })();

  // 固定分辨率缩放（1080x1920）
  function applyViewportScale(){
    const app = document.getElementById('app');
    if(!app) return;
    const vw = window.innerWidth; const vh = window.innerHeight;
    const scale = Math.min(vw / 1080, vh / 1920);
    app.style.setProperty('--scale', String(scale));
  }
  window.addEventListener('resize', applyViewportScale);
  applyViewportScale();

  // 背景交由 CSS 最底层伪元素呈现，移除 JS 背景设置

  function endOfDay(){
    if(state.dayEnded) return; // 防重复
    state.dayEnded = true;
    // 结算时强制关闭摸鱼与老板提示，并关闭事件弹窗
    try { closeFish(); } catch(_) { state.isFishing = false; state.bossVisible = false; }
    try { closeModal(); } catch(_) {}
    // 计算当日绩效（基础10分按完成度，扣除抓包罚分）
    const dailyProgress = Math.min(1, state.clicksToday / WORK_TARGET_CLICKS);
    let dailyPerf = dailyProgress * 10 - state.dailyPenaltyPerf;
    dailyPerf = Math.round(dailyPerf * 10) / 10; // 一位小数，允许负数

    // 心情<60的连续天数统计
    if(state.mood < 60) state.lowMoodDaysStreak += 1; else state.lowMoodDaysStreak = 0;

    // 结局判定（日级）
    if(dailyPerf < 6){ return badEnd('公司不再需要你了（每日绩效不足）'); }
    if(state.mood < 50){ return badEnd('不吃草的马儿（心情过低）'); }
    if(state.dailyCaught >= 3){ return badEnd('再也不用摸鱼了（当日被抓≥3）'); }

    // 纳入周基础绩效
    state.weeklyBasePerf = Math.round((state.weeklyBasePerf + dailyPerf) * 10) / 10;

    const isFriday = (state.day % 5) === 0;
    if(isFriday){
      // 周绩效
      const weeklyPerfTotal = Math.round((state.weeklyBasePerf + Math.min(state.weeklyExtraPerf, 20)) * 10) / 10;
      if(weeklyPerfTotal < 50){ return badEnd('公司不再需要你了（周绩效不足）'); }
      if(state.weeklyCaught >= 5){ return badEnd('再也不用摸鱼了（本周被抓≥5）'); }

      // 周结算：工资（1分=40），支出：每日80*5 + 房租800
      const salary = Math.round(weeklyPerfTotal * 40 * 10) / 10; // 一位小数
      const expenses = 80*5 + 800;
      state.money = Math.round((state.money + salary - expenses) * 10) / 10;
      if(state.money < 0){ return badEnd('回老家吧（钱包<0）'); }
      if(state.money > 10000){ return goodEnd('辞职摆摊咯~'); }

      // 重置周数据并进入下一周（第day+1天）
      state.weeklyBasePerf = 0; state.weeklyExtraPerf = 0; state.weeklyCaught = 0; state.lowMoodDaysStreak = (state.mood < 60 ? 1 : 0);
      openWeeklySummaryInternal(weeklyPerfTotal, salary, expenses);
    }

    openDailySummaryInternal(dailyPerf);
  }

  // 结算面板
  const summaryModal = document.getElementById('summaryModal');
  const summaryTitle = document.getElementById('summaryTitle');
  const summaryBody = document.getElementById('summaryBody');
  const summaryNextBtn = document.getElementById('summaryNextBtn');
  function buildSummaryCard({ title, tag, lines, ctaText }){
    return `
    <div class="modal-content cardized">
      <div class="card">
        <div class="card-pattern-grid"></div>
        <div class="card-overlay-dots"></div>
        <div class="bold-pattern">
          <svg viewBox="0 0 100 100"><path stroke-dasharray="15 10" stroke-width="10" stroke="#000" fill="none" d="M0,0 L100,0 L100,100 L0,100 Z"></path></svg>
        </div>
        <div class="card-title-area">
          <span>${title}</span>
          <span class="card-tag">${tag}</span>
        </div>
        <div class="card-body">
          <div class="card-description">
            ${lines.map(l=>`<div class="${/绩效|心情/.test(l)?'big-line':''}">${l}</div>`).join('')}
          </div>
          <div class="card-actions">
            <div class="price"><span class="price-currency">￥</span>${state.money.toFixed(1)}<span class="price-period">钱包</span></div>
            <button id="summaryCardBtn" class="card-button">${ctaText}</button>
          </div>
        </div>
        <div class="dots-pattern"><svg viewBox="0 0 80 40">
          <circle fill="#000" r="3" cy="10" cx="10"></circle>
          <circle fill="#000" r="3" cy="10" cx="30"></circle>
          <circle fill="#000" r="3" cy="10" cx="50"></circle>
          <circle fill="#000" r="3" cy="10" cx="70"></circle>
          <circle fill="#000" r="3" cy="20" cx="20"></circle>
          <circle fill="#000" r="3" cy="20" cx="40"></circle>
          <circle fill="#000" r="3" cy="20" cx="60"></circle>
          <circle fill="#000" r="3" cy="30" cx="10"></circle>
          <circle fill="#000" r="3" cy="30" cx="30"></circle>
          <circle fill="#000" r="3" cy="30" cx="50"></circle>
          <circle fill="#000" r="3" cy="30" cx="70"></circle>
        </svg></div>
        <div class="accent-shape"></div>
        <div class="corner-slice"></div>
        <div class="stamp"><span class="stamp-text">Approved</span></div>
      </div>
    </div>`;
  }
  function openDailySummaryInternal(dailyPerf){
    try { closeFish(); } catch(_) { state.isFishing = false; state.bossVisible = false; }
    try { closeModal(); } catch(_) {}
    
    // 播放结算音效
    audioManager.playSFX('endOfDay');
    
    const cardHTML = buildSummaryCard({
      title: `第${state.day}天 日结算`,
      tag: 'Daily',
      lines: [
        `今日绩效：<b>${dailyPerf.toFixed(1)}</b>`,
        `今日心情：<b>${Math.round(state.mood)}</b>`,
        `钱包：<b>${state.money.toFixed(1)}</b>`
      ],
      ctaText: (state.day % 5 === 0) ? '下一周' : '下一天',
    });
    summaryBody.innerHTML = cardHTML;
    summaryTitle.textContent = '';
    summaryNextBtn.textContent = '';
    summaryModal.classList.remove('hidden');
    document.getElementById('summaryCardBtn')?.addEventListener('click', () => {
      proceedNextDayWithTransition();
    });
  }
  function openWeeklySummaryInternal(weeklyPerfTotal, salary, expenses){
    try { closeFish(); } catch(_) { state.isFishing = false; state.bossVisible = false; }
    try { closeModal(); } catch(_) {}
    
    // 播放结算音效
    audioManager.playSFX('endOfDay');
    
    const cardHTML = buildSummaryCard({
      title: '周结算（周五）',
      tag: 'Weekly',
      lines: [
        `本周绩效：<b>${weeklyPerfTotal.toFixed(1)}</b>`,
        `工资：<b>${salary.toFixed(1)}</b>`,
        `本周开支：<b>${expenses.toFixed(1)}</b>`,
        `钱包：<b>${state.money.toFixed(1)}</b>`
      ],
      ctaText: '下一周',
    });
    summaryBody.innerHTML = cardHTML;
    summaryTitle.textContent = '';
    summaryNextBtn.textContent = '';
    summaryModal.classList.remove('hidden');
    document.getElementById('summaryCardBtn')?.addEventListener('click', () => {
      proceedNextDayWithTransition();
    });
  }
  // 预加载与设置背景工具
  function resolveImageCandidates(candidates, onResolved){
    (function tryNext(i){
      if(i>=candidates.length){ onResolved(null); return; }
      const url = candidates[i];
      const img = new Image();
      img.onload = () => onResolved(url);
      img.onerror = () => tryNext(i+1);
      img.src = url;
    })(0);
  }

  function playDayCycleTransition(){
    return new Promise((resolve) => {
      if(!daycycleOverlay || !daycycleNight || !daycycleMorning){ resolve(); return; }
      const nightCandidates = [
        'img/background/night.png',
        'img/background/night.jpg',
        'img/background/night.jpeg',
        'img/background/night.webp',
      ];
      const morningCandidates = [
        'img/background/morning.png',
        'img/background/morning.jpg',
        'img/background/morning.jpeg',
        'img/background/morning.webp',
      ];
      // 过场时暂时压低现有BGM并播放 citynight（循环），过场结束后停止citynight并恢复BGM音量
      const previousBGMKey = audioManager.currentBGM;
      const previousBGMVolume = previousBGMKey && audioManager.audioElements[previousBGMKey] ? audioManager.audioElements[previousBGMKey].volume : null;

      resolveImageCandidates(nightCandidates, (nightUrl) => {
        resolveImageCandidates(morningCandidates, (morningUrl) => {
          // 若素材缺失，则直接跳过
          if(!nightUrl || !morningUrl){ resolve(); return; }
          daycycleNight.style.backgroundImage = `url('${nightUrl}')`;
          daycycleMorning.style.backgroundImage = `url('${morningUrl}')`;

          // 开始过场
          daycycleOverlay.classList.add('active');
          // 过场期间禁用键盘，防止误触导致心情变化
          try { keyboardBtn?.setAttribute('disabled','true'); } catch(_) {}

          // 无渐变展示：禁用过渡，直接切换
          daycycleNight.style.transition = 'none';
          daycycleMorning.style.transition = 'none';
          daycycleNight.style.opacity = '1';
          daycycleMorning.style.opacity = '0';

          // 音频处理
          try {
            if(previousBGMKey && audioManager.audioElements[previousBGMKey]){
              audioManager.audioElements[previousBGMKey].volume = 0.1;
            }
            const city = audioManager.audioElements.citynight;
            if(city){
              city.loop = true;
              city.currentTime = 0;
              city.volume = 0.25;
              city.play().catch(() => {});
            }
          } catch(_) {}

          // 夜晚展示 3000ms
          setTimeout(() => {
            // 切换到清晨（无渐变，瞬间切换）
            daycycleNight.style.opacity = '0';
            daycycleMorning.style.opacity = '1';

            // 清晨展示 3000ms
            setTimeout(() => {
              daycycleMorning.style.opacity = '0';
              daycycleOverlay.classList.remove('active');
              // 恢复默认过渡（以免影响后续）
              daycycleNight.style.transition = '';
              daycycleMorning.style.transition = '';
              // 过场结束，解除键盘禁用（下一天流程也会再次解除，双保险）
              try { keyboardBtn?.removeAttribute('disabled'); } catch(_) {}
              // 停止 citynight 并恢复BGM音量
              try {
                const city = audioManager.audioElements.citynight;
                if(city){
                  city.pause();
                  city.currentTime = 0;
                  city.loop = false;
                }
                if(previousBGMKey && audioManager.audioElements[previousBGMKey] && previousBGMVolume !== null){
                  audioManager.audioElements[previousBGMKey].volume = previousBGMVolume;
                }
              } catch(_) {}
              resolve();
            }, 3000);
          }, 3000);
        });
      });
    });
  }

  function proceedNextDayCore(){
    // 进入下一天
    state.day += 1;
    state.secondsLeft = ONE_DAY_SECONDS;
    state.clicksToday = 0;
    state.mood = 100;
    state.dailyPenaltyPerf = 0;
    state.dailyCaught = 0;
    state.isFishing = false; state.bossVisible = false; clearTimeout(state.bossActiveWindowId); state.bossActiveWindowId = null;
    state.dayEnded = false;
    state.workDoneNotified = false;
    keyboardBtn.removeAttribute('disabled');
    render();
  }

  async function proceedNextDayWithTransition(){
    summaryModal.classList.add('hidden');
    try{
      await playDayCycleTransition();
    } finally {
      proceedNextDayCore();
    }
  }
  summaryNextBtn?.addEventListener('click', proceedNextDayWithTransition);

  // 结局终端弹窗功能
  function showEndingModal(type, message) {
    const endingModal = document.getElementById('endingModal');
    const endingCommand = document.getElementById('endingCommand');
    const endingResult = document.getElementById('endingResult');
    const endingRestartBtn = document.getElementById('endingRestartBtn');
    
    if (!endingModal || !endingCommand || !endingResult || !endingRestartBtn) return;
    
    // 设置游戏结束状态，防止随机事件继续触发
    state.gameEnded = true;
    
    // 设置命令文本
    const commandText = type === 'bad' ? 'check-status --failure' : 'check-status --success';
    endingCommand.setAttribute('data-cmd', commandText);
    
    // 设置结果文本
    const resultText = type === 'bad' 
      ? `❌ 游戏结束\n\n结局: ${message}\n\n状态: 失败\n建议: 重新开始游戏`
      : `✅ 游戏结束\n\n结果: ${message}\n\n状态: 成功\n恭喜: 达成完美结局`;
    
    endingResult.textContent = resultText;
    
    // 显示模态框
    endingModal.classList.remove('hidden');
    
    // 绑定重新开始按钮事件
    endingRestartBtn.onclick = () => {
      endingModal.classList.add('hidden');
      resetGame();
    };
    
    // 播放结局音效
    if (type === 'bad') {
      audioManager.playSFX('bossbgm01', 0.5);
    } else {
      audioManager.playSFX('endOfDay', 0.8);
    }
  }

  function badEnd(msg){ showEndingModal('bad', msg); }
  function goodEnd(msg){ showEndingModal('good', msg); }
  function resetGame(){
    Object.assign(state, {
      day: 1, secondsLeft: ONE_DAY_SECONDS,
      clicksToday: 0, mood: 100, money: 800,
      isFishing: false, bossVisible:false,
      lastMinuteMark:-1, lockEventOrBoss:false, lastEventMinute:-1,
      fishAccumSec:0, bossAccumSec:0, bossActiveWindowId:null,
      dailyCaught:0, weeklyCaught:0,
      weeklyBasePerf:0, weeklyExtraPerf:0, dailyPenaltyPerf:0,
      overtimeOfferedDay:0, lowMoodDaysStreak:0,
      dayEnded: false,
      workDoneNotified: false,
      gameEnded: false, // 重置游戏结束状态
    });
    
    // 重置音频状态
    audioManager.stopBGM();
    audioManager.isFishing = false;
    
    // 回到开始游戏界面
    const app = document.getElementById('app');
    const viewport = document.getElementById('viewport');
    if(app && viewport) {
      // 恢复开始背景
      viewport.style.setProperty('--bg-image', 'url("img/background/background-start.png")');
      
      app.classList.add('prestart');
      app.classList.remove('started');
      viewport.classList.remove('started');
      
      // 重新创建开始按钮
      const startOverlay = document.createElement('div');
      startOverlay.id = 'startOverlay';
      startOverlay.className = 'start-overlay';
      startOverlay.innerHTML = '<button id="startBtn" class="start-btn">开始游戏</button>';
      app.appendChild(startOverlay);
      
      // 重新绑定开始按钮事件
      const startBtn = document.getElementById('startBtn');
      startBtn?.addEventListener('click', () => {
        const app = document.getElementById('app');
        const viewport = document.getElementById('viewport');
        if(!app || !viewport) return;
        
        // 播放开始游戏音效
        audioManager.playSFX('clicks');
        
        app.classList.remove('prestart');
        app.classList.add('started');
        viewport.classList.add('started');
        startOverlay?.remove();
        
        // 开始播放BGM
        audioManager.playBGM('bgm01');
        
        render();
      });
    }
    
    render();
    // 允许重新点击键盘
    keyboardBtn?.removeAttribute('disabled');
  }

  // 键盘推动工作（若在摸鱼，则先退出再计入点击）
  let isKeyboardPressed = false;
  // 连续点击检测（用于打字音效）：连续两次以上且间隔较短才播放
  let typingClickCount = 0;
  let lastTypingClickTs = 0;
  let typingSoundActive = false;
  let typingDecayTimerId = null;
  const TYPING_CLICK_WINDOW_MS = 600; // 两次点击间隔阈值（放宽）
  const TYPING_DECAY_MS = 700; // 超过该时间无点击则停止音效（放宽）
  
  keyboardBtn.addEventListener('mousedown', (ev) => {
    // 达成当日工作后仍可点击（仅心情继续结算，绩效显示与结算封顶）
    if(state.isFishing){
      closeFish();
    }
    state.clicksToday += 1;
    
    // 连续点击检测：只有当短时间内连续两次及以上点击才启动打字音效
    const nowTs = Date.now();
    if (nowTs - lastTypingClickTs <= TYPING_CLICK_WINDOW_MS) {
      typingClickCount += 1;
    } else {
      typingClickCount = 1;
    }
    lastTypingClickTs = nowTs;
    if (!typingSoundActive && typingClickCount >= 2) {
      typingSoundActive = true;
      audioManager.audioElements.keyboardClicks.loop = true;
      audioManager.audioElements.keyboardClicks.currentTime = 0;
      audioManager.audioElements.keyboardClicks.volume = 0.7;
      audioManager.audioElements.keyboardClicks.play().catch(e => console.log('键盘音效播放失败:', e));
    }
    // 续命：只要持续快速点击就保持音效；否则在衰减时间后停止
    if (typingDecayTimerId) { clearTimeout(typingDecayTimerId); }
    typingDecayTimerId = setTimeout(() => {
      if (typingSoundActive) {
        typingSoundActive = false;
        audioManager.audioElements.keyboardClicks.pause();
        audioManager.audioElements.keyboardClicks.currentTime = 0;
        audioManager.audioElements.keyboardClicks.loop = false;
        audioManager.audioElements.keyboardClicks.volume = 0.3;
      }
      typingClickCount = 0;
    }, TYPING_DECAY_MS);
    
    // 每2次-1心情
    if(state.clicksToday % 2 === 0){
      state.mood = clamp(state.mood - 1, 0, 100);
      if(state.mood < 60){
        // 居中提示 + 心情UI抖动；移除屏幕抖动
        showCenterToast('心情值过低，需要休息一下', 'mood');
        shakeMoodUI();
      }
      if(state.mood < 50){ return badEnd('不吃草的马儿（心情过低）'); }
    }

    // 达成工作目标，提示一次
    if(!state.workDoneNotified && state.clicksToday >= WORK_TARGET_CLICKS){
      state.workDoneNotified = true;
      showCenterToast('恭喜！今日工作目标已完成', 'success');
      // 不再禁用键盘；继续允许点击，但绩效封顶
    }
    render();
  });
  
  // 键盘松开时停止播放音效
  keyboardBtn.addEventListener('mouseup', () => {
    if (isKeyboardPressed) { isKeyboardPressed = false; }
    // 不立刻停止音效，交由衰减计时器处理；这样连续点击能保持打字声
    // 若需要立刻停止，可将逻辑调整回立即pause
  });
  
  // 鼠标离开键盘区域时也停止播放音效
  keyboardBtn.addEventListener('mouseleave', () => {
    if (isKeyboardPressed) { isKeyboardPressed = false; }
    if (typingSoundActive) {
      typingSoundActive = false;
      audioManager.audioElements.keyboardClicks.pause();
      audioManager.audioElements.keyboardClicks.currentTime = 0;
      audioManager.audioElements.keyboardClicks.loop = false;
      audioManager.audioElements.keyboardClicks.volume = 0.3;
    }
    typingClickCount = 0;
    if (typingDecayTimerId) { clearTimeout(typingDecayTimerId); typingDecayTimerId = null; }
  });

  function openFish(){ 
    state.isFishing = true; 
    state.lockEventOrBoss = false; 
    // 开始摸鱼BGM
    audioManager.startFishingBGM();
    render(); 
  }
  function closeFish(){
    state.isFishing = false; 
    // 停止摸鱼BGM，回到正常BGM
    audioManager.stopFishingBGM();
    render();
    if(state.bossActiveWindowId){ clearTimeout(state.bossActiveWindowId); state.bossActiveWindowId = null; }
    state.bossVisible = false; bossEl.classList.remove('shake');
    
    // 停止播放老板音效
    if(audioManager.audioElements.bossbgm01) {
      audioManager.audioElements.bossbgm01.pause();
      audioManager.audioElements.bossbgm01.currentTime = 0;
    }
    
    // 关闭时重置摸鱼计时器
    state.fishAccumSec = 0; state.bossAccumSec = 0;
  }
  fishToggle.addEventListener('click', openFish);
  fishClose.addEventListener('click', closeFish);

  // 老板机制：摸鱼时每累积4秒判定一次，50%概率出现。第二周反应窗口0.5秒，否则1秒
  function triggerBoss(){
    if(!state.isFishing) return;
    if(state.pausedForEvent) return; // 事件期间不触发老板
    if(state.bossVisible) return;
    // 50% 概率出现老板（每4秒判定一次）
    if(Math.random() < 0.5) return;
    
    // 第4天开始，随机使用两个Boss形象之一，并记录变体
    try {
      const bossChoices = (state.day >= 4)
        ? ['img/ui/ui-boss.png', 'img/ui/ui-boss-01.png']
        : ['img/ui/ui-boss.png'];
      const chosen = bossChoices[Math.floor(Math.random()*bossChoices.length)];
      state.currentBossVariant = (chosen.indexOf('ui-boss-01') !== -1) ? 'boss01' : 'boss';
      bossEl.style.backgroundImage = `url('${chosen}')`;
    } catch(_) { state.currentBossVariant = 'boss'; }
    
    state.bossVisible = true; 
    
    // 暂时降低摸鱼BGM音量
    if(audioManager.currentBGM && audioManager.audioElements[audioManager.currentBGM]) {
      audioManager.audioElements[audioManager.currentBGM].volume = 0.1; // 降低到10%
    }
    
    // 播放老板出现音效（非循环，高音量）
    try {
      const bossSfx = audioManager.audioElements.bossbgm01;
      if(bossSfx){
        bossSfx.loop = false;
      }
    } catch(_) {}
    audioManager.playSFX('bossbgm01', 0.8); // 80%音量
    
    render();
    const weekNumber = Math.ceil(state.day / 5);
    // 反应窗口：根据形象决定；ui-boss.png => 2s，ui-boss-01.png => 1s
    const windowMs = (state.currentBossVariant === 'boss01') ? 1000 : 2000;
    if(state.bossActiveWindowId){ clearTimeout(state.bossActiveWindowId); }
    state.bossActiveWindowId = setTimeout(() => {
      // 未在窗口内关闭摸鱼则判定为被抓
      if(state.isFishing){
        state.dailyPenaltyPerf += 1;
        state.dailyCaught += 1; state.weeklyCaught += 1;
        bossEl.classList.add('shake'); showToast('摸鱼被抓，绩效-1', 'warning');
        if(state.dailyCaught >= 3) return badEnd('再也不用摸鱼了（当日被抓≥3）');
        if(state.weeklyCaught >= 5) return badEnd('再也不用摸鱼了（本周被抓≥5）');
      }
      setTimeout(() => { 
        bossEl.classList.remove('shake'); 
        state.bossVisible = false; 
        
        // 停止播放老板音效（确保不再继续）
        if(audioManager.audioElements.bossbgm01) {
          audioManager.audioElements.bossbgm01.pause();
          audioManager.audioElements.bossbgm01.currentTime = 0;
          audioManager.audioElements.bossbgm01.loop = false;
        }
        
        // 恢复摸鱼BGM音量
        if(audioManager.currentBGM && audioManager.audioElements[audioManager.currentBGM]) {
          audioManager.audioElements[audioManager.currentBGM].volume = 0.3; // 恢复到30%
        }
        render(); 
      }, 1000);
    }, windowMs);
  }

  // 随机事件（与老板互斥，每30秒触发一次；前30秒不出现；之后每30秒50%概率）
  function maybeEvent(thirtySecondTick){
    if(state.gameEnded) return; // 游戏已结束，不再触发随机事件
    if(state.lockEventOrBoss) return;
    if(state.lastEventMinute === thirtySecondTick) return; // 本30秒已触发或判定
    if(thirtySecondTick === 0) return; // 前30秒不出现
    if(Math.random() < 0.5){
      state.lockEventOrBoss = true;
      state.lastEventMinute = thirtySecondTick;
      
      // 播放随机事件音效
      audioManager.playSFX('randomEvents');
      
      const ev = events[Math.floor(Math.random()*events.length)];
      eventTitle.textContent = ev.title; eventDesc.textContent = ev.desc;
      function applyOutcome(o){
        state.mood = clamp(state.mood + (o.mood||0), 0, 100);
        state.money += (o.money||0);
        // 事件结束，恢复计时
        state.pausedForEvent = false;
        closeModal(); render();
      }
      opt1.textContent = ev.a.label; opt2.textContent = ev.b.label;
      opt1.onclick = () => applyOutcome(ev.a);
      opt2.onclick = () => applyOutcome(ev.b);
      // 打开事件时暂停计时与摸鱼/老板
      state.pausedForEvent = true;
      openModal();
    }
  }

  function openModal(){ modal.classList.remove('hidden'); }
  function closeModal(){ modal.classList.add('hidden'); }

  // 加班提议：倒计时剩余20秒时弹出（每日仅一次），加班只影响绩效和心情，不影响游戏时间
  function maybeOfferOvertime(){
    if(state.secondsLeft !== 20) return;
    if(state.overtimeOfferedDay === state.day) return;
    state.overtimeOfferedDay = state.day;
    state.lockEventOrBoss = true;
    
    // 播放随机事件音效
    audioManager.playSFX('randomEvents');
    
    eventTitle.textContent = '加班安排';
    eventDesc.textContent = '还剩不多时间，要不要加班再冲一波？';
    opt1.textContent = '主动加班（周绩效+2封顶20，心情-5）';
    opt2.textContent = '普通加班（周绩效+2封顶20，心情-3）';
    opt1.onclick = () => {
      state.weeklyExtraPerf = Math.min(20, state.weeklyExtraPerf + 2);
      state.mood = clamp(state.mood - 5, 0, 100); // 主动加班心情-5
      showToast('主动加班：周额外绩效+2，心情-5', 'info');
      closeModal(); state.lockEventOrBoss = false; render();
    };
    opt2.onclick = () => {
      state.weeklyExtraPerf = Math.min(20, state.weeklyExtraPerf + 2);
      state.mood = clamp(state.mood - 3, 0, 100); // 普通加班心情-3
      showToast('普通加班：周额外绩效+2，心情-3', 'info');
      closeModal(); state.lockEventOrBoss = false; render();
    };
    openModal();
  }

  // 计时循环：每秒一次，按分钟点触发事件；摸鱼时累计心情与老板判定
  const tick = () => {
    if(state.gameEnded) return; // 游戏已结束，停止所有计时
    if(state.dayEnded) return; // 已结算则暂停计时
    if(document.getElementById('app')?.classList.contains('prestart')) return; // 未开始不计时
    if(state.pausedForEvent) return; // 事件期间暂停计时/摸鱼/老板
    state.secondsLeft -= 1;
    if(state.isFishing) {
      // 摸鱼每3秒 +1 心情
      state.fishAccumSec += 1; state.bossAccumSec += 1;
      if(state.fishAccumSec >= 3){ state.fishAccumSec -= 3; state.mood = clamp(state.mood + 1, 0, 100); }
      if(state.bossAccumSec >= 4){ state.bossAccumSec -= 4; triggerBoss(); }
    }

    const thirtySecondTick = Math.floor((ONE_DAY_SECONDS - state.secondsLeft) / 30);
    if(thirtySecondTick !== state.lastMinuteMark){
      state.lastMinuteMark = thirtySecondTick;
      state.lockEventOrBoss = false; // 新的30秒可以再次判定
      if(!state.lockEventOrBoss) maybeEvent(thirtySecondTick);
    }

    // 接近下班，给出加班选择（每日一次）
    maybeOfferOvertime();

    if(state.secondsLeft <= 0){ state.secondsLeft = 0; endOfDay(); }
    render();
  };
  setInterval(tick, 1000);

  // 开始游戏
  startBtn?.addEventListener('click', () => {
    const app = document.getElementById('app');
    const viewport = document.getElementById('viewport');
    if(!app || !viewport) return;
    
    // 播放开始游戏音效
    audioManager.playSFX('clicks');
    
    // 切换背景到游戏背景
    viewport.style.setProperty('--bg-image', 'url("img/background/background-01.png.png")');
    
    app.classList.remove('prestart');
    app.classList.add('started');
    viewport.classList.add('started'); // 让背景伪元素应用模糊
    startOverlay?.remove();
    
    // 开始播放BGM
    audioManager.playBGM('bgm01');
    
    render();
  });

  render();
})();


