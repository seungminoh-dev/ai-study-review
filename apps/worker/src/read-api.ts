import type { ReadSummary } from '@moai/shared';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { categoriesQuery, type CategoryCount } from './domain/categories';
import { countReviewedToday, loadTodayQueue } from './domain/queue';
import { loadStats } from './domain/stats';
import type { Env } from './env';
import { DAY_MS, studyDayStart } from './lib/kst';

// 읽기 전용 요약 (설계서 §7.3). 같은 Cloudflare 계정의 다른 Worker가 Service Binding으로만 부른다.
// 이름 붙은 entrypoint라 HTTP 경로가 없다. 사용자를 인자로 받지 않고 오너 한 사람만 본다.
// 수와 분류 경로만 돌려준다. 카드·개념 본문, 대화, 이메일 같은 계정 정보는 넣지 않는다.

export class ReadApi extends WorkerEntrypoint<Env> {
  /** 오너의 학습 요약. 오너가 아직 없으면 null */
  async summary(): Promise<ReadSummary | null> {
    return readSummary(this.env, Date.now());
  }
}

// 클래스의 메서드는 모두 RPC로 열리므로 도우미는 클래스 밖에 둔다
async function readSummary(env: Env, now: number): Promise<ReadSummary | null> {
  const owner = await env.DB.prepare("SELECT id FROM users WHERE role = 'owner' ORDER BY created_at LIMIT 1").first<{ id: string }>();
  if (!owner) return null;
  const weekStart = studyDayStart(now) - 6 * DAY_MS;
  const [queue, reviewedToday, stats, counts] = await Promise.all([
    loadTodayQueue(env, owner.id, now),
    countReviewedToday(env, owner.id, now),
    // 연속 일수만 쓴다. 자동 프리즈·새 배지·업적은 저장하지 않는다
    loadStats(env, owner.id, now, { save: false }),
    env.DB.batch([
      categoriesQuery(env, owner.id, 10),
      env.DB.prepare('SELECT count(*) AS n FROM review_logs WHERE user_id = ?1 AND reviewed_at >= ?2').bind(owner.id, weekStart),
      env.DB.prepare('SELECT count(*) AS n FROM concepts WHERE user_id = ?1 AND adopted_at >= ?2').bind(owner.id, weekStart),
    ]),
  ]);
  const [categories, reviewed, adopted] = counts as [D1Result<CategoryCount>, D1Result<{ n: number }>, D1Result<{ n: number }>];
  return {
    due_today: queue.length,
    reviewed_today: reviewedToday,
    reviewed_7d: reviewed.results[0]?.n ?? 0,
    streak: stats.streak,
    categories: categories.results.map(({ path, concepts }) => ({ path, concepts })),
    new_concepts_7d: adopted.results[0]?.n ?? 0,
  };
}
