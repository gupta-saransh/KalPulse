import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export interface PhotoStore {
  put(userId: string, bytes: Uint8Array): Promise<string>;
  get(photoPath: string): Promise<Uint8Array | null>;
  remove(photoPath: string): Promise<void>;
}

const newPath = (userId: string) => `meals/${userId}/${randomUUID()}.jpg`;

function blobStore(token: string): PhotoStore {
  const load = () => import("@vercel/blob");
  return {
    async put(userId, bytes) {
      const { put } = await load();
      const result = await put(newPath(userId), Buffer.from(bytes), {
        access: "private",
        contentType: "image/jpeg",
        token,
      });
      return result.pathname;
    },
    async get(photoPath) {
      const { get } = await load();
      const result = await get(photoPath, { access: "private", token });
      if (result?.statusCode !== 200) return null;
      return new Uint8Array(await new Response(result.stream).arrayBuffer());
    },
    async remove(photoPath) {
      const { del } = await load();
      await del(photoPath, { token });
    },
  };
}

/** Local development only. Production requires the private Blob store. */
function diskStore(root: string): PhotoStore {
  const full = (p: string) => {
    const resolved = path.resolve(root, p);
    if (!resolved.startsWith(path.resolve(root) + path.sep)) throw new Error("Bad photo path");
    return resolved;
  };
  return {
    async put(userId, bytes) {
      const p = newPath(userId);
      await mkdir(path.dirname(full(p)), { recursive: true });
      await writeFile(full(p), bytes);
      return p;
    },
    async get(photoPath) {
      return readFile(full(photoPath)).then(
        (b) => new Uint8Array(b),
        () => null,
      );
    },
    async remove(photoPath) {
      await rm(full(photoPath), { force: true });
    },
  };
}

export function createPhotoStore(): PhotoStore {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (token) return blobStore(token);
  if (process.env.VERCEL) throw new Error("BLOB_READ_WRITE_TOKEN is not set");
  return diskStore(process.env.PHOTO_DIR ?? ".data/photos");
}

/** Checks the bytes, not the name or the header the browser sent. */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
