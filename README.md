# CodeExam · 程序机试

一个可以本地运行的编程考试系统：**学生端**写代码、运行样例、交卷；**监考端**开始/结束考试、看在线状态、代码快照、判题结果和异常事件。

系统**不包含任何 AI / Agent 能力**：没有聊天框、没有代码补全模型、没有自动答题、没有大模型 API 调用。判题只依赖编译器、解释器和测试用例。

> 当前版本是 Windows 本地优先的 MVP。浏览器打开即可用，另附 Windows 便携启动器（`CodeExam.exe` / `CodeExam.bat`）。

---

## 1. 功能一览

### 学生端

- 使用姓名、学号、考试码进入考场；学号必须为 **12 位**，姓名最多 **12 个字符**，前后端都会校验。
- 可选语言由机器实际安装情况决定：**Python 3 / Java 21 / JavaScript (Node.js)**，检测到 `gcc` 时自动开放 **C11**，检测到 `g++` 时自动开放 **C++17**。
- 支持一场考试 **1–100 道题**；右上角题号按钮单击展开全部题号，每道题、每种语言单独保存草稿。
- 每道题独立提交、独立锁定；全部题目提交后才算整卷交卷，总分按题目平均分计算，未提交题按 0 分。
- Monaco 编辑器：语法高亮、行号、错误 marker；编辑器支持亮色 / 暗色主题。
- 页面右上角可切换 **亮色 / 暗色**，选择会保存在浏览器本地；编辑器主题同步切换。
- **运行样例**：只跑当前题目的公开样例，显示输入、期望输出、实际输出。
- **提交本题**：跑当前题目的样例 + 隐藏用例，计算本题得分并锁定本题代码。
- 代码区占更大空间；底部运行区可点「隐藏运行区 / 显示运行区」自由开关，选择会记住。
- 题目阅读区右上角「字号」可 **85%–150% 连续调节**，自动记住；默认已放大题目中文，代码编辑器字号不受影响。
- 编译 / 语法 / 运行时错误：
  - 解析错误行号，在编辑器里打红色标记；
  - 输出面板显示编译器 stderr、异常类型和错误定位；
  - 点击错误行可跳转到编辑器对应位置。
- 自动保存、断线重连、倒计时；时间到后锁定代码，未提交的题目按 0 分计。
- 全屏按钮，以及切屏 / 窗口失焦 / 粘贴 / 复制 / 退出全屏事件上报。
- 交卷后只显示隐藏用例的通过情况，不泄露隐藏输入和期望输出。

### 监考端

- 监考口令登录。
- 修改考试码 / 监考口令：输入当前口令提交申请，管理员通过邮件或本地审批链接批准后立即生效，并清空所有监考会话。
- 开始考试 / 结束考试 / 重置本场。
- 实时统计：在线人数、已交卷、平均分、监考事件数。
- 考生列表：姓名、学号、状态、语言、得分、违规数、最后在线时间。
- 学生详情抽屉：
  - 代码快照（按语言切换）；
  - 最终判题结果与错误定位；
  - 个人事件时间线；
  - 强制交卷；
  - 剔除考生：立即移出考场，成绩和代码不再计入统计/导出，且不能重新进入本场考试；重置本场后可重新入场。
- 实时事件流：进入、运行、交卷、切屏、失焦、粘贴、复制、退出全屏。
- 试卷设置：标题、时长、考试码、允许语言，以及 1–100 道题；每题可独立编辑描述、输入/输出格式、数据范围、样例 JSON 和隐藏用例 JSON，支持新增、删除、上移、下移。
- CSV 导出（带 BOM，Excel 可直接打开）。
- 周记总览：查看所有已注册账号的每周记录（只读），入口在监考台右上角「周记」。

### 每周记录（个人账号）

- `/account` 注册 / 登录（用户名 + 密码，密码 scrypt 加盐存储），与考试账号互不影响。
- `/weekly` 每周写一次「这周干了什么」，按自然周（周一起）归档，可回看、编辑、删除历史。
- 默认只对本人可见：别人的账号看不到你的任何记录；接口按账号 + 令牌校验，跨账号读取返回 401。
- 管理员端包含在监考端：监考台 →「周记」（`/weekly-admin`）可查看全部账号的记录，只读。
- 数据存在 `server/data/db.json` 的 `accounts` / `weeks` 字段，不参与判题，也不影响考试数据。

### 明确不提供

- AI 对话 / AI 代码解释 / AI 自动答题。
- Agent 工具调用或自动修改代码。
- 代码自动补全模型（Monaco 的模型补全已关闭）。
- 远程屏幕监控、摄像头、麦克风。

