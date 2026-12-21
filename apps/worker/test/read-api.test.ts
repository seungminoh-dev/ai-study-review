import { env, exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import example from '../../../packages/shared/fixtures/immutable-object.json';
import { api, callTool, mcpUrl, newUser } from './helpers';

// 읽기 전용 요약 RPC (설계서 §7.3). Service Binding과 같은 길로 부른다
describe('ReadApi.summary', () => {
  it('오너가 없으면 null을 돌려준다', async () => {
    await newUser('회원');
    expect(await exports.ReadApi.summary()).toBeNull();
  });

  it('오너의 수만 돌려주고 아무것도 저장하지 않는다', async () => {
    const owner = await newUser('오너', 'owner');
    await callTool(await mcpUrl(owner), 'save_learning', example);
    const badges = () => env.DB.prepare('SELECT count(*) AS n FROM badges WHERE user_id = ?1').bind(owner.id).first<number>('n');

    const summary = await exports.ReadApi.summary();
    expect(Object.keys(summary ?? {}).sort()).toEqual(['categories', 'due_today', 'new_concepts_7d', 'reviewed_7d', 'reviewed_today', 'streak']);
    expect(summary).toMatchObject({ reviewed_today: 0, reviewed_7d: 0, streak: 0, new_concepts_7d: example.concepts.length });
    expect(summary!.due_today).toBeGreaterThan(0);
    // 첫 저장 배지는 앱이 /api/stats를 부를 때 저장된다
    expect(await badges()).toBe(0);
    await api(owner, '/stats');
    expect(await badges()).toBe(1);
  });
});
