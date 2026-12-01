// Goatai IA — painel de chat com agente de navegação.
//
// Segurança:
//  - a chave fica em chrome.storage.local (no perfil, em disco);
//  - as requisições partem do processo da extensão, nunca da página visitada;
//  - nenhuma chave é gravada em log;
//  - o agente não digita em campos de senha: pede ao usuário (ask_user).

'use strict';

const DEFAULT_MODELS = {
  gpt: 'gpt-4.1-mini',
  gemini: 'gemini-2.5-flash',
  deepseek: 'deepseek-chat',
  claude: 'claude-sonnet-4-5',
};

const VISION_PROVIDERS = new Set(['gpt', 'gemini', 'claude']);

const KEYS_STORAGE = 'goatai.keys';
const SETTINGS_STORAGE = 'goatai.settings';
const AGENTS_STORAGE = 'goatai.agents';
const AGENTS_MAX_CHARS = 100000;

// Skills por site: ativadas pelo domínio da aba do agente ou por palavras do
// pedido. Uma vez ativa, a skill fica até a conversa ser reiniciada.
const SKILLS = [
  {id: 'siga', file: 'skills/siga.md', hosts: ['siga.cps.sp.gov.br'],
    words: /\b(siga|fatec|cps|paula souza)\b/i},
  {id: 'instagram', file: 'skills/instagram.md', hosts: ['instagram.com'],
    words: /instagram|\binsta\b|\breels?\b/i},
  {id: 'x', file: 'skills/x.md', hosts: ['x.com', 'twitter.com'],
    words: /twitter|tweet|\bx\.com\b|\b(no|do|ao|pelo) x\b/i},
  {id: 'tiktok', file: 'skills/tiktok.md', hosts: ['tiktok.com'],
    words: /tik ?tok/i},
];

// Quantos resultados de ação recentes ficam completos no histórico; os mais
// antigos são resumidos para o contexto não crescer sem limite.
const FULL_RESULTS = 4;
const OLD_RESULT_CHARS = 700;
const MAX_HISTORY = 140;

const state = {
  provider: 'gpt',
  model: DEFAULT_MODELS.gpt,
  control: true,
  cdp: true,
  maxSteps: 0,
  messages: [],
  busy: false,
  abort: null,
  skills: new Set(),
  agents: {name: '', text: ''},
  texts: {},
};

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- utilidades

function escapeHtml(text) {
  return String(text)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
}

