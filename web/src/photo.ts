const LONG_SIDE = 3200;
const SHORT_SIDE = 1280;

/**
 * A camera photo is 4–12 MB; the server reads it just as well at a tenth of that, and on a café
 * connection the difference is many seconds. The browser turns the picture upright on the way.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const { naturalWidth: w, naturalHeight: h } = img;
      const scale = Math.min(1, LONG_SIDE / Math.max(w, h), SHORT_SIDE / Math.min(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const small = await new Promise<Blob | null>((done) =>
        canvas.toBlob(done, "image/jpeg", 0.85)
      );
      return small && small.size < file.size ? small : file;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return file;
  }
}
