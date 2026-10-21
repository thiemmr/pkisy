# 云服务器上的双版本发布

适用于一台 Linux 云服务器上的 `compose.production.yaml`：Caddy 提供 HTTPS，PostgreSQL 保存业务数据，Redis 同步房间事件。可以部署在 DigitalOcean 或其他能运行 Docker 的云主机上。WSL 仅作开发测试，不需要把 WSL 容器搬到服务器。

发布工具：`scripts/release.py`；叠加配置：`compose.release.yaml`。需要 Python 3.10+、Docker Engine 和 Docker Compose 2.24.4+。服务器需要能够同时运行两套应用，构建时也会消耗 CPU 和内存。

环境文件必须提供正式 `PUBLIC_SITE_URL`（当前 `https://www.piksy.party`）。`prepare` 从 Compose 解析公开 build arg，传给 Docker，用于英语首页预渲染、canonical、sitemap 和 robots；不访问线上服务或数据库生成首页。导出或渲染失败会停止构建，不会启动候选。地址修改后需重新 prepare，详见 [首页 SEO](seo.md)。

## 先理解实际保证

入口一直是同一个域名，数据库一直是原来的 PostgreSQL。准备新版时旧版继续接收请求；检查通过后，通过 Caddy reload 将新请求切到新版。脚本不停止旧容器、不重启数据库、不删除卷，也不自动恢复旧数据库。

这是一套减少发布中断的工具，不是任何代码修改都能无感上线的保证：

- 新版和旧版必须兼容同一数据库、API、房间状态和后台任务格式。用户已打开的旧前端可能继续使用很久。
- 应用目前在启动时自动执行数据库迁移。**prepare 就会启动新版并访问正式数据库，不是隔离测试环境。** 新版也会开始处理后台任务；不能等到 switch 前才审核这些修改。先在独立测试数据库上验证发布版本。
- 单纯增加页面、文案或兼容的接口通常更容易平滑发布。删列、字段改名、收紧约束、变更游戏状态/解说版本等，需要专门设计迁移或安排维护窗口。当前后台任务虽有 PostgreSQL 锁和租约，但这不能保证不同业务版本混跑安全。
- Caddy reload 后现有 WebSocket 最多继续保留一小时，之后可能断开并由前端重连。不能承诺连接永远不断。普通请求有机会在旧实例上完成。
- AI 初次生成的请求去重缓存是进程内状态；跨版本切换后的重复请求可能再次调用模型。发布时不要主动要求所有用户刷新或重复提交。
- 健康检查只验证应用、数据库和 Redis；它不代替登录、游戏功能和数据库兼容性验证，也不调用付费 AI。

## 一次性：首次在云服务器上线

域名尚未配置时，可以先部署私有预览容器。准备好源码和服务器自己的 `/root/pkisy/.env.production` 后，使用以下命令；数据库卷与后续生产部署相同：

```bash
docker compose --env-file /root/pkisy/.env.production -f compose.production.yaml -f compose.bootstrap.yaml build app
docker compose --env-file /root/pkisy/.env.production -f compose.production.yaml -f compose.bootstrap.yaml up -d --wait postgres redis app
curl --fail http://127.0.0.1:8000/api/health
```

应用仅绑定服务器回环地址 `127.0.0.1:8000`，未对公网开放，也不启动 Caddy。通过本机 SSH 转发 `-L 18000:127.0.0.1:8000` 后，在本机浏览器访问 `http://127.0.0.1:18000`。该预览使用 HTTP Cookie，Google 登录需等待正式 HTTPS 地址和 OAuth 配置就绪。未填 AI 密钥时只能验证内置游戏和基础功能。

DNS 就绪后，按下面的正式启动命令运行，不再叠加 `compose.bootstrap.yaml`。应用容器会被重新创建，恢复安全 Cookie 和 HTTPS 来源配置，移除临时端口映射，并启动 Caddy；数据卷保留。首次对外开放前再执行 `release.py init`。