---

## 2. 快速开始（Windows）

### 方式 A：开发模式

前置条件：

- Node.js 20+（本项目实测 Node 24）
- pnpm 9+
- Python 3（用于 Python 判题）
- JDK 21（可选，用于 Java 判题；需要 `javac` 和 `java` 在 PATH 或设置 `JAVA_HOME`）

```powershell
cd code-exam
pnpm install
pnpm dev
```

打开：

- 前端（Vite）：<http://127.0.0.1:5173>
- API：<http://127.0.0.1:4310/api/health>

开发模式下 Vite 会把 `/api` 代理到 `4310`。如果修改 `PORT`，请同步修改 `web/vite.config.ts` 的代理目标。

### 方式 B：生产构建 + 单端口

```powershell
pnpm install
pnpm build
pnpm start
```

打开 <http://127.0.0.1:4310>。Express 会直接托管 `web/dist`，前端和 API 同源。

### 方式 C：Windows 便携包

发布目录结构：

```text
CodeExam-Windows/
  CodeExam.exe          # WinForms 启动器，自动拉起 node 服务
  CodeExam.bat          # 命令行启动备选
  node.exe              # 便携 Node 运行时
  server/
    src/
    node_modules/
    package.json
  web/
    dist/
  .env.example
  README-Windows.txt
```

双击 `CodeExam.exe`：

1. 自动在 `127.0.0.1:4380` 启动本地服务；
2. 点“打开学生端”或“打开监考台”；
3. 关闭窗口时自动结束服务进程。

学生端和监考端现在是两个独立页面，不再共用同一个登录首页：

- 学生端：`http://127.0.0.1:4380/student`
- 监考端：`http://127.0.0.1:4380/proctor`
- 项目介绍页：`http://127.0.0.1:4380/`

也可以双击 `CodeExam.bat`，或在命令行运行：

```bat
CodeExam.bat
```

便携包默认端口是 **4380**，避免和常见开发端口冲突。

---

## 3. 默认账号 / 配置

| 配置 | 默认值 | 环境变量 |
| --- | --- | --- |
| 学生考试码 | `EXAM2026` | `EXAM_CODE` |
| 监考口令 | `proctor2026` | `PROCTOR_KEY` |
| 服务端口 | `4310`（便携包 `4380`） | `PORT` |
| 监听地址 | `127.0.0.1`（仅本机）；`0.0.0.0` 允许局域网 | `HOST` |
| 数据文件 | `server/data/db.json` | `DB_PATH` |
| 审批邮箱 | 空（未配置时不能发邮件审批） | `OWNER_EMAIL` |
| 邮件里的外部访问地址 | 空（回退到本机地址） | `APP_BASE_URL` |
| 审批链接校验码 | 空 | `SHARE_CODE` |
| 本地审批模式 | 关闭 | `LOCAL_APPROVAL=1` 开启 |

项目根目录的 `.env` 会被自动加载（已存在的环境变量优先）。复制 `.env.example` 后修改：

```ini
PORT=4380
HOST=127.0.0.1
PROCTOR_KEY=换成你的监考口令
EXAM_CODE=换成你的考试码
DB_PATH=./server/data/db.json
# 凭据修改审批（二选一）
# 方式 A：邮件审批
OWNER_EMAIL=owner@example.com
APP_BASE_URL=https://exam.example.com
SHARE_CODE=随机校验码
# 方式 B：本地审批（不依赖外网；仅可信环境）
# LOCAL_APPROVAL=1
```

> **正式使用前必须修改默认口令和考试码。** 演示默认值写在登录页和 README 中，不能用于真实考试。
>
> **凭据审批说明：** 邮件模式通过第三方 FormSubmit 发送，邮件正文包含新考试码和新监考口令，并带有 30 分钟内有效的批准/拒绝链接；配置 `SHARE_CODE` 后链接还会校验该码。FormSubmit 在部分网络环境下无法访问，此时可使用 `LOCAL_APPROVAL=1`：不发送邮件，直接把批准/拒绝链接显示在监考端。本地模式只适合可信单机/局域网，不要在对公网开放的部署中开启。

---

## 4. 使用流程