function renderMarkdown(text) {
  const parts = String(text).split(/```/);
  return parts.map((part, index) => {
    if (index % 2 === 1) {
      return `<pre><code>${escapeHtml(part.replace(/^\w*\n/, ''))}</code></pre>`;
    }
    return escapeHtml(part)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }).join('');
}

function addMessage(role, text) {
  const el = document.createElement('div');
  el.className = `msg ${role}`;
  if (role === 'assistant') {
    el.innerHTML = renderMarkdown(text);
  } else {
    el.textContent = text;
  }
  $('messages').appendChild(el);
  $('messages').scrollTop = $('messages').scrollHeight;
  return el;
}

function setBusy(busy) {
  state.busy = busy;
  $('send').textContent = busy ? '■' : '➤';
  $('send').title = busy ? 'Parar' : 'Enviar';
  $('send').setAttribute('aria-label', busy ? 'Parar' : 'Enviar');
  $('send').classList.toggle('stop', busy);
  $('status').hidden = !busy;
}

function setStatus(text) {
  $('status').textContent = text;
}

async function extensionText(path) {
  if (!(path in state.texts)) {
    const response = await fetch(chrome.runtime.getURL(path));
    state.texts[path] = response.ok ? await response.text() : '';
  }
  return state.texts[path];
}

// ------------------------------------------------------------------ armazen

async function loadKeys() {
  const stored = await chrome.storage.local.get(KEYS_STORAGE);
  return stored[KEYS_STORAGE] || {};
}

async function getKey(provider) {
  const keys = await loadKeys();
  return keys[provider] || '';
}

async function saveKey(provider, key) {
  const keys = await loadKeys();
  keys[provider] = key;
  await chrome.storage.local.set({[KEYS_STORAGE]: keys});
}

async function removeKey(provider) {
  const keys = await loadKeys();
  delete keys[provider];
  await chrome.storage.local.set({[KEYS_STORAGE]: keys});
}

async function loadSettings() {
  const stored = await chrome.storage.local.get([SETTINGS_STORAGE, AGENTS_STORAGE]);
  const settings = stored[SETTINGS_STORAGE] || {};
  state.provider = settings.provider || 'gpt';
  state.control = settings.control !== false;
  state.cdp = settings.cdp !== false;
  state.maxSteps = Math.max(0, Number(settings.maxSteps) || 0);
  state.model = (settings.models || {})[state.provider] ||
      DEFAULT_MODELS[state.provider];
  state.agents = stored[AGENTS_STORAGE] || {name: '', text: ''};
  GoataiTools.options.cdp = state.cdp;
}

async function saveSettings() {
  const stored = await chrome.storage.local.get(SETTINGS_STORAGE);
  const settings = stored[SETTINGS_STORAGE] || {};
  settings.provider = state.provider;
  settings.control = state.control;
  settings.cdp = state.cdp;
  settings.maxSteps = state.maxSteps;
  settings.models = settings.models || {};
  settings.models[state.provider] = state.model;
  await chrome.storage.local.set({[SETTINGS_STORAGE]: settings});
  GoataiTools.options.cdp = state.cdp;
}

async function saveAgents(name, text) {
  state.agents = {name, text, savedAt: Date.now()};
  if (text) {
    await chrome.storage.local.set({[AGENTS_STORAGE]: state.agents});
  } else {
    await chrome.storage.local.remove(AGENTS_STORAGE);
  }
  refreshAgentsState();
}

function refreshAgentsState() {
  const {name, text} = state.agents;
  $('agentsText').value = text || '';
  $('agentsState').textContent = text ?
      `Ativo: ${name || 'instruções'} (${text.length} caracteres). ` +
      'Complementa as regras fixas do agente.' :
      'Nenhum AGENTS.md carregado; só as regras fixas estão ativas.';
}

// ------------------------------------------------------------------ provedor

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 4) return '****';
  return `••••${key.slice(-4)}`;
}

async function refreshKeyState() {
  const key = await getKey(state.provider);
  $('keyState').textContent = key ?
      `Chave salva (disco): ${maskKey(key)}` :
      'Nenhuma chave salva.';
  if (!key) $('settings').hidden = false;
}

// Junta mensagens consecutivas do mesmo papel (Claude/Gemini exigem
// alternância) e mantém só a imagem mais recente.
function historyForModel() {
  const merged = [];
  for (const m of state.messages) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) {
      last.content += `\n\n${m.content}`;
      if (m.image) last.image = m.image;
    } else {
      merged.push({...m});
    }
  }
  if (merged.length && merged[0].role !== 'user') {
    merged.unshift({role: 'user', content: '(continuação)'});
  }
  return merged;
}

function dataUrlParts(url) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(url);
  return m ? {mime: m[1], data: m[2]} : null;
}

function providerRequest(provider, system, model, key) {
  const messages = historyForModel();
  if (provider === 'claude') {
    return {
      url: 'https://api.anthropic.com/v1/messages',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: {
        model,
        max_tokens: 4096,
        system,
        messages: messages.map((m) => {
          const img = m.image && dataUrlParts(m.image);
          if (!img) return {role: m.role, content: m.content};
          return {
            role: m.role,
            content: [
              {type: 'image', source: {type: 'base64', media_type: img.mime, data: img.data}},
              {type: 'text', text: m.content},
            ],
          };
        }),
      },
    };
  }
  if (provider === 'gemini') {
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key,
      },
      body: {
        systemInstruction: {parts: [{text: system}]},
        contents: messages.map((m) => {
          const parts = [{text: m.content}];
          const img = m.image && dataUrlParts(m.image);
          if (img) parts.push({inline_data: {mime_type: img.mime, data: img.data}});
          return {role: m.role === 'assistant' ? 'model' : 'user', parts};
        }),
        generationConfig: {maxOutputTokens: 8192},
      },
    };
  }
  // GPT e DeepSeek (API compatível).
  return {
    url: provider === 'deepseek' ?
        'https://api.deepseek.com/chat/completions' :
        'https://api.openai.com/v1/chat/completions',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`,
    },
    body: {
      model,
      messages: [
        {role: 'system', content: system},
        ...messages.map((m) => {
          if (!m.image || provider === 'deepseek') return {role: m.role, content: m.content};
          return {
            role: m.role,
            content: [
              {type: 'text', text: m.content},
              {type: 'image_url', image_url: {url: m.image}},
            ],
          };
        }),
      ],
    },
  };
}

