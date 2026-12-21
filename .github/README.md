# 多机管理

通过 SSH 查看服务器状态、执行命令、安装 DSH 并管理远程插件和会话。

## 安装

在 DSH 的“插件 → 添加插件”中输入 `@dsh-awesome/dsh-multi-server`。

## 使用

点击侧边栏的“多机管理”添加服务器（`user@host` 或 `user@host:端口`），核对 SSH 指纹后填写密码或私钥（留空使用默认 SSH 凭据）。

- **服务器状态**：每 2 秒采集已保存服务器的 CPU、内存、磁盘和网络用量，保留最近 5 分钟内存趋势。
- **远程工作区与会话**：添加服务器目录后可在侧边栏直接新建会话、浏览文件和打开终端。删除工作区仅移除列表项，保留远程目录与会话记录。

远程会话和插件管理需两端启用多机管理，直连需允许 SSH 转发 Unix 套接字。验证通过的 sudo 或 root 密码按服务器保存在本机并自动复用。

### 在会话中使用

在对话中可让 AI 使用以下工具（非完全访问模式下，执行 SSH 命令、归档会话或派发任务前均需你确认）：

- `multi_server`：查看服务器状态、执行 SSH 命令。
- `multi_server_workspace`：管理远程工作区。
- `multi_server_task`：向指定工作区派发任务并查询结果。

### 安装和配置 DSH

在服务器详情页可通过 [dsh-oneclick](https://github.com/dsh-awesome/dsh-oneclick) 一键安装或配置 DSH Web（支持使用 systemd 的 Debian 12+ / Ubuntu 22.04+，需 Python 3、CA 证书、root 或 sudo 权限，首次安装需访问 `raw.githubusercontent.com`）：

- **运行账号**：默认使用专用账号 `dsh-web`；选 `root` 会让插件和所有登录用户拥有服务器 root 权限。
- **访问方式**：“仅本机”监听 `127.0.0.1:3080`；“域名访问”需先将域名解析到服务器并开放 80 / 443 端口（默认启用 HTTPS，关闭后仅开放 80 端口，明文传输请仅在可信网络使用）。
- **获取登录链接**：安装完成后在服务器运行 `sudo dshctl`，选择 `L`。

若服务器已有 DSH Web，也可直接在详情页安装同版本的多机管理插件（需服务器有 Python 3、`dsh` 和 `pnpm`）。

### 管理远程插件

在服务器详情页展开“插件”，可按 npm 包名安装、启停、更新或卸载插件（仅安装可信来源）。多机管理、单点登录、插件管理器和只读插件受保护，不可远程卸载或停用。

## 开发

```sh
npm ci
npm run check
npm pack --pack-destination artifacts
```
