/* 周目存档（meta save）
 *
 * 这里存的不是「这一局的进度」，而是「跨周目留下来的一件事」：
 *   - 玩过几周目、上一局是什么结局、四年最好成绩
 *   - 上一局的最高属性（决定下一周目能继承哪些遗物）
 *   - 已经解锁过的隐藏事件
 *   - 上一局最后几个选择的摘要（因果面板的「上一周目回声」）
 *
 * 浏览器用 localStorage，小程序用 wx storage，单元测试可以注入自己的 store。
 */
const { CHARACTERS, LEGACY_OPTIONS, HIDDEN_EVENTS, CHAIN_EVENTS, semesterLabel } = require('../data/content');
const { decodeSeed, encodeSeed } = require('./random');
const { achievementById } = require('../data/achievements');

const META_KEY = 'qingwu-meta-v1';
const PROGRESS_KEY = 'qingwu-progress-v1';
const STAT_KEYS = ['knowledge', 'fitness', 'mood', 'social', 'practice'];
const TOTAL_HIDDEN = Object.keys(HIDDEN_EVENTS).reduce((sum, scene) => sum + HIDDEN_EVENTS[scene].length, 0);

let memoryStore = {};

function memoryBackend() {
  return {
    type: 'memory',
    get: key => (key in memoryStore ? memoryStore[key] : null),
    set: (key, value) => { memoryStore[key] = value; },
    remove: key => { delete memoryStore[key]; }
  };
}

function wxBackend() {
  return {
    type: 'wx',
    get: key => { try { return wx.getStorageSync(key) || null; } catch (error) { return null; } },
    set: (key, value) => { try { wx.setStorageSync(key, value); } catch (error) { /* 存不下就算了 */ } },
    remove: key => { try { wx.removeStorageSync(key); } catch (error) { /* ignore */ } }
  };
}

function localBackend() {
  return {
    type: 'local',
    get: key => {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch (error) { return null; }
    },
    set: (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* ignore */ } },
    remove: key => { try { localStorage.removeItem(key); } catch (error) { /* ignore */ } }
  };
}

function detectBackend() {
  if (typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function') return wxBackend();
  if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function') return localBackend();
  return memoryBackend();
}

function backend(store) { return store || detectBackend(); }

function emptyMeta() {
  return {
    version: 1,
    playthroughs: 0,                 // 已经走完的周目数
    runs: 0,                        // 开局次数（含没走完的）
    bestScore: 0,
    bestStats: { knowledge: 0, fitness: 0, mood: 0, social: 0, practice: 0 },
    endings: [],                    // 见过的结局 id
    hiddenEvents: [],               // 解锁过的隐藏事件 id
    achievements: [],               // 跨周目累计已解锁成就 id（元成就「图鉴完全体」靠它达成）
    lastEnding: null,               // { id, title, tag, score }
    lastLegacy: null,               // 上一次继承的遗物 id
    lastCharacter: null,
    lastChoiceLog: [],              // 上一局最后几个选择，给因果面板做回声
    updatedAt: 0
  };
}

// 计数类字段统一收成非负整数：脏存档里的负数 / NaN / 小数都不该带进周目判定
function toCount(value) {
  const num = Math.floor(Number(value));
  return Number.isFinite(num) && num > 0 ? num : 0;
}

// 成就 id 列表清洗：只保留真实存在过的成就且去重，顺序按原列表
function normalizeAchievementIds(value) {
  const result = [];
  (Array.isArray(value) ? value : []).forEach(id => {
    if (typeof id === 'string' && achievementById(id) && !result.includes(id)) result.push(id);
  });
  return result;
}

function normalize(raw) {
  const meta = emptyMeta();
  if (!raw || typeof raw !== 'object') return meta;
  meta.version = Number(raw.version) || 1;
  meta.playthroughs = toCount(raw.playthroughs);
  meta.runs = toCount(raw.runs);
  meta.bestScore = Math.min(100, toCount(raw.bestScore));
  STAT_KEYS.forEach(key => {
    const value = raw.bestStats ? Number(raw.bestStats[key]) : 0;
    meta.bestStats[key] = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  });
  meta.endings = Array.isArray(raw.endings) ? raw.endings.filter(id => typeof id === 'string') : [];
  meta.hiddenEvents = Array.isArray(raw.hiddenEvents) ? raw.hiddenEvents.filter(id => typeof id === 'string') : [];
  meta.achievements = normalizeAchievementIds(raw.achievements);
  meta.lastEnding = raw.lastEnding && typeof raw.lastEnding === 'object' ? raw.lastEnding : null;
  meta.lastLegacy = typeof raw.lastLegacy === 'string' ? raw.lastLegacy : null;
  meta.lastCharacter = typeof raw.lastCharacter === 'string' ? raw.lastCharacter : null;
  meta.lastChoiceLog = Array.isArray(raw.lastChoiceLog) ? raw.lastChoiceLog.slice(-8) : [];
  meta.updatedAt = Number(raw.updatedAt) || 0;
  return meta;
}

function readMeta(store) {
  let raw = null;
  try { raw = backend(store).get(META_KEY); } catch (error) { raw = null; }
  return normalize(raw);
}

function writeMeta(meta, store) {
  const next = normalize(meta);
  next.updatedAt = Date.now();
  try { backend(store).set(META_KEY, next); } catch (error) { /* ignore */ }
  return next;
}

function clearMeta(store) {
  try { backend(store).remove(META_KEY); } catch (error) { /* ignore */ }
  memoryStore = {};
}

// ——————————————————————————— 局内进度 ———————————————————————————

/* 「这一局还没玩完」的存档（progress save）
 *
 * meta 存的是跨周目留下来的东西，这里存的是「当前这一局走到哪儿了」：
 * 属性、好感、请求队列、延迟队列、考试进度都在里面。
 * 关掉页面、换个设备再回来，还能接着玩同一局。
 */

/** 读出这一局的进度；没有存档或存档坏了都返回 null */
function readProgress(store) {
  let raw = null;
  try { raw = backend(store).get(PROGRESS_KEY); } catch (error) { raw = null; }
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.seedCode !== 'string' || !raw.seedCode) return null;
  return raw;
}

