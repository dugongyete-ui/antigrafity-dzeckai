/**
 * Mapping: Antigravity cortex steps (gemini_coder.Step, JSON camelCase) →
 * Manus frontend events (tool / step / message / error), preserving the
 * original Manus tool-view presentation.
 *
 * Antigravity runs one tool per step; every step carries a ChatToolCall in
 * metadata.toolCall plus a tool-specific detail block (runCommand,
 * searchWeb, openBrowserUrl, codeAction, generateImage, mcpTool, finish...).
 * We translate each into the closest Manus standard tool so the stock
 * ShellToolView / BrowserToolView / FileToolView / SearchToolView /
 * ImageGenToolView / McpToolView render it exactly like upstream Manus.
 */

export type ManusSSEEvent = {
  event: 'tool' | 'step' | 'message' | 'message_chunk' | 'error' | 'done' | 'title' | 'wait' | 'plan';
  data: any;
};

const TOOLKIT_BY_FUNCTION: Record<string, string> = {
  shell_exec: 'shell', shell_view: 'shell', shell_wait: 'shell',
  file_read: 'file', file_write: 'file', file_str_replace: 'file',
  file_find_in_content: 'file', file_find_by_name: 'file',
  browser_view: 'browser', browser_navigate: 'browser', browser_click: 'browser',
  browser_input: 'browser', browser_scroll_up: 'browser', browser_scroll_down: 'browser',
  browser_press_key: 'browser', browser_select_option: 'browser', browser_move_mouse: 'browser',
  browser_console_exec: 'browser', browser_console_view: 'browser',
  info_search_web: 'info', image_generate: 'image',
  message_notify_user: 'message', message_ask_user: 'message',
};

function toolkitOf(fn: string): string {
  if (fn.startsWith('mcp_')) return 'mcp';
  return TOOLKIT_BY_FUNCTION[fn] ?? 'info';
}

function pathOf(p: any): string {
  if (!p) return '';
  return p.absoluteUri || p.absolutePathMigrateMeToUri || '';
}

function basename(p: string): string {
  if (!p) return '';
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return i >= 0 ? p.slice(i + 1) : p;
}

export function eventTime(stamp: any): number {
  // protobuf Timestamp JSON → seconds
  if (typeof stamp === 'string') {
    const ms = Date.parse(stamp);
    if (!Number.isNaN(ms)) return Math.floor(ms / 1000);
  }
  return Math.floor(Date.now() / 1000);
}

/** Extract the tool-specific detail block present on this step. */
function detailBlock(step: any): { key: string; value: any } | null {
  const keys = [
    'runCommand', 'searchWeb', 'openBrowserUrl', 'readUrlContent', 'codeAction',
    'generateImage', 'mcpTool', 'grepSearch', 'codeSearch', 'find',
    'executeBrowserJavascript', 'captureBrowserScreenshot', 'captureBrowserConsoleLogs',
    'browserGetDom', 'readBrowserPage', 'clickBrowserPixel', 'browserInput',
    'browserMoveMouse', 'browserSelectOption', 'browserScrollUp', 'browserScrollDown',
    'browserClickElement', 'browserPressKey', 'browserListNetworkRequests',
    'browserGetNetworkRequest', 'gitCommit', 'commandStatus', 'listResources',
    'readResource', 'knowledgeGeneration', 'errorMessage', 'finish', 'taskDetails',
  ];
  for (const k of keys) {
    const v = (step as any)[k];
    if (v && typeof v === 'object') return { key: k, value: v };
  }
  return null;
}

