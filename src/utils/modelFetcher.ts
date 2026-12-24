import { normalizeUrl } from './format';
import { invokeCommand, isTauriEnv } from './hybridStorage';

const MODEL_FETCH_CACHE_TTL_MS = 60_000;

interface ModelCacheEntry {
  models: string[];
  expireAt: number;
}

export interface FetchProviderModelsOptions {
  timeoutMs?: number;
  forceRefresh?: boolean;
}

interface ModelFetchTransport {
  status: number;
  body: string;
}

interface ModelFetchResponse {
  ok: boolean;
  status: number;
  body: string;
}

const modelFetchCache = new Map<string, ModelCacheEntry>();
const inFlightRequests = new Map<string, Promise<string[]>>();
let cacheEpoch = 0;

function buildCacheKey(endpoint: string, apiKey: string): string {
  return `${apiKey}::${endpoint}`;
}

export function clearModelFetchCache() {
  cacheEpoch += 1;
  modelFetchCache.clear();
  inFlightRequests.clear();
}

/**
 * 依据中转站基准地址计算 models 查询端点
 */
export function buildModelsUrl(providerUrl: string): string {
  if (!providerUrl) return '';
  let url = providerUrl.trim().replace(/\/+$/, '');
  if (!url) return '';

  // 转换别名或默认地址
  url = normalizeUrl(url);

  // 如果已经以 /models 结尾
  if (url.endsWith('/models')) {
    return url;
  }

  // 若以版本号模式结尾（例如 /v1, /v4）
  if (/\/(v\d+([a-zA-Z0-9_-]*)?)$/i.test(url)) {
    return `${url}/models`;
  }

  // 默认补齐 /v1/models
  return `${url}/v1/models`;
}

/**
 * 解析兼容 OpenAI 格式或多格式的响应 JSON 并提取模型 ID 列表
 */
export function parseModelList(json: any): string[] {
  if (!json) return [];

  let list: any[] = [];
  if (Array.isArray(json)) {
    list = json;
  } else if (Array.isArray(json?.data)) {
    list = json.data;
  } else if (Array.isArray(json?.models)) {
    list = json.models;
  }

  const result: string[] = [];
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      result.push(item.trim());
    } else if (item && typeof item === 'object') {
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (id) {
        result.push(id);
      } else if (name) {
        result.push(name);
      }
    }
  }

  // 去重并按字母升序排列
  return Array.from(new Set(result)).sort((a, b) => a.localeCompare(b));
}

function normalizeTransportError(err: any): Error {
  // Tauri command 的 Err(String) 以字符串 reject，fetch 失败则是 Error 实例
  let raw = '';
  if (typeof err === 'string') {
    raw = err.trim();
  } else if (typeof err?.message === 'string') {
    raw = err.message.trim();
  }

  if (raw.startsWith('获取模型列表')) {
    return new Error(raw);
  }
  if (/timeout|超时/i.test(raw)) {
    return new Error('获取模型列表超时，请检查网络或地址');
  }
  return new Error(`获取模型列表失败: ${raw || '网络异常'}`);
}

/**
 * 优先经 Rust 原生 HTTP 传输层发起 GET，避免 WebView 的 CORS 预检拦截；
 * 纯浏览器预览（无 Tauri 运行时）时降级为原生 fetch。
 */
async function requestModels(
  endpoint: string,
  apiKey: string,
  timeoutMs: number
): Promise<ModelFetchResponse> {
  if (isTauriEnv()) {
    const result = await invokeCommand<ModelFetchTransport>('fetch_provider_models', {
      endpoint,
      apiKey,
      timeoutMs,
    });
    if (!result || typeof result.status !== 'number' || typeof result.body !== 'string') {
      throw new Error('获取模型列表失败: 后端响应异常，请重试');
    }
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      body: result.body,
    };
  }

  const response = await fetch(endpoint, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  return {
    ok: response.ok,
    status: response.status,
    body: await response.text(),
  };
}

// 用 undefined 区分「解析失败」与合法 JSON null
function parseJsonBody(body: string): any {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

/**
 * 请求中转站获取当前 Key 支持的可用模型列表
 */
export async function fetchProviderModels(
  providerUrl: string,
  apiKey: string,
  timeoutMsOrOptions: number | FetchProviderModelsOptions = 10000
): Promise<string[]> {
  const options: FetchProviderModelsOptions =
    typeof timeoutMsOrOptions === 'number'
      ? { timeoutMs: timeoutMsOrOptions }
      : timeoutMsOrOptions;
  const timeoutMs = options.timeoutMs ?? 10000;
  const forceRefresh = options.forceRefresh ?? false;

  const trimmedUrl = providerUrl?.trim() || '';
  const trimmedKey = apiKey?.trim() || '';

  if (!trimmedKey && !trimmedUrl) {
    throw new Error('请先配置 API Key 和地址');
  }
  if (!trimmedKey) {
    throw new Error('请先配置 API Key');
  }
  if (!trimmedUrl) {
    throw new Error('请先配置地址');
  }

  const endpoint = buildModelsUrl(trimmedUrl);
  const cacheKey = buildCacheKey(endpoint, trimmedKey);

  if (!forceRefresh) {
    const cached = modelFetchCache.get(cacheKey);
    if (cached && cached.expireAt > Date.now()) {
      return [...cached.models];
    }
    const pending = inFlightRequests.get(cacheKey);
    if (pending) {
      return pending.then((models) => [...models]);
    }
  }

  const requestEpoch = cacheEpoch;
  const requestPromise = (async () => {
    let response: ModelFetchResponse;

    try {
      response = await requestModels(endpoint, trimmedKey, timeoutMs);
    } catch (err: any) {
      throw normalizeTransportError(err);
    }

    // 针对某些特殊接口降级重试：如果 /v1/models 404，尝试 /models
    if (response.status === 404 && endpoint.endsWith('/v1/models')) {
      const baseWithoutV1 = endpoint.replace(/\/v1\/models$/, '');
      try {
        const fallback = await requestModels(
          `${baseWithoutV1}/models`,
          trimmedKey,
          Math.min(timeoutMs, 5000)
        );
        if (fallback.ok) {
          response = fallback;
        }
      } catch {
        // 忽略 fallback 错误，让下方的错误处理统一处理
      }
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error('API Key 无效或未授权');
      }
      if (response.status === 404) {
        throw new Error('未找到模型接口 (/v1/models)');
      }

      const errJson = parseJsonBody(response.body);
      const errorDetail = errJson?.error?.message || errJson?.message || '';

      throw new Error(
        errorDetail
          ? `获取模型列表失败: ${errorDetail}`
          : `获取模型列表失败 (HTTP ${response.status})`
      );
    }

    const json = parseJsonBody(response.body);
    if (json === undefined) {
      throw new Error('获取模型列表失败: 响应不是有效的 JSON');
    }

    const models = parseModelList(json);

    if (models.length === 0 && json?.error?.message) {
      throw new Error(json.error.message);
    }

    if (requestEpoch === cacheEpoch) {
      modelFetchCache.set(cacheKey, {
        models,
        expireAt: Date.now() + MODEL_FETCH_CACHE_TTL_MS,
      });
    }

    return models;
  })();

  if (!forceRefresh) {
    inFlightRequests.set(cacheKey, requestPromise);
  }

  try {
    const models = await requestPromise;
    return [...models];
  } finally {
    if (inFlightRequests.get(cacheKey) === requestPromise) {
      inFlightRequests.delete(cacheKey);
    }
  }
}
