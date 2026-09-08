# K / M 数据协议 v1

## 套牌编码

规范牌名使用 MTGCH 返回的英文 name。NFC 规范化、首尾去空白、连续空白合并；同名数量相加。按 JavaScript UTF-16 字符串 `<` 顺序排序，不使用 localeCompare。JSON 属性顺序固定为 `v,cards`，卡牌行是 `[name,count]`。总数范围 60～10000（上限用于限制本地资源）。

标识 = `km1.` + `base64url(UTF8(JSON.stringify({v:1,cards})))`，不带填充。不是哈希，可完全解码；数据导入时要求重新编码结果完全相同。

## sha256-fy-v1

输入是 deckId、seed（原样 UTF-8 文本，1～200 个 JS 字符）、index（规范十进制正整数字符串，最多 30 位）。默认 seed=`default`，index=`1`。

把规范套牌展开为实体牌数组。计数器从数字 0 开始，每个块为 SHA256(UTF8(JSON.stringify(["sha256-fy-v1",deckId,seed,index,counter])))。每块依次读 8 个大端 uint32，块用完再增加计数器。

对 i=0..6，令 n=牌数-i，limit=floor(2^32/n)*n；丢弃大于等于 limit 的随机数 x，令 j=i+(x mod n)，交换数组 i 与 j。输出数组前七项，保留抽取顺序。

handKey 是七张牌用 JS 默认 sort 排序后的 JSON 数组字符串。统计按 deckId、handKey 聚合；一个 userId 对同一组合只保留一个最新决定，不按抽取顺序或种子拆票。

## JSONL

每行字段：v、id、instanceId、userId、deckId、algorithm、seed、index、hand、handKey、decision、rating、scenario、createdAt、updatedAt。

id、instanceId、userId 是 UUID；v=1；decision 为 K/M；rating 是 null 或 1～5 整数，M 只能 null；scenario 当前必须为 null；时间为 UTC ISO 字符串。

导入先校验全部行（包括重算手牌），任一无效则整批拒绝。已有记录内容相同则跳过；同 ID 或同用户/套牌/手牌组合的内容不同则报告冲突，保留本地记录，不按外部时间覆盖。新记录事务写入。最多一次 10000 行、20 MB 请求。

匿名身份保存在浏览器 localStorage，不是鉴权系统。不同浏览器是不同参与者；清除浏览器数据会产生新身份。统计排除当前 userId。

未来场景扩展必须新增协议/算法版本，独立生成对手、先后手、调度次数，并持久化概率配置快照，以免改变现有七张牌序列。


## v2 决策记录：可复现先后手

套牌编码 km1 与七张牌算法 sha256-fy-v1 保持不变。新决定使用 v=2，scenario 为 `{algorithm:"sha256-play-draw-v1",onPlay:true或false}`。

计算 SHA256(UTF8(JSON.stringify(["sha256-play-draw-v1",deckId,seed,index])))，摘要第一个字节的最低位为 0 时先手（onPlay=true），为 1 时后手。两者概率各 50%。此随机域独立于抽牌；给定同一规范套牌、种子、编号时跨部署复现。

服务端在展示与提交时分别计算，在 JSONL 导入时复核，不信任客户端提供的先后手。v1 记录仍可导入导出，scenario=null，不为历史决定补写先后手。新版统计和去重按套牌、七张组合、先后手分组。

数据库现有 handKey 索引列对 v1 保留原卡组 key，对 v2 保存 JSON.stringify([handKey,scenario.algorithm,scenario.onPlay]) 作为分组键；导出记录中的 handKey 始终仍为纯七张组合。无需改写历史数据。旧版应用不支持导入 v2 决策，交换时应升级。

## kmo1 对手集合与 v3 决策记录

