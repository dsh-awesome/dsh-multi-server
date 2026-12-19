import * as React from 'react';

import { meta as enMeta } from '../../locale/en.json';
import { meta as zhMeta } from '../../locale/zh.json';
import type { ClientContext } from './context';

import type { DshStatus, ErrorCode, Job, Maintenance } from '../shared';

interface RelativeTime {
  unit: 'now' | 'minutes' | 'hours' | 'days' | 'months' | 'years';
  n: number;
}

const zhCommon = {
  back: '返回',
  close: '关闭',
  cancel: '取消',
  refresh: '刷新',
  loading: '加载中…',
  retry: '重试',
  thisComputer: '本机',
};

const zh = {
  title: zhMeta.title,

  common: zhCommon,

  ssh: {
    title: '通过 SSH 连接',
    empty: '尚未添加 SSH 服务器',
    address: '地址',
    note: '备注',
    notePlaceholder: '填写服务器用途',
    save: '保存',
    fingerprint: '核对服务器指纹',
    trust: '信任并连接',
    password: '密码',
    passphrase: '私钥口令',
    defaults: '留空使用默认 SSH 凭据',
    optional: '未加密可留空',
    chooseKey: '选择私钥',
    clearKey: '移除私钥',
    connect: '连接',
    connecting: '连接中…',
    offline: '离线',
    reconnect: '重新连接',
    remove: '移除',
    removeTitle: (address: string) => `移除服务器“${address}”？`,
    removeHint: '移除服务器会删除已保存的凭据，但正在执行的远程命令可能会继续运行。',
  },

  dsh: {
    name: 'DSH',
    status: {
      ready: 'DSH 已连接',
      absent: '未检测到 DSH',
      missing: '未安装多机管理',
      inactive: '多机管理未就绪',
      denied: '无权访问 DSH',
      unknown: '无法识别 DSH 状态',
      self: zhCommon.thisComputer,
    } satisfies Record<DshStatus, string>,
    desktop: '请在远程设备的 DSH 桌面端安装或更新多机管理',
    title: 'DSH 设置',
    confirm: {
      installBridge: '安装多机管理？',
      updateBridge: '更新多机管理？',
      startDsh: '启动 DSH？',
      grantAccess: (user: string) => `以 ${user} 身份访问 DSH 和终端？`,
    },
    update: (address: string, version: string) => `${address} 上的多机管理将更新到 ${version}，DSH 重启后生效。`,
    deploy: '安装',
    save: '保存并重启',
    version: 'DSH 版本',
    runAs: '运行账号',
    sudoPassword: 'sudo 密码',
    sudoPlaceholder: '请输入当前 SSH 用户的密码',
    rootPassword: 'root 密码',
    rootPlaceholder: '请输入 root 密码',
    proceed: '保存密码并继续',
    accessMode: '访问方式',
    localOnly: '仅本机',
    domainAccess: '域名访问',
    domain: '访问域名',
    invalidDomain: '请输入完整域名，不含协议、端口或路径',
    enableHttps: '启用 HTTPS',
    closeDomain: '保存后将关闭原域名访问',
  },

  models: {
    title: '模型',
  },

  account: {
    title: 'DeepSeek 账号',
    signedIn: '已登录',
    signedOut: '尚未登录',
    signIn: '登录',
    signOut: '退出登录',
    initializing: '正在发起登录…',
    waiting: '请在浏览器中继续',
    open: '打开浏览器',
    failed: '登录未完成，请重试',
    contact: '账号',
    balance: '充值余额',
    bonus: '赠金余额',
    unavailable: '暂不可用',
    more: '更多',
    usage: '查询用量',
    topUp: '充值',
    confirmSignOut: '退出登录？',
    signOutHint: (address: string) => `${address} 上的 DSH 将退出 DeepSeek 账号，不会丢失任何数据。`,
  },

  plugins: {
    title: '插件',
    empty: '暂无插件',
    settings: '设置',
    component: '组件',
    choose: '请选择',
    save: '保存',
    invalidValue: '请输入有效的值',
    saveFailed: '无法保存插件设置，请检查输入的值',
    showDisabled: (count: number) => `显示 ${count} 个未启用的插件`,
    hideDisabled: '隐藏未启用的插件',
    package: 'npm 包名',
    version: '目标版本',
    optionalVersion: '版本号（可选）',
    invalidPackage: '请输入有效的 npm 包名，如 @scope/dsh-plugin',
    invalidVersion: '请输入完整版本号，如 1.2.3',
    confirm: {
      update: (name: string) => `更新“${name}”？`,
      remove: (name: string) => `卸载“${name}”？`,
      enable: (name: string) => `启用“${name}”？`,
      disable: (name: string) => `停用“${name}”？`,
    },
    consequence: {
      remove: (address: string) => `卸载后，${address} 上的 DSH 将不再提供它的功能。`,
      disable: (address: string) => `停用后，${address} 上的 DSH 将不再运行它，之后可以重新启用。`,
    },
    status: {
      enabled: '已启用',
      disabled: '已停用',
      broken: '加载异常',
      locked: '受保护',
    },
  },

  actions: {
    installDsh: { label: '一键安装 DSH', running: '正在安装 DSH…', applied: 'DSH 已安装' },
    configureDsh: { label: '修改设置', running: '正在保存 DSH 设置并重启…', applied: 'DSH 设置已保存，DSH 已重启' },
    installBridge: { label: '安装多机管理', running: '正在安装多机管理…', applied: '多机管理已安装' },
    updateBridge: { label: '更新多机管理', running: '正在更新多机管理…', applied: '多机管理已更新' },
    grantAccess: { label: '授权访问', running: '正在授权…', applied: '已授权' },
    startDsh: { label: '启动 DSH', running: '正在启动 DSH…', applied: 'DSH 已启动' },
    install: { label: '安装插件', running: '正在安装插件…', applied: '插件已安装' },
    update: { label: '更新', running: '正在更新插件…', applied: '插件已更新' },
    remove: { label: '卸载', running: '正在卸载插件…', applied: '插件已卸载' },
    enable: { label: '启用', running: '正在启用插件…', applied: '插件已启用' },
    disable: { label: '停用', running: '正在停用插件…', applied: '插件已停用' },
  } satisfies Record<Maintenance['kind'], { label: string; running: string; applied: string }>,

  resources: {
    cpu: 'CPU',
    cores: (count: number) => `${count} 核`,
    memory: '内存',
    disk: '磁盘',
    remaining: (size: string) => `剩余 ${size}`,
    network: '网络',
    download: '下载',
    upload: '上传',
    high: '偏高',
    critical: '过高',
    unavailable: '暂无数据',
    short: { memory: '内存', disk: '磁盘', network: '网络' },
    ago: (seconds: number) =>
      seconds < 1 ? '刚刚' : seconds < 60 ? `${seconds} 秒前` : `${Math.round(seconds / 60)} 分钟前`,
    trend: (label: string, range: number, value: string) => `${label}，最近 ${range / 60_000} 分钟，当前 ${value}`,
  },

  system: {
    title: '系统信息',
    os: '操作系统',
    uptime: '已运行',
    loadAverage: '平均负载',
    duration: (days: number, hours: number, minutes: number) =>
      days ? `${days} 天 ${hours} 小时` : hours ? `${hours} 小时 ${minutes} 分钟` : `${minutes} 分钟`,
  },

  workspace: {
    remote: '远程',
    add: '添加工作区',
    defaultTitle: '默认工作区',
    path: '远程目录路径',
  },

  session: {
    create: '新会话',
    untitled: '未命名',
    attention: '请在远程设备上确认',
    folders: '无法上传文件夹，请选择文件',
    dropBlocked: '当前无法添加文件或图片',
    // Match the host's session rows.
    time: ({ unit, n }: RelativeTime) =>
      unit === 'now' ? '刚刚' : n + { minutes: '分钟', hours: '小时', days: '天', months: '个月', years: '年' }[unit],
  },

  job: {
    'access-required': 'DSH 已安装，当前 SSH 账号无法访问',
    'restart-required': '更改已保存，请启动或重启 DSH',
    overridden: '更改已保存，但被其他设置覆盖',
  } satisfies Record<Exclude<Job['state'], 'running' | 'failed' | 'applied'>, string>,

  errors: {
    sshAddress: '请输入 user@host 或 user@host:port 格式的地址',
    sshAuth: 'SSH 登录失败，请检查用户名和凭据',
    sshDefaults: '默认凭据登录失败，请输入密码或选择私钥',
    sshHostKey: '服务器指纹不匹配，连接已中止',
    sshOffline: '无法连接 SSH 服务器，请检查地址和端口',
    sshKey: '无法读取私钥，请检查文件和口令',
    sshSecure: '请在桌面端、本机或 HTTPS 页面添加 SSH 服务器',
    sshForward: '无法连接 DSH，请检查 SSH 转发设置',
    self: '无法连接本机',
    offline: '无法连接，请检查地址和远程插件',
    busy: '设备正忙，请稍后重试',
    invalid: '请求无效',
    missing: '工作区或会话不可用',
    timeout: '请求超时，请刷新后查看状态',
    operation: '操作失败，请检查远程设备',
    storage: '无法读写连接设置',
    limit: '数据过大',
    network: '无法连接 DSH',
    unsupported: '请检查操作系统和 Python 3，已安装 DSH 时请确认 dsh 命令可用',
    access: 'SSH 账号无权管理该 DSH 实例，请检查服务账号和目录权限',
    conflict: '检测到已有安装或同名服务，请检查服务器配置',
    pluginInstalled: '该插件已安装',
    sudo: '需要 root 权限，请在桌面端、本机或 HTTPS 页面重试',
    sudoAuth: 'sudo 验证失败，请检查当前用户的密码和 sudo 权限',
    rootAuth: '无法切换到 root，请检查密码和 su 权限',
    configRead: '无法读取 DSH 设置，请确认服务器上的 DSH 由一键部署安装',
    configSave: '无法应用 DSH 设置，请检查远程服务、域名和版本后重试',
    staleConfig: 'DSH 设置已更改，请重新打开设置后再保存',
    oneclick: 'DSH 安装失败，请检查数据目录、端口和网络',
    oneclickDownload: '无法下载 dsh-oneclick，请检查服务器能否访问 raw.githubusercontent.com',
    oneclickIntegrity: '安装脚本校验失败，已停止执行',
    pnpm: '服务器上找不到 pnpm，请将它加入 DSH 服务账号的 PATH',
    bridge: '多机管理安装失败，请查看服务器上的插件管理器日志',
    service: 'DSH 未就绪，请检查服务和插件状态',
    plugin: '插件操作失败，请查看服务器上的插件日志',
    incompatible: '插件与远程 DSH 版本不兼容',
    protected: '此插件受保护或不支持这项操作',
    unavailable: '无法管理插件，请检查服务器上的插件管理器',
    signIn: '远程设备的 DSH 不支持浏览器登录，请改用 API 密钥',
  } satisfies Record<ErrorCode, string>,
};

