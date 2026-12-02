/* 情绪反馈：只把「这个选项带来了什么」翻译成 NPC 的即时反应。
 *
 * 这一层是纯展示：不写回属性、好感、周次，也不参与任何结算，
 * 所以引擎与存档都不需要认识它。两端（小程序 / 网页）共用同一份判定，
 * 保证同一个选项在两边显示同一种情绪、同一句台词。
 */

// 三类表情：赞同 / 迟疑 / 失望
const EMOTION_KEYS = ['approve', 'hesitate', 'disappoint'];

const EMOTIONS = {
  approve: { key: 'approve', label: '赞同', icon: '好', tone: '#5f8a6b', soft: '#e8f0e3' },
  hesitate: { key: 'hesitate', label: '迟疑', icon: '疑', tone: '#a9884f', soft: '#f6eedb' },
  disappoint: { key: 'disappoint', label: '失望', icon: '叹', tone: '#a9715b', soft: '#f6e6de' }
};

/* ============ 判定规则 ============
 * 把选项效果折算成一个「关系温度」分数：
 *   人缘 ×2      最直接的关系信号
 *   心态 ×1      对方能感到你的情绪
 *   实践 ×0.8    一起把事做成
 *   学识 / 体魄 ×0.4
 *   精力 ×-0.5   正数是「退开休息」，负数是「愿意投入」
 *   好感 ×1.5    关系事件里最明确的态度
 *
 * 分数 >= 6  → 赞同
 * 分数 <= -4 → 失望
 * 其余       → 迟疑
 *
 * 三道边界（6 / -4，以及恰好落在边界上的取等）都在 tests/emotion.test.js 里钉住。
 */
const APPROVE_AT = 6;
const DISAPPOINT_AT = -4;

const WEIGHTS = { social: 2, mood: 1, practice: 0.8, knowledge: 0.4, fitness: 0.4, energy: -0.5 };
const AFFINITY_WEIGHT = 1.5;

/* 不同场景的选项，效果量级差得很远：
 * 过程问答每轮只 ±1，最终选择动辄 ±8，所以按比例放大后再套同一组阈值。
 * 连锁事件是「事情找上门」，起点本就带着压力，整体下移 2 分。 */
const CONTEXT_TUNING = {
  quest: { scale: 1, offset: 0 },
  dialogue: { scale: 6, offset: 0 },
  request: { scale: 1, offset: 0 },
  chain: { scale: 1, offset: -2 }
};

const STAT_LABELS = { knowledge: '学识', fitness: '体魄', mood: '心态', social: '人缘', practice: '实践', energy: '精力' };
// 数值一样大时，先报更能说明关系的那一项
const STAT_ORDER = ['social', 'mood', 'practice', 'knowledge', 'fitness', 'energy'];

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function round2(value) { return Math.round(value * 100) / 100; }

// 气泡里的强弱标记：1~2 一个、3~5 两个、6+ 三个。用实心三角，小字号下比 ↑↓ 更好认
function arrowOf(value) {
  const number = toNumber(value);
  if (!number) return '·';
  const steps = Math.abs(number) >= 6 ? 3 : Math.abs(number) >= 3 ? 2 : 1;
  return (number > 0 ? '▲' : '▼').repeat(steps);
}

/* 关系温度：纯函数，同一个选项永远得到同一个分数 */
function emotionScore(effects, options = {}) {
  const source = effects && typeof effects === 'object' ? effects : {};
  const tuning = CONTEXT_TUNING[options.context] || CONTEXT_TUNING.quest;
  let raw = 0;
  Object.keys(WEIGHTS).forEach(key => { raw += toNumber(source[key]) * WEIGHTS[key]; });
  raw += toNumber(options.affinity) * AFFINITY_WEIGHT;
  return round2(raw * tuning.scale + tuning.offset);
}

function classify(score) {
  if (score >= APPROVE_AT) return 'approve';
  if (score <= DISAPPOINT_AT) return 'disappoint';
  return 'hesitate';
}

/* 气泡里那行「情绪来源」，也完全由选项效果拼出来 */
function emotionReason(effects, affinity) {
  const parts = [];
  if (toNumber(affinity)) parts.push(`好感 ${toNumber(affinity) > 0 ? '+' : ''}${toNumber(affinity)}`);
  const list = STAT_ORDER
    .map(key => ({ key, value: toNumber(effects && effects[key]) }))
    .filter(item => item.value !== 0)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || STAT_ORDER.indexOf(a.key) - STAT_ORDER.indexOf(b.key));
  list.slice(0, 2).forEach(item => parts.push(`${STAT_LABELS[item.key]} ${arrowOf(item.value)}`));
  return parts.join(' · ') || '这个选项没有改变任何数值';
}

/* ============ 每个角色的三句反应 ============
 * 同一类情绪，不同的人有不同的说法：学长的克制、教练的直接、室友的松弛，
 * 都写在台词里，而不是共用一句「对方赞同了你」。 */
