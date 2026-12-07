import { expect, it } from 'vitest';
import type { EditorNode } from '../../packages/contracts/index.js';
import { preparePlanSave, hasPlanDraft, planReferences } from '../../apps/desktop/src/renderer/features/editor/plan-drafts';
it('本机保留空输入及有效草稿，网络仅提交有效事项且保留稳定身份和版本',()=>{
 const content:EditorNode={type:'doc',content:[{type:'recordGroup',content:[{type:'taskReference',attrs:{taskId:'empty',draftTitle:' '}},{type:'taskReference',attrs:{taskId:'new',draftTitle:'新事项'}},{type:'taskReference',attrs:{taskId:'existing',draftTitle:'改名',draftVersion:4}}]}]};
 const prepared=preparePlanSave(content,new Set(['existing']));expect(prepared.incomplete).toBe(false);expect([...planReferences(prepared.content)]).toEqual(['new','existing']);expect(prepared.titles.get('existing')).toBe('改名');expect(prepared.content.content![0].content![1].attrs?.draftVersion).toBe(4);expect(planReferences(content).has('empty')).toBe(true);expect(hasPlanDraft(content)).toBe(true);
});
it('清空已有名称暂缓保存，避免把改名误当作删除或空任务',()=>{
 const content:EditorNode={type:'doc',content:[{type:'recordGroup',content:[{type:'taskReference',attrs:{taskId:'existing',draftTitle:''}}]}]};
 expect(preparePlanSave(content,new Set(['existing'])).incomplete).toBe(true);expect(hasPlanDraft({type:'doc'})).toBe(false);
});