输入格式为「类型 百分数」或「类型 小数比例」，百分数最多两位小数，小数比例最多四位小数；按十进制字符解析为整数基点（1 = 0.01%）。每项范围 0～100%。忽略 Other/Others（大小写无关），同名合并、零权重移除、NFC/空白规范化，类型名按 UTF-16 `<` 排序。权重除以全体最大公约数，保留精确归一化比例 w/sum(w)。最多 1000 行，权重总和上限 10000000。

编码为 `kmo1.` + Base64URL(UTF8(JSON.stringify({v:1,opponents:[[name,reducedWeight],...]})))，无填充。解码后重新编码必须完全相同。原始整体比例和被忽略项不属于规范化集合，无法从该标识恢复；有效套牌类型及归一化比例可无损恢复。

抽选算法 `sha256-opponent-v1`：计算 SHA256(UTF8(JSON.stringify([algorithm,deckId,seed,index,setId,counter])))，counter 从 0 开始。读取每个摘要前 4 字节的大端 uint32 x。设 n 为约分后权重总和，limit=floor(2^32/n)*n。若 x>=limit 则 counter 加一重试，否则 ticket=x%n。按规范顺序的累积权重区间选中类型。独立于七张牌和先后手随机域，未给集合时返回 null。

`POST /api/opponents` 接受 `{text}` 或 `{id}`，返回 `{id,entries,total}`，entries 是约分整数权重。`POST /api/hand` 与 `/api/decisions` 新增可选 `opponentSetId`；null/省略表示无集合，空字符串视为非法标识。

带集合的记录 `v=3`，`scenario` 仍是先后手 v2 结构，新增 `opponent={algorithm:"sha256-opponent-v1",setId:"kmo1.…",type:"..."}`。导入验证集合编码、算法及选中类型。无集合仍保存 v2；v1/v2 的校验和原数据库分组键保持兼容。

v3 数据库分组键为 JSON.stringify([v2分组键,opponent.algorithm,opponent.setId,opponent.type])；原始导出 handKey 不变。每个用户在同一套牌、手牌组合、先后手、集合、对手类型下只保留一条决定。

## 自定义用户 ID（v2/v3 兼容扩展）

新提交要求 userName：NFC、去首尾空白，1～40 个 Unicode 字母/数字或 `_.@-`，区分大小写。浏览器先 POST /api/users `{userName}` 获得规范 userName 与内部 UUID，POST /api/decisions 时提交 userName。服务端从 userName 决定 userId，不依赖客户端的 UUID。

内部 UUID 算法：SHA256(UTF8(JSON.stringify(["km-user-v1",userName]))) 取前 16 字节，将第 6 字节高 4 位设为 8（UUID v8），第 8 字节高 2 位设为二进制 10，格式化为标准 UUID。相同名字在不同部署对应相同标识。这不是身份验证，可信测试者应使用各自约定的 ID。

决定格式仍为 v2/v3，增加可选 userName。旧 v1/v2/v3 无该字段的数据保持兼容。新导出包含可读 ID，导入存在 userName 时要求它已规范化且计算的内部 UUID 与 userId 一致。全量 JSONL 包含有决定的用户身份，但不包含仅设置 ID、尚无决定的用户；完整 SQLite 备份包含 users 表。

GET /api/users 返回 userId/userName/count；旧匿名记录 userName=null。GET /api/history?userId=UUID&offset=0 每页最多 50 条，按 updatedAt 倒序。GET /api/export?userId=UUID 仅导出该用户；不传参数导出全部。当前版本不限制测试者查看其他用户记录。

## 个人套牌统计接口

POST /api/my-decks `{userName}` 返回该身份记录过的套牌列表（deckId、recordCount、totalCards、shortId、summary）。短标识仅用于展示，完整 deckId 才是唯一标识。

POST /api/my-deck-stats `{userName,deckId}` 返回完整卡牌清单及 total、keep、mulligan、stars（1～5 星计数）、unrated、rated、average、median。仅筛选该用户及精确套牌标识，汇总所有手牌/场景记录。没有已评分 Keep 时平均数、中位数为 null。使用 POST 避免较长套牌标识超出 URL 限制。
