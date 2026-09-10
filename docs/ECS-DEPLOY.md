# 阿里云 ECS 部署指南：Alibaba Cloud Linux 3.2104 LTS 64 位

应用采用 Node.js + SQLite 单机部署，Nginx 负责 HTTP 入口，systemd 负责开机启动和异常重启。无需 Docker、MySQL、Redis、PM2，也不需要安装独立 SQLite 服务。

用户在页面输入自定义 ID，无需注册密码。相同 ID 在不同浏览器里代表同一位测试者；所有能访问应用的人都能查看、导出用户记录。这是本轮测试约定，并非身份验证。

## 1. 镜像与实例配置

| 项目 | 选择 |
| --- | --- |
| 镜像类型 | **公共镜像 → Alibaba Cloud Linux → Alibaba Cloud Linux 3.2104 LTS 64 位** |
| 实例架构 | x86，不选 ARM；按控制台镜像兼容列表选择实例规格 |
| 建议起步配置 | 2 vCPU、2 GiB 内存；少量测试用户使用，后续依据负载调整 |
| 系统盘 | 40 GiB ESSD 起步 |
| 公网 | 分配公网 IPv4 或绑定 EIP；3～5 Mbps 可作为小规模测试起点 |
| 登录 | 按控制台配置 SSH 密钥或密码 |

