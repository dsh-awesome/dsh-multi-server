# 多机管理项目规则

遵循 [AGENTS.md](./AGENTS.md)。通过 SSH 查看服务器状态、执行命令、安装 DSH 并管理远程插件和会话，适用于 DSH 桌面端和浏览器。

## 基本信息

- 包名：`@dsh-awesome/dsh-multi-server`。
- 入口：`sidebar.panellist` 与 `main`（服务器管理页，键 `serversPanel`）、`main`（远程会话页，键 `name`）、`sidebar.footer.action`（远程工作区挂载点），以及对外子 slot `dsh-multi-server.conversation`（键 `conversationSlot`）。
- 捆绑依赖：`ssh2`、`ws`（连同 `asn1`、`bcrypt-pbkdf`、`safer-buffer`、`tweetnacl`），许可证汇总到 `dist/THIRD-PARTY-NOTICES.txt`。`src/server/connection/install.ts` 远程安装本插件按文件清单发送 `dist`（含该许可证文件），改动产物时同步清单与测试。
- 远端脚本：`src/server/connection/*.py` 经 SSH 以 `python3 -I -B` 执行，仅用 Python 3.8+ 标准库，仅返回约定错误码与必要字段，不透传包管理器或路径诊断输出。

## 接口与协议

- HTTP/WS 路由：`/api/dsh-multi-server`（JSON）、`/api/dsh-multi-server/upload`（流式上传，参数在查询串）、`/api/dsh-multi-server/stream`（WebSocket，仅 Web 服务存在时注册）；两个 `POST` 须带 `X-DSH-Multi-Server: 1` 及对应 `Content-Type`。
- 服务端插件通过 `dshMultiServer` 调用 `list`、`exec` 和 `readFile`，由调用方确认操作并核对路径。浏览器不开放命令执行和提权读取。
- `readFile` 以 root 身份读取不超过 256 KiB 的 UTF-8 普通文件，要求绝对路径，拒绝符号链接。可复用已保存的凭据或免密 sudo，传入的密码仅用于当次读取。
- 智能体工具：`multi_server`（状态与 SSH 命令）、`multi_server_workspace`（工作区）、`multi_server_task`（任务派发，结果仅限发起会话访问）；每次调用只执行一个动作，执行命令、改工作区和派发任务前须经用户确认。
- 依赖 `dsh-oneclick`：`install.py` 用 `ONECLICK_COMMIT` 与 `ONECLICK_SHA256` 钉住提交，依赖其 `--silent`、`--show-config`、`--configure`、`--if-match`、退出码 `3`、`/etc/systemd/system/dsh-web.service` 首行标记与 `/var/lib/dsh-web`。脚本读取服务单元的 `User=` 和 `Environment=DSH_BIN=`，并将 `/opt/dsh-web/node/bin` 置于 `PATH` 首位。更新钉住提交时同步两项常量、核对约定并补测试。

## 实现约束

- 宿主 DOM 与 slot 依赖（升级 DSH 必查）：
  - `sidebar.footer.action` 展开态下 `RemoteWorkspaces` 将远程工作区 portal 进宿主 `[data-sidebar-list-area] [role="tree"]`，借用 `WorkspaceBrowser`/`Rows` 的 CSS Modules 类名；收起态不渲染。
  - `lib/slots.ts` 的 `wrapSlot` 包装 `rightbar`、`rightbar.session`、`sidebar.workspaces.directoryFlow`；`lib/composer.ts` 仅为远程会话替换 `conversation.composer.bar`、`conversation.input.permission` 的 `inject`。释放时必须还原原注册。
  - 服务器的“模型”对话框通过 `dsh.client.external` 引入 `@deepseek-ai/dsh-client-ui-settings-models/client`，`lib/models.ts` 用替身 context 截取其 `settings.section` 渲染，经白名单 `gateway.ts` 的 `settingsCalls` 转发 9 个端点，写后补发 `settings/document-updated`、`credentials/record-updated`，并去掉宿主 DeepSeek 账号行、补一条隐藏可用提供商以防表单默认展开。升级 DSH 须核对 context 成员、端点参数顺序、`needsSetup` 逻辑及 `_sectionHeader`/`_title`/`_intro` 类名后缀。
- SSH 安全：首次连接须用户核对 SHA256 指纹，后续指纹变更即拒绝（`sshHostKey`）；密码与私钥不入日志、不回传客户端、不存于插件设置之外。
- `shared.ts` 的 `dshVersions` 由 `engines.dsh` 生成，决定远程可选安装的 DSH 版本；修改 `engines.dsh` 后须逐版本验证远端安装。
- `server/plugins.ts` 的 `protectedNames`（多机管理、单点登录、插件管理器）禁止远程卸载、停用或升级，防止自锁。