1. 按 [生产部署指南](deploy-digitalocean.md) 准备 Linux、Docker、域名解析和防火墙，上传或克隆完整仓库到 `/opt/piksy`。只开放必要的 80/443 和管理端口，数据库与应用端口不对公网发布。
2. 创建服务器自己的 `/root/pkisy/.env.production`，填写域名、数据库密码、AI 和登录配置。不要覆盖既有配置，不要把真实配置提交到 Git。
3. 在服务器项目根目录启动初始版本：

```bash
cd /opt/piksy
docker compose --env-file /root/pkisy/.env.production -f compose.production.yaml config --quiet
docker compose --env-file /root/pkisy/.env.production -f compose.production.yaml up -d --build
curl --fail https://你的实际域名/api/health
```

4. **在邀请用户之前**接入发布代理：

```bash
python3 scripts/release.py --env-file /root/pkisy/.env.production init
python3 scripts/release.py --env-file /root/pkisy/.env.production status
curl --fail https://你的实际域名/api/health
```

`init` 会复用原数据库和证书卷，把 Caddy 的配置改为挂载运行目录；这一次会重建 Caddy，已有连接可能断开。后续 switch 仅重载配置。若接入的是已经有用户的生产环境，这一步安排维护窗口。

脚本默认 Compose 项目名是生产文件中的 `piksy`。原来如果使用了其他 `-p` 名称，每次脚本调用都需要指定相同项目，例如 `python3 scripts/release.py --env-file /root/pkisy/.env.production --project mysite status`。脚本发现该项目没有运行中的 PostgreSQL/Redis 时会停止，不会另建一个空数据库。环境文件也可用 `--env-file /绝对路径/.env.production` 指定。

初始化后，不要再用原来单文件的 `up -d --build` 做日常发布，否则可能重新创建旧入口配置。也不要对整个双版本配置运行无服务名的 `up`、`down`、`--remove-orphans` 或 `down -v`。

## 每次发布：准备、检查、切换

本地开发与测试完成后，将代码提交到自己的 Git 仓库。在云服务器上同步经过验证的发布提交。若服务器跟踪的分支就是待发布版本且工作区干净，可执行：

```bash
cd /opt/piksy
git pull --ff-only
```

如果 Git 报工作区冲突，先检查；不要通过强制重置覆盖服务器配置。也可以检出已经验证的 release tag。脚本会构建当前磁盘上的源码，所以不要在发布时同时修改代码。

第一次发布选 blue；为每次构建使用独立版本号：

```bash
python3 scripts/release.py --env-file /root/pkisy/.env.production prepare blue v2026-10-16-1
```

脚本依次执行：

1. 检查 blue 不是当前服务版本，也没有仍在运行的旧容器。
2. 构建一个带独立版本号的镜像；已有同名镜像时拒绝覆盖。
3. 用 `pg_dump -Fc` 备份数据库，并检查备份目录可读。备份在 `backups/`，还应复制到服务器外；目录校验不等于恢复演练。
4. 只启动 `app-blue`，等待 `/api/health` 成功，并复制其构建静态资源到保留目录。
5. 保持原流量不变。

可以查看候选容器日志：

```bash
docker compose --env-file /root/pkisy/.env.production \
  -f compose.production.yaml -f compose.release.yaml \
  logs --tail=100 app-blue
```

确认独立测试环境中的功能验证已通过、候选服务正常，再切换：

```bash
python3 scripts/release.py --env-file /root/pkisy/.env.production switch blue
curl --fail https://你的实际域名/api/health
python3 scripts/release.py --env-file /root/pkisy/.env.production status
```

切换前还会从 Caddy 容器访问候选健康接口，验证代理可达。切换用 Caddy 的配置验证和 reload，失败时尝试恢复原配置；旧容器始终保留。正式域名下再验证首页、登录、两个独立浏览器加入同一房间、提交答案和刷新恢复。涉及真实 AI 调用的检查会消耗供应商用量。