1. 监考打开 `http://127.0.0.1:4380/proctor`，用口令登录。
2. 监考端点“试卷设置”，确认题目数量（1–100）、时长、考试码、语言和每题测试用例；可新增、删除、上移、下移题目。
3. 监考端点“开始考试”。
4. 学生打开 `http://127.0.0.1:4380/student`，用姓名、学号、考试码进入。
5. 学生点右上角题号展开全部题号并切换题目，写代码，点“运行样例”检查；确认后点“提交本题”。可点“隐藏运行区”扩大代码区；题目字号可在题目区右上角调整。
6. 监考点学生行查看每道题的代码快照、判题结果和事件；可强制交卷。
7. 时间到或监考点“结束考试”后，所有未提交的题目锁定并按 0 分计。
8. 监考端“导出 CSV”保存成绩。

### 重置

“重置本场”会清空当前所有学生、代码、事件和成绩，但保留试卷配置，状态回到“待开始”。操作不可撤销。

---

## 局域网 / 远程使用

默认只监听 `127.0.0.1`，所以别的电脑打不开是正常的。要让同一间教室/同一个 Wi-Fi 的学生使用：

### 同一局域网（推荐）

1. 先关闭正在运行的 CodeExam。
2. 双击便携包里的 `CodeExam-LAN.bat`，它会设置 `HOST=0.0.0.0` 再启动程序。
3. 如果 Windows 弹防火墙提示，选择“允许访问”；也可以管理员 PowerShell 执行：

```powershell
netsh advfirewall firewall add rule name="CodeExam 4380" dir=in action=allow protocol=TCP localport=4380
```

4. 在宿主电脑执行 `ipconfig`，找到当前网卡的 IPv4，例如 `192.168.1.20`。学生打开：

```text
http://192.168.1.20:4380/student
```

监考端打开：

```text
http://192.168.1.20:4380/proctor
```

5. 所有电脑必须在同一个局域网，且路由器没有开启“AP 隔离/客户端隔离”。

也可以不用批处理，在 `.env` 里设置：

```ini
HOST=0.0.0.0
PORT=4380
```

然后正常启动。**不要把 `127.0.0.1` 的地址发给学生**，那是每台电脑自己的本机地址。

### 不在同一局域网

- 推荐 **Tailscale / ZeroTier** 组一个私有虚拟局域网：宿主和学生都安装，学生用宿主虚拟 IP 访问；比直接暴露公网安全。
- 不建议把当前版本直接端口转发到公网。学生代码是在宿主电脑的用户权限下真实执行的，不是沙箱；公网暴露等于把电脑交给别人。
- 真正远程考试请改用 Judge0 / Piston 或 Docker 隔离 runner，再加 HTTPS、身份认证和限流。

### 只是把软件发给别人

直接把 `CodeExam-Windows.zip` 发给对方，解压后运行 `CodeExam.exe` 即可单机使用。这种方式每台电脑的数据互不相通。

---

## 5. 多语言运行矩阵

运行器在 `server/src/languages.js` 中定义，启动时探测本机命令：

| 语言 | 编译 | 运行 | 说明 |
| --- | --- | --- | --- |
| Python 3 | `python -I -m py_compile main.py` | `python -I main.py` | 系统 `python` 或 `PYTHON_BIN` |
| Java 21 | `javac -encoding UTF-8 Main.java` | `java -Xmx256m Main` | 类名固定为 `Main` |
| JavaScript | `node --check main.js` | `node --max-old-space-size=128 main.js` | 使用服务端同一个 Node |
| C11 | `gcc -std=c11 -O2 main.c -o main` | `./main` 或 `main.exe` | 检测到 `gcc` 才开放 |
| C++17 | `g++ -std=c++17 -O2 main.cpp -o main` | `./main` 或 `main.exe` | 检测到 `g++` 才开放 |

没有安装的语言不会出现在学生端下拉框中；`/api/health` 会返回每个语言的 `available` 和原因。

### 判题规则

- 每个测试用例单独启动一次子进程。
- 运行超时 2.5 秒，编译超时 15 秒。
- 输出上限 64 KB，超过会终止并标记 `output_limit`。
- 输出比较：统一换行、去掉每行末尾空格、忽略末尾空行；**不忽略**行内空格、大小写和中间空行。
- 全局最多同时跑 2 个判题任务，避免一台机器被瞬间打满。
- Java 使用 `-Xmx256m`，Node 使用 `--max-old-space-size=128`；Python 没有强制内存上限。
- 错误行号解析：
  - Python：`File "...", line N`、`SyntaxError (...)`；
  - Java：`Main.java:N: error: ...`；
  - JavaScript：`main.js:N`；
  - C：`main.c:N:C: error: ...`；
  - C++：`main.cpp:N:C: error: ...`。

---

## 6. 架构

