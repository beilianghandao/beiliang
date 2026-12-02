const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { EVENTS, NPCS, REQUESTS, CHAIN_EVENTS } = require('../miniprogram/data/content');
const {
  EMOTION_KEYS, EMOTIONS, APPROVE_AT, DISAPPOINT_AT, CONTEXT_TUNING,
  SPEAKER_REACTIONS, DEFAULT_REACTION,
  emotionScore, classify, emotionReason, resolveEmotion
} = require('../miniprogram/data/emotion');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); }
  catch (error) { console.error(`✗ ${name}`); throw error; }
}

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// —— 三类表情的定义 ——
test('情绪系统恰好提供赞同、迟疑、失望三类表情', () => {
  assert.deepStrictEqual(EMOTION_KEYS, ['approve', 'hesitate', 'disappoint']);
  EMOTION_KEYS.forEach(key => {
    const meta = EMOTIONS[key];
    assert.ok(meta && meta.label && meta.icon && meta.tone && meta.soft, key);
  });
  assert.strictEqual(EMOTIONS.approve.label, '赞同');
  assert.strictEqual(EMOTIONS.hesitate.label, '迟疑');
  assert.strictEqual(EMOTIONS.disappoint.label, '失望');
});

// —— 边界：分数恰好落在阈值、阈值上下 0.01 ——
test('情绪边界：6 分是赞同，5.99 分回到迟疑', () => {
  assert.strictEqual(APPROVE_AT, 6);
  assert.strictEqual(emotionScore({ social: 3 }), 6);
  assert.strictEqual(classify(6), 'approve');
  assert.strictEqual(emotionScore({ social: 2.995 }), 5.99);
  assert.strictEqual(classify(5.99), 'hesitate');
});

test('情绪边界：-4 分是失望，-3.99 分仍是迟疑', () => {
  assert.strictEqual(DISAPPOINT_AT, -4);
  assert.strictEqual(emotionScore({ mood: -4 }), -4);
  assert.strictEqual(classify(-4), 'disappoint');
  assert.strictEqual(emotionScore({ mood: -3.99 }), -3.99);
  assert.strictEqual(classify(-3.99), 'hesitate');
});

test('情绪边界：0 分、空效果、缺失选项都落在迟疑，不会报错', () => {
  assert.strictEqual(emotionScore({}), 0);
  assert.strictEqual(classify(0), 'hesitate');
  const none = resolveEmotion(undefined, { speaker: '周予安', context: 'quest' });
  assert.strictEqual(none.key, 'hesitate');
  assert.ok(none.line && none.note && none.reason);
  assert.strictEqual(resolveEmotion(null, {}).key, 'hesitate');
});

test('情绪边界：非法数值按 0 处理，数字字符串按数值处理', () => {
  assert.strictEqual(emotionScore({ social: 'abc' }), 0);
  assert.strictEqual(emotionScore({ social: NaN }), 0);
  assert.strictEqual(emotionScore({ social: '3' }), 6);
  assert.strictEqual(emotionScore({ social: Infinity }), 0);
});

test('情绪边界：极端值一定落在两端，不会越界成第四种情绪', () => {
  assert.strictEqual(resolveEmotion({ effects: { social: 999 } }, {}).key, 'approve');
  assert.strictEqual(resolveEmotion({ effects: { social: -999 } }, {}).key, 'disappoint');
});

// —— 规则：场景量级、连锁压力、好感、连锁后果 ——
test('过程问答按 1/6 量级放大后套用同一组阈值', () => {
  assert.strictEqual(CONTEXT_TUNING.dialogue.scale, 6);
  const listen = resolveEmotion({ effects: { mood: 1 } }, { context: 'dialogue' });
  const sortOut = resolveEmotion({ effects: { practice: 1 } }, { context: 'dialogue' });
  assert.strictEqual(listen.key, 'approve');
  assert.strictEqual(sortOut.key, 'hesitate');
});

test('连锁事件起点下移 2 分：-2 分即到失望边界', () => {
  assert.strictEqual(CONTEXT_TUNING.chain.offset, -2);
  assert.strictEqual(emotionScore({ mood: -2 }, { context: 'chain' }), -4);
  assert.strictEqual(resolveEmotion({ effects: { mood: -2 } }, { context: 'chain' }).key, 'disappoint');
  assert.strictEqual(resolveEmotion({ effects: { mood: 2 } }, { context: 'chain' }).key, 'hesitate');
});

test('好感 ±4 正好压在两端的边界上', () => {
  assert.strictEqual(emotionScore({}, { affinity: 4 }), 6);
  assert.strictEqual(resolveEmotion({ effects: {}, affinity: 4 }, { context: 'request' }).key, 'approve');
  assert.strictEqual(emotionScore({}, { affinity: -4 }), -6);
  assert.strictEqual(resolveEmotion({ effects: {}, affinity: -4 }, { context: 'request' }).key, 'disappoint');
});

test('带连锁后果的选项，无论数值多好都显示失望', () => {
  const skipped = resolveEmotion({ effects: { social: 8, mood: 8 }, chain: { event: 'roll-call' } }, { context: 'quest' });
  assert.ok(skipped.score > APPROVE_AT, '数值本身是偏正面的');
  assert.strictEqual(skipped.key, 'disappoint');
});

