/** Keep transport wrappers and diagnostic codes out of user-facing messages. */
export function userFacingError(error:unknown):string {
 let message=typeof error==='string'?error:error instanceof Error?error.message:'';
 message=message.replace(/^(?:Error invoking remote method ['"][^'"]+['"]:\s*)+/i,'').replace(/^(?:(?:Error|TypeError|ApiError):\s*)+/,'').replace(/^(?:\[?[A-Z][A-Z_\d]+\]?\s*:\s*)+/,'').trim();
 message=message.replace(/\s*\((?:HTTP\s*)?\d{3}\)/g,'').split('\n')[0].trim();
 if(/fetch failed|failed to fetch|ECONN|ENOTFOUND|ETIMEDOUT|ERR_NETWORK|network|timed? ?out/i.test(message))return '暂时无法连接服务，请检查网络后重试';
 if(/permission denied|forbidden|unauthorized/i.test(message))return '暂时无法访问，请确认登录状态和访问权限';
 return /[\u3400-\u9fff]/.test(message)?message:'操作未完成，请稍后重试';
}
