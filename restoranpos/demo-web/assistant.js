const endpoints = { create: 'sessions', message: 'message', result: 'result' };
const success = data => ({ success: true, data, error: null });
const failure = (code, message) => ({ success: false, data: null, error: { code, message } });
const freshHistory = () => ({ generation: crypto.randomUUID(), messages: [], draft: '',
  mode: 'assistant', online: null, interrupted: false });

/** The desktop client runs assistant tools against this page's in-memory restaurant. */
export function createDemoAssistant(getSession, fetchImpl = fetch) {
  const histories = new WeakMap();

  return async function assistant(payload) {
    const session = getSession();
    if (!session) return failure('E_UNAUTHORIZED', 'Köməkçi üçün demo PIN-i ilə daxil olun.');
    const { action } = payload || {};
    if (action === 'history:load' || action === 'history:save' || action === 'history:clear') {
      let history = histories.get(session);
      if (!history) {
        history = { scope: crypto.randomUUID(), record: freshHistory() };
        histories.set(session, history);
      }
      const { scope, record } = history;
      if (action === 'history:load') return success(structuredClone(history));
      const generation = action === 'history:clear' ? payload.generation : payload.record?.generation;
      if (payload.scope !== scope || generation !== record.generation) {
        return failure('E_CONFLICT', 'Söhbət dəyişib. Köməkçini yenidən açın.');
      }
      if (action === 'history:clear') {
        history.record = freshHistory();
        return success(structuredClone(history));
      }
      const { messages = [], draft, mode, online, interrupted } = payload.record;
      const combined = new Map([...record.messages, ...messages].map(message => [message.id, message]));
      history.record = { generation, messages: [...combined.values()].slice(-200),
        draft, mode, online, interrupted: !!interrupted };
      return success({ generation });
    }

    if (!Object.hasOwn(endpoints, action)) {
      return failure('E_DEMO', 'Canlı dəstəyə müraciət əsas saytda mümkündür.');
    }
    const body = action === 'create'
      ? { protocol: 1, surface: 'demo', language: payload.language, permissions: payload.permissions, tools: payload.tools }
      : { sessionId: payload.sessionId, secret: payload.secret, requestId: payload.requestId,
          ...(action === 'message' ? { text: payload.text } : { taskId: payload.taskId, outcome: payload.outcome }) };
    try {
      const response = await fetchImpl('/pos/api/customer/assistant/v1/' + endpoints[action], {
        method: 'POST', credentials: 'omit', redirect: 'error', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25_000),
      });
      if (getSession() !== session) return failure('E_UNAUTHORIZED', 'Demo sessiyası dəyişib. Köməkçini yenidən açın.');
      if (response.status === 429) return failure('E_DEMO_LIMIT', 'Köməkçiyə çox sorğu göndərilib. Bir az sonra təkrar yoxlayın.');
      if (!response.ok) return failure('E_DEMO_ASSISTANT', 'Demo köməkçisi cavab verə bilmədi. Yenidən yoxlayın.');
      return success(await response.json());
    } catch {
      return failure('E_DEMO_ASSISTANT', 'Demo köməkçisinə qoşulmaq alınmadı. Bağlantını yoxlayın.');
    }
  };
}
