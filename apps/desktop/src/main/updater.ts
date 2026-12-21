import { app } from 'electron';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import electronUpdater from 'electron-updater';
import { UpdateController } from './update-controller.js';

const { autoUpdater } = electronUpdater;

/**
 * 桌面自动更新只在打包后的 Windows x64 安装版启用。服务端共享、开发模式和
 * 其他平台仍使用各自的手动发布路径。
 */
export class DesktopUpdater {
  readonly controller: UpdateController;
  private readonly enabled: boolean;
  private logChain: Promise<void> = Promise.resolve();

  constructor() {
    const disabledReason = !app.isPackaged
      ? '开发环境不检查更新。'
      : process.platform !== 'win32' || process.arch !== 'x64'
        ? '自动更新仅支持 Windows x64 安装版。'
        : process.env.A_DISABLE_UPDATE === '1'
          ? '自动更新已在测试中禁用。'
          : null;
    this.enabled = disabledReason === null;
    this.controller = new UpdateController({
      currentVersion: app.getVersion(),
      supported: this.enabled,
      disabledReason,
      log: message => this.log(message),
    });
    if (!this.enabled) { this.log(`自动更新未启用：${disabledReason}`); return; }
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.on('checking-for-update', () => this.controller.checking());
    autoUpdater.on('update-available', info => this.controller.available({ version: info.version }));
    autoUpdater.on('update-not-available', () => this.controller.notAvailable());
    autoUpdater.on('download-progress', progress => this.controller.progress(progress.percent));
    autoUpdater.on('update-downloaded', info => this.controller.downloaded({ version: info.version }));
    autoUpdater.on('update-cancelled', info => this.log(`更新已取消：${info.version}`));
    autoUpdater.on('error', error => this.controller.fail(error));
  }

  start() {
    if (!this.enabled) return;
    this.controller.start(() => autoUpdater.checkForUpdates());
  }

  status() {
    return this.controller.status();
  }

  check() {
    return this.controller.requestCheck();
  }

  /** 在本地空间关闭之后启动安装器；正常退出安装由 electron-updater 的 quit 钩子完成。 */
  installNow(forceRunAfter: boolean) {
    if (!this.enabled || !this.controller.isReady()) return false;
    autoUpdater.quitAndInstall(true, forceRunAfter);
    return true;
  }

  /** 关闭流程发现未保存内容、用户仍坚持退出时，不让这一次退出安装更新。 */
  preventInstallOnQuit() {
    autoUpdater.autoInstallOnAppQuit = false;
  }

  private log(message: string) {
    const line = `${new Date().toISOString()} ${message}\n`;
    this.logChain = this.logChain.then(async () => {
      try {
        await mkdir(app.getPath('userData'), { recursive: true });
        await appendFile(join(app.getPath('userData'), 'updates.log'), line, 'utf8');
      } catch { /* 日志失败不能影响更新流程 */ }
    });
  }
}
