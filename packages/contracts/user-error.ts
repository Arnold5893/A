/** Keep transport wrappers and diagnostic codes out of user-facing messages. */
export function userFacingError(error:unknown):string {
 let message=typeof error==='string'?error:error instanceof Error?error.message:'';
 message=message.replace(/^(?:Error invoking remote method ['"][^'"]+['"]:\s*)+/i,'').replace(/^(?:(?:Error|TypeError|ApiError):\s*)+/,'').replace(/^(?:\[?[A-Z][A-Z_\d]+\]?\s*:\s*)+/,'').trim();
 message=message.replace(/\s*\((?:HTTP\s*)?\d{3}\)/g,'').split('\n')[0].trim();
 if(/fetch failed|failed to fetch|ECONN|ENOTFOUND|ETIMEDOUT|ERR_NETWORK|network|timed? ?out/i.test(message))return '暂时无法连接服务，请检查网络后重试';
 if(/permission denied|forbidden|unauthorized/i.test(message))return '暂时无法访问，请确认登录状态和访问权限';
 // 本地库结构落后于代码时，原始信息是英文的 no such column；旧实现把它压成「操作未完成」，
 // 用户既不知道原因也不知道该做什么。这里给出可执行的出路。
 if(/no such (?:column|table)|has no column named|table .* does not exist/i.test(message))return '本地数据结构与当前版本不一致，请重启应用完成升级；若仍失败，请在设置 → 工作区新建空白空间';
 if(/SQLITE_BUSY|database is locked/i.test(message))return '本地数据正被其他操作占用，请稍后重试';
 if(/database disk image is malformed|database corruption/i.test(message))return '本地数据文件可能已损坏，请在设置 → 工作区从最近的备份恢复';
 return /[\u3400-\u9fff]/.test(message)?message:'操作未完成，请稍后重试';
}
