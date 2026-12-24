import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { invokeCommand, isTauriEnv } from '../hybridStorage';
import {
  buildModelsUrl,
  parseModelList,
  fetchProviderModels,
  clearModelFetchCache,
} from '../modelFetcher';

vi.mock('../hybridStorage', () => ({
  invokeCommand: vi.fn(),
  isTauriEnv: vi.fn(),
}));

const invokeMock = vi.mocked(invokeCommand);
const tauriEnvMock = vi.mocked(isTauriEnv);

const okBody = (models: string[]) => JSON.stringify({ data: models.map((id) => ({ id })) });

describe('modelFetcher utility', () => {
  describe('buildModelsUrl', () => {
    it('空字符串返回空', () => {
      expect(buildModelsUrl('')).toBe('');
      expect(buildModelsUrl('   ')).toBe('');
    });

    it('标准 /v1 结尾的 URL 应追加 /models', () => {
      expect(buildModelsUrl('https://api.openai.com/v1')).toBe(
        'https://api.openai.com/v1/models'
      );
      expect(buildModelsUrl('https://api.openai.com/v1/')).toBe(
        'https://api.openai.com/v1/models'
      );
    });

    it('无版本号的 URL 默认追加 /v1/models', () => {
      expect(buildModelsUrl('https://api.openai.com')).toBe(
        'https://api.openai.com/v1/models'
      );
    });

    it('以 /v4 等版本号结尾的端点追加 /models', () => {
      expect(buildModelsUrl('https://open.bigmodel.cn/api/paas/v4')).toBe(
        'https://open.bigmodel.cn/api/paas/v4/models'
      );
    });

    it('已包含 /models 的 URL 直接返回', () => {
      expect(buildModelsUrl('https://custom.api/v1/models')).toBe(
        'https://custom.api/v1/models'
      );
    });

    it('缺失 /v1 或误粘完整端点时应与写入 config.toml 的规范地址保持一致', () => {
      expect(buildModelsUrl('https://api.fluxapi.vip')).toBe(
        'https://api.fluxapi.vip/v1/models'
      );
      expect(buildModelsUrl('https://api.fluxapi.vip/models')).toBe(
        'https://api.fluxapi.vip/v1/models'
      );
      expect(buildModelsUrl('https://api.fluxapi.vip/v1/chat/completions')).toBe(
        'https://api.fluxapi.vip/v1/models'
      );
    });
  });

  describe('parseModelList', () => {
    it('null 或 undefined 返回空数组', () => {
      expect(parseModelList(null)).toEqual([]);
      expect(parseModelList(undefined)).toEqual([]);
    });

    it('解析标准 OpenAI { data: [{ id: "..." }] } 结构并排序去重', () => {
      const input = {
        data: [
          { id: 'gpt-4o' },
          { id: 'chatgpt-4o-latest' },
          { id: 'gpt-4o' }, // 重复项
        ],
      };
      expect(parseModelList(input)).toEqual(['chatgpt-4o-latest', 'gpt-4o']);
    });

    it('解析 Ollama 风格 { models: [{ name: "..." }] } 结构', () => {
      const input = {
        models: [{ name: 'llama3:latest' }, { name: 'qwen2.5:7b' }],
      };
      expect(parseModelList(input)).toEqual(['llama3:latest', 'qwen2.5:7b']);
    });

    it('解析纯字符串数组', () => {
      const input = ['gpt-4o', 'claude-3-5-sonnet'];
      expect(parseModelList(input)).toEqual(['claude-3-5-sonnet', 'gpt-4o']);
    });

    it('过滤无效或空值', () => {
      const input = {
        data: [{ id: '' }, { id: '   ' }, null, { other: 123 }, { id: 'gpt-4o' }],
      };
      expect(parseModelList(input)).toEqual(['gpt-4o']);
    });
  });

  describe('fetchProviderModels', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      vi.clearAllMocks();
      clearModelFetchCache();
      tauriEnvMock.mockReturnValue(true);
      globalThis.fetch = vi.fn();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it('未设置 key 或 url 时给出明确错误提示', async () => {
      await expect(fetchProviderModels('', '')).rejects.toThrow(
        '请先配置 API Key 和地址'
      );
      await expect(fetchProviderModels('https://api.test.com/v1', '')).rejects.toThrow(
        '请先配置 API Key'
      );
      await expect(fetchProviderModels('', 'sk-test')).rejects.toThrow(
        '请先配置地址'
      );
      expect(invokeMock).not.toHaveBeenCalled();
    });

    it('Tauri 环境下经 Rust 传输层请求并解析模型列表', async () => {
      invokeMock.mockResolvedValue({ status: 200, body: okBody(['gpt-4o', 'gpt-5.6-sol']) });

      const models = await fetchProviderModels('https://api.openai.com/v1', 'sk-valid');

      expect(models).toEqual(['gpt-4o', 'gpt-5.6-sol']);
      expect(invokeMock).toHaveBeenCalledWith('fetch_provider_models', {
        endpoint: 'https://api.openai.com/v1/models',
        apiKey: 'sk-valid',
        timeoutMs: 10000,
      });
      expect(globalThis.fetch).not.toHaveBeenCalled();
    });

    it('相同凭证在缓存有效期内不重复发起请求', async () => {
      invokeMock.mockResolvedValue({ status: 200, body: okBody(['gpt-4o']) });

      await fetchProviderModels('https://api.openai.com/v1', 'sk-valid');
      const models = await fetchProviderModels('https://api.openai.com/v1', 'sk-valid');

      expect(models).toEqual(['gpt-4o']);
      expect(invokeMock).toHaveBeenCalledTimes(1);
    });

    it('返回 401 状态码时抛出鉴权失败提示', async () => {
      invokeMock.mockResolvedValue({ status: 401, body: '{}' });

      await expect(
        fetchProviderModels('https://api.openai.com/v1', 'sk-invalid')
      ).rejects.toThrow('API Key 无效或未授权');
    });

    it('主端点 404 时自动降级请求 /models', async () => {
      invokeMock
        .mockResolvedValueOnce({ status: 404, body: '' })
        .mockResolvedValueOnce({ status: 200, body: okBody(['glm-5.3']) });

      const models = await fetchProviderModels('https://custom.api', 'sk-valid');

      expect(models).toEqual(['glm-5.3']);
      expect(invokeMock).toHaveBeenNthCalledWith(2, 'fetch_provider_models', {
        endpoint: 'https://custom.api/models',
        apiKey: 'sk-valid',
        timeoutMs: 5000,
      });
    });

    it('主端点与降级端点均 404 时给出未找到接口提示', async () => {
      invokeMock.mockResolvedValue({ status: 404, body: '' });

      await expect(
        fetchProviderModels('https://custom.api', 'sk-valid')
      ).rejects.toThrow('未找到模型接口 (/v1/models)');
    });

    it('非 2xx 响应优先展示服务端返回的错误信息', async () => {
      invokeMock.mockResolvedValue({
        status: 429,
        body: JSON.stringify({ error: { message: '请求过于频繁' } }),
      });

      await expect(
        fetchProviderModels('https://custom.api', 'sk-valid')
      ).rejects.toThrow('获取模型列表失败: 请求过于频繁');
    });

    it('成功响应但不是合法 JSON 时给出明确提示', async () => {
      invokeMock.mockResolvedValue({ status: 200, body: '<html>503</html>' });

      await expect(
        fetchProviderModels('https://custom.api', 'sk-valid')
      ).rejects.toThrow('获取模型列表失败: 响应不是有效的 JSON');
    });

    it('合法 JSON null 响应不误报为解析失败', async () => {
      invokeMock.mockResolvedValue({ status: 200, body: 'null' });

      const models = await fetchProviderModels('https://custom.api', 'sk-valid');
      expect(models).toEqual([]);
    });

    // Tauri command 的 Err(String) 是以字符串 reject，而非 Error 实例
    it('Rust 命令以字符串上报超时时沿用中文提示，不重复拼接前缀', async () => {
      invokeMock.mockRejectedValue('获取模型列表超时，请检查网络或地址');

      await expect(
        fetchProviderModels('https://custom.api', 'sk-valid')
      ).rejects.toThrow('获取模型列表超时，请检查网络或地址');
    });

    it('Rust 命令上报连接失败时展示可读提示', async () => {
      invokeMock.mockRejectedValue(
        '获取模型列表失败: 无法连接到地址，请检查网络或地址是否正确'
      );

      await expect(
        fetchProviderModels('https://custom.api', 'sk-valid')
      ).rejects.toThrow('获取模型列表失败: 无法连接到地址，请检查网络或地址是否正确');
    });

    it('传输层抛出非预期载荷时不向界面暴露底层黑话', async () => {
      invokeMock.mockRejectedValue(undefined);
      await expect(
        fetchProviderModels('https://custom.api', 'sk-valid')
      ).rejects.toThrow('获取模型列表失败: 网络异常');

      invokeMock.mockRejectedValue({ weird: 'payload' });
      await expect(
        fetchProviderModels('https://custom.api', 'sk-valid')
      ).rejects.toThrow('获取模型列表失败: 网络异常');
    });

    it('后端返回空载荷时给出中文提示，不抛 TypeError 黑话', async () => {
      invokeMock.mockResolvedValue(null);

      await expect(
        fetchProviderModels('https://custom.api', 'sk-valid')
      ).rejects.toThrow('获取模型列表失败: 后端响应异常，请重试');
    });

    it('纯浏览器预览降级为原生 fetch 并解析模型列表', async () => {
      tauriEnvMock.mockReturnValue(false);
      vi.mocked(globalThis.fetch).mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => okBody(['gpt-4o']),
      } as Response);

      const models = await fetchProviderModels('https://api.openai.com/v1', 'sk-valid');

      expect(models).toEqual(['gpt-4o']);
      expect(globalThis.fetch).toHaveBeenCalledWith(
        'https://api.openai.com/v1/models',
        expect.objectContaining({
          headers: {
            Authorization: 'Bearer sk-valid',
            Accept: 'application/json',
          },
        })
      );
      expect(invokeMock).not.toHaveBeenCalled();
    });

    it('降级路径网络超时抛出超时提示', async () => {
      tauriEnvMock.mockReturnValue(false);
      vi.mocked(globalThis.fetch).mockRejectedValue(
        new Error('The operation was aborted due to timeout')
      );

      await expect(
        fetchProviderModels('https://api.openai.com/v1', 'sk-valid')
      ).rejects.toThrow('获取模型列表超时，请检查网络或地址');
    });

    it('降级路径网络连接失败抛出获取模型列表失败提示，不包含中转站字样', async () => {
      tauriEnvMock.mockReturnValue(false);
      vi.mocked(globalThis.fetch).mockRejectedValue(new Error('Failed to fetch'));

      await expect(
        fetchProviderModels('https://api.openai.com/v1', 'sk-valid')
      ).rejects.toThrow('获取模型列表失败: Failed to fetch');
    });

    it('规范化 URL 后应命中同一份缓存且返回防御性拷贝', async () => {
      invokeMock.mockResolvedValue({ status: 200, body: okBody(['gpt-6.3-astra']) });

      const first = await fetchProviderModels('https://api.openai.com', 'sk-same');
      first.push('mutated-model');
      const second = await fetchProviderModels('https://api.openai.com/v1/', 'sk-same');

      expect(second).toEqual(['gpt-6.3-astra']);
      expect(invokeMock).toHaveBeenCalledTimes(1);
    });

    it('不同站点的缓存应互不覆盖', async () => {
      invokeMock
        .mockResolvedValueOnce({ status: 200, body: okBody(['model-a']) })
        .mockResolvedValueOnce({ status: 200, body: okBody(['model-b']) });

      expect(await fetchProviderModels('https://a.example.com/v1', 'sk-a')).toEqual(['model-a']);
      expect(await fetchProviderModels('https://b.example.com/v1', 'sk-b')).toEqual(['model-b']);
      expect(await fetchProviderModels('https://a.example.com/v1', 'sk-a')).toEqual(['model-a']);
      expect(invokeMock).toHaveBeenCalledTimes(2);
    });

    it('forceRefresh 为 true 时应跳过缓存重新发起请求', async () => {
      invokeMock
        .mockResolvedValueOnce({ status: 200, body: okBody(['model-v1']) })
        .mockResolvedValueOnce({ status: 200, body: okBody(['model-v2']) });

      const first = await fetchProviderModels('https://api.openai.com/v1', 'sk-refresh');
      const cached = await fetchProviderModels('https://api.openai.com/v1', 'sk-refresh');
      const refreshed = await fetchProviderModels('https://api.openai.com/v1', 'sk-refresh', {
        forceRefresh: true,
      });

      expect(first).toEqual(['model-v1']);
      expect(cached).toEqual(['model-v1']);
      expect(refreshed).toEqual(['model-v2']);
      expect(invokeMock).toHaveBeenCalledTimes(2);
    });

    it('相同 key 与 URL 的并发请求应去重复用同一 Promise', async () => {
      let resolveInvoke!: (val: any) => void;
      const pendingPromise = new Promise((resolve) => {
        resolveInvoke = resolve;
      });
      invokeMock.mockReturnValue(pendingPromise);

      const p1 = fetchProviderModels('https://api.openai.com/v1', 'sk-dedupe');
      const p2 = fetchProviderModels('https://api.openai.com', 'sk-dedupe');

      resolveInvoke({ status: 200, body: okBody(['gpt-6.3-astra']) });

      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1).toEqual(['gpt-6.3-astra']);
      expect(r2).toEqual(['gpt-6.3-astra']);
      expect(invokeMock).toHaveBeenCalledTimes(1);
    });

    it('请求进行中清空缓存后，旧结果不应污染新缓存', async () => {
      let resolveFirst!: (val: any) => void;
      const firstPending = new Promise((resolve) => {
        resolveFirst = resolve;
      });
      invokeMock
        .mockReturnValueOnce(firstPending)
        .mockResolvedValueOnce({ status: 200, body: okBody(['fresh-model']) });

      const p1 = fetchProviderModels('https://api.openai.com/v1', 'sk-epoch');
      clearModelFetchCache();
      resolveFirst({ status: 200, body: okBody(['stale-model']) });
      expect(await p1).toEqual(['stale-model']);

      const p2 = await fetchProviderModels('https://api.openai.com/v1', 'sk-epoch');
      expect(p2).toEqual(['fresh-model']);
      expect(invokeMock).toHaveBeenCalledTimes(2);
    });
  });
});
