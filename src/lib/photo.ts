import { MAX_PHOTOS } from "../../shared/api.js";

const LONG_EDGE = 1280;
/** Together, all photos of one meal must fit in one request. */
const MAX_BYTES = Math.floor(3_500_000 / MAX_PHOTOS);

/**
 * Redraws the photo at a sensible size. Drawing it again also drops the
 * location and camera data. Safari can open HEIC, so iPhone photos work.
 */
export async function shrinkPhoto(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, LONG_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.65, 0.45]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= MAX_BYTES) return new File([blob], "meal.jpg", { type: "image/jpeg" });
    }
    throw new Error("Too large");
  } finally {
    URL.revokeObjectURL(url);
  }
}
