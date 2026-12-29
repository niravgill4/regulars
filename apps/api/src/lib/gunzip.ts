import { HttpError } from './errors.ts';

/** Unpacks a gzipped request body, stopping as soon as it grows past `max` bytes. */
export async function gunzip(request: Request, max: number): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    const unpacked = request.body!.pipeThrough(new DecompressionStream('gzip'));
    for await (const part of unpacked as unknown as AsyncIterable<Uint8Array<ArrayBuffer>>) {
      size += part.byteLength;
      if (size > max) throw new HttpError(413, 'too_large', 'That request is too big.');
      parts.push(part);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'invalid_request', 'The request could not be unpacked.');
  }
  return new Blob(parts);
}
