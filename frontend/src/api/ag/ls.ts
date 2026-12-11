/**
 * Antigravity Language Server (Jetski/Cortex) Connect-RPC client.
 *
 * The Android app (antigravity-android) serves this web UI from the embedded
 * language server over HTTPS loopback. The transport is the Connect protocol
 * (protobuf-es JSON, same as the stock mobile UI):
 *
 *   unary:   POST {origin}/{package.Service}/{Method}   (application/json)
 *   stream:  POST {origin}/{package.Service}/{Method}   (application/connect+json,
 *            5-byte envelope framing, end-of-stream message carries error)
 *
 * Auth: CSRF token injected by WebCacheManager into window.__APP_CONFIG__,
 * sent as the `x-codeium-csrf-token` header (identical to the stock UI).
 */
import { getCsrfToken } from './csrf';

export const LS_SERVICE = 'exa.language_server_pb.LanguageServerService';

export class LsError extends Error {
  code: string;
  details?: unknown;
  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'LsError';
    this.code = code;
    this.details = details;
  }
}

function headers(streaming: boolean): HeadersInit {
  const h: Record<string, string> = {
    'x-codeium-csrf-token': getCsrfToken(),
    'connect-protocol-version': '1',
  };
  h['content-type'] = streaming ? 'application/connect+json' : 'application/json';
  return h;
}

/** 5-byte Connect envelope: 1 byte flags + 4 byte big-endian length + payload. */
function encodeEnvelope(payload: string): Uint8Array {
  const bytes = new TextEncoder().encode(payload);
  const out = new Uint8Array(5 + bytes.length);
  const view = new DataView(out.buffer);
  view.setUint8(0, 0x00); // flags: normal message
  view.setUint32(1, bytes.length, false);
  out.set(bytes, 5);
  return out;
}

export interface StreamHandle {
  cancel: () => void;
}

/**
 * Unary RPC. Returns parsed JSON response; throws LsError on Connect error.
 */
export async function lsUnary<T = any>(method: string, req: Record<string, any> | undefined): Promise<T> {
  const url = `${window.location.origin}/${LS_SERVICE}/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: headers(false),
    body: JSON.stringify(req ?? {}),
  });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON error body */ }
  if (!res.ok) {
    const code = json?.code ?? String(res.status);
    const msg = json?.message ?? `HTTP ${res.status} on ${method}`;
    throw new LsError(String(code), msg, json);
  }
  return json as T;
}

/**
 * Server-streaming RPC via Connect JSON envelopes.
 * Calls `onMessage` for every data envelope; resolves when the
 * end-of-stream envelope arrives (or the stream is cancelled).
 */
export function lsStream(
  method: string,
  req: Record<string, any> | undefined,
  onMessage: (msg: any) => void,
  onDone?: (err: LsError | null) => void,
): StreamHandle {
  const controller = new AbortController();
  const url = `${window.location.origin}/${LS_SERVICE}/${method}`;

  (async () => {
    let streamErr: LsError | null = null;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: headers(true),
        body: encodeEnvelope(JSON.stringify(req ?? {})),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => '');
        let json: any = null;
        try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
        streamErr = new LsError(
          String(json?.code ?? res.status),
          json?.message ?? `HTTP ${res.status} on ${method}`,
          json,
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = new Uint8Array(0);
      let doneReading = false;

      while (!doneReading) {
        const { value, done } = await reader.read();
        if (done) break;
        const merged = new Uint8Array(buf.length + value.length);
        merged.set(buf, 0);
        merged.set(value, buf.length);
        buf = merged;

        // Drain all complete envelopes from the buffer.
        for (;;) {
          if (buf.length < 5) break;
          const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
          const flags = view.getUint8(0);
          const len = view.getUint32(1, false);
          if (buf.length < 5 + len) break;
          const payload = decoder.decode(buf.slice(5, 5 + len));
          buf = buf.slice(5 + len);

          if (flags === 0x02) {
            // End-of-stream message: {error: {code, message,...} | null}
            try {
              const eos = payload ? JSON.parse(payload) : null;
              if (eos?.error) {
                streamErr = new LsError(
                  String(eos.error.code ?? 'unknown'),
                  String(eos.error.message ?? 'stream error'),
                  eos.error.details,
                );
              }
            } catch { /* ignore malformed EOS */ }
            doneReading = true;
            break;
          } else if (flags === 0x00) {
            try {
              onMessage(payload ? JSON.parse(payload) : null);
            } catch (e) {
              console.error('[ag-ls] bad stream message', e);
            }
          } else {
            // Compressed/unknown flags — skip.
          }
        }
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        onDone?.(null); // user cancelled — not an error
        return;
      }
      streamErr = new LsError('unavailable', String(e?.message ?? e));
    }
    onDone?.(streamErr);
  })();

  return { cancel: () => controller.abort() };
}