/** 把这一局的进度存下来 */
function writeProgress(state, store) {
  if (!state || typeof state !== 'object') return null;
  try { backend(store).set(PROGRESS_KEY, state); } catch (error) { /* ignore */ }
  return state;
}

/** 清掉这一局的进度（重新开始 / 毕业之后） */
function clearProgress(store) {
  try { backend(store).remove(PROGRESS_KEY); } catch (error) { /* ignore */ }
}

/** 给界面用：这份存档能不能接着玩，以及接着玩的是哪一局 */
function progressSummary(state) {
  const raw = state && typeof state === 'object' ? state : null;
  if (!raw || typeof raw.seedCode !== 'string' || !raw.seedCode) return null;
  return {
    characterId: raw.characterId || null,
    seedCode: raw.seedCode,
    semester: raw.semester || 1,
    week: raw.week || 1
  };
}

// 一局走完（不论结局好坏）就把这一局的成绩并进存档
function recordRun(core, store) {
  const meta = readMeta(store);
  meta.playthroughs += 1;
  meta.runs += 1;
  if (core.ending) {
    meta.lastEnding = {
      id: core.ending.id, title: core.ending.title, tag: core.ending.tag, score: core.ending.score
    };
    meta.bestScore = Math.max(meta.bestScore, core.ending.score || 0);
    if (core.ending.id && !meta.endings.includes(core.ending.id)) meta.endings.push(core.ending.id);
  }
  STAT_KEYS.forEach(key => {
    meta.bestStats[key] = Math.max(meta.bestStats[key] || 0, core.stats[key] || 0);
  });
  (core.hiddenCleared || []).forEach(id => {
    if (!meta.hiddenEvents.includes(id)) meta.hiddenEvents.push(id);
  });
  // 成就跨周目累计：本局（含继承来的历史成就）全部并进 meta，下一周目继续沿用
  (core.achievements || []).forEach(id => {
    if (achievementById(id) && !meta.achievements.includes(id)) meta.achievements.push(id);
  });
  if (core.legacyId) meta.lastLegacy = core.legacyId;
  if (core.character) meta.lastCharacter = core.character.id;
  meta.lastChoiceLog = (core.choiceLog || []).slice(-6).map(entry => ({
    at: entry.at, title: entry.title, choice: entry.choice, type: entry.type
  }));
  return writeMeta(meta, store);
}

