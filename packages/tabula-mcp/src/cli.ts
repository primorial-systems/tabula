#!/usr/bin/env node
/**
 * Stdio JSON-RPC 2.0 MCP entrypoint for `@primorial/tabula-mcp`.
 * Supports both newline-delimited JSON-RPC 2.0 (MCP stdio standard) and
 * `Content-Length:` framed JSON-RPC 2.0 messages.
 */

import { TabulaMcpServer, type JsonRpcRequest } from './index';

const serverUrlIdx = process.argv.indexOf('--server-url');
const serverUrl =
  serverUrlIdx !== -1 && process.argv[serverUrlIdx + 1]
    ? process.argv[serverUrlIdx + 1]
    : process.env.TABULA_SERVER_URL;

const mcp = new TabulaMcpServer({
  ...(serverUrl ? { serverUrl } : {})
});

let buffer = Buffer.alloc(0);
let useContentLengthFraming = false;

function sendResponse(payload: unknown): void {
  const json = JSON.stringify(payload);
  if (useContentLengthFraming) {
    const byteLen = Buffer.byteLength(json, 'utf8');
    process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

async function dispatchRawJson(raw: string): Promise<void> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return;
  let parsed: JsonRpcRequest;
  try {
    parsed = JSON.parse(trimmed) as JsonRpcRequest;
  } catch {
    sendResponse({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' }
    });
    return;
  }
  const response = await mcp.handleJsonRpc(parsed);
  if (response !== null) sendResponse(response);
}

let processing: Promise<void> = Promise.resolve();

function drainBuffer(): void {
  while (buffer.length > 0) {
    const asAsciiPrefix = buffer.subarray(0, Math.min(32, buffer.length)).toString('ascii');
    if (/^Content-Length:/i.test(asAsciiPrefix)) {
      useContentLengthFraming = true;
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const headerText = buffer.subarray(0, headerEnd).toString('ascii');
      const match = /Content-Length:\s*(\d+)/i.exec(headerText);
      if (match === null) {
        buffer = buffer.subarray(headerEnd + 4);
        continue;
      }
      const contentLen = Number(match[1]);
      const bodyStart = headerEnd + 4;
      if (buffer.length < bodyStart + contentLen) return;
      const body = buffer.subarray(bodyStart, bodyStart + contentLen).toString('utf8');
      buffer = buffer.subarray(bodyStart + contentLen);
      processing = processing.then(() => dispatchRawJson(body));
    } else {
      const nlIdx = buffer.indexOf(0x0a);
      if (nlIdx === -1) return;
      const line = buffer.subarray(0, nlIdx).toString('utf8');
      buffer = buffer.subarray(nlIdx + 1);
      processing = processing.then(() => dispatchRawJson(line));
    }
  }
}

process.stdin.on('data', (chunk: Buffer) => {
  buffer = Buffer.concat([buffer, chunk]);
  drainBuffer();
});

process.stdin.on('end', () => {
  void processing.finally(() => {
    mcp.dispose();
    process.exit(0);
  });
});
