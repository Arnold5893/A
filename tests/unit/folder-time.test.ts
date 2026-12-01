import { describe, expect, it } from 'vitest';
import type { TreeNode } from '../../packages/contracts/index.js';
import { documentDate, groupDocuments } from '../../apps/desktop/src/renderer/features/views/folder-time.js';
const document=(id:string,planDate:string|null,createdAt='2026-12-01T00:00:00Z'):TreeNode=>({id,parentId:'folder',kind:'document',title:id,position:0,deletedAt:null,createdAt,planDate});
describe('每日计划虚拟时间分组',()=>{
 it('计划日期优先，普通文档仅使用创建日期及时区，不猜标题',()=>{
  const old={...document('2026-12-01 假标题','2025-11-29'),updatedAt:'2026-12-01T12:00:00Z'};
  expect(documentDate(old,'Asia/Shanghai')).toBe('2025-11-29');
  expect(documentDate(document('2020-01-01',null,'2026-01-01T01:00:00Z'),'America/Los_Angeles')).toBe('2025-12-31');
 });
 it('只生成有内容的年月，按真实日期倒序，同一天文档不合并',()=>{
  const result=groupDocuments([document('29','2026-11-29'),document('30','2026-11-30'),document('30b','2026-11-30'),document('old','2024-07-01')],'Asia/Shanghai');
  expect(result.years.map(year=>year.key)).toEqual(['2026','2024']);expect(result.years[0].months.map(month=>month.key)).toEqual(['2026-11']);
  expect(result.documents.map(item=>item.node.id)).toEqual(['30','30b','29','old']);
 });
 it('搜索和日期筛选真实生效，归组不更改父目录或连接',()=>{
  const nodes=[{...document('学习','2026-11-30'),connections:{calendar:true,records:false,calendarOverride:null,recordsOverride:null}},document('日报','2026-12-01')];const original=structuredClone(nodes);
  expect(groupDocuments(nodes,'Asia/Shanghai','学习','2026-11-30','2026-11-30').documents.map(item=>item.node.id)).toEqual(['学习']);
  expect(groupDocuments(nodes,'Asia/Shanghai','','2026-12-02','2026-12-01').documents).toEqual([]);expect(nodes).toEqual(original);
 });
 it('日期元数据不可用时独立保留，不擅自当作今天',()=>{
  const node={...document('无日期',null),createdAt:undefined};const result=groupDocuments([node],'Asia/Shanghai');expect(result.years).toEqual([]);expect(result.undated.map(item=>item.node.id)).toEqual(['无日期']);
 });
});