function providerText(provider, json) {
  if (provider === 'claude') {
    const blocks = json.content || [];
    return blocks.filter((b) => b.type === 'text').map((b) => b.text).join('');
  }
  if (provider === 'gemini') {
    const candidate = (json.candidates || [])[0];
    const parts = candidate?.content?.parts || [];
    return parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
  }
  return json.choices?.[0]?.message?.content || '';
}

async function callModel(system, signal) {
  const key = await getKey(state.provider);
  if (!key) throw new Error('Configure a chave de API do provedor.');

  const req = providerRequest(state.provider, system, state.model, key);
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(req.url, {
      method: 'POST',
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal,
    });

    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (e) {
      json = null;
    }

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < 4) {
        const wait = Math.min(30000, 2000 * 2 ** attempt);
        setStatus(`Provedor ocupado (HTTP ${response.status}); nova tentativa em ${wait / 1000}s…`);
        await sleep(wait);
        if (signal.aborted) throw new DOMException('abortado', 'AbortError');
        continue;
      }
      const detail = json?.error?.message || text.slice(0, 300) ||
          `HTTP ${response.status}`;
      throw new Error(`Erro do provedor (HTTP ${response.status}): ${detail}`);
    }
    if (!json) throw new Error('Resposta do provedor não é JSON válido.');

    const reply = providerText(state.provider, json);
    if (!reply) throw new Error('O provedor não retornou texto.');
    return reply;
  }
}

// ------------------------------------------------------------------ sistema

const PROTOCOL = `
# PROTOCOLO DE AÇÕES
Para agir, responda SOMENTE com um objeto JSON (sem markdown e sem texto fora
dele):
{"thought":"estado atual → obstáculos → próximo passo","action":"<nome>","args":{...}}

Para passos simples e previsíveis (ex.: preencher vários campos de um mesmo
formulário), você pode encadear ações; a sequência para no primeiro erro:
{"thought":"...","actions":[{"action":"type","args":{...}},{"action":"click","args":{...}}]}

Depois de cada resposta você recebe "Resultado: ...". Não há limite de etapas:
continue até concluir. Quando terminar, responda em texto normal (sem JSON).

Ações:
- snapshot {"full":false} → elementos interativos visíveis com refs ([e12];
  em frames [f3e7]) e avisos (modal, senha, CAPTCHA). full:true inclui o
  documento inteiro.
- read_page {"selector":"opcional","start":0,"links":false} → texto da página
  (todos os frames), paginado em 15000 caracteres; links:true lista os links.
- screenshot {} → imagem da aba (se o provedor tiver visão).
- click {"ref":"e12"} | {"selector":"css"} | {"text":"rótulo visível"};
  opcionais "double":true, "force":true (clica mesmo com sobreposição).
- hover {"ref":"e12"}
- type {"ref":"e12","text":"...","clear":true,"submit":false} → foca e digita
  como teclado (inputs, textareas e contenteditable); submit pressiona Enter.
  Bloqueado em campos de senha.
- press {"key":"Enter"} → também Tab, Escape, ArrowDown, PageDown, Backspace,
  "Control+a", sequência "Tab Tab Enter"; opcionais "ref" (foca antes) e
  "times".
- select {"ref":"e12","label":"texto da opção"} ou {"ref":"e12","value":"v"}
- scroll {"direction":"down"|"up","amount":0.8,"ref":"opcional"} → com ref
  rola o contêiner do elemento; só ref (sem direction) traz o elemento à tela.
- wait_for {"text":"..."} | {"selector":"css"}; opcionais "gone":true,
  "timeout":10 (segundos)
- wait {"seconds":2}
- navigate {"url":"https://..."} | back {} | forward {} | reload {}
- open_tab {"url":"https://..."} | list_tabs {} | switch_tab {"tabId":123}
  | close_tab {"tabId":123}
- run_js {"code":"return document.title"} → JavaScript na página (último
  recurso; útil para extrair dados estruturados).
- ask_user {"message":"⏸️ ..."} → PAUSA e espera o usuário (senha, 2FA,
  CAPTCHA, login, confirmação de ação sensível, dúvida que só ele resolve).
Apenas http/https; nada de arquivos locais ou páginas internas do navegador.`;

