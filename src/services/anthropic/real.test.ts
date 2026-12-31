// 실제 API를 호출하지 않는다. SDK를 목으로 대체하고 전송 페이로드와 출력 검증만 본다.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.fn();

vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create };
  },
}));

const { createRealAnthropicService } = await import('@/services/anthropic/real');
const { MAPPING_MODEL } = await import('@/services/anthropic/models');

const HEADERS = ['이용일자', '가맹점명', '이용금액'];
const ROWS = [
  ['2026-01-03', '스타벅스 강남점', '5600'],
  ['2026-01-04', '이마트24', '3200'],
  ['2026-01-05', '김밥천국', '7000'],
  ['2026-01-06', '네번째가맹점', '1000'],
  ['2026-01-07', '다섯번째가맹점', '2000'],
];

function toolUse(input: unknown) {
  return { content: [{ type: 'tool_use', name: 'report_columns', input }] };
}

function sentPrompt(): string {
  const body = create.mock.calls[0][0];
  return body.messages[0].content as string;
}

describe('real mapColumns — 전송 페이로드', () => {
  beforeEach(() => {
    create.mockReset();
    create.mockResolvedValue(toolUse({ date: 0, merchant: 1, amount: 2 }));
  });

  it('샘플은 3행까지만 보낸다', async () => {
    await createRealAnthropicService('test-key').mapColumns(HEADERS, ROWS);

    const prompt = sentPrompt();
    expect(prompt).toContain('김밥천국');
    expect(prompt).not.toContain('네번째가맹점');
    expect(prompt).not.toContain('다섯번째가맹점');
  });

  it('헤더에 인덱스를 붙여 제시한다', async () => {
    await createRealAnthropicService('test-key').mapColumns(HEADERS, ROWS);

    expect(sentPrompt()).toContain('0: 이용일자');
    expect(sentPrompt()).toContain('2: 이용금액');
  });

  it('모델은 상수에서 온다', async () => {
    await createRealAnthropicService('test-key').mapColumns(HEADERS, ROWS);

    expect(create.mock.calls[0][0].model).toBe(MAPPING_MODEL);
  });

  it('출력을 도구 사용으로 강제한다', async () => {
    await createRealAnthropicService('test-key').mapColumns(HEADERS, ROWS);

    const body = create.mock.calls[0][0];
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'report_columns' });
  });
});

describe('real mapColumns — 출력 검증', () => {
  beforeEach(() => {
    create.mockReset();
  });

  it('도구 입력을 그대로 돌려준다', async () => {
    create.mockResolvedValue(toolUse({ date: 2, merchant: 0, amount: 1 }));

    await expect(createRealAnthropicService('k').mapColumns(HEADERS, ROWS)).resolves.toEqual({
      date: 2,
      merchant: 0,
      amount: 1,
    });
  });

  it('존재하지 않는 컬럼을 지목하면 throw 한다', async () => {
    create.mockResolvedValue(toolUse({ date: 0, merchant: 1, amount: 7 }));

    await expect(createRealAnthropicService('k').mapColumns(HEADERS, ROWS)).rejects.toThrow();
  });

  it('음수 인덱스를 거부한다', async () => {
    create.mockResolvedValue(toolUse({ date: -1, merchant: 1, amount: 2 }));

    await expect(createRealAnthropicService('k').mapColumns(HEADERS, ROWS)).rejects.toThrow();
  });

  it('같은 열을 두 번 지목하면 throw 한다', async () => {
    create.mockResolvedValue(toolUse({ date: 1, merchant: 1, amount: 2 }));

    await expect(createRealAnthropicService('k').mapColumns(HEADERS, ROWS)).rejects.toThrow();
  });

  it('정수가 아닌 값을 거부한다', async () => {
    create.mockResolvedValue(toolUse({ date: 0.5, merchant: 1, amount: 2 }));

    await expect(createRealAnthropicService('k').mapColumns(HEADERS, ROWS)).rejects.toThrow();
  });

  it('도구 사용 블록이 없으면 throw 한다', async () => {
    create.mockResolvedValue({ content: [{ type: 'text', text: '{"date":0}' }] });

    await expect(createRealAnthropicService('k').mapColumns(HEADERS, ROWS)).rejects.toThrow();
  });

  it('검증 실패는 재시도하지 않는다', async () => {
    create.mockResolvedValue(toolUse({ date: 0, merchant: 0, amount: 0 }));

    await expect(createRealAnthropicService('k').mapColumns(HEADERS, ROWS)).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(1);
  });
});
