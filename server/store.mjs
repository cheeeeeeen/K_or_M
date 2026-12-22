import { userIdentity } from './users.mjs';
import { decodeOpponents } from './opponents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';
import {
  ALGORITHM, DECISIONS, decodeDeck, draw, drawScenario, decisionKey, handKey,
  normalizeBottoms, statistics,
} from './core.mjs';

const uuid = s => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE);
 CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS cards(name TEXT PRIMARY KEY,json TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS decks(id TEXT PRIMARY KEY,cards TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS decisions(id TEXT PRIMARY KEY,deckId TEXT NOT NULL,handKey TEXT NOT NULL,userId TEXT NOT NULL,json TEXT NOT NULL,UNIQUE(deckId,handKey,userId));
 CREATE INDEX IF NOT EXISTS decisions_hand ON decisions(deckId,handKey);`);
  db.prepare('INSERT OR IGNORE INTO meta VALUES (?,?)').run('instanceId', randomUUID());
  const instanceId = db.prepare('SELECT value FROM meta WHERE key=?').get('instanceId').value;
  // Old Keep/Mulligan records are intentionally discarded for the v4 decision model.
  db.prepare("DELETE FROM decisions WHERE COALESCE(json_extract(json,'$.v'),0) != 4").run();
  const remember = id => db.prepare('INSERT OR IGNORE INTO decks VALUES (?,?)').run(id, JSON.stringify(decodeDeck(id)));
  function registerUser(value) {
    const user = userIdentity(value);
    db.prepare('INSERT OR IGNORE INTO users VALUES (?,?)').run(user.userId, user.userName);
    return user;
  }
  function opponentFrom(setId, type) {
    if (setId == null) {
      if (type != null) throw Error('未指定对手集合时不能记录对手类型');
      return null;
    }
    if (typeof setId !== 'string' || !setId) throw Error('对手集合标识无效');
    if (typeof type !== 'string' || !type) throw Error('对手类型无效');
    const entries = decodeOpponents(setId);
    if (!entries.some(([name]) => name === type)) throw Error('对手类型不属于该集合');
    return { setId, type };
  }
  function validate(r) {
    if (!r || r.v !== 4 || !uuid(r.id) || !uuid(r.userId) || !uuid(r.instanceId)) throw Error('记录版本或标识无效');
    if (r.userName !== undefined) {
      const expected = userIdentity(r.userName);
      if (expected.userName !== r.userName || expected.userId !== r.userId) throw Error('用户 ID 与内部标识不一致');
    }
    if (r.algorithm !== ALGORITHM || !DECISIONS.includes(r.decision)) throw Error('决定无效');
    if (r.rating !== undefined) throw Error('新记录不能包含旧评分字段');
    const expected = drawScenario(r.deckId, r.seed, r.index);
    if (!r.scenario || Object.keys(r.scenario).length !== 4
      || r.scenario.algorithm !== expected.algorithm || r.scenario.onPlay !== expected.onPlay
      || r.scenario.handSizeAlgorithm !== expected.handSizeAlgorithm || r.scenario.handSize !== expected.handSize) {
      throw Error('先后手或起手数量与种子不一致');
    }
    let opponent = null;
    if (r.opponent !== undefined && r.opponent !== null) {
      if (!r.opponent || Object.keys(r.opponent).length !== 2) throw Error('对手信息缺失或无效');
      opponent = opponentFrom(r.opponent.setId, r.opponent.type);
    }
    const bottoms = normalizeBottoms(r.hand, r.decision, r.scenario.handSize, r.bottoms);
    if (JSON.stringify(bottoms) !== JSON.stringify(r.bottoms)) throw Error('放回的牌不是规范顺序');
    for (const t of [r.createdAt, r.updatedAt]) if (typeof t !== 'string' || !Number.isFinite(Date.parse(t)) || new Date(t).toISOString() !== t) throw Error('时间格式无效');
    if (r.updatedAt < r.createdAt) throw Error('更新时间早于创建时间');
    const hand = draw(r.deckId, r.seed, r.index, r.algorithm);
    if (JSON.stringify(hand) !== JSON.stringify(r.hand) || handKey(hand) !== r.handKey) throw Error('记录中的手牌与种子不一致');
    return r;
  }
  const existing = (id, key, user) => db.prepare('SELECT json FROM decisions WHERE deckId=? AND handKey=? AND userId=?').get(id, key, user);
  function write(r) {
    remember(r.deckId);
    if (r.userName !== undefined) registerUser(r.userName);
    db.prepare('INSERT INTO decisions VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json, handKey=excluded.handKey').run(
      r.id, r.deckId, decisionKey(r.hand, r.scenario, r.opponent ?? null), r.userId, JSON.stringify(r),
    );
  }
  function sceneAnswers(userId, deckId, hand, scenario, opponentSetId) {
    const types = opponentSetId == null ? [null] : decodeOpponents(opponentSetId).map(([type]) => type);
    return types.flatMap(type => {
      const opponent = type == null ? null : { setId: opponentSetId, type };
      const row = existing(deckId, decisionKey(hand, scenario, opponent), userId);
      return row ? [JSON.parse(row.json)] : [];
    });
  }
  return {
    db, remember, instanceId, registerUser,
    users() {
      return db.prepare(`SELECT ids.id AS userId,u.name AS userName,COUNT(d.id) AS count
   FROM (SELECT id FROM users UNION SELECT userId FROM decisions) ids
   LEFT JOIN users u ON u.id=ids.id LEFT JOIN decisions d ON d.userId=ids.id
   GROUP BY ids.id ORDER BY u.name,ids.id`).all();
    },
    userDecks(userId) {
      if (!uuid(userId)) throw Error('用户标识无效');
      return db.prepare("SELECT deckId,COUNT(*) AS recordCount FROM decisions WHERE userId=? GROUP BY deckId ORDER BY MAX(json_extract(json,'$.updatedAt')) DESC,deckId").all(userId).map(row => {
        const cards = decodeDeck(row.deckId);
        const summary = [...cards].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => `${name} ×${n}`).join(' / ');
        return { ...row, totalCards: cards.reduce((n, c) => n + c[1], 0), shortId: createHash('sha256').update(row.deckId).digest('hex').slice(0, 8), summary };
      });
    },
    userDeckStats(userId, deckId) {
      if (!uuid(userId)) throw Error('用户标识无效');
      const cards = decodeDeck(deckId);
      const records = db.prepare('SELECT json FROM decisions WHERE userId=? AND deckId=?').all(userId, deckId).map(r => JSON.parse(r.json));
      return { deckId, cards, ...statistics(records) };
    },
    history(userId, offset = 0) {
      if (!uuid(userId)) throw Error('用户标识无效');
      if (!Number.isSafeInteger(offset) || offset < 0) throw Error('分页参数无效');
      const total = db.prepare('SELECT COUNT(*) AS n FROM decisions WHERE userId=?').get(userId).n;
      const records = db.prepare("SELECT json FROM decisions WHERE userId=? ORDER BY json_extract(json,'$.updatedAt') DESC,id LIMIT 50 OFFSET ?").all(userId, offset).map(r => JSON.parse(r.json));
      return { total, offset, records };
    },
    answers(userId, deckId, seed, index, opponentSetId = null) {
      if (!uuid(userId)) throw Error('用户标识无效');
      const hand = draw(deckId, seed, index), scenario = drawScenario(deckId, seed, index);
      return sceneAnswers(userId, deckId, hand, scenario, opponentSetId ?? null);
    },
    save(input) {
      let identity = null;
      if (input.userName !== undefined) { identity = userIdentity(input.userName); input = { ...input, ...identity }; }
      if (!uuid(input.userId)) throw Error('用户标识无效');
      if (!Array.isArray(input.answers) || !input.answers.length) throw Error('请至少提交一条完整决定');
      const opponentSetId = input.opponentSetId ?? null;
      if (opponentSetId !== null && (typeof opponentSetId !== 'string' || !opponentSetId)) throw Error('对手集合标识无效');
      if (opponentSetId === null && (input.answers.length !== 1 || input.answers[0].opponentType != null)) throw Error('未指定对手集合时只需一条适用于所有对局的决定');
      const seen = new Set();
      const hand = draw(input.deckId, input.seed, input.index), scenario = drawScenario(input.deckId, input.seed, input.index), now = new Date().toISOString();
      const records = [];
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const answer of input.answers) {
          const opponent = opponentFrom(opponentSetId, opponentSetId === null ? null : answer.opponentType);
          const keyName = opponent?.type ?? '';
          if (seen.has(keyName)) throw Error('同一对手不能重复提交');
          seen.add(keyName);
          const bottoms = normalizeBottoms(hand, answer.decision, scenario.handSize, answer.bottoms);
          const old = existing(input.deckId, decisionKey(hand, scenario, opponent), input.userId), prev = old ? JSON.parse(old.json) : null;
          const record = validate({
            v: 4,
            id: prev?.id || randomUUID(),
            instanceId: prev?.instanceId || instanceId,
            userId: input.userId,
            ...(identity ? { userName: identity.userName } : {}),
            deckId: input.deckId,
            algorithm: ALGORITHM,
            seed: input.seed,
            index: input.index,
            hand,
            handKey: handKey(hand),
            decision: answer.decision,
            bottoms,
            scenario,
            ...(opponent ? { opponent } : {}),
            createdAt: prev?.createdAt || now,
            updatedAt: now,
          });
          write(record);
          records.push(record);
        }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return records;
    },
    stats(id, hand, user, scenario, opponent = null) {
      return statistics(db.prepare('SELECT json FROM decisions WHERE deckId=? AND handKey=? AND userId<>?').all(id, decisionKey(hand, scenario, opponent), user).map(r => JSON.parse(r.json)));
    },
    sceneStats(deckId, hand, userId, scenario, records) {
      return records.map(record => ({
        opponentType: record.opponent?.type ?? null,
        stats: this.stats(deckId, hand, userId, scenario, record.opponent ?? null),
      }));
    },
    export(userId = null) {
      if (userId !== null && !uuid(userId)) throw Error('用户标识无效');
      return (userId === null ? db.prepare('SELECT json FROM decisions ORDER BY id').all() : db.prepare('SELECT json FROM decisions WHERE userId=? ORDER BY id').all(userId)).map(r => r.json).join('\n');
    },
    import(text) {
      if (typeof text !== 'string') throw Error('需要 JSONL 文本');
      const lines = text.split(/\r?\n/).filter(s => s.trim());
      if (lines.length > 10000) throw Error('单次最多导入 10000 条');
      const records = lines.map((line, i) => {
        try { return validate(JSON.parse(line)); }
        catch (e) { throw Error(`第 ${i + 1} 条：${e.message}`); }
      });
      let added = 0, skipped = 0;
      const conflicts = [];
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const r of records) {
          const old = db.prepare('SELECT json FROM decisions WHERE id=?').get(r.id) || existing(r.deckId, decisionKey(r.hand, r.scenario, r.opponent ?? null), r.userId);
          if (old) {
            const p = JSON.parse(old.json);
            if (Object.keys(p).every(k => JSON.stringify(p[k]) === JSON.stringify(r[k])) && Object.keys(r).every(k => JSON.stringify(p[k]) === JSON.stringify(r[k]))) { skipped++; continue; }
            conflicts.push(r.id);
            continue;
          }
          write(r);
          added++;
        }
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return { added, skipped, conflicts };
    },
  };
}
