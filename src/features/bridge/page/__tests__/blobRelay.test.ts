import { describe, expect, it, vi } from 'vitest';

import { readBlobReply } from '../blobBytes';
import { createBlobChunkReader, createBlobWriter } from '../blobRelay';
import { readBlobCreateReply } from '../blobUpload';
import { getDocNonce, isOwnDocNonce } from '../docIdentity';

describe('page blob transport', () => {
  it('binds reads and every upload step to their own task and the current document', async () => {
    const sent: Record<string, unknown>[] = [];
    const meta = { name: 'a.txt', size: 3, sha256: '0'.repeat(64), mime: 'text/plain' };
    const committed = { ok: true, blobId: 'output', size: meta.size, sha256: meta.sha256 };
    const send = async (message: Record<string, unknown>) => {
      sent.push(message);
      switch (message.type) {
        case 'gv.bridge.blob.read':
          return { ok: true, base64: 'YWJj' };
        case 'gv.bridge.blob.create':
          return { ok: true, blobId: 'output' };
        case 'gv.bridge.blob.write':
          return { ok: true };
        case 'gv.bridge.blob.commit':
          return committed;
      }
      throw new Error('unexpected request');
    };
    const read = createBlobChunkReader(send, 'attach');
    const writer = createBlobWriter(send, 'download');
    await expect(read('input', 1, 3)).resolves.toEqual({ ok: true, base64: 'YWJj' });
    await expect(writer.create(meta)).resolves.toEqual({ ok: true, blobId: 'output' });
    await expect(writer.write('output', 0, 'YWJj')).resolves.toEqual({ ok: true });
    await expect(writer.commit('output')).resolves.toEqual(committed);
    const docNonce = getDocNonce();
    expect(isOwnDocNonce(docNonce)).toBe(true);
    expect(isOwnDocNonce('previous')).toBe(false);
    expect(sent).toEqual([
      {
        type: 'gv.bridge.blob.read',
        taskId: 'attach',
        docNonce,
        blobId: 'input',
        offset: 1,
        length: 3,
      },
      { type: 'gv.bridge.blob.create', taskId: 'download', docNonce, ...meta },
      {
        type: 'gv.bridge.blob.write',
        taskId: 'download',
        docNonce,
        blobId: 'output',
        offset: 0,
        base64: 'YWJj',
      },
      { type: 'gv.bridge.blob.commit', taskId: 'download', docNonce, blobId: 'output' },
    ]);
  });

  it('never retries a failed transfer and reports extension reloads separately', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error('network stopped'))
      .mockRejectedValueOnce(new Error('Extension context invalidated.'));
    await expect(createBlobChunkReader(send, 'read')('input', 0, 1)).resolves.toMatchObject({
      ok: false,
      error: { code: 'server-unreachable' },
    });
    await expect(createBlobWriter(send, 'write').commit('output')).resolves.toMatchObject({
      ok: false,
      error: { code: 'extension-reloaded' },
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('retains known protocol errors and rejects unrecognized codes at the message boundary', () => {
    const error = { code: 'hash-mismatch', message: 'wrong hash', details: { index: 7 } };
    for (const decode of [readBlobReply, readBlobCreateReply]) {
      expect(decode({ ok: false, error })).toEqual({
        ok: false,
        error: { ...error, category: 'data' },
      });
      expect(decode({ ok: false, error: { ...error, code: 'unrecognized' } })).toMatchObject({
        ok: false,
        error: { code: 'server-unreachable' },
      });
    }
  });
});