// 上一周目的成绩够不够格继承这一项
function isUnlocked(option, meta) {
  const unlock = option.unlock || {};
  if (unlock.playthrough && (meta.playthroughs || 0) < unlock.playthrough) return false;
  if (unlock.stat && (meta.bestStats[unlock.stat] || 0) < unlock.at) return false;
  return true;
}

// 继承选择 UI 要的列表：每项都带上「能不能选」和「为什么不能选」
function legacyOptions(meta) {
  return LEGACY_OPTIONS.map(option => {
    const unlocked = isUnlocked(option, meta);
    const best = option.unlock && option.unlock.stat ? meta.bestStats[option.unlock.stat] || 0 : null;
    return {
      ...option,
      unlocked,
      best,
      progressText: unlocked ? option.unlockText : `${option.unlockText}（当前 ${best === null ? 0 : best}）`
    };
  });
}

// 默认选中：上一局继承过的那件还在，就继续；否则选第一件能用的
function defaultLegacy(meta) {
  const options = legacyOptions(meta).filter(option => option.unlocked);
  if (!options.length) return null;
  if (meta.lastLegacy && options.some(option => option.id === meta.lastLegacy)) return meta.lastLegacy;
  return options[0].id;
}

function summary(meta) {
  return {
    playthroughs: meta.playthroughs || 0,
    bestScore: meta.bestScore || 0,
    endings: meta.endings.slice(),
    endingCount: meta.endings.length,
    hiddenCleared: meta.hiddenEvents.slice(),
    hiddenTotal: TOTAL_HIDDEN,
    achievements: meta.achievements.slice(),
    achievementCount: meta.achievements.length,
    lastEnding: meta.lastEnding,
    lastLegacy: meta.lastLegacy,
    lastChoiceLog: meta.lastChoiceLog.slice()
  };
}

/* ================= 当前对局存档（run save）=================
 *
 * 跨周目存档记录「留下了什么」，这里记录「这一局走到哪了」：
 * 种子、周次、属性、关系、因果日志、成就、甚至考试进行到第几题，
 * 都能随时存下来，关掉页面之后原样接上。
 *
 * 只保留一份（新存档覆盖旧档）。结局结算后自动清空，
 * 避免首页的「继续游戏」把玩家带回一局已经毕业的故事。
 */
const RUN_KEY = 'qingwu-run-v1';
const RUN_VERSION = 1;
const RUN_MAX_CHOICES = 120;
const RUN_MAX_LOG = 40;
// 四年时间轴的条数上限：结局页那条轨迹用，超过这个量就只留最近的一段
const RUN_MAX_TIMELINE = 200;
// 与 core.js 的 EXAM_QUESTION_MS 保持一致；单独写一份是为了避免 save/core 互相 require
const RUN_EXAM_MS = 30000;
// 同理，学期结构与 core.js 的 weeksPerSemester / maxSemesters 对齐。
// 这里只用于「把脏存档夹回合法区间」，改成常量是为了别再在四处各写一个 4 和 8。
const RUN_WEEKS_PER_SEMESTER = 4;
const RUN_MAX_SEMESTERS = 8;