test('同一个选项永远得到同一种情绪（可复现）', () => {
  const choice = { effects: { practice: 5, social: 5, energy: -10 } };
  const first = resolveEmotion(choice, { speaker: '唐果', context: 'quest' });
  for (let i = 0; i < 5; i++) {
    const again = resolveEmotion(choice, { speaker: '唐果', context: 'quest' });
    assert.strictEqual(again.key, first.key);
    assert.strictEqual(again.line, first.line);
    assert.strictEqual(again.score, first.score);
  }
});

// —— 气泡文字 ——
test('气泡里的「情绪来源」由选项效果拼出，最多两条属性', () => {
  assert.strictEqual(emotionReason({ social: 6, knowledge: 3 }), '人缘 ▲▲▲ · 学识 ▲▲');
  assert.strictEqual(emotionReason({ social: 1, mood: 1, knowledge: 1 }), '人缘 ▲ · 心态 ▲');
  assert.strictEqual(emotionReason({}, null), '这个选项没有改变任何数值');
  assert.strictEqual(emotionReason({}, -5), '好感 -5');
});

test('每个角色的三类反应都齐全，而且不是同一句话', () => {
  const speakers = Object.keys(SPEAKER_REACTIONS);
  assert.ok(speakers.length >= 8);
  const seen = new Set();
  speakers.forEach(name => {
    EMOTION_KEYS.forEach(key => {
      const reaction = SPEAKER_REACTIONS[name][key];
      assert.ok(reaction && reaction.line && reaction.note, `${name}:${key}`);
      assert.ok(!seen.has(reaction.line), `${name}:${key} 与其他角色重复`);
      seen.add(reaction.line);
    });
  });
  EMOTION_KEYS.forEach(key => {
    assert.ok(DEFAULT_REACTION[key] && DEFAULT_REACTION[key].line, key);
  });
});

test('八个场景的主角和 11 位说话人都有专属台词', () => {
  const expected = NPCS.map(npc => npc.name).concat(['沈老师', '妈妈']);
  expected.forEach(name => {
    assert.ok(SPEAKER_REACTIONS[name], `${name} 缺少情绪台词`);
    EMOTION_KEYS.forEach(key => assert.ok(SPEAKER_REACTIONS[name][key].line, `${name}:${key}`));
  });
});

test('未知说话人退回通用反应，不会出现空气泡', () => {
  const result = resolveEmotion({ effects: { social: 6 } }, { speaker: '路人甲', context: 'quest' });
  assert.strictEqual(result.speaker, '路人甲');
  assert.strictEqual(result.line, DEFAULT_REACTION.approve.line);
  assert.ok(result.note && result.reason);
});

// —— 全量内容覆盖：三类情绪在真实剧情里都出现过 ——
test('全部剧情选项都能生成气泡，且三类情绪都有实际触发', () => {
  const counts = { approve: 0, hesitate: 0, disappoint: 0 };
  const collect = (choice, options) => {
    const result = resolveEmotion(choice, options);
    assert.ok(EMOTION_KEYS.includes(result.key));
    assert.ok(result.line && result.note && result.reason, JSON.stringify(choice));
    counts[result.key] += 1;
  };
  Object.keys(EVENTS).forEach(sceneId => {
    const scene = EVENTS[sceneId];
    scene.quests.forEach(quest => {
      quest.choices.forEach(choice => collect(choice, { speaker: scene.speaker, context: 'quest' }));
      (quest.rounds || []).forEach(round => {
        round.choices.forEach(choice => collect(choice, { speaker: scene.speaker, context: 'dialogue' }));
      });
    });
  });
  REQUESTS.forEach(request => request.choices.forEach(choice => collect(choice, { speaker: request.title, context: 'request', affinity: choice.affinity })));
  Object.values(CHAIN_EVENTS).forEach(event => event.choices.forEach(choice => collect(choice, { speaker: event.speaker, context: 'chain' })));
  assert.ok(counts.approve > 0, '没有任何选项触发赞同');
  assert.ok(counts.hesitate > 0, '没有任何选项触发迟疑');
  assert.ok(counts.disappoint > 0, '没有任何选项触发失望');
  assert.ok(counts.approve + counts.hesitate + counts.disappoint > 100);
});

// —— 双端一致 ——
test('双端样式统一：两个样式文件用同一组类名与配色', () => {
  const web = read('web/styles.css');
  const wxss = read('miniprogram/pages/game/game.wxss');
  ['.emotion-bubble', '.emo-approve', '.emo-hesitate', '.emo-disappoint', '.emotion-face', '.emotion-line', '.emotion-tail'].forEach(selector => {
    assert.ok(web.includes(selector), `web/styles.css 缺少 ${selector}`);
    assert.ok(wxss.includes(selector), `game.wxss 缺少 ${selector}`);
  });
  ['#f1f6ec', '#fbf3e3', '#faf0ea', '#cfdcc4', '#e6d8ba', '#e6cdc1'].forEach(color => {
    assert.ok(web.includes(color), `web 缺少配色 ${color}`);
    assert.ok(wxss.includes(color), `wxss 缺少配色 ${color}`);
  });
});

test('双端界面都调用了同一份情绪判定', () => {
  assert.ok(read('web/app.js').includes('CampusRequire(\'emotion\')'));
  assert.ok(read('web/app.js').includes('resolveEmotion('));
  assert.ok(read('miniprogram/pages/game/game.js').includes("require('../../data/emotion')"));
  assert.ok(read('miniprogram/pages/game/game.js').includes('resolveEmotion('));
  assert.ok(read('miniprogram/pages/game/game.wxml').includes('emotion-bubble'));
  assert.ok(read('web/app.js').includes('emotionBubble('));
});

console.log(`\nAll ${passed} emotion tests passed.`);
