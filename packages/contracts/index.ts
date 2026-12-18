import {DOCUMENT_MAX_BYTES} from './images.js';
import { z } from 'zod';
import { dateOnly } from '../date/index.js';
export const id = z.string().uuid();
export const recordDate = z.string().refine(v => { try { return dateOnly(v) === v; } catch { return false; } }, '日期格式应为 YYYY-MM-DD');
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export interface EditorNode { type: string; attrs?: Record<string, Json>; text?: string; marks?: { type: string; attrs?: Record<string, Json> }[]; content?: EditorNode[] }
export interface NodeConnections {calendar:boolean;records:boolean;calendarOverride:boolean|null;recordsOverride:boolean|null}
export interface TreeNode { createdAt?:string;planDate?:string|null;reportPending?:boolean; connections?:NodeConnections; id: string; parentId: string | null; kind: string; title: string; position: number; deletedAt: string | null; folder?: { view: string; prefixMode?:'none'|'date'|'custom'|'date-custom';prefixText?:string } | null }
export interface TimeEntryDTO { id: string; durationSeconds: number | null; rawText: string | null; note: string; startedAt: string | null; endedAt: string | null }
export interface TaskDTO {
  undoToken?: string; dailyDocumentId?: string | null; originalDate?: string | null; calendarOverride?: boolean | null; recordsOverride?: boolean | null;
  id: string; title: string; recordDate: string | null; scheduledStart: string | null; scheduledEnd: string | null;
  estimatedMinutes: number | null; estimatedRaw: string | null; completed: boolean | null;
  actualSeconds: number; hasRecordedTime: boolean; unparsedTimeEntryCount: number; timeEntryCount: number;
  reflectionComplete?:boolean; reflection: string | null; tags: { id: string; name: string }[]; habitId: string | null; linkedDocumentLabel: string | null;
  linkedDocumentId?: string | null; customValues: Record<string, Json>; version: number; directCalendar?: boolean; directRecords?: boolean; entries?: TimeEntryDTO[];
  /** 未删除的评论条数；只在列表接口上计算，用于行内讨论入口。 */
  commentCount?: number;
}
export type TimeSlotKind = 'normal' | 'sleep' | 'untracked' | 'plan';
export type TimeSlotTaskType = 'work' | 'done';
export interface TimeSlotTaskDTO { taskId: string; type: TimeSlotTaskType; title: string }
export interface TimeSlotDTO {
  id: string; date: string; hour: number; kind: TimeSlotKind; note: string;
  planTaskId: string | null; planTaskTitle: string | null; tasks: TimeSlotTaskDTO[];
}
export interface WeekSlotsDTO { start: string; end: string; slots: TimeSlotDTO[] }
export interface GroupDTO { id: string; nodeIdInEditor: string; calendarEnabled: boolean; recordsEnabled: boolean }
export interface TodayDTO { documentId:string|null;reason:'deleted'|'missing'|null;restoreNodeIds:string[] }
export interface HabitIssueDTO {habitId:string;title:string;taskId:string|null;kind:'moved'|'orphaned'|'unlinked'|'missing';date:string;executionDate:string|null;canRepair:boolean}
export interface DocumentDTO { nodeId: string; planDate: string | null; content: EditorNode; schemaVersion: number; version: number; includeHabits: boolean; calendarDefault: boolean; recordsDefault: boolean; groups: GroupDTO[]; tasks: TaskDTO[];habitIssues?:HabitIssueDTO[] }
export interface HabitDTO { id: string; title: string; kind: string; targetMinutes: number | null; enabled: boolean; activeFrom: string; activeUntil?:string|null; daysOfWeek?:number[]; tags: string[] }
export interface FieldDTO { id: string; name: string; type: string; options: string[] }
export interface TrashedTaskDTO { id: string; title: string; recordDate: string | null; deletedAt: string; documentTitle: string | null; documentInTrash: boolean }
export interface CommentDTO { id: string; authorId: string; authorName: string; rootId: string | null; replyToId: string | null; body: string; createdAt: string; deletedAt: string | null }
export interface UserDTO { id: string; name: string; email: string; timezone: string }
export interface CloudStatus {user:UserDTO|null;enabled:boolean;paused:boolean;pending:boolean;pendingRevocations:number;lastPublished:string|null;error:string|null}
export interface SharedSpaceBinding {workspaceId:string;revision:number;active:boolean;updatedAt:string}
export interface WorkspaceStatus {path:string;backupDirectory:string;lastBackup:string|null;error:string|null;unencrypted:true;sharingPaused:boolean}
export interface BootstrapDTO { cloudUser?:UserDTO|null;user: UserDTO; nodes: TreeNode[]; habits: HabitDTO[]; fields: FieldDTO[]; settings: { dailyPlanFolderId: string | null }; sharedWithMe: { ownerId: string; name: string }[] }
export const taskPatch = z.object({
  targetDocumentId: id.optional(), targetGroupId: id.optional(), targetPosition: z.number().int().nonnegative().optional(),
  clientMutationId: id.optional(), confirmClearDate: z.boolean().optional(),
  expectedVersion: z.number().int().positive(), title: z.string().max(10000).optional(), recordDate: recordDate.nullable().optional(),
  completed: z.boolean().nullable().optional(), estimatedMinutes: z.number().nonnegative().nullable().optional(), estimatedRaw: z.string().max(200).nullable().optional(),
  reflection: z.string().max(DOCUMENT_MAX_BYTES).refine(value=>new TextEncoder().encode(value).byteLength<=DOCUMENT_MAX_BYTES,'说明内容超过 10 MiB 限制').nullable().optional(),
  scheduledStart: z.iso.datetime().nullable().optional(), scheduledEnd: z.iso.datetime().nullable().optional(), linkedDocumentId: id.nullable().optional(),
  directCalendar: z.boolean().optional(), directRecords: z.boolean().optional(), tags: z.array(z.string().min(1).max(100)).max(50).optional(), customValues: z.record(z.string(), z.json()).optional()
}).strict();
export const IMPORT_LIMITS = { batch: 20, bytes: 10 * 1024 * 1024, unpacked: 50 * 1024 * 1024, jsonBytes: 12 * 1024 * 1024, timeout: 30000 };
export interface ImportFile { fileRef: string; name: string; size: number }
export interface ImportResult { clientImportId: string; fileRef: string; name: string; state: string; documentId?: string; error?: string; warnings?: string[] }
export interface Bridge {
  cloud: {status():Promise<CloudStatus>;sendCode(email:string):Promise<void>;verifyCode(email:string,otp:string):Promise<void>;start(takeover?:boolean,replaceCloud?:boolean):Promise<void>;sync():Promise<void>;spaces():Promise<{spaces:SharedSpaceBinding[];activeWorkspaceId:string|null}>;activate(workspaceId:string):Promise<void>;unbind(workspaceId:string):Promise<void>};
  workspace: {status():Promise<WorkspaceStatus>;backup():Promise<WorkspaceStatus>;exportBackup():Promise<boolean>;chooseBackupDirectory():Promise<WorkspaceStatus>;restore(replace?:boolean):Promise<boolean>};
  session(): Promise<UserDTO | null>;
  login(input: { email: string; password: string; name?: string; timezone: string; register: boolean }): Promise<UserDTO>;
  logout(): Promise<void>;
  request<T>(operation: Operation, input?: Record<string, unknown>): Promise<T>;
  draft: { read(id: string): Promise<{ content: EditorNode; version: number } | null>; write(id: string, value: { content: EditorNode; version: number }): Promise<void>; clear(id: string): Promise<void> };
  imports: { selectFiles(): Promise<ImportFile[]>; start(input: { fileRefs: string[]; targetFolderId: string | null; encoding?: string }): Promise<ImportResult[]>; status(): Promise<ImportResult[]>; retry(id: string, encoding?: string): Promise<ImportResult[]>; cancel(): Promise<void> };
  exportFile(format: 'json' | 'md' | 'csv', documentId?: string): Promise<boolean>;
  editClipboard(action:'copy'|'cut'|'paste'|'pastePlain'):Promise<void>;
}
export const operations = {
  cloudBootstrap:['GET','/cloud/bootstrap'],publisherState:['GET','/publisher'],bindPublisher:['POST','/publisher/bind'],publishSnapshot:['PUT','/publisher/snapshot'],
  activateSpace:['POST','/publisher/spaces/:workspaceId/activate'],unbindSpace:['DELETE','/publisher/spaces/:workspaceId'],
  restoreTask:['POST','/tasks/:id/restore'], undoTaskMutation:['POST','/task-mutations/:id/undo'],
  resolveToday:['POST','/today/resolve'],
  bootstrap: ['GET', '/bootstrap'], tree: ['GET', '/tree'], createNode: ['POST', '/nodes'], updateNode: ['PATCH', '/nodes/:id'], deleteNode: ['DELETE', '/nodes/:id'], restoreNode: ['POST', '/nodes/:id/restore'],
  documentPreview: ['GET', '/documents/:id/preview'], document: ['GET', '/documents/:id'], saveDocument: ['PUT', '/documents/:id/content'], ensureReports: ['POST', '/reports/ensure'], markReportRead: ['POST', '/documents/:id/read'], documentSettings: ['PATCH', '/documents/:id/settings'], duplicateDocument: ['POST', '/documents/:id/duplicate'], convertGroup: ['POST', '/documents/:id/convert-group'],
  folderSettings: ['PATCH', '/folders/:id/settings'],
  permanentlyDeleteNode: ['POST','/nodes/:id/permanently-delete'], trashTasks: ['GET','/trash/tasks'], permanentlyDeleteTask: ['DELETE','/trash/tasks/:id'], archivedFields: ['GET','/record-fields/archived'],
  habitMaintenance: ['POST','/habits/maintenance-document'],
  ensureDaily: ['POST', '/daily-plans/ensure'], ensureHabits: ['POST', '/documents/:id/habits/ensure'], repairHabit:['POST','/documents/:id/habits/:taskId/repair'], habitOccurrences: ['GET', '/habit-occurrences'], habits: ['GET', '/habits'], createHabit: ['POST', '/habits'], updateHabit: ['PATCH', '/habits/:id'], reorderHabits: ['POST', '/habits/reorder'], suppressHabit: ['POST', '/habit-occurrences/:id/suppress'], restoreHabit: ['POST', '/habit-occurrences/:id/restore'],
  taskOptions: ['GET', '/tasks'], referenceTask: ['POST', '/documents/:id/reference-task'], createTask: ['POST', '/tasks'], updateTask: ['PATCH', '/tasks/:id'], deleteTask: ['DELETE', '/tasks/:id'], task: ['GET', '/tasks/:id'], addTime: ['POST', '/tasks/:id/time-entries'], updateTime: ['PATCH', '/tasks/:id/time-entries/:entryId'], deleteTime: ['DELETE', '/tasks/:id/time-entries/:entryId'], manualDuration: ['PUT', '/tasks/:id/manual-duration'], manualTime: ['PUT', '/tasks/:id/time'],
  calendar: ['GET', '/calendar'], records: ['GET', '/records'], fields: ['GET', '/record-fields'], createField: ['POST', '/record-fields'], updateField: ['PATCH', '/record-fields/:id'], savePreference: ['PUT', '/view-preferences/:contextKey'], preference: ['GET', '/view-preferences/:contextKey'],
  tags: ['GET', '/tags'], createTag: ['POST', '/tags'], updateTag: ['PATCH', '/tags/:id'],
  shares: ['GET', '/shares'], share: ['POST', '/shares'], revokeShare: ['DELETE', '/shares/:id'], sharedFields: ['GET', '/shared/:ownerId/fields'], sharedRecords: ['GET', '/shared/:ownerId/records'], sharedTask: ['GET', '/shared/:ownerId/tasks/:id'],
  comments: ['GET', '/record-tasks/:id/comments'], comment: ['POST', '/record-tasks/:id/comments'], editComment: ['PATCH', '/comments/:id'], deleteComment: ['DELETE', '/comments/:id'], analytics: ['GET', '/analytics'], settings: ['PATCH', '/settings'],
  listTimeSlots: ['GET', '/time-slots'], listWeekSlots: ['GET', '/time-slots/week'], upsertTimeSlot: ['PUT', '/time-slots'], bulkTimeSlots: ['POST', '/time-slots/bulk'], deleteTimeSlot: ['DELETE', '/time-slots/:id'],
  importDocument: ['POST', '/imports/documents'], importReceipt: ['GET', '/imports/receipts/:id'], export: ['GET', '/export']
} as const;
export type Operation = keyof typeof operations;
