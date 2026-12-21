import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function readPackageVersion(url: URL) {
  try {
    const value = JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as { version?: unknown };
    return typeof value.version === 'string' ? value.version : null;
  } catch {
    return null;
  }
}

// 源码运行（apps/api/src）和编译产物运行（dist/api/apps/api/src）的相对层级不同。
// 服务端发布版本始终从同一份根 package.json 读取，避免 /api/ready 再维护一个手写版本。
function resolveVersion() {
  return process.env.APP_VERSION?.trim()
    || readPackageVersion(new URL('../../../package.json', import.meta.url))
    || readPackageVersion(new URL('../../../../../package.json', import.meta.url))
    || '0.0.0-unknown';
}

export const API_VERSION = resolveVersion();