/** Map one Antigravity step → Manus ToolEventData fields (function/name/args/brief/content). */
export function stepToToolEvent(step: any, status: 'calling' | 'called'): any {
  const md = step.metadata ?? {};
  const tc = md.toolCall ?? {};
  const toolCallId = tc.id || `${step.index ?? md.executionId ?? Math.random()}`;
  const detail = detailBlock(step);
  const dk = detail?.key ?? '';
  const dv: any = detail?.value ?? {};
  const args: Record<string, any> = {};
  let fn = '';
  let brief = '';
  let content: any = undefined;

  const kbContent = (item: any): any => {
    if (!item) return undefined;
    return {
      url: item.url ?? '',
      title: item.title ?? '',
      content: item.text || item.summary || '',
    };
  };

  switch (dk) {
    case 'runCommand': {
      fn = 'shell_exec';
      args.command = dv.commandLine || dv.command || '';
      if (dv.cwd) args.cwd = dv.cwd;
      if (status === 'called') {
        const out = dv.combinedOutputSnapshot || dv.combinedOutput || dv.stdoutOutput;
        const stdout = dv.stdout ?? out?.full ?? out?.truncated ?? '';
        const stderr = dv.stderr ?? '';
        const exit = dv.exitCode;
        content = {
          session_id: dv.commandId || dv.terminalId || '',
          stdout: stdout || '',
          stderr: stderr || '',
          exit_code: exit ?? 0,
          // Manus ConsoleToolView/ShellToolView shape: [{ps1, command, output}]
          console: [{ ps1: '$', command: args.command, output: `${stdout || ''}${stderr ? `\n${stderr}` : ''}`.trim() }],
        };
        brief = args.command;
      } else {
        brief = args.command;
      }
      break;
    }
    case 'searchWeb': {
      fn = 'info_search_web';
      args.query = dv.query ?? '';
      if (status === 'called') {
        // Manus SearchToolView shape: results[] {link, title, snippet}
        const docs = (dv.webDocuments ?? []).map((w: any) => ({
          title: w.title ?? '', link: w.url ?? '', snippet: w.summary ?? '',
        }));
        content = { results: docs, summary: dv.summary ?? '' };
      }
      break;
    }
    case 'openBrowserUrl': {
      fn = 'browser_navigate';
      args.url = dv.url ?? '';
      if (status === 'called') {
        content = kbContent(dv.webDocument);
        if (dv.screenshot?.base64Data) content.screenshot = `data:${dv.screenshot.mimeType};base64,${dv.screenshot.base64Data}`;
      }
      break;
    }
    case 'readUrlContent': {
      fn = 'browser_view';
      args.url = dv.url ?? '';
      args.page = dv.url ?? '';
      if (status === 'called') content = kbContent(dv.webDocument);
      break;
    }
    case 'browserGetDom':
    case 'readBrowserPage': {
      fn = 'browser_view';
      args.page = dv.url || dv.pageId || '';
      if (status === 'called') content = kbContent(dv.webDocument ?? dv);
      break;
    }
    case 'executeBrowserJavascript': {
      fn = 'browser_console_exec';
      args.code = dv.javascript ?? dv.code ?? '';
      if (status === 'called') content = { logs: dv.consoleLogs ?? dv.result ?? '' };
      break;
    }
    case 'captureBrowserConsoleLogs': {
      fn = 'browser_console_view';
      args.console = dv.pageId ?? '';
      if (status === 'called') content = { logs: dv.logs ?? dv.consoleLogs ?? '' };
      break;
    }
    case 'captureBrowserScreenshot': {
      fn = 'browser_view';
      args.page = dv.pageId ?? dv.url ?? '';
      if (status === 'called' && dv.screenshot?.base64Data) {
        content = { screenshot: `data:${dv.screenshot.mimeType};base64,${dv.screenshot.base64Data}` };
      }
      break;
    }
    case 'clickBrowserPixel':
    case 'browserClickElement': {
      fn = 'browser_click';
      args.element = dv.elementDescription || dv.element || (dv.x ?? '');
      if (dv.text !== undefined) args.text = dv.text;
      break;
    }
    case 'browserInput': {
      fn = 'browser_input';
      args.text = dv.text ?? dv.inputText ?? '';
      args.element = dv.elementDescription || dv.element || '';
      break;
    }
    case 'browserMoveMouse': {
      fn = 'browser_move_mouse';
      args.position = dv.position ?? dv.x ?? '';
      break;
    }
    case 'browserSelectOption': {
      fn = 'browser_select_option';
      args.option = dv.option ?? dv.value ?? '';
      break;
    }
    case 'browserScrollUp':
    case 'browserScrollDown': {
      fn = dk === 'browserScrollUp' ? 'browser_scroll_up' : 'browser_scroll_down';
      args.page = dv.pageId ?? dv.page ?? '';
      break;
    }
    case 'browserPressKey': {
      fn = 'browser_press_key';
      args.key = dv.key ?? '';
      break;
    }
    case 'browserListNetworkRequests':
    case 'browserGetNetworkRequest': {
      fn = 'browser_view';
      args.page = dv.pageId ?? dv.url ?? '';
      if (status === 'called') content = dv;
      break;
    }
    case 'codeAction': {
      const spec = dv.actionSpec ?? {};
      const create = spec.createFile;
      const sed = spec.sed;
      const cmd = spec.command;
      const del = spec.deleteFile;
      const file = pathOf(create?.path || sed?.path || cmd?.file || del?.path);
      if (create) {
        fn = 'file_write';
        args.file = file;
        if (dv.description) args.description = dv.description;
      } else if (sed) {
        fn = 'file_str_replace';
        args.file = file;
        if (sed.expressions) args.expressions = sed.expressions;
      } else if (del) {
        fn = 'file_str_replace';
        args.file = file;
        args.delete = true;
      } else if (cmd) {
        fn = cmd.isEdit ? 'file_str_replace' : 'file_write';
        args.file = pathOf(cmd.file);
        if (dv.description) args.description = dv.description;
      } else {
        fn = 'file_write';
        args.file = file;
      }
      if (status === 'called') {
        const ds = dv.diffStats;
        const result = dv.actionResult ?? {};
        const output = result.output ?? result.error ?? '';
        content = {
          path: basename(args.file),
          // Manus FileToolView shape: {old_content, content}
          old_content: dv.actionSpec?.sed?.fileContent ?? undefined,
          content: typeof output === 'string' ? output : '',
          additions: ds?.additions ?? undefined,
          deletions: ds?.deletions ?? undefined,
          output,
        };
      }
      break;
    }
    case 'grepSearch':
    case 'codeSearch': {
      fn = 'file_find_in_content';
      args.query = dv.query ?? dv.pattern ?? dv.searchQuery ?? '';
      args.file = pathOf(dv.path);
      if (status === 'called') content = { matches: dv.results ?? dv.matches ?? dv.summary ?? '' };
      break;
    }
    case 'find': {
      fn = 'file_find_by_name';
      args.path = dv.path ?? dv.directory ?? '';
      args.query = dv.query ?? dv.pattern ?? '';
      if (status === 'called') content = { matches: dv.results ?? dv.matches ?? '' };
      break;
    }
    case 'generateImage': {
      fn = 'image_generate';
      args.prompt = dv.prompt ?? '';
      if (status === 'called') {
        const media = dv.generatedMedia;
        const img = dv.generatedImage;
        const dataUri = media?.inlineDataBase64
          ? `data:${media.mimeType ?? 'image/png'};base64,${media.inlineDataBase64}`
          : img?.base64Data
            ? `data:${img.mimeType ?? 'image/png'};base64,${img.base64Data}`
            : undefined;
        // Manus ImageGenToolView shape: {generated_url, generated_prompt, generated_model}
        const url = dataUri ?? media?.uri ?? img?.uri
          ?? (dv.imagePaths ? `file://${String(dv.imagePaths).split(',')[0]}` : '');
        content = {
          generated_url: url,
          generated_prompt: dv.prompt ?? args.prompt,
          generated_model: dv.modelName ?? '',
        };
      }
      break;
    }
    case 'mcpTool': {
      const call = dv.toolCall ?? {};
      const rawName = String(call.name ?? dv.serverName ?? 'tool');
      fn = `mcp_${rawName}`;
      try { Object.assign(args, call.argumentsJson ? JSON.parse(call.argumentsJson) : {}); } catch { /* keep empty */ }
      if (status === 'called') content = { result: dv.resultString ?? '' };
      break;
    }
    case 'gitCommit': {
      fn = 'shell_exec';
      args.command = dv.commandLine || dv.commitMessage || 'git commit';
      if (status === 'called') content = { stdout: dv.output ?? dv.commitHash ?? '' };
      break;
    }
    case 'commandStatus': {
      fn = 'shell_view';
      args.shell = dv.commandId ?? dv.terminalId ?? '';
      if (status === 'called') {
        const out = dv.outputSnapshot || dv.output;
        const stdout = dv.stdout ?? out?.full ?? out?.truncated ?? '';
        content = {
          session_id: dv.commandId ?? dv.terminalId ?? '',
          stdout,
          stderr: dv.stderr ?? '',
          exit_code: dv.exitCode ?? 0,
          console: [{ ps1: '$', command: args.shell, output: stdout }],
        };
      }
      break;
    }
    case 'finish': {
      fn = 'message_notify_user';
      args.text = dv.outputString ?? '';
      break;
    }
    case 'errorMessage': {
      fn = 'message_notify_user';
      args.text = dv.userErrorMessage || dv.shortError || dv.fullError || 'Error';
      break;
    }
    default: {
      // Unknown step type — render from the raw tool call when available.
      const rawName = String(tc.name ?? '');
      if (rawName) {
        fn = rawName.startsWith('mcp_') || TOOLKIT_BY_FUNCTION[rawName] ? rawName : `mcp_${rawName}`;
        try { Object.assign(args, tc.argumentsJson ? JSON.parse(tc.argumentsJson) : {}); } catch { /* keep */ }
        if (status === 'called') content = step.generic?.result?.output ?? undefined;
      } else {
        fn = 'message_notify_user';
        args.text = step.taskDetails?.description ?? dv.description ?? '';
      }
      break;
    }
  }

  if (!brief) {
    brief = args.command || args.url || args.file || args.query || args.prompt || args.code || args.key || args.text || fn;
  }

  return {
    tool_call_id: toolCallId,
    name: toolkitOf(fn),
    status,
    function: fn,
    args,
    content,
    brief,
    _step_type: step.type,
    _step_index: step.index,
    _timestamp: eventTime(md.startedAt ?? md.createdAt),
  };
}

