# 本地优先、共享登录：官方资料核对

核对日期：2026-12-06。范围：Obsidian 的本地/同步/发布边界、轻量登录选择、Electron 认证入口，以及服务器准备对认证的影响。仅引用官方文档、标准组织资料与上游官方版本源码。未读取 `.env`，未改业务代码，未执行部署或购买。

## 结论与产品边界

底层需求是“个人使用时独立、离线、免账号；主动共享时才使用云端身份和权限”。因此，先确定本地数据所有权和共享语义，比先替换登录方式更重要。以下为基于资料的设计建议，不代表仓库已经实现：

1. 普通启动直接打开本地工作区；断网、退出账号、认证服务不可用时，本地查看、编辑、保存仍可用。
2. 用户主动点击“发布/共享/协作”时，才选择服务器并登录。首次登录不自动上传整个工作区。
3. 区分“发布选中内容给别人看”“邀请别人编辑”“个人多设备同步”。三者权限、数据模型、冲突处理和服务成本不同。
4. 只读访客可用可撤销分享链接免登录；创建、管理、撤销链接的所有者需要身份。编辑协作者需要稳定身份与成员权限。
5. 用户已确认首版主要面向中国大陆用户，且共享记录在联网后自动更新。建议邮箱 OTP 作为首次注册/恢复入口，Passkey 作为后续快捷登录；Google 不作为默认入口，GitHub 仅在目标用户确有账号时作为可选项。这里的优先级是根据本产品受众与恢复复杂度作出的建议，不是网络可达性的保证。

## Obsidian 可借鉴的机制

