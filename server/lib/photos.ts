import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ApiError } from "../http.js";

export interface PhotoStore {
  put(userId: string, bytes: Uint8Array): Promise<string>;
  /** Writes to a known path. Only the restore script needs this. */
  putAt(photoPath: string, bytes: Uint8Array): Promise<void>;
  get(photoPath: string): Promise<Uint8Array | null>;
  remove(photoPath: string): Promise<void>;
}

const newPath = (userId: string) => `meals/${userId}/${randomUUID()}.jpg`;

/** Without a token, the package signs in by itself with the connected store and Vercel's own identity. */
function blobStore(token?: string): PhotoStore {
  const load = () => import("@vercel/blob");
  return {
    async put(userId, bytes) {
      const { put } = await load();
      try {
        const result = await put(newPath(userId), Buffer.from(bytes), { access: "private", contentType: "image/jpeg", token });
        return result.pathname;
      } catch (error) {
        console.error("Photo upload failed:", error instanceof Error ? error.message : "unknown error");
        throw new ApiError(503, "photo_store_failed", "The photo could not be stored. Try again, or describe the meal in words for now.");
      }
    },
    async putAt(photoPath, bytes) {
      const { put } = await load();
      await put(photoPath, Buffer.from(bytes), { access: "private", contentType: "image/jpeg", addRandomSuffix: false, token });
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
    async putAt(photoPath, bytes) {
      await mkdir(path.dirname(full(photoPath)), { recursive: true });
      await writeFile(full(photoPath), bytes);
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

/** Until the Blob store is connected, everything except photos still works. */
function missingStore(): PhotoStore {
  const refuse = async () => {
    throw new ApiError(503, "no_photo_store", "Photo storage is not set up yet. Describe the meal in words for now.");
  };
  return { put: refuse, putAt: refuse, get: async () => null, remove: async () => undefined };
}

export function createPhotoStore(): PhotoStore {
  // Connecting a store in Vercel sets BLOB_STORE_ID. It wins over a token, which may be old.
  if (process.env.VERCEL && process.env.BLOB_STORE_ID) return blobStore();
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (token) return blobStore(token);
  if (process.env.VERCEL) return missingStore();
  return diskStore(process.env.PHOTO_DIR ?? ".data/photos");
}

/** Checks the bytes, not the name or the header the browser sent. */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
