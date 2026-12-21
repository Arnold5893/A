import { describe, expect, it } from 'vitest';
import { nextTaskLinePrefix, parseTaskLine, planTaskLineInfo, planTaskSourceLine, replacePlanTaskTitle } from '../../packages/editor/task-line.js';

describe('单行任务/列表语法', () => {
  it('识别任务前缀、标题和行尾锚点，标题空时也保留复选框', () => {
    expect(parseTaskLine('- [ ] test ^t=id')).toMatchObject({
      marker: '-',
      markerKind: 'bullet',
      title: 'test',
      titleFrom: 6,
      titleTo: 10,
      anchor: { taskId: 'id', from: 11, to: 16 },
      hasListMarker: true,
      hasCheckbox: true,
      hasAnchor: true
    });
    expect(parseTaskLine('- [ ]  ^t=id')).toMatchObject({
      title: '',
      titleFrom: 6,
      titleTo: 6,
      titleGap: ' ',
      anchor: { taskId: 'id', from: 7, to: 12 },
      hasCheckbox: true
    });
    expect(parseTaskLine('- [ ] ^t=id')).toMatchObject({
      title: '',
      titleFrom: 5,
      titleTo: 5,
      titleGap: ' ',
      anchor: { taskId: 'id', from: 6, to: 11 },
      hasCheckbox: true
    });
    expect(parseTaskLine('- [ ]1')).toMatchObject({ title: '1', titleFrom: 5, hasCheckbox: true });
    expect(parseTaskLine('- [ ]')).toMatchObject({ title: '', titleFrom: 5, prefixEnd: 5, hasCheckbox: true });
    expect(parseTaskLine('- [ ] ')).toMatchObject({ title: '', titleFrom: 6, prefixEnd: 6, hasCheckbox: true });
  });

  it('复选框后不要求空白，列表/有序任务序号也能识别', () => {
    expect(parseTaskLine('- [ ]test')).toMatchObject({ title: 'test', titleFrom: 5 });
    expect(planTaskLineInfo('- [ ] ')).toMatchObject({ taskId: null, title: '', hasCheckbox: true, hasListMarker: true });
    expect(planTaskLineInfo('- [ ]  ^t=id')).toMatchObject({ taskId: 'id', title: '', checked: false, hasCheckbox: true });
    expect(planTaskLineInfo('1. [x] 已完成')).toMatchObject({ title: '已完成', checked: true, hasCheckbox: true });
    expect(planTaskLineInfo('- 普通项')).toMatchObject({ title: '普通项', hasCheckbox: false, hasListMarker: true });
    expect(planTaskLineInfo('1) 普通项')).toMatchObject({ title: '普通项', hasCheckbox: false, hasListMarker: true });
  });

  it('普通行与缺失复选框的旧锚点行仍能解析标题', () => {
    expect(planTaskSourceLine('test ^t=id')).toMatchObject({ taskId: 'id', title: 'test', hasCheckbox: false, hasListMarker: false });
    expect(planTaskSourceLine('- test ^t=id')).toMatchObject({ taskId: 'id', title: 'test', hasCheckbox: false, hasListMarker: true });
    expect(planTaskSourceLine('- [ ] test^t=id')).toBeNull();
    expect(parseTaskLine('- [ ] test^t=id')).toMatchObject({ title: 'test^t=id', hasAnchor: false });
  });

  it('续行前缀使用同一份解析结果，有序任务也递增编号', () => {
    expect(nextTaskLinePrefix(parseTaskLine('- [ ] 1')!)).toBe('- [ ] ');
    expect(nextTaskLinePrefix(parseTaskLine('- [ ]')!)).toBe('- [ ] ');
    expect(nextTaskLinePrefix(parseTaskLine('1. [ ] 任务')!)).toBe('2. [ ] ');
    expect(nextTaskLinePrefix(parseTaskLine('9) [x] 任务')!)).toBe('10) [ ] ');
    expect(nextTaskLinePrefix(parseTaskLine('- 普通项')!)).toBe('- ');
    expect(nextTaskLinePrefix(parseTaskLine('**普通段落**')!)).toBeNull();
  });

  it('回写标题保留身份、完成状态和编号，并修复丢失的复选框', () => {
    expect(replacePlanTaskTitle(planTaskSourceLine('- [ ] 旧标题 ^t=id')!, '新标题')).toBe('- [ ] 新标题 ^t=id');
    expect(replacePlanTaskTitle(planTaskSourceLine('- [x] 旧标题 ^t=id')!, '')).toBe('- [x]  ^t=id');
    expect(replacePlanTaskTitle(planTaskSourceLine('1. 旧标题 ^t=id')!, '新标题')).toBe('1. [ ] 新标题 ^t=id');
    expect(replacePlanTaskTitle(planTaskSourceLine('- 旧标题 ^t=id')!, '新标题')).toBe('- [ ] 新标题 ^t=id');
    expect(replacePlanTaskTitle(planTaskSourceLine('旧标题 ^t=id')!, '新标题')).toBe('- [ ] 新标题 ^t=id');
    expect(replacePlanTaskTitle(planTaskSourceLine('- [ ] 行一<br/>行二 ^t=id')!, '甲\n乙')).toBe('- [ ] 甲<br/>乙 ^t=id');
  });
});