/** Human-readable step description for the plan/step timeline. */
export function stepToStepEvent(step: any, status: 'pending' | 'running' | 'completed' | 'failed', id: string): any {
  const md = step.metadata ?? {};
  let description = '';
  const detail = detailBlock(step);
  const dv = detail?.value ?? {};
  switch (detail?.key) {
    case 'runCommand': description = `Run: ${dv.commandLine ?? ''}`; break;
    case 'searchWeb': description = `Search: ${dv.query ?? ''}`; break;
    case 'openBrowserUrl': description = `Open ${dv.url ?? ''}`; break;
    case 'readUrlContent': description = `Read ${dv.url ?? ''}`; break;
    case 'codeAction': description = dv.description || `Edit ${basename(pathOf(dv.actionSpec?.createFile?.path || dv.actionSpec?.sed?.path))}`; break;
    case 'generateImage': description = `Generate image: ${dv.prompt ?? ''}`; break;
    case 'mcpTool': description = `MCP: ${dv.toolCall?.name ?? dv.serverName ?? ''}`; break;
    case 'finish': description = 'Finalize'; break;
    case 'errorMessage': description = dv.userErrorMessage || dv.shortError || 'Error'; break;
    default: description = step.taskDetails?.description || md.toolCall?.name || 'Working'; break;
  }
  return {
    id,
    status,
    description,
    result: status === 'completed' ? (step.generic?.result?.output ?? undefined) : undefined,
    event_id: id,
    timestamp: eventTime(md.startedAt ?? md.createdAt),
  };
}

/** Map cortex status enum string → manus step status. */
export function mapStepStatus(s: string | undefined): 'pending' | 'running' | 'completed' | 'failed' {
  switch (s) {
    case 'CORTEX_STEP_STATUS_DONE': return 'completed';
    case 'CORTEX_STEP_STATUS_ERROR':
    case 'CORTEX_STEP_STATUS_INVALID':
    case 'CORTEX_STEP_STATUS_CANCELED': return 'failed';
    case 'CORTEX_STEP_STATUS_RUNNING': return 'running';
    default: return 'pending';
  }
}
