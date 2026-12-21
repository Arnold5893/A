import type { UpdateState } from '../../../../packages/contracts/index.js';
import { userFacingError } from '../../../../packages/contracts/user-error.js';

export interface UpdateVersionInfo { version?: string | null }
export interface UpdateControllerOptions {
  currentVersion: string;
  supported: boolean;
  disabledReason?: string | null;
  initialDelayMs?: number;
  checkIntervalMs?: number;
  now?: () => Date;
  log?: (message: string) => void;
}

/**
 * 自动更新的状态机。electron-updater 负责下载/启动安装器，这里只负责把事件
 * 归纳成设置页可显示的状态，并分开保护手动和自动检查的重入。
 */
export class UpdateController {
  private readonly stateValue: UpdateState;
  private readonly initialDelayMs: number;
  private readonly checkIntervalMs: number;
  private readonly now: () => Date;
  private readonly log: (message: string) => void;
  private check: (() => Promise<unknown>) | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private started = false;

  constructor(options: UpdateControllerOptions) {
    this.initialDelayMs = options.initialDelayMs ?? 15000;
    this.checkIntervalMs = options.checkIntervalMs ?? 4 * 60 * 60 * 1000;
    this.now = options.now ?? (() => new Date());
    this.log = options.log ?? (() => {});
    this.stateValue = {
      phase: options.supported ? 'idle' : 'disabled',
      currentVersion: options.currentVersion,
      availableVersion: null,
      progressPercent: null,
      error: null,
      lastCheckedAt: null,
      disabledReason: options.supported ? null : options.disabledReason ?? '自动更新不可用。',
    };
  }

  /** 注入真正调用 electron-updater 的检查函数；测试可关闭定时器。 */
  start(check: () => Promise<unknown>, options: { schedule?: boolean } = {}) {
    this.check = check;
    if (this.stateValue.phase === 'disabled' || this.started) return;
    this.started = true;
    this.log('自动更新已启用');
    if (options.schedule === false) return;
    const initial = setTimeout(() => this.requestCheck(), this.initialDelayMs);
    const interval = setInterval(() => this.requestCheck(), this.checkIntervalMs);
    initial.unref?.();
    interval.unref?.();
    this.timers = [initial, interval];
  }

  stop() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
    this.started = false;
  }

  status(): UpdateState {
    return { ...this.stateValue };
  }

  isReady() {
    return this.stateValue.phase === 'ready';
  }

  requestCheck(): UpdateState {
    if (this.stateValue.phase === 'disabled' || !this.check) return this.status();
    if (['checking', 'downloading', 'ready'].includes(this.stateValue.phase)) return this.status();
    this.stateValue.phase = 'checking';
    this.stateValue.error = null;
    this.log('开始检查更新');
    void this.runCheck();
    return this.status();
  }

  private async runCheck() {
    try {
      await this.check?.();
      // 极少数实现可能只在 Promise 结束时才给出结果；不要让界面永久停在“正在检查”。
      if (this.stateValue.phase === 'checking') {
        this.stateValue.phase = 'idle';
        this.stateValue.lastCheckedAt = this.now().toISOString();
      }
    } catch (error) {
      // electron-updater 也会对同一次失败发出 error 事件；事件已记录时不要重复写日志。
      if (this.stateValue.phase !== 'error') this.fail(error);
    }
  }

  checking() {
    if (this.stateValue.phase === 'disabled') return;
    this.stateValue.phase = 'checking';
    this.stateValue.error = null;
  }

  available(info: UpdateVersionInfo) {
    if (this.stateValue.phase === 'disabled') return;
    const version = typeof info.version === 'string' && info.version ? info.version : this.stateValue.availableVersion;
    this.stateValue.phase = 'downloading';
    this.stateValue.availableVersion = version;
    this.stateValue.progressPercent = 0;
    this.stateValue.lastCheckedAt = this.now().toISOString();
    this.stateValue.error = null;
    this.log(`发现新版本 ${version ?? 'unknown'}`);
  }

  notAvailable() {
    if (this.stateValue.phase === 'disabled') return;
    this.stateValue.phase = 'idle';
    this.stateValue.availableVersion = null;
    this.stateValue.progressPercent = null;
    this.stateValue.error = null;
    this.stateValue.lastCheckedAt = this.now().toISOString();
    this.log('当前已是最新版本');
  }

  progress(percent: number) {
    if (this.stateValue.phase === 'disabled') return;
    this.stateValue.phase = 'downloading';
    this.stateValue.progressPercent = Math.max(0, Math.min(100, Math.round(percent)));
  }

  downloaded(info: UpdateVersionInfo) {
    if (this.stateValue.phase === 'disabled') return;
    const version = typeof info.version === 'string' && info.version ? info.version : this.stateValue.availableVersion;
    this.stateValue.phase = 'ready';
    this.stateValue.availableVersion = version;
    this.stateValue.progressPercent = 100;
    this.stateValue.error = null;
    this.log(`更新已下载 ${version ?? 'unknown'}`);
  }

  fail(error: unknown) {
    if (this.stateValue.phase === 'disabled') return;
    const message = error instanceof Error ? error.message : String(error);
    this.stateValue.phase = 'error';
    this.stateValue.error = userFacingError(message) || '检查更新失败';
    this.stateValue.progressPercent = null;
    this.stateValue.lastCheckedAt = this.now().toISOString();
    // 更新错误通常带完整的 HTTP 响应头；日志只保留首行，避免 updates.log 被重复响应撑大。
    this.log(`更新失败：${message.split(/\r?\n/)[0].slice(0,500)}`);
  }
}