function clampNum(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function intOr(value, fallback) {
  const num = Math.floor(Number(value));
  return Number.isFinite(num) ? num : fallback;
}

function stringList(value, limit) {
  if (!Array.isArray(value)) return [];
  const list = value.filter(item => typeof item === 'string');
  return limit ? list.slice(-limit) : list;
}

function cloneObjects(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(item => item && typeof item === 'object').map(item => JSON.parse(JSON.stringify(item)));
}

// 连锁事件 id 清洗：pendingChains 在引擎里是「连锁 id 的字符串数组」，
// 写档时必须原样保留这些字符串——当成对象克隆会把它们全部丢掉，
// 读档后已经到期、等你处理的连锁事件就凭空消失了（issue #44）。
// 只保留真实存在的连锁 id 并去重，脏 id 顺手过滤掉。
function normalizeChainIds(value) {
  const result = [];
  (Array.isArray(value) ? value : []).forEach(id => {
    if (typeof id === 'string' && CHAIN_EVENTS[id] && !result.includes(id)) result.push(id);
  });
  return result;
}

// 过程问答的作答进度清洗：key 是 "场景:任务序号"，值是「下一轮该答第几轮」。
// 存档里带着它，刷新后玩家才能从上次那一轮继续，而不是从头再刷一遍（issue #47）。
// 只保留正整数值，脏值丢掉。
function normalizeDialogueProgress(value) {
  const result = {};
  if (!value || typeof value !== 'object') return result;
  Object.keys(value).forEach(key => {
    const round = intOr(value[key], 0);
    if (round > 0) result[key] = round;
  });
  return result;
}

// 四年时间轴清洗：timeline 是结局页那条轨迹的素材，
// serialize() 会输出它、restore() 也会还原它，
// 但夹在中间的 normalizeRun 以前没写这个字段，读档后轨迹就清零了（issue #45）。
// 这里只保留引擎认得的字段，非法条目丢掉，超长的只留最近的一段。
function normalizeTimeline(value) {
  return cloneObjects(value).slice(-RUN_MAX_TIMELINE).map(item => ({
    type: typeof item.type === 'string' ? item.type : 'plain',
    title: typeof item.title === 'string' ? item.title : '',
    detail: typeof item.detail === 'string' ? item.detail : '',
    tone: typeof item.tone === 'string' ? item.tone : 'plain',
    semester: Math.max(1, Math.min(RUN_MAX_SEMESTERS, intOr(item.semester, 1))),
    week: Math.max(1, Math.min(RUN_WEEKS_PER_SEMESTER, intOr(item.week, 1))),
    absoluteWeek: Math.max(1, intOr(item.absoluteWeek, 1))
  }));
}

function sanitizeStats(raw, fallback) {
  const stats = {};
  STAT_KEYS.forEach(key => {
    stats[key] = Math.round(clampNum(raw && raw[key], 0, 100, fallback[key] || 0));
  });
  return stats;
}

// 存档时可能正好停在某一题上：题目、已答选项和剩余时间都要留下，
// 但计时器统一恢复成「暂停」——读档后重新开始计时，不能把离线时间算进去。
function sanitizeExam(state) {
  const empty = { currentExam: null, examAnswers: [], examTimeouts: 0, examTimer: null, examStartEnergy: null };
  const questions = state.currentExam;
  if (!Array.isArray(questions) || !questions.length) return empty;
  const valid = questions.every(q => q && typeof q.question === 'string'
    && Array.isArray(q.options) && q.options.length === 4
    && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4);
  if (!valid) return empty;

  const answers = Array.isArray(state.examAnswers)
    ? state.examAnswers.filter(a => Number.isInteger(a) && a >= -1 && a < 4).slice(0, questions.length)
    : [];
  // 题已经答完但还没结算：这类半截状态不还原，退回「考试周待开考」，避免读档卡死
  if (answers.length >= questions.length) return empty;

  const timer = state.examTimer && typeof state.examTimer === 'object'
    ? { remaining: Math.round(clampNum(state.examTimer.remaining, 0, RUN_EXAM_MS, RUN_EXAM_MS)), running: false, lastAt: 0 }
    : { remaining: RUN_EXAM_MS, running: false, lastAt: 0 };
  const timeouts = Math.max(0, Math.min(answers.filter(a => a === -1).length, intOr(state.examTimeouts, 0)));
  return {
    currentExam: questions.map(q => ({ ...q, options: q.options.slice() })),
    examAnswers: answers,
    examTimeouts: timeouts,
    examTimer: timer,
    examStartEnergy: state.examStartEnergy === null || state.examStartEnergy === undefined
      ? null : Math.round(clampNum(state.examStartEnergy, 0, 100, 82))
  };
}

// 把任意来源的存档清洗成可信的一局：结构性损坏（缺角色 / 缺种子 / 缺进度）判为无效，
// 数值越界则夹回合法区间。返回 null 表示「这份存档不能继续」。
function normalizeRun(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const version = Number(raw.version);
  if (Number.isFinite(version) && version > RUN_VERSION) return null; // 未来版本的档不硬读
  const state = raw.state;
  if (!state || typeof state !== 'object') return null;

  const character = CHARACTERS.find(item => item.id === state.characterId);
  if (!character) return null;
  const seed = decodeSeed(state.seedCode);
  if (seed === null) return null;
  if (state.ending) return null; // 已经毕业的一局不作为「继续游戏」

  const semester = intOr(state.semester, NaN);
  if (!Number.isFinite(semester) || semester < 1 || semester > RUN_MAX_SEMESTERS) return null;
  // 第 RUN_WEEKS_PER_SEMESTER + 1 周就是期末周，允许停在那里
  const week = Math.max(1, Math.min(RUN_WEEKS_PER_SEMESTER + 1, intOr(state.week, 1)));

  const achievements = [];
  stringList(state.achievements).forEach(id => {
    if (achievementById(id) && !achievements.includes(id)) achievements.push(id);
  });
  const achievementLog = cloneObjects(state.achievementLog).filter(item => achievements.includes(item.id));
  // 待弹出的成就飘条队列：只保留确实已解锁且不重复的成就 id
  const pendingAchievements = [];
  stringList(state.pendingAchievements).forEach(id => {
    if (achievementById(id) && achievements.includes(id) && !pendingAchievements.includes(id)) pendingAchievements.push(id);
  });

  const choiceLog = cloneObjects(state.choiceLog).slice(-RUN_MAX_CHOICES).map(item => ({
    ...item,
    effects: item.effects && typeof item.effects === 'object' ? { ...item.effects } : {},
    consequences: Array.isArray(item.consequences) ? cloneObjects(item.consequences) : []
  }));

  const visited = {};
  if (state.visited && typeof state.visited === 'object') {
    Object.keys(state.visited).forEach(key => {
      const times = intOr(state.visited[key], 0);
      if (times > 0) visited[key] = times;
    });
  }

  const absoluteWeek = Math.max(
    (semester - 1) * RUN_WEEKS_PER_SEMESTER + Math.min(week, RUN_WEEKS_PER_SEMESTER),
    intOr(state.absoluteWeek, 1)
  );

  const normalizedState = {
    characterId: character.id,
    stats: sanitizeStats(state.stats, character.stats),
    energy: Math.round(clampNum(state.energy, 0, 100, 82)),
    semester,
    week,
    completed: stringList(state.completed),
    visited,
    examScores: Array.isArray(state.examScores) ? state.examScores.map(score => Math.round(clampNum(score, 0, 100, 0))) : [],
    log: stringList(state.log, RUN_MAX_LOG),
    affinity: state.affinity && typeof state.affinity === 'object' ? { ...state.affinity } : {},
    requests: cloneObjects(state.requests),
    resolvedRequests: stringList(state.resolvedRequests),
    triggers: cloneObjects(state.triggers),
    pendingChains: normalizeChainIds(state.pendingChains),
    absoluteWeek,
    choiceLog,
    choiceSeq: Math.max(intOr(state.choiceSeq, 0), choiceLog.length),
    seedCode: encodeSeed(seed),
    rngState: intOr(state.rngState, 0) >>> 0,
    // 四年时间轴：结局页那条轨迹的素材，随当前对局存档一起保存与恢复（issue #45）
    timeline: normalizeTimeline(state.timeline),
    // 过程问答的作答进度：刷新后从上次那一轮继续（issue #47）
    dialogueProgress: normalizeDialogueProgress(state.dialogueProgress),
    playthrough: Math.max(1, intOr(state.playthrough, 1)),
    legacyId: typeof state.legacyId === 'string' ? state.legacyId : null,
    legacyEnergyBonus: Math.round(clampNum(state.legacyEnergyBonus, 0, 20, 0)),
    hiddenCleared: stringList(state.hiddenCleared),
    achievements,
    achievementLog,
    pendingAchievements,
    energyLowReached: !!state.energyLowReached,
    bestExamScore: Math.round(clampNum(state.bestExamScore, 0, 100, 0)),
    perfectExams: Math.max(0, intOr(state.perfectExams, 0)),
    calmExams: Math.max(0, intOr(state.calmExams, 0)),
    perfectScoreExams: Math.max(0, intOr(state.perfectScoreExams, 0)),
    minExamScore: state.minExamScore === null || state.minExamScore === undefined
      ? null : Math.round(clampNum(state.minExamScore, 0, 100, 100)),
    burnedExams: Math.max(0, intOr(state.burnedExams, 0)),
    ending: null
  };
  Object.assign(normalizedState, sanitizeExam(state));

  return {
    version: RUN_VERSION,
    savedAt: Math.max(0, intOr(raw.savedAt, 0)),
    characterId: character.id,
    characterName: character.name,
    seedCode: normalizedState.seedCode,
    semester,
    semesterName: semesterLabel(semester),
    week,
    playthrough: normalizedState.playthrough,
    legacyId: normalizedState.legacyId,
    stats: normalizedState.stats,
    energy: normalizedState.energy,
    achievements,
    choiceLog,
    completed: normalizedState.completed,
    hiddenCleared: normalizedState.hiddenCleared,
    savedAtText: formatSavedAt(raw.savedAt),
    state: normalizedState
  };
}

function pad2(value) { return String(value).padStart(2, '0'); }

// 首页只显示一句人话：刚刚 / 几分钟前 / 今天 HH:MM / 昨天 / 某月某日
function formatSavedAt(timestamp, now = Date.now()) {
  const time = Number(timestamp);
  if (!Number.isFinite(time) || time <= 0) return '保存时间未知';
  const diff = Math.max(0, now - time);
  if (diff < 60 * 1000) return '刚刚保存';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前保存`;
  const date = new Date(time);
  const sameDay = date.toDateString() === new Date(now).toDateString();
  const clock = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  if (sameDay) return `今天 ${clock} 保存`;
  const yesterday = new Date(now - 24 * 60 * 60 * 1000);
  if (date.toDateString() === yesterday.toDateString()) return `昨天 ${clock} 保存`;
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${clock} 保存`;
}

function saveRun(core, store) {
  if (!core || !core.character) return null;
  if (core.ending) { clearRun(store); return null; } // 毕业即清档
  let state = null;
  try { state = core.serialize(); } catch (error) { return null; }
  const run = normalizeRun({ version: RUN_VERSION, savedAt: Date.now(), state });
  if (!run) return null;
  try { backend(store).set(RUN_KEY, run); } catch (error) { /* 存不下就算了 */ }
  return run;
}

function readRun(store) {
  let raw = null;
  try { raw = backend(store).get(RUN_KEY); } catch (error) { raw = null; }
  return normalizeRun(raw);
}

function clearRun(store) {
  try { backend(store).remove(RUN_KEY); } catch (error) { /* ignore */ }
}

function hasRun(store) { return !!readRun(store); }

// 继续游戏入口要展示的信息（不把整份 state 丢给 UI）
function describeRun(run) {
  if (!run) return null;
  const legacy = run.legacyId ? LEGACY_OPTIONS.find(item => item.id === run.legacyId) : null;
  return {
    characterName: run.characterName,
    semesterName: run.semesterName,
    week: run.week,
    weekText: run.week > RUN_WEEKS_PER_SEMESTER ? '期末周' : `第 ${run.week} / ${RUN_WEEKS_PER_SEMESTER} 周`,
    playthrough: run.playthrough,
    achievementCount: run.achievements.length,
    choiceCount: run.choiceLog.length,
    completedCount: run.completed.length,
    legacyName: legacy ? legacy.name : '',
    savedAt: run.savedAt,
    savedAtText: run.savedAtText
  };
}

module.exports = {
  // 两套并存：progress 是「续上一局」早期实现，run 是后来的完整存档；
  // 页面与测试两边都在用，导出缺一个就会 runtime 报 undefined。
  META_KEY, PROGRESS_KEY, RUN_KEY, RUN_VERSION, RUN_MAX_CHOICES, TOTAL_HIDDEN, STAT_KEYS,
  emptyMeta, normalize, readMeta, writeMeta, clearMeta, recordRun,
  isUnlocked, legacyOptions, defaultLegacy, summary, detectBackend,
  readProgress, writeProgress, clearProgress, progressSummary,
  normalizeRun, saveRun, readRun, clearRun, hasRun, describeRun, formatSavedAt
};
