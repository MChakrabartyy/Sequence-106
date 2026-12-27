// Reading and writing gzip, with a hard limit on how far a file may unpack.

export class TooLarge extends Error {
  readonly limit: number;
  constructor(limit: number) {
    super(`The capture is larger than ${megabytes(limit)}.`);
    this.limit = limit;
  }
}

export const megabytes = (bytes: number) => `${Math.round(bytes / 100_000) / 10} MB`;

export const isGzip = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b;

const streamOf = (bytes: Uint8Array | string) =>
  new Blob([bytes as BlobPart]).stream() as ReadableStream<Uint8Array<ArrayBuffer>>;

/** Collects a stream, giving up as soon as it passes the limit. */
export async function collect(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of chunks(stream)) {
    size += part.length;
    if (size > limit) throw new TooLarge(limit);
    parts.push(part);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

export async function* chunks(stream: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader();
  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        return;
      }
      yield value;
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => {});
  }
}

/** The plain text of a capture, piece by piece, whether or not it is gzipped. */
export async function* unpack(bytes: Uint8Array, limit: number): AsyncGenerator<Uint8Array> {
  if (!isGzip(bytes)) {
    if (bytes.length > limit) throw new TooLarge(limit);
    yield bytes;
    return;
  }
  let size = 0;
  const plain = streamOf(bytes).pipeThrough(new DecompressionStream('gzip'));
  for await (const part of chunks(plain)) {
    size += part.length;
    if (size > limit) throw new TooLarge(limit);
    yield part;
  }
}

export async function pack(bytes: Uint8Array | string): Promise<Uint8Array> {
  const packed = streamOf(bytes).pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}