function hostMatches(url, hosts) {
  try {
    const host = new URL(url).hostname;
    return hosts.some((h) => host === h || host.endsWith(`.${h}`));
  } catch (e) {
    return false;
  }
}

async function updateSkills() {
  const tab = await GoataiTools.describeTab();
  const recent = state.messages.filter((m) => m.role === 'user' && !m.tool)
      .slice(-6).map((m) => m.content).join('\n');
  for (const skill of SKILLS) {
    if (state.skills.has(skill.id)) continue;
    if ((tab && hostMatches(tab.url, skill.hosts)) || skill.words.test(recent)) {
      state.skills.add(skill.id);
    }
  }
  return tab;
}

async function systemPrompt() {
  const tab = await updateSkills();
  const now = new Date().toLocaleString('pt-BR');
  const sections = [];
  if (!state.control) {
    sections.push(
        'Você é o Goatai IA, um assistente dentro do navegador Goatai. ' +
        'Responda em português do Brasil, de forma direta e útil. ' +
        'O controle do navegador está DESATIVADO: apenas converse e não emita ' +
        'ações JSON. Nunca peça senhas.');
  } else {
    sections.push(await extensionText('agent/base.md'));
    sections.push(PROTOCOL);
    const skills = SKILLS.filter((s) => state.skills.has(s.id));
    if (skills.length) {
      sections.push('# SKILLS DE SITES ATIVAS');
      for (const s of skills) sections.push(await extensionText(s.file));
    }
    sections.push(`Skills disponíveis (ativadas automaticamente pelo site): ${
      SKILLS.map((s) => s.id).join(', ')}.`);
  }
  if (state.agents.text) {
    sections.push(
        '# INSTRUÇÕES DO USUÁRIO (AGENTS.md)\n' +
        'Complementam as regras acima. Em conflito, as regras de SEGURANÇA ' +
        'fixas prevalecem.\n\n' + state.agents.text);
  }
  const context = [`Data/hora local: ${now}.`];
  if (tab) {
    context.push(`Aba do agente (tabId ${tab.tabId}): "${tab.title}" em ${tab.url}.`);
  }
  sections.push(`# CONTEXTO\n${context.join('\n')}`);
  return sections.join('\n\n');
}

// --------------------------------------------------------------- histórico

function compactHistory() {
  let toolSeen = 0;
  let imageSeen = false;
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (m.image) {
      if (imageSeen) {
        delete m.image;
        m.content += '\n[captura antiga removida]';
      }
      imageSeen = true;
    }
    if (!m.tool) continue;
    toolSeen++;
    if (toolSeen > FULL_RESULTS && !m.compacted && m.content.length > OLD_RESULT_CHARS) {
      m.content = `${m.content.slice(0, OLD_RESULT_CHARS)}\n[… resultado antigo resumido]`;
      m.compacted = true;
    }
  }
  if (state.messages.length > MAX_HISTORY) {
    const keep = state.messages.slice(-(MAX_HISTORY - 20));
    const firstTask = state.messages.find((m) => m.role === 'user' && !m.tool);
    const dropped = state.messages.length - keep.length;
    state.messages = [
      ...(firstTask ? [firstTask] : []),
      {role: 'user', content: `[${dropped} mensagens antigas omitidas para economizar contexto]`, tool: true},
      ...keep,
    ];
  }
}

// ---------------------------------------------------------------- parsing

function parseAction(text) {
  let candidate = String(text).trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(candidate);
  if (fence) candidate = fence[1];
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    if (Array.isArray(parsed.actions) && parsed.actions.length) {
      const list = parsed.actions.filter((a) => a && typeof a.action === 'string');
      if (!list.length) return null;
      return {thought: parsed.thought || '', list};
    }
    if (typeof parsed.action !== 'string') return null;
    return {thought: parsed.thought || '', list: [{action: parsed.action, args: parsed.args || {}}]};
  } catch (e) {
    return null;
  }
}

function shortArgs(args) {
  const copy = {...(args || {})};
  if (typeof copy.text === 'string' && copy.text.length > 40) copy.text = `${copy.text.slice(0, 40)}…`;
  if (typeof copy.code === 'string') copy.code = `${copy.code.slice(0, 40)}…`;
  const s = JSON.stringify(copy);
  return s === '{}' ? '' : s;
}