下次发布可准备 green：

```bash
python3 scripts/release.py --env-file /root/pkisy/.env.production prepare green v2026-10-17-1
python3 scripts/release.py --env-file /root/pkisy/.env.production switch green
```

## 出现问题时回退

从 green 切回仍在运行的 blue：

```bash
python3 scripts/release.py --env-file /root/pkisy/.env.production switch blue
```

首次从原始 `app` 升级到 blue 后，需要回原始版本时：

```bash
python3 scripts/release.py --env-file /root/pkisy/.env.production switch app
```

回退同样先检查目标健康状态。**这是流量回退，不是数据库回退。** 如果新版已经写入旧版不认识的数据、修改解说版本或执行不兼容迁移，切回旧版并不安全，应先处理兼容问题。不要为了普通代码回退直接恢复发布前的数据库备份，那会丢失备份后用户新增的数据。

若切换命令被强制中断，运行目录会保留 `switch.pending.json`；下次脚本调用会先恢复并验证该次切换前的路由。不要手动删掉它来跳过恢复。

## 什么时候停掉旧版

脚本故意不自动停止旧版，也拒绝覆盖一个仍在运行的槽位，因为仅等待固定秒数无法确认你的游戏和后台任务都已经结束。

确认以下条件后，在低流量或无活跃游戏的窗口退役旧版：

- 新版功能与错误情况已检查，暂时不需要即时回退。
- 切换已超过一小时，旧 WebSocket 保留窗口已经结束。
- 没有仍在生成、计算或解说的操作；旧应用仍会轮询共享后台队列，所以在持续有任务的时段不要停止它。需要持续自动发布时，应进一步实现后台工作者的暂停领取和任务排空。

例如当前流量在 green，确认 blue 可退役后：

```bash
python3 scripts/release.py --env-file /root/pkisy/.env.production status
docker compose --env-file /root/pkisy/.env.production \
  -f compose.production.yaml -f compose.release.yaml \
  stop app-blue
```

这会失去立即切回 blue 的能力。下次 `prepare blue 新版本号` 会重新创建该槽位。初始 `app` 也应在上述条件满足后用同样的命令单独停止，避免长期运行三个版本。

不要对当前活动槽位执行 stop。`stop_grace_period` 只延长容器退出时间，不等于后台任务自动排空；如果仍有任务，停止旧版仍可能使它们中断。

## 保留的文件和运维边界

- `.release/caddy/Caddyfile` 保存当前入口路由，目录挂载确保原子替换后容器能读到新配置。不要用源码同步工具删除 `.release/`。
- `.release/assets/` 保留历次 Vite 构建的资源，避免旧标签页继续加载旧资源时出现 404。脚本不自动清理；自行设置足够长的保留期并监控磁盘。根目录的 `favicon.svg` 等未带哈希资源仍由当前应用提供。
- `.release/`、备份和真实环境配置已排除 Git 和镜像构建上下文。每次发布前仍需检查源码、磁盘空间及服务器剩余内存。
- 重启服务器后 Docker 使用容器原有镜像和持久化代理配置自动恢复。不要通过无服务名的 Compose up 重建全部槽位；槽位使用过的镜像可以通过 `docker inspect` 查看。
- 数据库迁移、PostgreSQL/Redis/Caddy 自身升级应单独规划，不与普通应用发布混在一起。
- 单台服务器的关机、故障、资源耗尽不能由蓝绿发布解决；这套配置也没有自动灰度、自动业务指标回退或多机高可用。

依据：[Docker Compose 的配置覆盖语义](https://docs.docker.com/reference/compose-file/merge/)、[Caddy 配置重载](https://caddyserver.com/docs/command-line#caddy-reload)、[WebSocket 重载保留窗口](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#streaming)。
