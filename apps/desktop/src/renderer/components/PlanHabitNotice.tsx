import {useState} from 'react';
import type {HabitIssueDTO} from '../../../../../packages/contracts/index.js';
import {userFacingError} from '../../../../../packages/contracts/user-error.js';
import {Modal} from './ui';
export function PlanHabitNotice({issues,repair}:{issues:HabitIssueDTO[];repair:(taskId:string)=>Promise<void>}){
 const [selected,setSelected]=useState<HabitIssueDTO|null>(null),[pending,setPending]=useState(false),[error,setError]=useState('');
 if(!issues.length)return null;
 return <><section className="habit-issues" aria-label="习惯连接提示"><h3>习惯连接提示</h3>{issues.map(issue=><div className="habit-issue" key={issue.habitId} role={issue.canRepair||issue.kind==='missing'?'alert':'status'}><div><strong>{issue.title}</strong><p>{issue.kind==='moved'?issue.executionDate?`已改期至 ${issue.executionDate}，本页不重复生成。`:'已移出每日计划，本页不重复生成。':issue.kind==='orphaned'?`原记录${issue.executionDate?'位于 '+issue.executionDate:''}，承接计划已失效或日期不一致，未自动重复生成。`:issue.kind==='unlinked'?'原习惯记录存在，但与本计划的连接不完整。':'原习惯事项缺失，请核对备份；未自动新建替代记录。'}</p></div>{issue.canRepair&&issue.taskId&&<button type="button" className="button" onClick={()=>{setError('');setSelected(issue);}}>恢复到 {issue.date}</button>}</div>)}</section>
 <Modal open={!!selected} onOpenChange={open=>{if(!open&&!pending)setSelected(null);}} title="恢复习惯连接？" size="compact"><p className="cloud-confirm-copy">将“{selected?.title}”的原记录恢复到 {selected?.date}，并连接到当前计划。原完成状态、用时和评论保留，不重复创建习惯，也不会恢复已删除的习惯。</p>{error&&<p className="error" role="alert">{error}</p>}<footer className="modal-footer"><button className="button" disabled={pending} onClick={()=>setSelected(null)}>取消</button><button className="button primary" disabled={pending} onClick={()=>{if(!selected?.taskId)return;setPending(true);void repair(selected.taskId).then(()=>setSelected(null)).catch(e=>setError(userFacingError(e))).finally(()=>setPending(false));}}>{pending?'恢复中…':'恢复连接'}</button></footer></Modal></>;
}