function resultForModel(result) {
  const copy = {...result};
  delete copy.image;
  let text;
  if (typeof copy.snapshot === 'string') {
    const snap = copy.snapshot;
    delete copy.snapshot;
    text = `${JSON.stringify(copy)}\n${snap}`;
  } else if (typeof copy.text === 'string') {
    const body = copy.text;
    delete copy.text;
    text = `${JSON.stringify(copy)}\n${body}`;
  } else {
    text = JSON.stringify(copy);
  }
  return text.length > 18000 ? `${text.slice(0, 18000)}\n[… truncado]` : text;
}

// --------------------------------------------------------------------- chat

async function runAgent(signal) {
  let step = 0;
  let lastSig = '';
  let repeats = 0;

  for (;;) {
    if (signal.aborted) throw new DOMException('abortado', 'AbortError');
    if (state.maxSteps && step >= state.maxSteps) {
      addMessage('system',
          `Limite configurado de ${state.maxSteps} etapas atingido. ` +
          'Envie "continue" para seguir.');
      return;
    }
    step++;
    setStatus(`Etapa ${step} · consultando ${state.provider}…`);
    compactHistory();
    const reply = await callModel(await systemPrompt(), signal);
    if (signal.aborted) throw new DOMException('abortado', 'AbortError');
    const parsed = state.control ? parseAction(reply) : null;

    if (!parsed) {
      addMessage('assistant', reply);
      state.messages.push({role: 'assistant', content: reply});
      return;
    }

    state.messages.push({role: 'assistant', content: reply});
    if (parsed.thought) addMessage('thought', parsed.thought);

    const sig = JSON.stringify(parsed.list);
    repeats = sig === lastSig ? repeats + 1 : 0;
    lastSig = sig;

    const outputs = [];
    let image = null;
    let pause = null;
    for (const [i, item] of parsed.list.entries()) {
      const args = item.args || {};
      if (item.action === 'ask_user') {
        pause = String(args.message || 'Preciso da sua ajuda para continuar.');
        break;
      }
      if (item.action === 'done') {
        pause = String(args.message || 'Tarefa concluída.');
        break;
      }
      setStatus(`Etapa ${step} · ${item.action}…`);
      const line = addMessage('action', `▶ ${item.action} ${shortArgs(args)}`);
      let result;
      try {
        result = await GoataiTools.execute(item.action, args);
      } catch (e) {
        result = {ok: false, error: e instanceof Error ? e.message : String(e)};
      }
      if (result.image) {
        if (VISION_PROVIDERS.has(state.provider)) {
          image = result.image;
        } else {
          result = {ok: false, error: 'este provedor não aceita imagens; use snapshot/read_page'};
        }
      }
      line.textContent += result.ok === false ? `  ✗ ${result.error || 'falhou'}` : '  ✓';
      if (result.ok === false) line.classList.add('fail');
      outputs.push(`[${i + 1}] ${item.action} → ${resultForModel(result)}`);
      if (result.ok === false) {
        if (i < parsed.list.length - 1) outputs.push('(sequência interrompida no erro)');
        break;
      }
      if (signal.aborted) break;
    }

    if (pause !== null) {
      if (outputs.length) {
        state.messages.push({role: 'user', content: `Resultado:\n${outputs.join('\n')}`, tool: true});
        state.messages.push({role: 'assistant', content: pause});
      }
      addMessage('assistant', pause);
      return;
    }

    const tab = await GoataiTools.describeTab();
    let content = `Resultado:\n${outputs.join('\n')}`;
    if (tab) content += `\nAba do agente agora: "${tab.title}" — ${tab.url}`;
    if (repeats >= 2) {
      content += '\nAVISO: você repetiu exatamente a mesma ação 3 vezes. ' +
          'Mude de estratégia (outro seletor, teclado, URL, snapshot novo) ' +
          'ou use ask_user.';
    }
    const msg = {role: 'user', content, tool: true};
    if (image) msg.image = image;
    state.messages.push(msg);
  }
}

