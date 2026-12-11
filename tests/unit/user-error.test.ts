import {expect,it} from 'vitest';
import {userFacingError} from '../../packages/contracts/user-error.js';
it('保留用户可理解的原因，去除 IPC 包装与诊断码',()=>{
 expect(userFacingError(new Error("Error invoking remote method 'a-desktop': Error: NOT_FOUND: 事项不存在或无权访问"))).toBe('事项不存在或无权访问');
 expect(userFacingError('共享服务暂时不可用 (503)')).toBe('共享服务暂时不可用');
 expect(userFacingError('TypeError: fetch failed')).toBe('暂时无法连接服务，请检查网络后重试');
 expect(userFacingError('SQLITE_CORRUPT: database disk image is malformed')).toBe('操作未完成，请稍后重试');
});