本指南针对你已选择的 Alibaba Cloud Linux 3.2104 LTS，不需要更换或重装镜像。以下 Node 二进制按 x86_64 架构编写，先用 `uname -m` 核对。该系统基于 Linux 5.10，包含 glibc 2.32；安装系统提供的 libstdc++ 后可按下文使用 Node 官方二进制，无需自行编译。[阿里云系统说明](https://help.aliyun.com/en/ecs/user-guide/alibaba-cloud-linux)、[Node 平台要求](https://github.com/nodejs/node/blob/v24.20.0/BUILDING.md#platform-list)

地域按测试用户位置选择。若使用中国内地 ECS 对外提供网站，请先确认接入备案要求；中国香港等非内地节点的 ICP 条件不同，见[阿里云备案接入说明](https://help.aliyun.com/zh/icp-filing/basic-icp-service/user-guide/icp-filing-server-access-information-check)。下面先使用公网 IP + HTTP 进行连接验证，不涉及域名证书配置。

在实例安全组入方向放行 TCP 80（测试用户访问）和 TCP 22（你自己的 SSH 连接）。应用的 3000 端口只监听本机，无需向公网开放。如果系统已启用 firewalld，也需要放行 HTTP，具体命令见第 6 节。安全组操作见[官方说明](https://help.aliyun.com/zh/ecs/user-guide/security-group-rules)。

## 2. 登录并安装基础依赖

以下服务器命令在 Alibaba Cloud Linux 3 的 Bash 中执行。示例用 `root` 登录；若你配置了其他用户名，请替换。Windows PowerShell 中连接：

```powershell
ssh root@你的ECS公网IP
```

在 ECS 上执行：

```bash
cat /etc/os-release
uname -m
# 应确认是 Alibaba Cloud Linux 3，且架构输出 x86_64。
sudo dnf makecache
sudo dnf install -y ca-certificates curl xz tar gzip nginx git libstdc++
nginx -v
```

Alibaba Cloud Linux 3 使用 RPM/DNF 软件包体系；上面的安装也可使用兼容的 `yum` 命令。`xz` 是此系统的包名。阿里云的 Nginx 安装与目录说明见[官方指南](https://help.aliyun.com/en/dns/build-an-nginx-based-url-forwarding-structure)。

从 **npmmirror 国内镜像**下载 Node.js 24 LTS x64 二进制，ECS 无需连接 nodejs.org。下面固定使用文档编写时的 **24.20.0**，也可使用更新的 24.x LTS 补丁版本；项目最低要求是 22.18.0。不使用系统默认 Node 模块流，以免安装到缺少内置 SQLite 的旧版本。[npmmirror 镜像站](https://npmmirror.com/)。已从当前工作环境确认该版本的校验清单与 x64 安装包链接返回 HTTP 200；你的 ECS 仍需按实际网络验证

```bash
NODE_VERSION=v24.20.0
NODE_ARCHIVE="node-${NODE_VERSION}-linux-x64.tar.xz"
NODE_MIRROR=https://npmmirror.com/mirrors/node
cd /tmp
curl -fL --retry 3 --connect-timeout 15 --max-time 600 -o "$NODE_ARCHIVE" "${NODE_MIRROR}/${NODE_VERSION}/${NODE_ARCHIVE}"
curl -fL --retry 3 --connect-timeout 15 --max-time 120 -o node-shasums.txt "${NODE_MIRROR}/${NODE_VERSION}/SHASUMS256.txt"
grep " ${NODE_ARCHIVE}$" node-shasums.txt | sha256sum --check
# 上一步应显示 OK，失败时不要继续解压。
sudo mkdir -p /opt
sudo tar -xJf "$NODE_ARCHIVE" -C /opt
sudo ln -sfn "/opt/node-${NODE_VERSION}-linux-x64/bin/node" /usr/local/bin/node
sudo ln -sfn "/opt/node-${NODE_VERSION}-linux-x64/bin/npm" /usr/local/bin/npm
sudo ln -sfn "/opt/node-${NODE_VERSION}-linux-x64/bin/npx" /usr/local/bin/npx
export PATH=/usr/local/bin:$PATH
node --version
npm --version
node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(':memory:'); console.log(db.prepare('SELECT 1 AS ok').get()); db.close();"
```

最后的 SQLite 检查应输出含 `ok: 1` 的结果。若 `uname -m` 是 `aarch64`，不要运行上面的 x64 安装，应把下载文件和软链接路径中的 `linux-x64` 全部换成 `linux-arm64`。

Node 包含 npm 和 `node:sqlite`。生产运行时没有额外 npm 依赖；构建时需要 `package-lock.json` 锁定的 TypeScript/Vite，下一步的 `npm ci` 会自动安装。

### 备用方式：本地下载后上传 Node 安装包

如果 ECS 连国内镜像也超时，可在本地 **Windows PowerShell** 下载同一个 Linux 安装包和校验清单，再通过 scp 上传；不要下载 Windows 版 Node。

```powershell
$nodeVersion = 'v24.20.0'
$nodeArchive = "node-$nodeVersion-linux-x64.tar.xz"
$nodeMirror = "https://npmmirror.com/mirrors/node/$nodeVersion"
curl.exe -fL --retry 3 "$nodeMirror/$nodeArchive" -o "$env:TEMP\$nodeArchive"
curl.exe -fL --retry 3 "$nodeMirror/SHASUMS256.txt" -o "$env:TEMP\node-shasums.txt"
scp "$env:TEMP\$nodeArchive" "$env:TEMP\node-shasums.txt" root@你的ECS公网IP:/tmp/
```

上传成功后回到 ECS，执行 `NODE_VERSION=v24.20.0`、`NODE_ARCHIVE="node-${NODE_VERSION}-linux-x64.tar.xz"` 和 `cd /tmp`，然后从上方的 `grep ... | sha256sum --check` 开始继续校验、解压和安装，跳过两条 curl 下载命令。

## 3. 上传源码

在你本地 **Windows PowerShell** 中执行。用 `git archive` 打包：它只取已提交的内容，天然排除 `data/`、`.git/`、`node_modules/` 与旧构建产物，也不会因为仓库新增了根文件而漏打。仓库地址 <https://github.com/cheeeeeeen/K_or_M>。

```powershell
Set-Location D:\projects\K_or_M
git archive --format=tar.gz -o "$env:TEMP\k-or-m-src.tar.gz" main
scp "$env:TEMP\k-or-m-src.tar.gz" root@你的ECS公网IP:/tmp/k-or-m-src.tar.gz
```

`.gitattributes` 已把 `docs/superpowers/`（设计文档与实现计划）标为 `export-ignore`，不会进入部署包。

若本地不是 Git 仓库，可以退回手写文件清单——但**每次仓库新增根文件都必须同步改这一行**，漏掉的文件在服务器上不会报错，只会静默缺失：

```powershell
tar -czf "$env:TEMP\k-or-m-src.tar.gz" package.json package-lock.json index.html analytics.html tsconfig.json vite.config.ts src server scripts tests examples docs deploy README.md
```

使用 SSH 私钥时，在 ssh/scp 命令中加入 `-i 你的私钥路径`。不要把 Windows 的 node_modules 上传给 Linux 使用。

在 Windows 上直接 `tar` 工作目录会把源码的 LF 写成 CRLF（Git 检出时的换行转换所致）。Node 与 Vite 都不受影响，但用 `sha256sum` 比对服务器与本地源码时会**每个文件都显示不一致**，看着像服务器被改过。`git archive` 写出的是仓库里存的 LF，没有这个问题；若用的是手写清单那条命令，比对前先 `tr -d '\r'` 规范化。

## 4. 创建运行目录、安装并构建

在 **ECS** 上执行：

```bash
id km >/dev/null 2>&1 || sudo useradd --system --create-home --home-dir /home/km --user-group --shell /sbin/nologin km
sudo mkdir -p /opt/k-or-m /var/lib/k-or-m
sudo tar -xzf /tmp/k-or-m-src.tar.gz -C /opt/k-or-m
sudo chown -R km:km /opt/k-or-m /var/lib/k-or-m
cd /opt/k-or-m
sudo -H -u km env PATH=/usr/local/bin:/usr/bin:/bin npm ci --include=dev --registry=https://registry.npmmirror.com
sudo -H -u km env PATH=/usr/local/bin:/usr/bin:/bin npm test
sudo -H -u km env PATH=/usr/local/bin:/usr/bin:/bin npm run build
```

`km` 用户及其同名组负责运行应用，`sudo -H` 会让 npm 缓存写入该用户的家目录。每一步成功后再继续。`npm test` 不需要浏览器或 MTGCH 网络；可选的 browser-check 不属于 ECS 安装步骤。npm ci 已指定 npmmirror 的 npm 包镜像，不修改系统全局配置或项目锁文件。若下载仍超时，先检查 ECS 出网和 DNS；Node 安装包可使用第 2 节的本地上传方式。

## 5. 启动后台服务

项目已提供 `deploy/k-or-m.service`：

```bash
sudo cp /opt/k-or-m/deploy/k-or-m.service /etc/systemd/system/k-or-m.service
sudo systemctl daemon-reload
sudo systemctl enable --now k-or-m
sudo systemctl status k-or-m --no-pager
curl -f http://127.0.0.1:3000/api/health
```

最后应返回 `{"ok":true}`。服务默认设置：

```text
程序目录 /opt/k-or-m
用户 km
HOST=127.0.0.1
PORT=3000
DATA_DIR=/var/lib/k-or-m
数据库 /var/lib/k-or-m/k-or-m.sqlite
```

数据独立于源码目录，后续更新代码不会覆盖数据库。不要使用 `npm run dev` 或 Vite preview 作为公网生产服务。

## 6. 配置 Nginx 与 HTTP 访问

Alibaba Cloud Linux 3 的主配置是 `/etc/nginx/nginx.conf`，站点配置放在 `/etc/nginx/conf.d/`。安装包可能在主配置内带有默认 server 块；仅复制一个同样监听默认 80 的配置可能导致 `duplicate default server`。

以下步骤用于**新建、只运行本应用的 ECS**：先备份原主配置，再使用项目提供的专用主配置，只加载 K/M 站点文件，避免默认站点冲突。如果已有其他网站，不替换主配置，而应在现有配置中为本应用添加独立域名，并调整站点里的 `default_server`。

```bash
sudo mkdir -p /etc/nginx/conf.d
sudo cp -a /etc/nginx/nginx.conf "/etc/nginx/nginx.conf.before-km-$(date +%Y%m%d-%H%M%S)"
sudo cp /opt/k-or-m/deploy/nginx.conf /etc/nginx/conf.d/k-or-m.conf
sudo cp /opt/k-or-m/deploy/nginx-alinux-main.conf /etc/nginx/nginx.conf
sudo nginx -t
# 必须出现 syntax is ok / test is successful 后再启动或重载。
sudo systemctl enable --now nginx
sudo systemctl reload nginx
curl -f http://127.0.0.1/api/health
```

主配置使用软件包创建的 `nginx` 用户，站点把 80 转发到 Node 3000；保留原始 Host，上传限制为 20 MB，读取超时为 600 秒。相关指令见 [Nginx 官方代理文档](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)。

如果本机 3000 健康检查正常、80 返回 502，且 Nginx 日志含 `Permission denied`，检查 SELinux：

```bash
getenforce
# 仅在输出 Enforcing 且日志确认为连接被阻止时执行：
sudo setsebool -P httpd_can_network_connect on
```

无需关闭 SELinux。若命令不存在且未启用该机制，可跳过这一项。

检查系统防火墙：

```bash
systemctl is-active firewalld
```

若输出 `inactive` 或服务未安装，不需要额外安装或开启。若输出 `active`：

```bash
sudo firewall-cmd --get-active-zones
# 以下假设公网网卡在 public 区域；若上一步不同，替换 --zone 的值。
sudo firewall-cmd --zone=public --permanent --add-service=http
sudo firewall-cmd --reload
```

保持已有 SSH 规则。ECS 安全组也必须放行 80。现在用浏览器打开 `http://你的ECS公网IP`。本版本兼容普通 HTTP 下的用户 ID 设置和标识复制。

## 7. 分发给测试者与查看数据

1. 分发 URL，请每位测试者约定一个不同 ID，例如 `tester-01`、`张三`。
2. 在顶部输入 ID 并点击“使用此 ID”。支持 1～40 个字母、汉字、数字及 `_.@-`；区分大小写，首尾空白会去除。
3. 导入套牌、做 K/M 决定。每条记录包含可读 `userName`、内部 `userId`、套牌、种子、编号、七张牌、先后手、对手集合/类型、决定、评分与时间。
4. 页面“用户记录”点击“刷新用户列表”，选择某个用户查看历史，或“导出此用户”。左侧“导出 JSONL”导出所有人的数据。
5. 在“我的套牌统计”中选择自己的套牌，可查看 K/M 比例、星级分布、平均分及中位数；提交后自动刷新。
6. 更换设备时输入完全相同 ID，便可继续使用同一身份。换 ID 是切换身份，不会重命名或转移旧数据。

这里的历史是每个手牌/场景的最新决定，重复提交会更新原记录，不是每次点击的审计日志。旧匿名 UUID 数据保留，并在列表标为“旧匿名”。不用用户 ID 参与随机算法，因此不同人仍可复现相同场景。

后台读取接口：

```bash
# 用户列表及每人记录数
curl -f http://127.0.0.1:3000/api/users
# 全部决定
curl -f http://127.0.0.1:3000/api/export -o /tmp/k-or-m-all.jsonl
# 使用 users 接口返回的内部 UUID，不是可读用户 ID
curl -f 'http://127.0.0.1:3000/api/history?userId=替换为UUID&offset=0'
curl -f 'http://127.0.0.1:3000/api/export?userId=替换为UUID' -o /tmp/k-or-m-user.jsonl
```

## 8. 备份、迁移和更新

**完整备份**：SQLite WAL 模式下，不要在服务运行时只复制 `.sqlite` 主文件——WAL 里可能有尚未合并的数据，直接复制会拿到撕裂的副本。停止服务后打包整个数据目录：

```bash
sudo mkdir -p /var/backups/k-or-m
sudo systemctl stop k-or-m
sudo tar -czf "/var/backups/k-or-m/data-$(date +%Y%m%d-%H%M%S).tar.gz" -C /var/lib k-or-m
sudo systemctl start k-or-m
```

用 scp 下载备份到本地。完整备份包含用户列表、决定和卡牌元数据缓存；浏览器直接加载的卡图不在数据库里。在线导出 JSONL 不需要停机，但只包含决定及其用户字段，不包含尚未提交决定的用户或卡牌缓存。

**不停服务的完整快照**：SQLite 的 `VACUUM INTO` 会写出一个一致的副本，不需要停机，也不受 WAL 未合并的影响。更新前做一次比停服务打包更省事：

```bash
sudo mkdir -p /var/backups/k-or-m
sudo node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/var/lib/k-or-m/k-or-m.sqlite');d.exec(\"VACUUM INTO '/var/backups/k-or-m/db-$(date +%Y%m%d-%H%M%S).sqlite'\");d.close()"
# 读回核对条数与源库一致后再继续
```

**导入现有本地决定**：在本地旧应用导出 JSONL，再到 ECS 应用导入。旧匿名数据保持匿名，不自动归入新 ID。若要迁移整个 SQLite 数据集，先停止源和目标服务，将整个源 data 目录内容复制到目标 `/var/lib/k-or-m`（先备份目标，避免覆盖已有测试结果），修正所有者为 km 后启动。

**更新源码**：重新执行本地打包和上传，然后在 ECS 上执行：

```bash
sudo systemctl stop k-or-m
sudo tar -xzf /tmp/k-or-m-src.tar.gz -C /opt/k-or-m
sudo chown -R km:km /opt/k-or-m
cd /opt/k-or-m
sudo -H -u km env PATH=/usr/local/bin:/usr/bin:/bin npm ci --include=dev --registry=https://registry.npmmirror.com
sudo -H -u km env PATH=/usr/local/bin:/usr/bin:/bin npm test
sudo -H -u km env PATH=/usr/local/bin:/usr/bin:/bin npm run build
sudo systemctl start k-or-m
curl -f http://127.0.0.1:3000/api/health
```

先备份源码和数据；构建失败时保留输出排查，不要宣称更新成功。若 service 配置也有修改，重新复制并执行 daemon-reload。用户浏览器刷新即可读取新前端。

## 9. 排查

```bash
sudo journalctl -u k-or-m -n 100 --no-pager
sudo journalctl -u k-or-m -f
sudo nginx -t
sudo tail -n 50 /var/log/nginx/error.log
sudo ss -lntp
```

| 现象 | 检查 |
| --- | --- |
| 公网无法连接，但本机 health 正常 | 公网 IP、ECS 安全组 80、已启用的 firewalld 规则 |
| 502 | k-or-m 是否启动、Node 路径与版本、端口 3000；Permission denied 时检查 SELinux |
| duplicate default server | 确认使用专用主配置，只 include 一份 k-or-m.conf |
| Node 报 GLIBCXX 缺失 | `sudo dnf upgrade -y libstdc++` 后重新执行 Node/SQLite 检查 |
| npm 缓存 EACCES | 使用文档的 `sudo -H -u km`，确认 /home/km 所有者 |
| SQLite 无法写入 | `/var/lib/k-or-m` 及其中文件归 km 所有 |
| 页面提示先设置 ID | 在顶部点击“使用此 ID”，再提交 |
| 其他人统计为空 | 需要另一个 ID 对相同手牌、先后手及对手场景留下决定 |
| 卡牌查询失败 | ECS 能否访问 `https://mtgch.com/api/v1/result?q=Forest`；已有缓存可继续使用 |
| 图片失败 | 浏览器访问 MTGCH 图片域名是否正常；会回退为牌名 |

本次在本地完成了自动化测试与生产构建；Alibaba Cloud Linux 3 上的 dnf/systemd/Nginx 步骤尚未实际远程执行，需要按文档在你购买的实例上运行与验收。

Izzet Prowess 10.20%
Esper Goryo's 9.90%
Esper Blink 7.10%
Izzet Affinity 5.10%
Devoted Druid Combo 4.30%
Mono-Green Eldrazi 4.20%
Boros Energy 3.70%
Mono-Green Broodscale 3.60%
Boros Land Destruction 3.20%
Living End 3.00%
Gruul Broodscale 2.70%
Eldrazi Tron 2.70%
Amulet Titan 2.50%
Simic Neoform 2.50%
Domain Zoo 2.50%
Other 32.90%