```text
┌──────────────────────────────┐        ┌──────────────────────────────┐
│ 学生端 (React + Monaco)       │        │ 监考端 (React)                │
│ 题目 / 编辑器 / 运行 / 交卷    │        │ 统计 / 考生 / 事件 / 设置      │
└──────────────┬───────────────┘        └──────────────┬───────────────┘
               │  HTTP + SSE                            │  HTTP + SSE
               └──────────────────┬─────────────────────┘
                                  ▼
                     ┌─────────────────────────┐
                     │ Express API             │
                     │ 鉴权 / 状态 / 事件 / SSE │
                     └────────────┬────────────┘
                                  │
              ┌───────────────────┼───────────────────┐
              ▼                   ▼                   ▼
     ┌────────────────┐  ┌────────────────┐  ┌────────────────┐
     │ JSON 数据文件   │  │ 本地判题 runner │  │ 静态前端 dist   │
     │ db.json        │  │ 子进程 + 临时目录│  │ web/dist       │
     └────────────────┘  └────────────────┘  └────────────────┘
```

### 目录

```text
code-exam/
  server/
    src/
      index.js        # Express 路由、SSE、鉴权、启动
      store.js        # 考试/学生/事件/提交、JSON 持久化
      seed.js         # 默认试卷
      languages.js    # 语言探测与命令
      runner.js       # 编译、运行、超时、输出限制
      diagnostics.js  # 编译/运行错误行号解析
      env.js          # 读取根目录 .env
    test/             # node:test 测试
  web/
    src/
      pages/          # Landing / StudentPage / ProctorPage
      components/     # Monaco 编辑器 / 结果面板
      api.ts          # API 客户端
      types.ts        # 共享类型
      styles.css      # 深色考试 UI
  launcher/CodeExam.cs # Windows WinForms 启动器
  README.md
```

---

## 7. API 摘要

所有写操作使用 JSON；学生/监考令牌放在请求体或查询参数中。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查、语言可用性、`ai:false` |
| GET | `/api/config` | 公开试卷（不含隐藏用例）、语言、服务器时间 |
| POST | `/api/student/join` | 姓名 + 学号 + 考试码加入 |
| GET | `/api/student/state` | 学生状态（需 token） |
| POST | `/api/student/save` | 自动保存某道题、某种语言的代码（带 `questionId`） |
| POST | `/api/student/heartbeat` | 在线心跳 |
| POST | `/api/student/event` | 上报切屏/粘贴等事件 |
| POST | `/api/student/run` | 运行某道题的公开样例（带 `questionId`） |
| POST | `/api/student/submit` | 提交某道题：样例 + 隐藏用例（带 `questionId`） |
| POST | `/api/proctor/login` | 监考口令换 token |
| GET | `/api/proctor/state` | 全量监考状态 |
| POST | `/api/proctor/exam/start` | 开始考试 |
| POST | `/api/proctor/exam/end` | 结束考试 |
| POST | `/api/proctor/exam/reset` | 清空本场数据 |
| PUT | `/api/proctor/exam` | 修改试卷（考试中禁止） |
| POST | `/api/proctor/credentials/request` | 申请修改考试码/监考口令（需当前口令） |
| GET | `/api/credentials/:token/decision` | 审批链接：`action=approve\|reject`，可选 `sharecode` |
| POST | `/api/proctor/student/:id/force-submit` | 强制交卷 |
| POST | `/api/proctor/student/:id/remove` | 剔除考生，禁止重新进入本场 |
| GET | `/api/proctor/export` | CSV 导出 |
| GET | `/api/proctor/weekly` | 周记总览：所有账号 + 各自的每周记录（需监考 token） |
| POST | `/api/account/register` | 注册周记账号（用户名 3–20、密码 ≥6） |
| POST | `/api/account/login` | 登录周记账号，返回新 token |
| GET | `/api/account/weekly` | 本人周记列表（需 accountId + token） |
| PUT | `/api/account/weekly` | 新增/修改某一周的记录，内容为空即删除 |
| DELETE | `/api/account/weekly/:id` | 删除本人的某条周记 |
| GET | `/api/stream?role=student\|proctor&token=...` | SSE 实时状态 |

### 安全边界（务必阅读）

这是一个**可用的本地 MVP**，不是生产级监考平台：

