// Goatai IA — ferramentas de navegação usadas pelo agente.
//
// A leitura da página é feita por uma função injetada em todos os frames
// (goataiPage). Cliques, teclas e digitação usam o protocolo DevTools
// (chrome.debugger) para gerar eventos reais (isTrusted); quando o CDP não
// está disponível, caem para eventos sintéticos em JavaScript.

'use strict';

// ------------------------------------------------------------ lado da página
// Função autocontida: é serializada e executada em cada frame.
async function goataiPage(op, p) {
  const G = window.__goatai || (window.__goatai = {refs: new Map(), seq: 0});
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const clean = (t, n = 80) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);

  const INTERACTIVE =
      'a[href],button,input:not([type=hidden]),textarea,select,summary,' +
      '[contenteditable=""],[contenteditable=true],[contenteditable=plaintext-only],' +
      '[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],' +
      '[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],' +
      '[role=option],[role=switch],[role=combobox],[role=textbox],' +
      '[role=searchbox],[role=slider],[role=treeitem],[onclick],' +
      '[onmousedown],[onmouseup],[tabindex]:not([tabindex="-1"])';

  function visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  }

  function inViewport(r) {
    return r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
  }

  function labelOf(el) {
    const aria = el.getAttribute('aria-label');
    if (clean(aria)) return clean(aria);
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = by.split(/\s+/)
          .map((id) => document.getElementById(id)?.innerText || '').join(' ');
      if (clean(t)) return clean(t);
    }
    if (el.tagName === 'INPUT') {
      if (['submit', 'button', 'reset'].includes(el.type)) return clean(el.value);
      if (el.type === 'image') return clean(el.alt || el.title || el.name);
    }
    if (el.labels && el.labels.length) {
      const t = clean(el.labels[0].innerText);
      if (t) return t;
    }
    if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) {
      const t = clean(el.innerText);
      if (t) return t;
    }
    const inner = el.querySelector &&
        el.querySelector('img[alt],svg[aria-label],[title],[aria-label]');
    return clean(el.title || inner?.getAttribute('alt') ||
        inner?.getAttribute('aria-label') || inner?.getAttribute('title') || '');
  }

  function kindOf(el) {
    const role = el.getAttribute('role');
    if (role) return role;
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'input') return `input:${el.type || 'text'}`;
    if (el.isContentEditable) return 'editor';
    return tag;
  }

  function register(el) {
    for (const [ref, node] of G.refs) {
      if (node === el) return ref;
    }
    const ref = `e${++G.seq}`;
    G.refs.set(ref, el);
    return ref;
  }

  function describe(el, ref) {
    const parts = [];
    if (ref) parts.push(`[${ref}]`);
    parts.push(kindOf(el));
    const label = labelOf(el);
    if (label) parts.push(JSON.stringify(label));
    const attrs = [];
    const add = (k, v, n = 50) => {
      if (v !== null && v !== undefined && String(v).trim() !== '') {
        attrs.push(`${k}=${JSON.stringify(clean(v, n))}`);
      }
    };
    if (el.id && el.id.length <= 60) add('id', el.id, 60);
    add('name', el.getAttribute('name'));
    add('placeholder', el.getAttribute('placeholder'));
    add('testid', el.getAttribute('data-testid'));
    add('e2e', el.getAttribute('data-e2e'));
    if (el.tagName === 'A') add('href', el.getAttribute('href'), 70);
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      if (el.type === 'password') {
        attrs.push('SENHA');
        if (el.value) attrs.push('preenchido');
      } else if (['checkbox', 'radio'].includes(el.type)) {
        attrs.push(el.checked ? 'marcado' : 'desmarcado');
      } else {
        add('value', el.value, 40);
      }
    }
    if (el.tagName === 'SELECT') {
      const opts = Array.from(el.options);
      add('selecionado', el.selectedOptions[0]?.text);
      add('opções', opts.slice(0, 12).map((o) => clean(o.text, 30)).join(' | ') +
          (opts.length > 12 ? ` …(+${opts.length - 12})` : ''), 400);
    }
    if (el.isContentEditable && el.getAttribute('contenteditable') !== null) {
      add('texto', el.innerText, 40);
    }
    for (const a of ['aria-expanded', 'aria-pressed', 'aria-selected', 'aria-checked']) {
      if (el.hasAttribute(a)) attrs.push(`${a.slice(5)}=${el.getAttribute(a)}`);
    }
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') attrs.push('desabilitado');
    if (label.length <= 14 && ['A', 'BUTTON', 'INPUT', 'IMG'].includes(el.tagName)) {
      const row = el.closest('tr');
      if (row && row.cells && row.cells.length > 1) {
        const ctx = clean(Array.from(row.cells).map((c) => clean(c.innerText, 50))
            .filter((t) => t && t !== label).join(' | '), 140);
        if (ctx) attrs.push(`linha=${JSON.stringify(ctx)}`);
      }
    }
    if (attrs.length) parts.push(attrs.join(' '));
    return parts.join(' ');
  }

  function walk(root, cb) {
    for (const el of root.querySelectorAll('*')) {
      cb(el);
      if (el.shadowRoot) walk(el.shadowRoot, cb);
    }
  }

  function candidates(full) {
    const out = [];
    const seen = new Set();
    walk(document, (el) => {
      let ok = el.matches(INTERACTIVE);
      if (!ok && full !== 'strict') {
        const tag = el.tagName;
        if (tag === 'DIV' || tag === 'SPAN' || tag === 'LI' || tag === 'IMG' ||
            tag === 'svg' || tag === 'TD' || tag === 'LABEL') {
          const s = getComputedStyle(el);
          if (s.cursor === 'pointer') {
            const parent = el.parentElement;
            ok = !parent || getComputedStyle(parent).cursor !== 'pointer';
          }
        }
      }
      if (!ok || seen.has(el)) return;
      if (!visible(el)) return;
      seen.add(el);
      out.push(el);
    });
    return out;
  }

  function frameOffset() {
    let x = 0;
    let y = 0;
    let w = window;
    try {
      while (w !== w.top) {
        const fe = w.frameElement;
        if (!fe) return null;
        const r = fe.getBoundingClientRect();
        x += r.left + fe.clientLeft;
        y += r.top + fe.clientTop;
        w = w.parent;
      }
    } catch (e) {
      return null;
    }
    return {x, y};
  }

  function byRef(ref) {
    const el = G.refs.get(ref);
    if (!el) return {error: `ref ${ref} desconhecido; faça um novo snapshot`};
    if (!el.isConnected) return {error: `ref ${ref} expirou (a página mudou); faça um novo snapshot`};
    return {el};
  }

  function deepActive() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }

  function scrollableAncestor(el) {
    for (let n = el; n && n !== document.body && n !== document.documentElement;
      n = n.parentElement || n.getRootNode()?.host) {
      if (!(n instanceof Element)) continue;
      const s = getComputedStyle(n);
      if (/(auto|scroll|overlay)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 4) {
        return n;
      }
    }
    return document.scrollingElement || document.documentElement;
  }

  function mainScroller() {
    const se = document.scrollingElement || document.documentElement;
    if (se.scrollHeight > se.clientHeight + 4) return se;
    let best = se;
    let area = 0;
    walk(document, (el) => {
      if (el.scrollHeight <= el.clientHeight + 4 || el.clientHeight < 100) return;
      const s = getComputedStyle(el);
      if (!/(auto|scroll|overlay)/.test(s.overflowY)) return;
      const r = el.getBoundingClientRect();
      const a = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) *
          Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      if (a > area) {
        area = a;
        best = el;
      }
    });
    return best;
  }

  function hints() {
    const h = [];
    const modal = document.querySelector(
        '[role=dialog]:not([aria-hidden=true]),[aria-modal=true],dialog[open]');
    if (modal && visible(modal)) h.push(`MODAL/DIÁLOGO ABERTO: ${JSON.stringify(labelOf(modal).slice(0, 60))}`);
    const pw = Array.from(document.querySelectorAll('input[type=password]')).filter(visible);
    if (pw.length) {
      h.push('CAMPO DE SENHA presente → se o usuário forneceu a senha deste site ' +
          '(chat ou AGENTS.md), digite-a com type; senão, use ask_user');
    }
    const captcha = document.querySelector(
        'iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="turnstile"],' +
        'iframe[src*="captcha"],#captcha_container,.captcha_verify_container,' +
        '[class*="captcha" i],[id*="captcha" i]');
    if (captcha && visible(captcha)) h.push('POSSÍVEL CAPTCHA → peça ajuda com ask_user');
    return h;
  }

  switch (op) {
    case 'snapshot': {
      if (vw < 2 || vh < 2) return null;
      G.refs = new Map();
      G.seq = 0;
      const lines = [];
      const els = candidates(p.full ? 'all' : 'viewport');
      let count = 0;
      const limit = p.full ? 400 : 250;
      for (const el of els) {
        const r = el.getBoundingClientRect();
        const onScreen = inViewport(r);
        if (!p.full && !onScreen) continue;
        if (count >= limit) {
          lines.push(`… (${els.length - count} elementos omitidos)`);
          break;
        }
        const ref = register(el);
        lines.push(describe(el, ref) + (onScreen ? '' : ' (fora da tela)'));
        count++;
      }
      const headings = [];
      if (window === window.top) {
        for (const hEl of document.querySelectorAll('h1,h2,h3,[role=heading]')) {
          if (headings.length >= 15) break;
          if (!visible(hEl)) continue;
          const t = clean(hEl.innerText, 70);
          if (t) headings.push(t);
        }
      }
      const se = document.scrollingElement || document.documentElement;
      return {
        top: window === window.top,
        url: location.href,
        title: document.title,
        scroll: `${Math.round(se.scrollTop)}/${Math.max(0, se.scrollHeight - se.clientHeight)}`,
        hints: hints(),
        headings,
        lines,
      };
    }

    case 'locate': {
      if (p.ref) {
        const {el, error} = byRef(p.ref);
        if (error) return {ok: false, error};
        return {ok: true, ref: p.ref, desc: describe(el)};
      }
      let el = null;
      if (p.selector) {
        try {
          el = document.querySelector(p.selector);
          if (el && !visible(el)) {
            el = Array.from(document.querySelectorAll(p.selector)).find(visible) || el;
          }
        } catch (e) {
          return {ok: false, error: `seletor inválido: ${e.message}`};
        }
      } else if (p.text) {
        const needle = clean(p.text, 200).toLowerCase();
        const list = candidates('all');
        const label = (n) => labelOf(n).toLowerCase();
        el = list.find((n) => label(n) === needle) ||
            list.find((n) => inViewport(n.getBoundingClientRect()) && label(n).includes(needle)) ||
            list.find((n) => label(n).includes(needle));
      }
      if (!el) return {ok: false, error: 'elemento não encontrado'};
      return {ok: true, ref: register(el), desc: describe(el)};
    }

    case 'point': {
      const {el, error} = byRef(p.ref);
      if (error) return {ok: false, error};
      el.scrollIntoView({block: 'center', inline: 'center', behavior: 'instant'});
      // rAF fica congelado em abas de fundo; setTimeout não.
      await new Promise((r) => setTimeout(r, 50));
      const r = el.getBoundingClientRect();
      const cx = r.left + Math.min(r.width / 2, Math.max(1, r.width - 1));
      const cy = r.top + Math.min(r.height / 2, Math.max(1, r.height - 1));
      let hit = document.elementFromPoint(cx, cy);
      while (hit && hit.shadowRoot) {
        const inner = hit.shadowRoot.elementFromPoint(cx, cy);
        if (!inner || inner === hit) break;
        hit = inner;
      }
      let obstructed = null;
      if (hit && hit !== el && !el.contains(hit)) {
        const root = el.getRootNode();
        const viaShadow = root !== document && root.host && hit.contains(root.host);
        const viaLabel = hit.closest && hit.closest('label')?.control === el;
        const wraps = hit.contains(el) && !hit.matches(INTERACTIVE);
        if (!viaShadow && !viaLabel && !wraps) obstructed = describe(hit).slice(0, 120);
      }
      const off = frameOffset();
      return {
        ok: true,
        offsetKnown: !!off,
        x: cx + (off ? off.x : 0),
        y: cy + (off ? off.y : 0),
        obstructed,
      };
    }

    case 'click_synth': {
      const {el, error} = byRef(p.ref);
      if (error) return {ok: false, error};
      el.scrollIntoView({block: 'center', inline: 'center', behavior: 'instant'});
      const r = el.getBoundingClientRect();
      const init = {
        bubbles: true, cancelable: true, composed: true, view: window,
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0,
      };
      const P = window.PointerEvent || MouseEvent;
      el.dispatchEvent(new P('pointerover', init));
      el.dispatchEvent(new MouseEvent('mouseover', init));
      el.dispatchEvent(new P('pointerdown', {...init, buttons: 1}));
      el.dispatchEvent(new MouseEvent('mousedown', {...init, buttons: 1}));
      if (typeof el.focus === 'function') el.focus();
      el.dispatchEvent(new P('pointerup', init));
      el.dispatchEvent(new MouseEvent('mouseup', init));
      el.click();
      if (p.double) el.dispatchEvent(new MouseEvent('dblclick', init));
      return {ok: true};
    }

    case 'hover_synth': {
      const {el, error} = byRef(p.ref);
      if (error) return {ok: false, error};
      const init = {bubbles: true, composed: true};
      for (const t of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'mousemove']) {
        el.dispatchEvent(new MouseEvent(t, init));
      }
      return {ok: true};
    }

    case 'focus': {
      const {el, error} = byRef(p.ref);
      if (error) return {ok: false, error};
      const isPassword = el.tagName === 'INPUT' && el.type === 'password';
      if (isPassword && !p.allowPassword) {
        return {ok: true, isPassword: true, host: location.hostname};
      }
      el.scrollIntoView({block: 'center', behavior: 'instant'});
      el.focus();
      const editable = el.isContentEditable;
      const field = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
      if (p.clear) {
        if (field) {
          try {
            el.select();
          } catch (e) { /* tipos sem seleção */ }
        } else if (editable) {
          const range = document.createRange();
          range.selectNodeContents(el);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        }
      } else if (field) {
        try {
          el.setSelectionRange(el.value.length, el.value.length);
        } catch (e) { /* tipos sem seleção */ }
      }
      const active = deepActive();
      return {
        ok: true,
        isPassword,
        kind: field ? 'field' : (editable ? 'editable' : 'other'),
        focused: active === el || el.contains(active),
      };
    }

    case 'set_value': {
      const {el, error} = byRef(p.ref);
      if (error) return {ok: false, error};
      if (el.tagName === 'INPUT' && el.type === 'password' && !p.allowPassword) {
        return {ok: false, error: 'campo de senha: peça ao usuário (ask_user)'};
      }
      el.focus();
      if (el.isContentEditable) {
        if (p.clear) document.execCommand('selectAll', false);
        if (!document.execCommand('insertText', false, p.text)) {
          el.textContent = p.clear ? p.text : el.textContent + p.text;
          el.dispatchEvent(new InputEvent('input', {bubbles: true, data: p.text}));
        }
      } else {
        const proto = el instanceof HTMLTextAreaElement ?
            HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        setter.call(el, p.clear ? p.text : el.value + p.text);
        el.dispatchEvent(new InputEvent('input', {bubbles: true, data: p.text}));
      }
      return {ok: true};
    }

    case 'after_type': {
      const {el, error} = byRef(p.ref);
      if (error) return {ok: false, error};
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
        el.dispatchEvent(new Event('change', {bubbles: true}));
        if (el.type === 'password') return {ok: true, value: el.value ? '(senha preenchida)' : ''};
        return {ok: true, value: clean(el.value, 200)};
      }
      return {ok: true, value: clean(el.innerText, 200)};
    }

    case 'key_synth': {
      const target = deepActive() || document.body;
      const init = {key: p.key, bubbles: true, cancelable: true, composed: true};
      const down = target.dispatchEvent(new KeyboardEvent('keydown', init));
      target.dispatchEvent(new KeyboardEvent('keyup', init));
      if (down && p.key === 'Enter' && target.form &&
          target.tagName === 'INPUT') {
        target.form.requestSubmit();
      }
      return {ok: true};
    }

    case 'select': {
      const {el, error} = byRef(p.ref);
      if (error) return {ok: false, error};
      if (el.tagName !== 'SELECT') {
        return {ok: false, error: 'não é um <select>; clique no controle e depois na opção'};
      }
      const opts = Array.from(el.options);
      let opt = null;
      if (p.value !== undefined) opt = opts.find((o) => o.value === String(p.value));
      if (!opt && p.label !== undefined) {
        const needle = clean(p.label, 200).toLowerCase();
        opt = opts.find((o) => clean(o.text, 200).toLowerCase() === needle) ||
            opts.find((o) => clean(o.text, 200).toLowerCase().includes(needle));
      }
      if (!opt && p.value !== undefined) {
        const needle = String(p.value).toLowerCase();
        opt = opts.find((o) => clean(o.text, 200).toLowerCase().includes(needle));
      }
      if (!opt && Number.isInteger(p.index)) opt = opts[p.index];
      if (!opt) return {ok: false, error: 'opção não encontrada', opções: opts.map((o) => o.text).slice(0, 40)};
      el.focus();
      el.value = opt.value;
      opt.selected = true;
      el.dispatchEvent(new Event('input', {bubbles: true}));
      el.dispatchEvent(new Event('change', {bubbles: true}));
      el.blur();
      return {ok: true, selected: clean(opt.text)};
    }

    case 'scroll': {
      let target;
      if (p.ref) {
        const {el, error} = byRef(p.ref);
        if (error) return {ok: false, error};
        if (!p.direction) {
          el.scrollIntoView({block: 'center', behavior: 'instant'});
          return {ok: true, info: 'elemento trazido para a tela'};
        }
        target = scrollableAncestor(el);
      } else {
        target = mainScroller();
      }
      const before = target.scrollTop;
      const dir = p.direction === 'up' ? -1 : 1;
      const amount = Math.min(Math.max(Number(p.amount) || 0.8, 0.1), 5);
      const height = target === document.scrollingElement ? vh : target.clientHeight;
      target.scrollBy({top: dir * amount * height, behavior: 'instant'});
      await new Promise((r) => setTimeout(r, 120));
      const max = target.scrollHeight - target.clientHeight;
      return {
        ok: true,
        before: Math.round(before),
        after: Math.round(target.scrollTop),
        max: Math.round(max),
        atEnd: target.scrollTop >= max - 2,
        moved: Math.round(target.scrollTop) !== Math.round(before),
      };
    }

    case 'read': {
      let root = document.body;
      if (p.selector) {
        try {
          root = document.querySelector(p.selector);
        } catch (e) {
          return {ok: false, error: `seletor inválido: ${e.message}`};
        }
        if (!root) return {ok: false, error: 'seletor não encontrado'};
      }
      if (!root) return {ok: true, text: ''};
      const text = root.innerText || root.textContent || '';
      const out = {ok: true, top: window === window.top, url: location.href, title: document.title, text};
      if (p.links) {
        out.links = Array.from(root.querySelectorAll('a[href]'))
            .filter(visible)
            .slice(0, 150)
            .map((a) => `${clean(a.innerText || a.getAttribute('aria-label'), 60)} → ${a.href}`);
      }
      return out;
    }

    case 'check': {
      let found = false;
      if (p.selector) {
        try {
          found = Array.from(document.querySelectorAll(p.selector)).some(visible);
        } catch (e) {
          return {ok: false, error: `seletor inválido: ${e.message}`};
        }
      } else if (p.text) {
        found = (document.body?.innerText || '').toLowerCase()
            .includes(String(p.text).toLowerCase());
      }
      return {ok: true, found};
    }

    case 'quiet': {
      return new Promise((resolve) => {
        let timer = null;
        const done = () => {
          observer.disconnect();
          clearTimeout(timer);
          clearTimeout(hard);
          resolve({ok: true});
        };
        const observer = new MutationObserver(() => {
          clearTimeout(timer);
          timer = setTimeout(done, p.ms || 400);
        });
        observer.observe(document, {subtree: true, childList: true, attributes: true, characterData: true});
        timer = setTimeout(done, p.ms || 400);
        const hard = setTimeout(done, p.max || 2500);
      });
    }

    default:
      return {ok: false, error: `operação desconhecida: ${op}`};
  }
}

