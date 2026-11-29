/** Preserve the original bytes for HMAC verification and cap chunked requests. */
export async function readRequestBytes(request: Request, limit: number) {
  if (Number(request.headers.get("content-length")) > limit) {
    return new Response(null, { status: 413 });
  }
  const reader = request.body?.getReader();
  if (!reader) {
    return new Uint8Array(0);
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (length <= limit) {
      // biome-ignore lint/performance/noAwaitInLoops: Count each chunk before reading the next.
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      length += value.byteLength;
      if (length > limit) {
        // A tee may keep its other branch open. Stop consuming this branch immediately.
        reader.cancel().catch(() => undefined);
        return new Response(null, { status: 413 });
      }
      if (value.byteLength) {
        chunks.push(value);
      }
    }
  } catch {
    return new Response(null, { status: 400 });
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
