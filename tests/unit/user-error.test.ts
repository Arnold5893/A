import {expect,it} from 'vitest';
import {userFacingError} from '../../packages/contracts/user-error.js';
it('保留用户可理解的原因，去除 IPC 包装与诊断码',()=>{
 expect(userFacingError(new Error("Error invoking remote method 'a-desktop': Error: NOT_FOUND: 事项不存在或无权访问"))).toBe('事项不存在或无权访问');
 expect(userFacingError('共享服务暂时不可用 (503)')).toBe('共享服务暂时不可用');
 expect(userFacingError('TypeError: fetch failed')).toBe('暂时无法连接服务，请检查网络后重试');
 expect(userFacingError('SQLITE_CORRUPT: database disk image is malformed')).toBe('本地数据文件可能已损坏，请在设置 → 工作区从最近的备份恢复');
 expect(userFacingError('no such column: main.PublishedSpace.id')).toContain('本地数据结构与当前版本不一致');
 expect(userFacingError('SQLITE_BUSY: database is locked')).toContain('被其他操作占用');
});