// ---------------------------------------------------------- lado da extensão

const GoataiTools = (() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const attached = new Set();
  // userText(): texto das mensagens escritas pelo usuário na conversa atual.
  const options = {cdp: true, agentSecrets: true, agentsText: '', userText: () => ''};

  // O site é "citado" no texto se o domínio completo aparece, ou algum rótulo
  // distintivo dele (ex.: "siga" de siga.cps.sp.gov.br) aparece como palavra.
  const GENERIC_LABELS = new Set(['www', 'com', 'net', 'org', 'gov', 'edu', 'br',
    'app', 'login', 'auth', 'accounts', 'account', 'web', 'site', 'portal', 'sso']);
  function hostMentioned(host, text) {
    const lower = text.toLowerCase();
    host = host.toLowerCase();
    if (lower.includes(host)) return true;
    return host.split('.').some((label) => label.length >= 3 &&
        !GENERIC_LABELS.has(label) &&
        new RegExp(`(^|[^a-z0-9])${label}([^a-z0-9]|$)`).test(lower));
  }

  // Senha só pode ser digitada se o próprio usuário a escreveu explicitamente
  // (no AGENTS.md ou numa mensagem do chat) e o site da página também é citado
  // no mesmo texto (evita senhas inventadas e phishing em outros domínios).
  function secretAllowed(host, text) {
    if (!options.agentSecrets || !text || !host) return false;
    const sources = [options.agentsText || '', options.userText() || ''];
    return sources.some((src) => src && src.includes(text) && hostMentioned(host, src));
  }
  let agentTabId = null;

  // Diálogos nativos (alert/confirm/prompt) abertos por aba. Eles congelam a
  // página: injeções e eventos de entrada ficam esperando até serem fechados.
  const dialogs = new Map();

  if (chrome.debugger) {
    chrome.debugger.onDetach.addListener((source) => {
      attached.delete(source.tabId);
      dialogs.delete(source.tabId);
    });
    chrome.debugger.onEvent.addListener((source, method, params) => {
      if (method === 'Page.javascriptDialogOpening') {
        dialogs.set(source.tabId, {type: params.type, message: String(params.message || '').slice(0, 500)});
      } else if (method === 'Page.javascriptDialogClosed') {
        dialogs.delete(source.tabId);
      }
    });
  }

  function dialogError(tabId) {
    const d = dialogs.get(tabId);
    if (!d) return null;
    return `há um diálogo "${d.type}" aberto na página: ${JSON.stringify(d.message)}. ` +
        'Leia-o e responda com dialog {"accept":true} (OK) ou {"accept":false} (Cancelar)' +
        (d.type === 'prompt' ? ', com "text" para preencher.' : '.');
  }

  function withTimeout(promise, ms, tabId, what) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(dialogError(tabId) ||
          `${what}: a página não respondeu em ${ms / 1000}s (travada ou ocupada); ` +
          'tente wait, reload ou screenshot')), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  // ------------------------------------------------------------------ abas

  async function setTab(id) {
    agentTabId = id;
  }

  async function currentTab() {
    if (agentTabId !== null) {
      try {
        return await chrome.tabs.get(agentTabId);
      } catch (e) {
        agentTabId = null;
      }
    }
    const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
    if (!tab) throw new Error('sem aba ativa');
    agentTabId = tab.id;
    return tab;
  }

  function ensureHttp(url) {
    let parsed;
    try {
      parsed = new URL(String(url || '').trim());
    } catch (e) {
      parsed = new URL(`https://${String(url || '').trim()}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('apenas http/https');
    }
    return parsed.toString();
  }

  async function windowTabs() {
    const tab = await currentTab();
    return chrome.tabs.query({windowId: tab.windowId});
  }

  async function resolveTab(args) {
    if (args.tabId !== undefined) return chrome.tabs.get(Number(args.tabId));
    const tabs = await windowTabs();
    const tab = tabs[Number(args.index)];
    if (!tab) throw new Error('aba não encontrada (use list_tabs)');
    return tab;
  }

  // ---------------------------------------------------------------- injeção

  async function inject(tabId, frames, op, payload = {}) {
    const target = frames === 'all' ?
        {tabId, allFrames: true} :
        {tabId, frameIds: frames};
    try {
      const pending = dialogError(tabId);
      if (pending) throw new Error(pending);
      return await withTimeout(
          chrome.scripting.executeScript({target, func: goataiPage, args: [op, payload]}),
          op === 'quiet' ? 6000 : 20000, tabId, op);
    } catch (e) {
      const msg = String(e?.message || e);
      if (/error page/i.test(msg)) {
        throw new Error('a página não carregou (página de erro do navegador); ' +
            'tente reload, aguarde ou use outra URL');
      }
      if (/cannot access|cannot be scripted|chrome:\/\/|extensions gallery/i.test(msg)) {
        throw new Error('esta página é interna/protegida e não pode ser controlada; ' +
            'navegue para um site http/https');
      }
      throw e;
    }
  }

  async function injectOne(tabId, frameId, op, payload) {
    const [r] = await inject(tabId, [frameId], op, payload);
    if (!r) throw new Error('o frame não respondeu');
    return r.result;
  }

  function parseRef(ref) {
    const m = /^(?:f(\d+))?(e\d+)$/.exec(String(ref).trim().replace(/^\[|\]$/g, ''));
    if (!m) throw new Error(`ref inválido: ${ref}`);
    return {frameId: m[1] ? Number(m[1]) : 0, local: m[2]};
  }

  function formatRef(frameId, local) {
    return frameId ? `f${frameId}${local}` : local;
  }

  async function locate(tabId, args) {
    if (args.ref) {
      const {frameId, local} = parseRef(args.ref);
      const r = await injectOne(tabId, frameId, 'locate', {ref: local});
      if (!r?.ok) throw new Error(r?.error || 'elemento não encontrado');
      return {frameId, ref: local, desc: r.desc};
    }
    if (!args.selector && !args.text) throw new Error('informe ref, selector ou text');
    const results = await inject(tabId, 'all', 'locate',
        {selector: args.selector || '', text: args.selector ? '' : args.text});
    results.sort((a, b) => a.frameId - b.frameId);
    const hit = results.find((r) => r.result?.ok);
    if (!hit) {
      const err = results.find((r) => r.result?.error && r.result.error !== 'elemento não encontrado');
      throw new Error(err?.result.error || 'elemento não encontrado; faça um snapshot');
    }
    return {frameId: hit.frameId, ref: hit.result.ref, desc: hit.result.desc};
  }

  // -------------------------------------------------------------------- CDP

  async function cdpReady(tabId) {
    if (!options.cdp || !chrome.debugger) return false;
    if (attached.has(tabId)) return true;
    try {
      await chrome.debugger.attach({tabId}, '1.3');
      attached.add(tabId);
      // Page.enable também reporta um diálogo que já esteja aberto.
      await chrome.debugger.sendCommand({tabId}, 'Page.enable').catch(() => {});
      await sleep(50);
      return true;
    } catch (e) {
      if (/already attached/i.test(String(e?.message))) {
        attached.add(tabId);
        return true;
      }
      return false;
    }
  }

  function cdp(tabId, method, params = {}) {
    const call = chrome.debugger.sendCommand({tabId}, method, params);
    if (!method.startsWith('Input.')) return withTimeout(call, 15000, tabId, method);
    // Um clique/tecla que abre alert() só "termina" quando o diálogo fecha:
    // considera a entrada entregue assim que o diálogo aparece.
    return withTimeout(new Promise((resolve, reject) => {
      const poll = setInterval(() => {
        if (dialogs.has(tabId)) {
          clearInterval(poll);
          resolve({dialog: true});
        }
      }, 150);
      call.then((v) => {
        clearInterval(poll);
        resolve(v);
      }, (e) => {
        clearInterval(poll);
        reject(e);
      });
    }), 15000, tabId, method);
  }

  async function detachAll() {
    for (const tabId of [...attached]) {
      try {
        await chrome.debugger.detach({tabId});
      } catch (e) { /* já desconectado */ }
      attached.delete(tabId);
    }
  }

  async function cdpClick(tabId, x, y, {double = false, button = 'left'} = {}) {
    const base = {x, y, button, modifiers: 0};
    await cdp(tabId, 'Input.dispatchMouseEvent', {type: 'mouseMoved', x, y, button: 'none'});
    await sleep(40 + Math.random() * 60);
    const clicks = double ? 2 : 1;
    for (let i = 1; i <= clicks; i++) {
      await cdp(tabId, 'Input.dispatchMouseEvent', {...base, type: 'mousePressed', buttons: 1, clickCount: i});
      await sleep(30 + Math.random() * 40);
      await cdp(tabId, 'Input.dispatchMouseEvent', {...base, type: 'mouseReleased', buttons: 0, clickCount: i});
    }
  }

  const KEYS = {
    Enter: [13, 'Enter', '\r'], Tab: [9, 'Tab'], Escape: [27, 'Escape'],
    Esc: [27, 'Escape'], Backspace: [8, 'Backspace'], Delete: [46, 'Delete'],
    ArrowUp: [38, 'ArrowUp'], ArrowDown: [40, 'ArrowDown'],
    ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'],
    PageUp: [33, 'PageUp'], PageDown: [34, 'PageDown'], Home: [36, 'Home'],
    End: [35, 'End'], Space: [32, 'Space', ' '], ' ': [32, 'Space', ' '],
    F5: [116, 'F5'],
  };
  const COMMANDS = {a: 'selectAll', c: 'copy', v: 'paste', x: 'cut', z: 'undo'};

  function parseKey(combo) {
    const parts = String(combo || '').split('+').map((s) => s.trim()).filter(Boolean);
    let key = parts.pop() || '';
    if (combo.endsWith('++')) key = '+';
    let modifiers = 0;
    for (const m of parts.map((s) => s.toLowerCase())) {
      if (m === 'alt') modifiers |= 1;
      else if (m === 'control' || m === 'ctrl') modifiers |= 2;
      else if (m === 'meta' || m === 'cmd') modifiers |= 4;
      else if (m === 'shift') modifiers |= 8;
    }
    const known = KEYS[key] || KEYS[key[0]?.toUpperCase() + key.slice(1)];
    if (known) {
      return {key: known[1] === 'Space' ? ' ' : known[1], code: known[1], keyCode: known[0],
        text: modifiers & 7 ? undefined : known[2], modifiers};
    }
    if (key.length === 1) {
      const upper = key.toUpperCase();
      const code = /[a-z]/i.test(key) ? `Key${upper}` : (/\d/.test(key) ? `Digit${key}` : '');
      return {key, code, keyCode: upper.charCodeAt(0), text: modifiers & 7 ? undefined : key,
        modifiers, command: modifiers & 2 ? COMMANDS[key.toLowerCase()] : undefined};
    }
    throw new Error(`tecla desconhecida: ${combo}`);
  }

  async function cdpKey(tabId, combo) {
    const k = parseKey(combo);
    const common = {
      key: k.key, code: k.code, modifiers: k.modifiers,
      windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode,
    };
    await cdp(tabId, 'Input.dispatchKeyEvent', {
      ...common,
      type: k.text ? 'keyDown' : 'rawKeyDown',
      text: k.text, unmodifiedText: k.text,
      commands: k.command ? [k.command] : undefined,
    });
    await cdp(tabId, 'Input.dispatchKeyEvent', {...common, type: 'keyUp'});
  }

  // ------------------------------------------------------------ sincronismo

  async function settle(tabId, {nav = false} = {}) {
    await sleep(nav ? 700 : 350);
    const start = Date.now();
    while (Date.now() - start < 20000) {
      let tab;
      try {
        tab = await chrome.tabs.get(tabId);
      } catch (e) {
        return;
      }
      if (tab.status === 'complete') break;
      await sleep(250);
    }
    try {
      await injectOne(tabId, 0, 'quiet', {ms: 400, max: 2500});
    } catch (e) { /* página sem acesso */ }
  }

  // ------------------------------------------------------------- snapshot

  async function snapshot(tab, full) {
    const results = await inject(tab.id, 'all', 'snapshot', {full: !!full});
    results.sort((a, b) => a.frameId - b.frameId);
    const out = [];
    let mainHead = null;
    for (const r of results) {
      const s = r.result;
      if (!s) continue;
      if (r.frameId === 0) {
        mainHead = s;
        continue;
      }
      if (!s.lines.length && !s.hints.length) continue;
      out.push(`--- frame f${r.frameId}: ${s.url.slice(0, 100)}`);
      for (const h of s.hints) out.push(`⚠ ${h}`);
      for (const line of s.lines) {
        out.push(line.replace(/^\[e(\d+)\]/, `[f${r.frameId}e$1]`));
      }
    }
    const head = [];
    if (mainHead) {
      head.push(`Página: ${mainHead.title} — ${mainHead.url}`);
      head.push(`Rolagem: ${mainHead.scroll}px`);
      for (const h of mainHead.hints) head.push(`⚠ ${h}`);
      if (mainHead.headings.length) head.push(`Títulos: ${mainHead.headings.join(' · ')}`);
      head.push(full ? 'Elementos (documento inteiro):' : 'Elementos visíveis:');
      head.push(...mainHead.lines);
    }
    let text = head.concat(out).join('\n');
    if (text.length > 16000) {
      text = text.slice(0, 16000) +
          '\n… (truncado; role a página ou use read_page/selector para partes específicas)';
    }
    return text;
  }

  // ------------------------------------------------------------ screenshot

  async function screenshot(tab) {
    if (!tab.active) {
      await chrome.tabs.update(tab.id, {active: true});
      await sleep(300);
    }
    const url = await chrome.tabs.captureVisibleTab(tab.windowId, {format: 'jpeg', quality: 70});
    const blob = await (await fetch(url)).blob();
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 1280 / bitmap.width);
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
    const out = await canvas.convertToBlob({type: 'image/jpeg', quality: 0.6});
    const data = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(out);
    });
    return {data, width: w, height: h};
  }

  // ------------------------------------------------------------ ações

  async function click(tab, args) {
    const loc = await locate(tab.id, args);
    const pt = await injectOne(tab.id, loc.frameId, 'point', {ref: loc.ref});
    if (!pt?.ok) throw new Error(pt?.error || 'não foi possível posicionar o elemento');
    if (pt.obstructed && !args.force) {
      return {
        ok: false,
        error: `o elemento está coberto por: ${pt.obstructed}. Feche o bloqueio ` +
            '(modal/banner) ou repita com "force":true.',
      };
    }
    let method = 'js';
    if (!args.force && pt.offsetKnown && await cdpReady(tab.id)) {
      await cdpClick(tab.id, pt.x, pt.y, {double: !!args.double});
      method = 'mouse';
    } else {
      const r = await injectOne(tab.id, loc.frameId, 'click_synth', {ref: loc.ref, double: !!args.double});
      if (!r?.ok) throw new Error(r?.error || 'falha no clique');
    }
    return {ok: true, clicked: loc.desc, ref: formatRef(loc.frameId, loc.ref), method};
  }

  async function hover(tab, args) {
    const loc = await locate(tab.id, args);
    const pt = await injectOne(tab.id, loc.frameId, 'point', {ref: loc.ref});
    if (!pt?.ok) throw new Error(pt?.error || 'falha ao posicionar');
    if (pt.offsetKnown && await cdpReady(tab.id)) {
      await cdp(tab.id, 'Input.dispatchMouseEvent', {type: 'mouseMoved', x: pt.x, y: pt.y, button: 'none'});
    } else {
      await injectOne(tab.id, loc.frameId, 'hover_synth', {ref: loc.ref});
    }
    return {ok: true, hovered: loc.desc};
  }

  async function type(tab, args) {
    if (typeof args.text !== 'string') throw new Error('informe "text"');
    const loc = await locate(tab.id, {ref: args.ref, selector: args.selector});
    const clear = args.clear !== false;
    let focus = await injectOne(tab.id, loc.frameId, 'focus', {ref: loc.ref, clear});
    if (!focus?.ok) throw new Error(focus?.error || 'falha ao focar');
    let secret = false;
    if (focus.isPassword && focus.host !== undefined) {
      if (!secretAllowed(focus.host, args.text)) {
        return {
          ok: false,
          error: 'campo de SENHA: só é permitido digitar uma senha que o usuário ' +
              'escreveu explicitamente (no chat ou no AGENTS.md) junto com o nome ' +
              `deste site (${focus.host}). Caso contrário, use ask_user para o ` +
              'usuário preencher diretamente na página.',
        };
      }
      secret = true;
      focus = await injectOne(tab.id, loc.frameId, 'focus', {ref: loc.ref, clear, allowPassword: true});
    }
    let method = 'js';
    if (focus.focused && await cdpReady(tab.id)) {
      if (args.text) await cdp(tab.id, 'Input.insertText', {text: args.text});
      method = 'teclado';
    } else {
      const r = await injectOne(tab.id, loc.frameId, 'set_value',
          {ref: loc.ref, text: args.text, clear, allowPassword: secret});
      if (!r?.ok) return r;
    }
    const after = await injectOne(tab.id, loc.frameId, 'after_type', {ref: loc.ref});
    if (args.submit) {
      await sleep(150);
      await press(tab, {key: 'Enter'});
    }
    const out = {ok: true, method, field: loc.desc, now: after?.value};
    if (secret) out.secret = true;
    return out;
  }

  async function press(tab, args) {
    if (args.ref || args.selector) {
      const loc = await locate(tab.id, args);
      await injectOne(tab.id, loc.frameId, 'focus', {ref: loc.ref, clear: false});
    }
    const keys = String(args.key || '').split(/\s+/).filter(Boolean);
    if (!keys.length) throw new Error('informe "key"');
    const times = Math.min(Math.max(Number(args.times) || 1, 1), 50);
    const viaCdp = await cdpReady(tab.id);
    for (let i = 0; i < times; i++) {
      for (const key of keys) {
        if (viaCdp) await cdpKey(tab.id, key);
        else await injectOne(tab.id, 0, 'key_synth', {key});
        await sleep(60);
      }
    }
    return {ok: true, method: viaCdp ? 'teclado' : 'js'};
  }

  async function waitFor(tab, args) {
    const timeout = Math.min(Math.max(Number(args.timeout) || 10, 1), 60) * 1000;
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const results = await inject(tab.id, 'all', 'check',
          {text: args.text || '', selector: args.selector || ''}).catch(() => []);
      const bad = results.find((r) => r.result?.error);
      if (bad) throw new Error(bad.result.error);
      const found = results.some((r) => r.result?.found);
      if (found !== !!args.gone) {
        return {ok: true, waited: `${((Date.now() - start) / 1000).toFixed(1)}s`};
      }
      await sleep(400);
    }
    return {ok: false, error: `tempo esgotado (${timeout / 1000}s)`};
  }

  async function readPage(tab, args) {
    const results = await inject(tab.id, 'all', 'read',
        {selector: args.selector || '', links: !!args.links});
    results.sort((a, b) => a.frameId - b.frameId);
    const chunks = [];
    let links = [];
    let error = null;
    for (const r of results) {
      const s = r.result;
      if (!s) continue;
      if (!s.ok) {
        if (r.frameId === 0) error = s.error;
        continue;
      }
      const text = (s.text || '').replace(/\n{3,}/g, '\n\n').trim();
      if (!text) continue;
      chunks.push(r.frameId === 0 ? text : `--- frame f${r.frameId} (${s.url.slice(0, 80)})\n${text}`);
      if (s.links) links = links.concat(s.links);
    }
    if (!chunks.length && error) return {ok: false, error};
    const all = chunks.join('\n\n');
    const start = Math.max(0, Number(args.start) || 0);
    const size = 15000;
    const out = {
      ok: true,
      title: tab.title,
      url: tab.url,
      total: all.length,
      start,
      text: all.slice(start, start + size),
    };
    if (start + size < all.length) out.next = `há mais texto: read_page {"start":${start + size}}`;
    if (links.length) out.links = links.slice(0, 150);
    return out;
  }

  async function runJs(tab, args) {
    const code = String(args.code || '');
    if (!code) throw new Error('informe "code"');
    const expression = `(async () => { ${code} })()`;
    const frame = args.frame ?? (args.ref ? parseRef(args.ref).frameId : 0);
    const frameId = typeof frame === 'string' ? Number(frame.replace(/^f/, '').replace(/e\d+$/, '')) : Number(frame);
    if (frameId) {
      const [r] = await withTimeout(chrome.scripting.executeScript({
        target: {tabId: tab.id, frameIds: [frameId]},
        world: 'MAIN',
        args: [expression],
        func: (src) => Promise.resolve((0, eval)(src)).then(
            (v) => ({ok: true, value: JSON.stringify(v ?? null)?.slice(0, 6000)}),
            (e) => ({ok: false, error: String(e)})),
      }), 20000, tab.id, 'run_js');
      return r?.result || {ok: false, error: 'sem retorno'};
    }
    if (await cdpReady(tab.id)) {
      const r = await cdp(tab.id, 'Runtime.evaluate',
          {expression, awaitPromise: true, returnByValue: true, timeout: 15000});
      if (r.exceptionDetails) {
        return {ok: false, error: r.exceptionDetails.exception?.description || r.exceptionDetails.text};
      }
      return {ok: true, value: JSON.stringify(r.result?.value ?? null)?.slice(0, 6000)};
    }
    const [r] = await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      world: 'MAIN',
      args: [expression],
      func: (src) => Promise.resolve((0, eval)(src)).then(
          (v) => ({ok: true, value: JSON.stringify(v ?? null)?.slice(0, 6000)}),
          (e) => ({ok: false, error: String(e)})),
    });
    return r?.result || {ok: false, error: 'sem retorno'};
  }

  const ALIASES = {get_page: 'snapshot', read: 'read_page', goto: 'navigate', open: 'open_tab'};

  // ---------------------------------------------------------------- Android
  // As ações android_* vão para a extensão Goatai Android (ID fixo pela
  // "key" do manifest), que fala com a ponte local (scrcpy/adb).
  const ANDROID_EXTENSION_ID = 'mapfbhmcmmlkkhlmelcnodkdkpjpecia';
  const ANDROID_ACTIONS = {
    android_status: 'status', android_start: 'start_emulator', android_ui: 'ui',
    android_screenshot: 'screenshot', android_tap: 'tap', android_swipe: 'swipe',
    android_type: 'type', android_key: 'key', android_apps: 'apps',
    android_open_app: 'open_app', android_open_url: 'open_url', android_shell: 'shell',
    android_install_apk: 'install_apk', android_wait_for: 'wait_for',
  };

  async function android(action, args) {
    const cmd = ANDROID_ACTIONS[action];
    if (!cmd) throw new Error(`ação android desconhecida: ${action}`);
    let reply;
    try {
      reply = await chrome.runtime.sendMessage(ANDROID_EXTENSION_ID,
          {type: 'goatai-android', cmd, args});
    } catch (e) {
      throw new Error('extensão Goatai Android não está instalada/ativa');
    }
    if (!reply) throw new Error('extensão Goatai Android não respondeu');
    if (!reply.ok) return {ok: false, error: reply.error};
    const r = reply.result || {};
    if (cmd === 'ui') return {ok: true, snapshot: r.ui};
    if (cmd === 'wait_for') return {ok: true, found: r.found, snapshot: r.ui};
    if (cmd === 'screenshot') {
      return {ok: true, image: r.image, info: `captura do Android ${r.width}x${r.height}`};
    }
    if (cmd === 'status') {
      return {
        ok: true, serial: r.serial, booting: r.booting, avds: r.avds,
        devices: (r.devices || []).map((d) => `${d.serial} (${d.state})`),
      };
    }
    return {ok: true, ...r};
  }

  async function execute(action, args = {}) {
    action = ALIASES[action] || action;
    if (String(action).startsWith('android_')) return android(action, args);
    const pinned = args.tab_id ?? (action === 'switch_tab' || action === 'close_tab' ? undefined : args.tabId);
    if (pinned !== undefined && pinned !== null && pinned !== '') {
      const t = await chrome.tabs.get(Number(pinned)).catch(() => null);
      if (!t) throw new Error(`aba ${pinned} não existe (use list_tabs)`);
      await setTab(t.id);
    }
    let tab = await currentTab();
    if (options.cdp) await cdpReady(tab.id);
    if (action === 'dialog') {
      if (!dialogs.has(tab.id)) return {ok: false, error: 'nenhum diálogo aberto'};
      const d = dialogs.get(tab.id);
      await chrome.debugger.sendCommand({tabId: tab.id}, 'Page.handleJavaScriptDialog',
          {accept: args.accept !== false, promptText: args.text === undefined ? undefined : String(args.text)});
      dialogs.delete(tab.id);
      await settle(tab.id);
      return {ok: true, closed: d};
    }
    const downloads = [];
    const onDownload = (d) => downloads.push(d.id);
    if (chrome.downloads) chrome.downloads.onCreated.addListener(onDownload);
    const created = [];
    const onCreated = (t) => created.push(t.id);
    chrome.tabs.onCreated.addListener(onCreated);
    let result;
    let settleAfter = false;
    let nav = false;
    try {
      switch (action) {
        case 'snapshot':
          result = {ok: true, snapshot: await snapshot(tab, args.full)};
          break;
        case 'read_page':
          result = await readPage(tab, args);
          break;
        case 'screenshot': {
          const shot = await screenshot(tab);
          result = {ok: true, image: shot.data, info: `captura ${shot.width}x${shot.height}`};
          break;
        }
        case 'click':
          result = await click(tab, args);
          settleAfter = true;
          break;
        case 'hover':
          result = await hover(tab, args);
          await sleep(300);
          break;
        case 'type':
          result = await type(tab, args);
          settleAfter = !!args.submit;
          break;
        case 'press':
          result = await press(tab, args);
          settleAfter = true;
          break;
        case 'select': {
          const loc = await locate(tab.id, args);
          result = await injectOne(tab.id, loc.frameId, 'select',
              {ref: loc.ref, value: args.value, label: args.label, index: args.index});
          settleAfter = true;
          break;
        }
        case 'scroll': {
          let frameId = 0;
          let ref = '';
          if (args.ref || args.selector) {
            const loc = await locate(tab.id, args);
            frameId = loc.frameId;
            ref = loc.ref;
          }
          result = await injectOne(tab.id, frameId, 'scroll',
              {ref, direction: args.direction, amount: args.amount});
          await sleep(500 + Math.random() * 400);
          break;
        }
        case 'wait_for':
          result = await waitFor(tab, args);
          break;
        case 'wait': {
          const s = Math.min(Math.max(Number(args.seconds) || 1, 0.2), 30);
          await sleep(s * 1000);
          result = {ok: true};
          break;
        }
        case 'navigate': {
          const url = ensureHttp(args.url);
          await chrome.tabs.update(tab.id, {url});
          result = {ok: true, url};
          settleAfter = nav = true;
          break;
        }
        case 'back':
          await chrome.tabs.goBack(tab.id);
          result = {ok: true};
          settleAfter = nav = true;
          break;
        case 'forward':
          await chrome.tabs.goForward(tab.id);
          result = {ok: true};
          settleAfter = nav = true;
          break;
        case 'reload':
          await chrome.tabs.reload(tab.id);
          result = {ok: true};
          settleAfter = nav = true;
          break;
        case 'open_tab': {
          const url = ensureHttp(args.url);
          tab = await chrome.tabs.create({url, active: true, windowId: tab.windowId});
          await setTab(tab.id);
          created.length = 0;
          result = {ok: true, tabId: tab.id, url};
          settleAfter = nav = true;
          break;
        }
        case 'list_tabs': {
          const windows = await chrome.windows.getAll({populate: true, windowTypes: ['normal', 'popup']});
          const tabs = [];
          for (const w of windows) {
            for (const t of w.tabs) {
              tabs.push({
                tabId: t.id, index: t.index, window: w.id, title: (t.title || '').slice(0, 80),
                url: (t.url || t.pendingUrl || '').slice(0, 150),
                ...(t.id === tab.id ? {agente: true} : {}),
                ...(t.active ? {ativa: true} : {}),
              });
            }
          }
          result = {ok: true, tabs};
          break;
        }
        case 'switch_tab': {
          const target = await resolveTab(args);
          await chrome.tabs.update(target.id, {active: true});
          await chrome.windows.update(target.windowId, {focused: true}).catch(() => {});
          await setTab(target.id);
          tab = target;
          result = {ok: true, tabId: target.id, title: target.title, url: target.url};
          break;
        }
        case 'close_tab': {
          const target = await resolveTab(args);
          await chrome.tabs.remove(target.id);
          if (target.id === tab.id) {
            agentTabId = null;
            tab = await currentTab();
          }
          result = {ok: true};
          break;
        }
        case 'run_js':
          result = await runJs(tab, args);
          settleAfter = true;
          break;
        default:
          throw new Error(`ação desconhecida: ${action}`);
      }
      if (settleAfter) await settle(tab.id, {nav});
    } finally {
      chrome.tabs.onCreated.removeListener(onCreated);
    }

    if (chrome.downloads) {
      // Downloads costumam começar logo após o clique; dá um tempo para
      // aparecerem e terminarem.
      if (settleAfter && !downloads.length) await sleep(800);
      chrome.downloads.onCreated.removeListener(onDownload);
      if (downloads.length) {
        const start = Date.now();
        let items = [];
        while (Date.now() - start < 30000) {
          items = (await Promise.all(downloads.map((id) => chrome.downloads.search({id}))))
              .flat();
          if (items.every((d) => d.state !== 'in_progress')) break;
          await sleep(500);
        }
        result.downloads = items.map((d) => ({
          filename: d.filename, url: (d.finalUrl || d.url || '').slice(0, 150),
          state: d.state, bytes: d.fileSize || d.bytesReceived,
          ...(d.error ? {error: d.error} : {}),
        }));
      }
    }

    if (dialogs.has(tab.id)) {
      result.dialog = dialogs.get(tab.id);
      result.dica_dialogo = 'a página abriu um diálogo nativo; responda com dialog {"accept":true|false}';
    }

    if (created.length) {
      const tabs = [];
      for (const id of created) {
        const t = await chrome.tabs.get(id).catch(() => null);
        if (t) tabs.push({tabId: t.id, url: t.pendingUrl || t.url, title: t.title});
      }
      if (tabs.length) {
        result.new_tabs = tabs;
        result.dica = 'a página abriu nova(s) aba(s)/janela(s); use switch_tab {"tabId":…} para trabalhar nela';
      }
    }
    return result || {ok: false, error: 'sem retorno'};
  }

  async function describeTab() {
    try {
      const tab = await currentTab();
      return {tabId: tab.id, title: tab.title, url: tab.url, status: tab.status};
    } catch (e) {
      return null;
    }
  }

  return {execute, setTab, currentTab, describeTab, detachAll, options};
})();
