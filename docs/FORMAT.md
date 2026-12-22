# K / M 数据协议 v4

本版本使用五档决定、可复现起手数量，以及按对手分别作答。旧 v1/v2/v3 记录不再导入，启动时会从本地数据库删除。

## 套牌编码

规范牌名使用 MTGCH 返回的英文 name。NFC 规范化、首尾去空白、连续空白合并；同名数量相加。按 JavaScript UTF-16 字符串 `<` 顺序排序，不使用 localeCompare。JSON 属性顺序固定为 `v,cards`，卡牌行是 `[name,count]`。总数范围 60～10000（上限用于限制本地资源）。

标识 = `km1.` + `base64url(UTF8(JSON.stringify({v:1,cards})))`，不带填充。不是哈希，可完全解码；数据导入时要求重新编码结果完全相同。

## sha256-fy-v1

输入是 deckId、seed（原样 UTF-8 文本，1～200 个 JS 字符）、index（规范十进制正整数字符串，最多 30 位）。默认 seed=`default`，index=`1`。

把规范套牌展开为实体牌数组。计数器从数字 0 开始，每个块为 SHA256(UTF8(JSON.stringify(["sha256-fy-v1",deckId,seed,index,counter])))。每块依次读 8 个大端 uint32，块用完再增加计数器。

对 i=0..6，令 n=牌数-i，limit=floor(2^32/n)*n；丢弃大于等于 limit 的随机数 x，令 j=i+(x mod n)，交换数组 i 与 j。输出数组前七项，保留抽取顺序。页面始终展示这七张牌。

handKey 是七张牌用 JS 默认 sort 排序后的 JSON 数组字符串。统计按套牌、七张组合、先后手、起手数量和对手分组；一个 userId 对同一组合只保留一个最新决定，不按抽取顺序或种子拆票。

## 先后手与起手数量

先后手算法 `sha256-play-draw-v1`：计算 SHA256(UTF8(JSON.stringify(["sha256-play-draw-v1",deckId,seed,index])))，摘要第一个字节的最低位为 0 时先手（onPlay=true），为 1 时后手。两者概率各 50%。

起手数量算法 `sha256-hand-size-v1`：独立随机域，不消耗抽牌或先后手序列。计数器从 0 开始，计算 SHA256(UTF8(JSON.stringify(["sha256-hand-size-v1",deckId,seed,index,counter])))，读取前 4 字节大端 uint32 x。令 n=100，limit=floor(2^32/n)*n；若 x>=limit 则 counter 加一重试，否则 ticket=x%n。ticket 0～59 为 7 张（60%），60～83 为 6 张（24%），84～99 为 5 张（16%）。

scenario 为 `{algorithm:"sha256-play-draw-v1",onPlay:true或false,handSizeAlgorithm:"sha256-hand-size-v1",handSize:7或6或5}`。服务端在展示、提交和 JSONL 导入时分别重算，不信任客户端提供的先后手或起手数量。同一规范套牌、种子、编号在不同部署得到相同七张牌、先后手和起手数量。

起手数量为 6 或 5 时仍展示七张。若决定为可接或秒接，用户必须选择放回 1 张或 2 张；中立、可调、秒调不记录放回牌。起手数量为 7 时任何决定都不放回牌。

## 五档决定

decision 只能是：

- `snap_keep`：秒接
- `keep`：可接
- `neutral`：中立
- `mulligan`：可调
- `snap_mull`：秒调

bottoms 是放回牌的英文牌名数组，按 JS 默认 sort 排序。不需要放回时必须为 `[]`。放回的牌必须能从这七张中按张数取出，重复牌名不能超过手牌中的张数。

## 对手集合 kmo1

输入格式为「类型 百分数」或「类型 小数比例」，百分数最多两位小数，小数比例最多四位小数；按十进制字符解析为整数基点（1 = 0.01%）。每项范围 0～100%。忽略 Other/Others（大小写无关），同名合并、零权重移除、NFC/空白规范化，类型名按 UTF-16 `<` 排序。权重除以全体最大公约数，保留精确归一化比例 w/sum(w)。最多 1000 行，权重总和上限 10000000。

编码为 `kmo1.` + Base64URL(UTF8(JSON.stringify({v:1,opponents:[[name,reducedWeight],...]})))，无填充。解码后重新编码必须完全相同。

启用对手集合后，不再随机抽取单个对手。用户对集合中的对手分别作答，允许只提交部分对手。未提供对手集合时，一条决定适用于所有对局，记录中不含 opponent。

`POST /api/opponents` 接受 `{text}` 或 `{id}`，返回 `{id,entries,total}`。`POST /api/hand` 与 `/api/decisions` 可带 `opponentSetId`；null/省略表示无集合，空字符串视为非法标识。

带集合的记录包含 `opponent={setId:"kmo1.…",type:"..."}`，type 必须属于该集合。数据库分组键为 JSON.stringify([handKey,scenario.algorithm,scenario.onPlay,scenario.handSizeAlgorithm,scenario.handSize,setId或null,type或null])；导出记录中的 handKey 始终仍为纯七张组合。

## JSONL 与提交合并

每行字段：v、id、instanceId、userId、userName、deckId、algorithm、seed、index、hand、handKey、decision、bottoms、scenario、opponent（仅在有对手集合时）、createdAt、updatedAt。

v=4。id、instanceId、userId 是 UUID。时间为 UTC ISO 字符串。新提交要求 userName。

`POST /api/decisions` 接受 `answers` 数组。无对手集合时必须恰好一条，且不含对手类型。有对手集合时每条包含 `opponentType`、`decision`、`bottoms`。同一用户再次提交时与已有回答取并集；同一对手以新回答为准。未完成放回选择的可接/秒接不能进入 answers。一条都未完成时前端不调用该接口，直接进入下一手。

导入先校验全部行（包括重算手牌、先后手、起手数量、对手和放回牌），任一无效则整批拒绝。已有记录内容相同则跳过；同 ID 或同用户/套牌/手牌/场景/对手组合的内容不同则报告冲突，保留本地记录。新记录事务写入。最多一次 10000 行、20 MB 请求。

跨机器对齐继续使用 JSONL 交换。`GET /api/export` 导出全部决定；`GET /api/export?userId=UUID` 只导出该用户。

## 自定义用户 ID

userName：NFC、去首尾空白，1～40 个 Unicode 字母/数字或 `_.@-`，区分大小写。浏览器先 POST /api/users `{userName}` 获得规范 userName 与内部 UUID，POST /api/decisions 时提交 userName。服务端从 userName 决定 userId，不依赖客户端的 UUID。

内部 UUID 算法：SHA256(UTF8(JSON.stringify(["km-user-v1",userName]))) 取前 16 字节，将第 6 字节高 4 位设为 8（UUID v8），第 8 字节高 2 位设为二进制 10，格式化为标准 UUID。相同名字在不同部署对应相同标识。这不是身份验证。

GET /api/users 返回 userId/userName/count。GET /api/history?userId=UUID&offset=0 每页最多 50 条，按 updatedAt 倒序。当前版本不限制测试者查看其他用户记录。

## 个人套牌统计接口

POST /api/my-decks `{userName}` 返回该身份记录过的套牌列表（deckId、recordCount、totalCards、shortId、summary）。

POST /api/my-deck-stats `{userName,deckId}` 返回完整卡牌清单及 total、counts（五档计数）。仅筛选该用户及精确套牌标识，汇总所有手牌/场景/对手记录。每条对手决定计为一条。
