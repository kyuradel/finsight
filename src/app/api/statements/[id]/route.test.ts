import { beforeEach, describe, expect, it, vi } from 'vitest';

const scenario: { user: { id: string } | null; deleted: { id: string }[] } = {
  user: { id: 'user-1' },
  deleted: [{ id: 'stmt-1' }],
};

const eq = vi.fn();

const supabase = {
  auth: { getUser: async () => ({ data: { user: scenario.user } }) },
  from: () => ({
    delete: () => ({
      eq: (...args: unknown[]) => {
        eq(...args);
        return { select: async () => ({ data: scenario.deleted, error: null }) };
      },
    }),
  }),
};

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));

const { DELETE } = await import('@/app/api/statements/[id]/route');

function del(id: string) {
  return DELETE(new Request(`http://localhost/api/statements/${id}`, { method: 'DELETE' }), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  scenario.user = { id: 'user-1' };
  scenario.deleted = [{ id: 'stmt-1' }];
  eq.mockReset();
});

describe('DELETE /api/statements/[id]', () => {
  it('비로그인은 401', async () => {
    scenario.user = null;

    expect((await del('stmt-1')).status).toBe(401);
  });

  it('없는 id는 404', async () => {
    scenario.deleted = [];

    expect((await del('없는-id')).status).toBe(404);
  });

  it('자기 명세서를 지운다', async () => {
    expect((await del('stmt-1')).status).toBe(204);
    expect(eq).toHaveBeenCalledWith('id', 'stmt-1');
  });
});
