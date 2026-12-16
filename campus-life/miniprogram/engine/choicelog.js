const { semesterLabel, statName } = require('../data/content');

// 把引擎记录的选择日志整理成两端共用的展示数据：最新的一次排在最前。
// 浏览器预览和小程序都消费这份数据，保证两边看到的选择回顾完全一致。
function buildChoiceLogView(entries) {
  return (entries || []).slice().reverse().map((entry, index) => ({
    id: `${entry.sceneId}-${entry.semester}-${entry.week}-${index}`,
    semester: entry.semester,
    semesterName: semesterLabel(entry.semester),
    week: entry.week,
    sceneId: entry.sceneId,
    sceneName: entry.sceneName,
    questTitle: entry.questTitle,
    choiceText: entry.choiceText,
    repeat: !!entry.repeat,
    repeatLabel: entry.repeat ? '重复体验 · 收益递减' : '首次体验',
    effects: Object.keys(entry.effects || {}).map(key => ({
      key,
      name: statName(key),
      value: entry.effects[key]
    }))
  }));
}

// 按学期分组：组内仍是「最新在前」，组间按学期从新到旧。
// 选择日志面板用这份结构渲染「学期标题 + 该学期记录」，不再是一整条平铺列表。
function groupChoiceLogBySemester(entries) {
  const groups = [];
  const indexBySemester = {};
  buildChoiceLogView(entries).forEach(item => {
    if (!(item.semester in indexBySemester)) {
      indexBySemester[item.semester] = groups.length;
      groups.push({ semester: item.semester, semesterName: item.semesterName, entries: [] });
    }
    groups[indexBySemester[item.semester]].entries.push(item);
  });
  return groups;
}

module.exports = { buildChoiceLogView, groupChoiceLogBySemester };