async function sendPrompt(text) {
  if (state.busy) return;
  const key = await getKey(state.provider);
  if (!key) {
    $('settings').hidden = false;
    addMessage('system', 'Configure a chave de API antes de conversar.');
    return;
  }

  addMessage('user', text);
  $('input').value = '';
  state.messages.push({role: 'user', content: text});
  state.abort = new AbortController();
  setBusy(true);

  try {
    // Cada pedido começa na aba que o usuário está vendo.
    const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
    if (tab) await GoataiTools.setTab(tab.id);
    await runAgent(state.abort.signal);
  } catch (error) {
    if (error?.name === 'AbortError') {
      addMessage('system', 'Execução interrompida.');
      state.messages.push({role: 'user', content: '[o usuário interrompeu a execução]', tool: true});
    } else {
      addMessage('system', error instanceof Error ? error.message : String(error));
    }
  } finally {
    state.abort = null;
    await GoataiTools.detachAll();
    setBusy(false);
  }
}

function newConversation() {
  if (state.busy) state.abort?.abort();
  state.messages = [];
  state.skills = new Set();
  $('messages').textContent = '';
  addMessage('system', 'Nova conversa.');
}

// ----------------------------------------------------------------------- UI

function init() {
  $('settingsToggle').addEventListener('click', () => {
    $('settings').hidden = !$('settings').hidden;
  });

  $('newChat').addEventListener('click', newConversation);

  $('provider').addEventListener('change', async () => {
    state.provider = $('provider').value;
    const stored = await chrome.storage.local.get(SETTINGS_STORAGE);
    state.model = (stored[SETTINGS_STORAGE]?.models || {})[state.provider] ||
        DEFAULT_MODELS[state.provider];
    $('model').value = state.model;
    await saveSettings();
    await refreshKeyState();
  });

  $('model').addEventListener('change', async () => {
    state.model = $('model').value.trim() || DEFAULT_MODELS[state.provider];
    $('model').value = state.model;
    await saveSettings();
  });

  $('control').addEventListener('change', async () => {
    state.control = $('control').checked;
    await saveSettings();
  });

  $('cdp').addEventListener('change', async () => {
    state.cdp = $('cdp').checked;
    await saveSettings();
  });

  $('maxSteps').addEventListener('change', async () => {
    state.maxSteps = Math.max(0, Math.floor(Number($('maxSteps').value) || 0));
    $('maxSteps').value = state.maxSteps;
    await saveSettings();
  });

  $('saveKey').addEventListener('click', async () => {
    const key = $('apiKey').value.trim();
    if (!key) return;
    await saveKey(state.provider, key);
    $('apiKey').value = '';
    await refreshKeyState();
  });

  $('apiKey').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('saveKey').click();
    }
  });

  $('clearKey').addEventListener('click', async () => {
    await removeKey(state.provider);
    await refreshKeyState();
  });

  $('agentsLoad').addEventListener('click', () => $('agentsFile').click());

  $('agentsFile').addEventListener('change', async () => {
    const file = $('agentsFile').files[0];
    $('agentsFile').value = '';
    if (!file) return;
    let text = await file.text();
    if (text.length > AGENTS_MAX_CHARS) {
      text = text.slice(0, AGENTS_MAX_CHARS);
      addMessage('system', `${file.name} foi truncado em ${AGENTS_MAX_CHARS} caracteres.`);
    }
    await saveAgents(file.name, text);
    addMessage('system', `Instruções carregadas de ${file.name}.`);
  });

  $('agentsSave').addEventListener('click', async () => {
    const text = $('agentsText').value.slice(0, AGENTS_MAX_CHARS);
    await saveAgents(state.agents.name || 'AGENTS.md (editado)', text.trim() ? text : '');
  });

  $('agentsClear').addEventListener('click', async () => {
    await saveAgents('', '');
  });

  $('send').addEventListener('click', () => {
    if (state.busy) {
      state.abort?.abort();
      return;
    }
    const text = $('input').value.trim();
    if (text) sendPrompt(text);
  });

  $('input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const text = $('input').value.trim();
      if (text && !state.busy) sendPrompt(text);
    }
  });

  loadSettings().then(async () => {
    $('provider').value = state.provider;
    $('model').value = state.model;
    $('control').checked = state.control;
    $('cdp').checked = state.cdp;
    $('maxSteps').value = state.maxSteps;
    $('settings').hidden = true;
    refreshAgentsState();
    await refreshKeyState();
  });
}

document.addEventListener('DOMContentLoaded', init);