const SPEAKER_REACTIONS = {
  周予安: {
    approve: { line: '嗯，这样很好。你比我想的更清楚。', note: '他松了口气，把便签往你这边推了推。' },
    hesitate: { line: '……嗯，你是这么想的。', note: '他看了你一会儿，把便签收回了一半。' },
    disappoint: { line: '原来你是这么想的。没关系，我自己来就好。', note: '他把文献收回书包，动作比平时慢了一点。' }
  },
  许老师: {
    approve: { line: '这个回答，我愿意多问一句。', note: '她合上点名册，眼里有一点笑意。' },
    hesitate: { line: '我听见了。不过我还想再听你往下说一层。', note: '她没有评价，只是把粉笔放回了讲台。' },
    disappoint: { line: '……好，我知道了。下课后来办公室一趟。', note: '教室安静得能听见粉笔落下的声音。' }
  },
  唐果: {
    approve: { line: '对！就该这样！我就知道找你没错！', note: '他一下子从椅子上弹了起来。' },
    hesitate: { line: '呃……行吧？你随时可以反悔。', note: '他挠了挠头，把示波器转回自己面前。' },
    disappoint: { line: '啊……好吧。那我自己再想想。', note: '他声音低下去，手指停在键盘上。' }
  },
  阿岚: {
    approve: { line: '嗯……我觉得你说得对。', note: '她抬起头，眼睛亮了一下。' },
    hesitate: { line: '那个……是我说错什么了吗？', note: '她低下头，指尖绕着餐盘边缘。' },
    disappoint: { line: '哦……没事的。我一个人也可以的。', note: '她笑了笑，那个笑有点用力。' }
  },
  宋小满: {
    approve: { line: '行啊你，这事办得漂亮。', note: '她拍了下你的肩，笑得很大声。' },
    hesitate: { line: '你这语气……我怎么听着有点悬呢？', note: '她挑了挑眉，把水杯放下了。' },
    disappoint: { line: '行吧，当我没问。', note: '她翻了个身，把被子拉过头顶。' }
  },
  陆教练: {
    approve: { line: '很好。就按这个节奏，别停。', note: '他点了点头，把秒表按了下去。' },
    hesitate: { line: '先别急。想清楚再动。', note: '他放慢脚步，等你把话说完。' },
    disappoint: { line: '……跑步和做人一样，怕的就是这种态度。', note: '他没再看你，转身走回跑道边。' }
  },
  顾星野: {
    approve: { line: '我就知道你会这么选。换我，也会这么做。', note: '他把笔往你这边一推，笑意藏不住。' },
    hesitate: { line: '这个答案，我暂时没法接。再给我一个理由？', note: '他敲了敲桌面，等你补完后半句。' },
    disappoint: { line: '……那这件事，我另找人吧。', note: '他合上流程表，语气客气得有点远。' }
  },
  未来的自己: {
    approve: { line: '信里写的那句话，你刚才真的做到了。', note: '湖面很静，像有人轻轻应了一声。' },
    hesitate: { line: '你还有半句话没说出口吧？风都听见了。', note: '长椅另一头的影子没有动。' },
    disappoint: { line: '没关系。这一页，下次再写。', note: '风把纸角吹起来，又落下。' }
  },
  湖边信使: {
    approve: { line: '收下吧，这封信本来就是写给现在的你。', note: '他把信推过来，没有多解释。' },
    hesitate: { line: '你确定要现在拆开它吗？', note: '他的手停在半空，等你点头。' },
    disappoint: { line: '信我先替你收着。等你准备好了再来。', note: '他把信放回口袋，转身走向湖边。' }
  },
  沈老师: {
    approve: { line: '谢谢你愿意说这些。剩下的，我们一起想办法。', note: '她把茶又往你面前推了推。' },
    hesitate: { line: '我不催你。但你要知道，我在这儿。', note: '她没有追问，只是把考勤记录合上了。' },
    disappoint: { line: '那就好。下次别等我问。', note: '门在你身后合上，声音很轻。' }
  },
  妈妈: {
    approve: { line: '你怎么不早说。这周末回家，我给你炖汤。', note: '电话那头的声音一下子软了下来。' },
    hesitate: { line: '……你是不是还有话没讲完？', note: '那边沉默了几秒，等你开口。' },
    disappoint: { line: '哦，那你忙吧。', note: '电话挂得很快，屏幕暗下去，映出你自己的脸。' }
  }
};

const DEFAULT_REACTION = {
  approve: { line: '对方点了点头，神色松了下来。', note: '你能感觉到，这句话被好好接住了。' },
  hesitate: { line: '对方没有立刻接话，似乎在等你把话说完。', note: '空气里留着一小段没有填满的空白。' },
  disappoint: { line: '对方沉默了一会儿，把视线移开了。', note: '有些话没说出口，但意思已经到了。' }
};

function reactionOf(speaker) {
  return SPEAKER_REACTIONS[speaker] || DEFAULT_REACTION;
}

/* 主入口：给一个选项（带 effects / affinity / chain），返回气泡要显示的全部内容。
 * 上下文：{ speaker, context: quest | dialogue | request | chain, affinity } */
function resolveEmotion(choice, options = {}) {
  const effects = choice && choice.effects && typeof choice.effects === 'object' ? choice.effects : {};
  const affinity = choice && choice.affinity !== undefined ? choice.affinity : options.affinity;
  const context = options.context || 'quest';
  const score = emotionScore(effects, { affinity, context });
  // 带连锁后果的选项（比如翘课）无论数值多好看，对方都会失望
  const key = choice && choice.chain ? 'disappoint' : classify(score);
  const meta = EMOTIONS[key];
  const reaction = reactionOf(options.speaker)[key];
  return {
    key,
    label: meta.label,
    icon: meta.icon,
    tone: meta.tone,
    soft: meta.soft,
    speaker: options.speaker || '',
    initial: (options.speaker || '对').charAt(0),
    line: reaction.line,
    note: reaction.note,
    reason: emotionReason(effects, affinity),
    score
  };
}

module.exports = {
  EMOTION_KEYS, EMOTIONS, APPROVE_AT, DISAPPOINT_AT, CONTEXT_TUNING,
  SPEAKER_REACTIONS, DEFAULT_REACTION,
  emotionScore, classify, emotionReason, arrowOf, resolveEmotion
};