- 学生代码在**本机子进程**中运行，不是安全沙箱。它可以读取当前用户能读取的文件、访问网络。**不要把它直接暴露到不可信网络，也不要运行来源不明的代码。**
- 正式考试请把 `runner.js` 替换为 Judge0 / Piston，或使用 Docker / gVisor / Firecracker 做容器隔离，并限制网络、文件系统、CPU、内存。
- 学生 token 存在 `localStorage`，SSE token 在查询参数中；生产环境应改为 HTTPS + HttpOnly Cookie / 短期签名 token。
- JSON 文件适合单机演示；生产环境应换 PostgreSQL/SQLite，并做备份、审计和并发控制。
- 没有 TLS、没有限流、没有 CSRF 防护、没有多机部署；默认单场考试。
- “切屏/失焦”等事件只是浏览器可观测信号，不是可靠的作弊证据，也不能防止外接设备。

---

## 8. GitHub 参考

本项目参考以下开源项目的架构与交互，**没有直接复制其代码**。各自遵循原项目许可证。

| 项目 | 参考点 | 链接 |
| --- | --- | --- |
| Judge0 | 把不可信代码放进隔离执行服务，通过 API 返回编译错误和 verdict | <https://github.com/judge0/judge0> |
| Piston | 多语言 runtime 矩阵、统一执行接口 | <https://github.com/engineer-man/piston> |
| HUSTOJ | 题目、提交、判题状态、榜单的经典评测流程 | <https://github.com/hustoj/hustoj> |
| Monaco Editor | VS Code 同源编辑器、marker 错误定位 | <https://github.com/microsoft/monaco-editor> |
| Judge-Girl | 云原生在线判题系统的服务拆分参考 | <https://github.com/Judge-Girl/Judge-Girl> |

本项目的取舍：

- 保留 Judge0 / Piston 的“执行与业务分离”思路，但 MVP 先用本地子进程降低启动门槛；
- 参考 HUSTOJ 的“题目 → 提交 → 用例 → 状态”链路；
- 用 Monaco 的 marker 把编译器错误映射到编辑器行；
- 学生端/监考端分离，参考 Judge-Girl 等系统的角色划分。

---

## 9. 测试

```powershell
cd server
node --test
```

当前测试覆盖：

- Python 正常通过、运行时错误行号；
- JavaScript 语法错误行号、正常运行；
- Java 编译、运行、编译错误行号（强制英文编译器输出）；
- C11 编译、运行与编译错误行号（检测到 gcc 时执行，否则跳过）；
- C++17 编译与运行（检测到 g++ 时执行，否则跳过）；
- 空代码拒绝；
- API 鉴权、加入、运行、提交、隐藏用例脱敏、监考视图、强制交卷、CSV 导出、结束后的短暂交卷宽限；
- 多题考试：101 道题被拒绝、题目增删与排序、分题保存代码、分题提交、部分交卷状态、整卷平均分；
- 监考端剔除考生：立即从列表/统计/导出中移除、学生令牌失效、禁止重新进入、重置后可重新入场；
- 凭据修改申请的当前口令校验、审批链接校验码、批准后轮换口令并清空监考会话。
- 周记账号：注册、重名拒绝、错误密码、跨账号读取 401、管理员总览、删除记录。

本机实测结果（Node 24 / Python 3.14 / JDK 21 / Windows）：

```text
tests 16
pass 16
fail 0
```

> 这些是自动化测试结果，不代表已在真实多用户考试、弱网、长时间运行或真实手机浏览器上做过压测。

---

## 10. 常见问题

### 学生端看不到 Java / C / C++？

- Java：确认 `javac -version` 和 `java -version` 可执行，或设置 `JAVA_HOME`。
- C / C++：Windows 需要安装 MinGW / MSYS2，并让 `gcc`、`g++` 进入 PATH（两者可以来自同一个 MinGW 安装）。
- 打开 `/api/health` 查看 `available` 和 `reason`。

### 端口被占用？

```powershell
$env:PORT=4390
pnpm start
```

开发模式还需要同步修改 `web/vite.config.ts` 的代理端口。

### 数据在哪里？

默认 `server/data/db.json`。删除该文件会重新生成默认试卷；监考端“重置本场”只清学生数据，不删试卷。

### 为什么隐藏用例不显示输入输出？

学生交卷后只返回通过/失败，防止把隐藏测试用例带走。监考端可以看到完整结果。

### 是否支持手机？

页面是响应式的，但 Monaco 编辑器在手机上体验有限。正式考试建议桌面浏览器 + 全屏。

---

## 11. 许可证与声明

本项目为学习/演示用途的 MVP。第三方项目（Judge0、Piston、HUSTOJ、Monaco、Judge-Girl）的版权和许可证归各自作者所有；使用或再分发前请核对对应仓库的 LICENSE。

如果用于真实考试，请先完成安全加固、隐私告知、数据备份和压力测试。