const enCommon: typeof zhCommon = {
  back: 'Back',
  close: 'Close',
  cancel: 'Cancel',
  refresh: 'Refresh',
  loading: 'Loading…',
  retry: 'Retry',
  thisComputer: 'This computer',
};

const en: typeof zh = {
  title: enMeta.title,

  common: enCommon,

  ssh: {
    title: 'Connect via SSH',
    empty: 'No SSH servers yet',
    address: 'Address',
    note: 'Note',
    notePlaceholder: 'Describe this server’s purpose',
    save: 'Save',
    fingerprint: 'Verify the server fingerprint',
    trust: 'Trust and connect',
    password: 'Password',
    passphrase: 'Key passphrase',
    defaults: 'Leave blank for SSH defaults',
    optional: 'Leave blank if unencrypted',
    chooseKey: 'Choose private key',
    clearKey: 'Remove private key',
    connect: 'Connect',
    connecting: 'Connecting…',
    offline: 'Offline',
    reconnect: 'Reconnect',
    remove: 'Remove',
    removeTitle: (address) => `Remove server “${address}”?`,
    removeHint: 'Saved credentials will be deleted. Remote commands may keep running.',
  },

  dsh: {
    name: 'DSH',
    status: {
      ready: 'DSH connected',
      absent: 'DSH not detected',
      missing: 'Multi Server not installed',
      inactive: 'Multi Server not ready',
      denied: 'DSH access denied',
      unknown: 'DSH status unknown',
      self: enCommon.thisComputer,
    },
    desktop: 'Install or update Multi Server in the DSH desktop app on the remote device.',
    title: 'DSH settings',
    confirm: {
      installBridge: 'Install Multi Server?',
      updateBridge: 'Update Multi Server?',
      startDsh: 'Start DSH?',
      grantAccess: (user) => `Access DSH and the terminal as ${user}?`,
    },
    update: (address, version) =>
      `Multi Server on ${address} will be updated to ${version}. It takes effect after DSH restarts.`,
    deploy: 'Install',
    save: 'Save and restart',
    version: 'DSH version',
    runAs: 'Run DSH as',
    sudoPassword: 'Sudo password',
    sudoPlaceholder: 'Enter the current SSH user’s password',
    rootPassword: 'Root password',
    rootPlaceholder: 'Enter the root password',
    proceed: 'Save password and continue',
    accessMode: 'Access',
    localOnly: 'Local only',
    domainAccess: 'Domain',
    domain: 'Domain',
    invalidDomain: 'Enter a full domain without a scheme, port or path.',
    enableHttps: 'Enable HTTPS',
    closeDomain: 'Saving will disable access through the current domain.',
  },

  models: {
    title: 'Models',
  },

  account: {
    title: 'DeepSeek Account',
    signedIn: 'Signed in',
    signedOut: 'Not signed in',
    signIn: 'Sign in',
    signOut: 'Sign out',
    initializing: 'Starting sign in…',
    waiting: 'Continue in your browser',
    open: 'Open browser',
    failed: 'Sign in did not complete. Try again.',
    contact: 'Account',
    balance: 'Topped-up balance',
    bonus: 'Granted balance',
    unavailable: 'Unavailable',
    more: 'More',
    usage: 'View usage',
    topUp: 'Top up',
    confirmSignOut: 'Sign out?',
    signOutHint: (address) => `DSH on ${address} will sign out of DeepSeek. No data is deleted.`,
  },

  plugins: {
    title: 'Plugins',
    empty: 'No plugins',
    settings: 'Settings',
    component: 'Component',
    choose: 'Select',
    save: 'Save',
    invalidValue: 'Enter a valid value.',
    saveFailed: 'Could not save plugin settings. Check the values and try again.',
    showDisabled: (count) => (count === 1 ? 'Show 1 disabled plugin' : `Show ${count} disabled plugins`),
    hideDisabled: 'Hide disabled plugins',
    package: 'npm package',
    version: 'Target version',
    optionalVersion: 'Version (optional)',
    invalidPackage: 'Enter an npm package name, such as @scope/dsh-plugin.',
    invalidVersion: 'Enter a full version number, such as 1.2.3.',
    confirm: {
      update: (name) => `Update “${name}”?`,
      remove: (name) => `Uninstall “${name}”?`,
      enable: (name) => `Enable “${name}”?`,
      disable: (name) => `Disable “${name}”?`,
    },
    consequence: {
      remove: (address) => `Its features will no longer be available in DSH on ${address}.`,
      disable: (address) => `DSH on ${address} will stop running it until you enable it again.`,
    },
    status: {
      enabled: 'Enabled',
      disabled: 'Disabled',
      broken: 'Load error',
      locked: 'Protected',
    },
  },

  actions: {
    installDsh: { label: 'Install DSH', running: 'Installing DSH…', applied: 'DSH installed' },
    configureDsh: {
      label: 'Edit settings',
      running: 'Saving settings and restarting DSH…',
      applied: 'Settings saved and DSH restarted',
    },
    installBridge: {
      label: 'Install Multi Server',
      running: 'Installing Multi Server…',
      applied: 'Multi Server installed',
    },
    updateBridge: {
      label: 'Update Multi Server',
      running: 'Updating Multi Server…',
      applied: 'Multi Server updated',
    },
    grantAccess: { label: 'Grant access', running: 'Granting access…', applied: 'Access granted' },
    startDsh: { label: 'Start DSH', running: 'Starting DSH…', applied: 'DSH started' },
    install: { label: 'Install plugin', running: 'Installing plugin…', applied: 'Plugin installed' },
    update: { label: 'Update', running: 'Updating plugin…', applied: 'Plugin updated' },
    remove: { label: 'Uninstall', running: 'Uninstalling plugin…', applied: 'Plugin uninstalled' },
    enable: { label: 'Enable', running: 'Enabling plugin…', applied: 'Plugin enabled' },
    disable: { label: 'Disable', running: 'Disabling plugin…', applied: 'Plugin disabled' },
  },

  resources: {
    cpu: 'CPU',
    cores: (count) => (count === 1 ? '1 core' : `${count} cores`),
    memory: 'Memory',
    disk: 'Disk',
    remaining: (size) => `${size} left`,
    network: 'Network',
    download: 'Download',
    upload: 'Upload',
    high: 'High',
    critical: 'Critical',
    unavailable: 'No data available',
    short: { memory: 'Mem', disk: 'Disk', network: 'Net' },
    ago: (seconds) => (seconds < 1 ? 'Now' : seconds < 60 ? `${seconds}s ago` : `${Math.round(seconds / 60)}m ago`),
    trend: (label, range, value) => `${label}, last ${range / 60_000} min, now ${value}`,
  },

  system: {
    title: 'System details',
    os: 'Operating system',
    uptime: 'Uptime',
    loadAverage: 'Load average',
    duration: (days, hours, minutes) => (days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`),
  },

  workspace: {
    remote: 'Remote',
    add: 'Add workspace',
    defaultTitle: 'Default workspace',
    path: 'Remote directory path',
  },

  session: {
    create: 'New session',
    untitled: 'Untitled',
    attention: 'Confirm the request on the remote device',
    folders: 'Folders cannot be uploaded; choose files instead',
    dropBlocked: 'Files and images cannot be added right now',
    time: ({ unit, n }) =>
      unit === 'now' ? 'now' : n + { minutes: 'min', hours: 'h', days: 'd', months: 'mo', years: 'y' }[unit],
  },

  job: {
    'access-required': 'DSH installed. The current SSH account cannot access it.',
    'restart-required': 'Changes saved. Start or restart DSH.',
    overridden: 'Changes saved, but overridden by another setting.',
  },

  errors: {
    sshAddress: 'Enter an address as user@host or user@host:port.',
    sshAuth: 'SSH sign-in failed. Check the username and credentials.',
    sshDefaults: 'Default SSH credentials failed. Enter a password or choose a private key.',
    sshHostKey: 'Server fingerprint mismatch. Connection stopped.',
    sshOffline: 'Could not reach the SSH server. Check the address and port.',
    sshKey: 'Could not read the private key. Check the file and passphrase.',
    sshSecure: 'Add SSH servers in the desktop app, on this computer or over HTTPS.',
    sshForward: 'Could not connect to DSH. Check SSH forwarding.',
    self: 'Could not connect to this computer.',
    offline: 'Could not connect. Check the address and the plugin on the remote device.',
    busy: 'Device busy. Try again later.',
    invalid: 'Invalid request.',
    missing: 'Workspace or session unavailable.',
    timeout: 'Request timed out. Refresh to check the status.',
    operation: 'Action failed. Check the remote device.',
    storage: 'Could not access connection settings.',
    limit: 'Data too large.',
    network: 'Could not reach DSH.',
    unsupported: 'Check the server OS and Python 3. For existing installations, check the dsh command.',
    access: 'The SSH account cannot manage this DSH instance. Check the service account and directory permissions.',
    conflict: 'An installation or service already exists. Check the server settings.',
    pluginInstalled: 'Plugin already installed.',
    sudo: 'Root access is required. Retry in the desktop app, on this computer or over HTTPS.',
    sudoAuth: 'Could not authenticate with sudo. Check the current user’s password and sudo permissions.',
    rootAuth: 'Could not switch to root. Check the password and su permissions.',
    configRead:
      'Could not read DSH settings. Check that DSH on the server was installed with the one-click deployment.',
    configSave: 'Could not apply DSH settings. Check the remote service, domain and version, then try again.',
    staleConfig: 'Remote settings changed. Reopen settings before saving.',
    oneclick: 'Could not install DSH. Check the data directory, ports and network.',
    oneclickDownload: 'Could not download dsh-oneclick. Check that the server can reach raw.githubusercontent.com.',
    oneclickIntegrity: 'The script failed verification and did not run.',
    pnpm: 'Could not find pnpm on the server. Add it to the DSH service account’s PATH.',
    bridge: 'Could not install Multi Server. Check the plugin manager logs on the server.',
    service: 'DSH is not ready. Check the service and plugins.',
    plugin: 'Could not apply the change. Check the plugin logs on the server.',
    incompatible: 'This plugin is incompatible with the remote DSH version.',
    protected: 'This plugin is protected or the action is unavailable.',
    unavailable: 'Could not manage plugins. Check the plugin manager on the server.',
    signIn: 'The DSH on this device cannot sign in through a browser. Use an API key instead.',
  },
};

type Locale = ClientContext['locale'];

const select = (language: string) => (language.startsWith('zh') ? zh : en);
let source: Locale | undefined;

// Reassigned when the host language changes; modules read it at render time.
export let text = select(document.documentElement.lang);

export function bindLocale(locale: Locale) {
  source = locale;
  current();
  // Slot labels read `text` outside React, so keep it current even when no view re-renders.
  locale.subscribe(current);
}

function current() {
  if (source) text = select(source.getSnapshot().active);
  return text;
}

function subscribe(notify: () => void) {
  return source ? source.subscribe(notify) : () => {};
}

/** Re-renders a slot view when the host language changes. */
export function localized<P extends object>(View: React.ComponentType<P>) {
  return function Localized(props: P) {
    React.useSyncExternalStore(subscribe, current);
    return React.createElement(View, props);
  };
}

export function workspaceTitle(title: string) {
  return title === 'default-workspace' ? text.workspace.defaultTitle : title;
}
