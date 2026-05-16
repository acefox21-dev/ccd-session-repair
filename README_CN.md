# ccd-session-repair

> 换电脑后 Claude Code Desktop 左侧栏会话全部消失？一行命令恢复。

## 这是什么

一个命令行小工具，自动从已有的对话记录文件中重建 Claude Code Desktop 的会话列表索引。

## 谁需要它

使用 Claude Code Desktop，并且通过网盘（百度云、Dropbox、iCloud、OneDrive 等）在多台电脑之间同步数据的人。

## 你遇到了什么问题

你在 A 电脑上用了很久 Claude Code，左侧栏攒了几十个历史会话。你把 `~/.claude/` 文件夹通过百度云同步到 B 电脑上，打开 Claude Code Desktop —— **左侧栏空的，所有历史会话都不见了**。

不是文件丢了。你的对话记录（`.jsonl` 文件）其实已经同步过来了，只是 CCD 的左侧栏读取的是另一套"索引文件"，而这套索引文件**不在同步范围内**。

打个比方：

> 你的书都搬进新家了（转录文件同步了），但图书馆的检索系统还没更新（索引文件没同步），所以在检索系统里查不到你有这些书。

## 它做什么

一行命令，扫描你已有的对话记录，把缺失的索引重建出来。重启 CCD，左侧栏恢复。

```bash
npx ccd-session-repair
```

- 不注册任何账号
- 不上传任何数据到云端
- 不修改你的对话记录文件（只读不写）
- 不收费，MIT 开源协议

## 一分钟上手

### 前提条件

- 安装了 Node.js（版本 ≥ 16）。如果没有，去 https://nodejs.org 下载安装，一路点"下一步"就行。
- 装过 Claude Code Desktop 并且至少运行过一次。
- `~/.claude/projects/` 目录下有对话记录文件（`.jsonl`）。

### 使用

```bash
# 直接运行
npx ccd-session-repair

# 先看看会修复什么，不实际写文件
npx ccd-session-repair --dry-run

# 对话记录不在默认位置？指定路径
npx ccd-session-repair --projects "D:\BaiduSyncdisk\ClaudeCloud\.claude-data\projects"
```

运行完毕后，**完全退出并重启 Claude Code Desktop**，左侧栏恢复。

### 命令行参数

| 参数 | 作用 |
|------|------|
| `--help`, `-h` | 显示帮助 |
| `--dry-run`, `-n` | 预览模式，只扫描不写入 |
| `--quiet`, `-q` | 安静模式，输出最少信息 |
| `--projects <路径>` | 指定 projects 目录位置 |
| `--store <路径>` | 指定 session store 位置 |

## 支持的操作系统

| 系统 | session store 位置 |
|------|-------------------|
| **Windows** | `%LOCALAPPDATA%\Claude-3p\claude-code-sessions\{uuid}\0000...0001\` |
| **macOS** | `~/Library/Application Support/Claude/claude-code-sessions/{uuid}/0000...0001/` |
| **Linux** | `~/.config/Claude/claude-code-sessions/{uuid}/0000...0001/` |

## 它是怎么做到的

### CCD 会话存储的两层结构

```
~/.claude/projects/                    ← 你会同步到网盘（百度云等）
  C--Users-你的用户名/                  ← 工作目录的编码名称
    abc123-....jsonl                   ← 对话全文记录
    def456-....jsonl                   ← 另一条对话

%LOCALAPPDATA%/Claude-3p/              ← 不会同步（只在本机）
  claude-code-sessions/
    {设备编号}/
      00000000-0000-4000-8000-000000000001/
        local_abc123-....json          ← 左侧栏索引条目
        local_def456-....json          ← 另一条索引
```

工具做的事：遍历 `projects/` 下的所有 JSONL，检查对应索引是否存在，没有就新建一个。

### 索引文件里有什么

每条索引是一个单行 JSON：

```json
{
  "sessionId": "local_abc123...",
  "cliSessionId": "abc123...",
  "cwd": "C:\\Users\\你的用户名",
  "title": "和 Claude 讨论的内容标题",
  "createdAt": 1778471962447,
  "lastActivityAt": 1778665695257,
  "completedTurns": 42
}
```

工具从 JSONL 对话记录中提取标题、时间戳、消息数，填入上述字段。

## 常见问题

### 每换一次电脑就要跑一次吗？

是的。索引文件在每台电脑上是独立的，换电脑后跑一次就行。重复跑不会造成任何问题——已存在的索引会自动跳过。

### 会不会弄坏我的对话记录？

不会。工具**只读取** `.jsonl` 对话文件，绝不写入。新文件只创建在 session store 里。

### 能恢复已经删除的对话吗？

只能恢复"对话记录还在、但索引丢了"的情况。如果 `.jsonl` 文件本身被删了，工具也无能为力。

### 不用网盘，手动拷贝 `.claude` 文件夹可以吗？

一样能用。工具不关心文件是怎么出现在磁盘上的——网盘同步、U 盘拷贝、手动复制都行。

### 换了用户名，工作目录路径变了怎么办？

工具的 `cwd` 字段从目录名自动解码。如果新电脑上用户名变了（比如从 `Administrator` 变成了 `admin`），你需要把 `projects/` 下的旧目录名也改一下，或者把旧目录里的 JSONL 挪到新目录里。

## 关于这个项目

由一位非程序员用户在实际使用中发现问题，与 Claude Code 协作完成开发。这本身证明了 AI 辅助编程正在降低软件开发的门槛——**能发现问题的人，就能成为解决问题的人**。

如果你也是"不会写代码但用 AI 做开发"的用户，欢迎提 Issue 或 PR。

## 相关链接

- [Claude Code Desktop 官方下载](https://claude.com/download)
- [官方 Issue #29172](https://github.com/anthropics/claude-code/issues/29172) — 已确认的 Bug：重启后会话从左侧栏消失
- [官方 Issue #26452](https://github.com/anthropics/claude-code/issues/26452) — 登出后会话丢失

## 开源协议

MIT — 随便用，随便改，出事别找我。