- Vault 是本地文件系统目录，笔记为 Markdown 文本，其他编辑器和文件管理器也可操作；本地元数据缓存可重建。这支持“原始数据可独立读取、索引是派生物”的设计思路，并不意味着本项目必须改用 Markdown。[Obsidian 数据存储](https://help.obsidian.md/Files+and+folders/How+Obsidian+stores+data)
- Sync 是在设备之间私有同步笔记的附加服务，也有共享 vault 协作；Publish 是把用户选定笔记托管为网站。不能把发布一份网页等同于双向同步或多人实时编辑。[Obsidian Sync](https://help.obsidian.md/Obsidian+Sync/Introduction+to+Obsidian+Sync)、[Obsidian Publish](https://help.obsidian.md/Obsidian+Publish/Introduction+to+Obsidian+Publish)
- Obsidian 警示多个同步工具同时作用于同一 vault 可能冲突。本项目的推论：同一份共享数据应有明确写入协议、版本和冲突规则，不能让本地数据库同步与另一条云端写入链各自决定最终值。[Obsidian Sync](https://help.obsidian.md/Obsidian+Sync/Introduction+to+Obsidian+Sync)

## 轻量登录选择

下表的成本/体验评价为工程判断；未核验商业套餐和价格，不作采购建议。“无逐次邮件/短信发送”不代表整体运营免费。

| 方式 | 体验和适用人群 | 成本、隐私和恢复边界 | 官方依据 |
| --- | --- | --- | --- |
| 邮箱 Magic Link | 无密码，点邮件完成；跨浏览器/跨设备打开时需要正确接回发起登录的桌面流程 | 要邮件发送服务、投递治理、限流和过期处理；依赖邮箱控制权；平台仍处理邮箱 | [Magic Link](https://better-auth.com/docs/plugins/magic-link) |
| 邮箱 OTP | 无密码，把验证码填回桌面；比链接更容易保持原始桌面操作上下文 | 同样要邮件投递；需要重发、尝试次数与过期控制；邮箱失效仍有恢复问题 | [Email OTP](https://better-auth.com/docs/plugins/email-otp) |
| GitHub OAuth | 已有 GitHub 且浏览器已登录的开发者操作少；普通用户未必有账号 | 不用自发登录邮件，但依赖第三方可达性、账号状态和应用配置；会接收授权范围内的用户信息/邮箱；恢复首先依赖 GitHub | [Better Auth GitHub](https://better-auth.com/docs/authentication/github)、[GitHub scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps) |
| Google OAuth | 对已有 Google 账号的用户方便；目标地区和网络环境应实际验证 | 要配置 OAuth 项目和精确回调；第三方故障/账号限制会影响登录；只申请所需范围，不把通讯录/云盘权限混入登录 | [Better Auth Google](https://better-auth.com/docs/authentication/google)、[Google 桌面 OAuth](https://developers.google.com/identity/protocols/oauth2/native-app) |
| Passkey | 用设备解锁、PIN 或安全密钥登录；不要求用户记住密码 | 无逐次邮件/短信发送；需要域名、HTTPS、WebAuthn 服务端校验和凭据管理；生物信息不交给网站；设备丢失、密码管理器迁移与恢复须专门设计 | [W3C WebAuthn](https://www.w3.org/TR/webauthn-3/)、[FIDO Passkeys](https://fidoalliance.org/passkeys/) |
| 用户名 + 密码 | 无第三方账号时可用，但需记忆和找回 | 自己承担密码存储、猜测防护、泄露响应和找回；Better Auth 的 username 插件是在 email/password 上增加用户名登录，默认注册示例仍需要邮箱，不能据此宣称已免邮箱 | [Username](https://better-auth.com/docs/plugins/username) |
| 手机短信验证码 | 对熟悉手机号登录的人直观 | 应用需接短信发送；要关注发送费用、滥发、号码更换/回收、隐私和运营商依赖；NIST 对 PSTN 带外认证列为受限方式并提示 SIM 更换/携号转网风险，不能因“无密码”就认定更安全 | [Better Auth Phone Number](https://better-auth.com/docs/plugins/phone-number)、[NIST SP800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html) |
| 访客分享链接 | 接收者点开即看，适合低摩擦只读分享 | 这是持链接者获权，不是证明访客身份；链接被转发/泄漏即可扩大访问；需随机令牌、撤销、可选过期、访问范围与日志脱敏 | [W3C Capability URLs](https://www.w3.org/2001/tag/doc/capability-urls/) |

OAuth 是“减少新密码”，并不必然等于“系统不处理邮箱”。Passkey 是“减少共享秘密”，也不自动提供邮箱、姓名或账号找回。访客链接不能承担成员身份审计。以上区别应在产品文案和权限模型中体现。

## Passkey 与 Electron 桌面入口

- WebAuthn 凭据受 RP ID / origin 边界约束，要求安全上下文；正式认证域名应尽早稳定。设备本地的生物认证只是解锁凭据的方式，服务端验证签名，不收集用户指纹或面容。[W3C WebAuthn](https://www.w3.org/TR/webauthn-3/)
- 同步型 Passkey 可随同一凭据提供方在设备间恢复；设备绑定型不会因换机自动迁移。跨设备认证可让手机协助电脑登录，但“手机能帮忙登录”不等同于“私钥已搬到电脑”或“丢失所有设备后必定可恢复”。[FIDO Passkeys](https://fidoalliance.org/passkeys/)、[FIDO 同步 Passkey 部署实践，2024](https://fidoalliance.org/wp-content/uploads/2024/05/Synced-Passkey-Deployment_-Emerging-Practices-for-Consumer-Use-Cases_2024-Final.pdf)
- 推荐桌面启动系统浏览器，在 HTTPS 网页完成 OAuth/Passkey，再安全返回桌面。RFC 8252 对原生应用 OAuth 推荐外部浏览器及 PKCE；Better Auth 官方 Electron 集成采用系统浏览器、深链接、state/PKCE 和授权码交换。此路径不应简单替换为将浏览器 Cookie 复制进渲染器。[RFC 8252](https://www.rfc-editor.org/rfc/rfc8252)、[Better Auth Electron](https://better-auth.com/docs/integrations/electron)
- Electron 支持注册自定义协议以从浏览器回到应用；需验证安装版、冷启动和已运行应用的回调。自定义协议本身不是认证证明，返回值必须与此次发起请求绑定。[Electron Deep Links](https://www.electronjs.org/docs/latest/tutorial/launch-app-from-url-in-another-app)、[RFC 8252](https://www.rfc-editor.org/rfc/rfc8252)

建议先让用户用邮箱 OTP 建立云端身份，再引导添加 Passkey；允许多个凭据，展示名称/删除能力，并提供另一条已验证的恢复方式。相比邮箱 OTP，Passkey 后续登录不必等待投递且具备抗钓鱼特性，但首次注册、设备支持与失去全部凭据后的恢复工作更多；邮箱 OTP 更容易覆盖现有账号模型，但依赖真实投递与邮箱控制权。若要完全无邮箱/无外部账号的 Passkey 首次注册，需明确恢复码、备用凭据和不可恢复情形，不能把浏览器支持当作完整产品恢复能力。

## Better Auth 版本边界：项目锁定 1.7.28

本地 `package.json` 与 `pnpm-lock.yaml` 锁定 `better-auth` 1.7.28；已安装包也声明 1.7.28。当前官网滚动文档显示 1.7.29，因此以下用上游 `v1.7.28` 标签核验能力存在，不据此承诺当前项目已配置、迁移或验收。

| 能力 | 1.7.28 官方依据 | 对本项目的含义 |
| --- | --- | --- |
| Magic Link | [v1.7.28 magic-link 源码](https://raw.githubusercontent.com/better-auth/better-auth/v1.7.28/packages/better-auth/src/plugins/magic-link/index.ts)包含发送回调、有效期、注册策略和验证端点 | 框架提供流程；仍需邮件投递和完整桌面回调 |
| Email OTP | [v1.7.28 email-otp 源码](https://raw.githubusercontent.com/better-auth/better-auth/v1.7.28/packages/better-auth/src/plugins/email-otp/index.ts)包含发送、登录、验证与重置端点 | 无需自行发明 OTP 协议；产品仍负责投递、交互与防滥用 |
| GitHub / Google | [GitHub provider](https://raw.githubusercontent.com/better-auth/better-auth/v1.7.28/packages/core/src/social-providers/github.ts)、[Google provider](https://raw.githubusercontent.com/better-auth/better-auth/v1.7.28/packages/core/src/social-providers/google.ts) | 有上游 provider；仍要创建 OAuth 应用、配置密钥与回调；密钥留在服务器 |
| Passkey | [独立包 @better-auth/passkey 1.7.28](https://raw.githubusercontent.com/better-auth/better-auth/v1.7.28/packages/passkey/package.json)、[注册/认证/管理端点](https://raw.githubusercontent.com/better-auth/better-auth/v1.7.28/packages/passkey/src/index.ts) | 不是仅安装根 better-auth 就自动启用；需额外依赖、插件、数据库迁移和前端能力探测 |
| Electron 浏览器桥 | [独立包 @better-auth/electron 1.7.28](https://raw.githubusercontent.com/better-auth/better-auth/v1.7.28/packages/electron/package.json)、[滚动集成文档](https://better-auth.com/docs/integrations/electron) | 可作为候选集成路线；实施前对锁定版本核对 API，再验收系统浏览器返回与会话存储 |

补充两个容易误判的边界：

- 1.7.28 username 插件提供用户名/密码登录，注册钩子接在 `/sign-up/email`；它不会自动改变核心用户邮箱模型。[v1.7.28 username 源码](https://raw.githubusercontent.com/better-auth/better-auth/v1.7.28/packages/better-auth/src/plugins/username/index.ts)
- 1.7.28 Passkey 支持 `registration.requireSession: false` 加 `resolveUser` 的未登录注册扩展点，默认 `requireSession` 为 true；也有验证后的用户关联回调。因此不能说“上游完全不支持 Passkey 首次注册”，也不能说“装插件就得到完整无邮箱注册”。项目现有 `apps/api/prisma/schema.prisma` 的 `User.email` 是必填且唯一的 `String`；无邮箱身份需另行解决用户创建、数据模型、账号关联和恢复，不能用不可投递的假邮箱冒充恢复渠道。[v1.7.28 Passkey 配置类型](https://raw.githubusercontent.com/better-auth/better-auth/v1.7.28/packages/passkey/src/types.ts)

没有执行这些登录方式的端到端验证，也没有核验现有业务代码启用了哪些插件。不要把能力存在误写为“登录已可用”。

## 对数据和服务器准备的影响

以下是架构推论和验收建议：

- 本地工作区 ID 与远程账号、远程空间 ID 分离；账号切换不能改变本地数据所有者或把旧共享任务发到新账号。首次绑定应由用户选择发布范围，并保存远程映射。
- 共享内容按用户要求在联网后自动更新，可先采用“所有者本地编辑 → 云端共享投影 → 访客只读”的单向链路；这仍需要持久化离线队列、幂等提交、版本顺序、删除传播、权限撤销后的拒绝和清晰状态提示。多人编辑/双向同步还会增加冲突合并与共同所有权，不能由“自动更新”直接推导已经需要它们。普通本地操作继续离线，只有用户选定共享的记录参与自动上传。
- 发布和账号管理服务需稳定 HTTPS 域名、证书续期、数据库持久化与备份恢复；有附件再考虑对象存储与流量。有实时协作再考虑长连接、并发连接与多实例广播，不能从“要共享”直接推导必须上一整套同步基础设施。
- 若支持用户自选服务器，账号和会话必须绑定服务器 origin；切换服务器不复用会话或自动合并账号。Passkey 的 RP 边界也意味着不同自托管域名不天然共享同一凭据。[WebAuthn RP 边界](https://www.w3.org/TR/webauthn-3/)
- 明确云端究竟存什么、服务端是否可读。浏览器 HTTPS、磁盘加密、端到端加密分别解决不同边界；不能因为参考 Obsidian 就宣称已具备 Obsidian Sync 的隐私保证。
- 验收至少覆盖：首次启动完全断网、退出登录仍能编辑、共享登录失败不丢本地修改、分享范围正确、撤销链接立即拒绝新访问、账号/服务器切换隔离、旧离线任务遇到权限撤销、设备丢失后的恢复。撤销无法收回他人已经下载的内容，应在共享交互里说明实际边界。

## 国内第三方登录候选的核验边界

微信、QQ 可作为后续候选，但不能仅凭认证库列有 provider 就认定开放平台注册资格、主体认证和审核均已满足。本次尝试访问[微信网站应用微信登录官方文档](https://developers.weixin.qq.com/doc/oplatform/Website_App/WeChat_Login/Wechat_Login.html)未成功取得可读内容；[QQ 互联官方入口](https://connect.qq.com/)也未返回可读资格规则。因此本次不宣称个人开发者一定能接入，也不把它们放进首版已确认方案。后续应在官方控制台按实际主体、桌面/网站应用类型核验资格、回调方式、审核、费用和账号关联，再做选择。
