import { describe, expect, it, vi } from "vitest";
import { removePublishedPhoto, storagePathFromUrl } from "./photo-remove";

// Audit 2026-10-12, P1-1: the live website must never point at a photo whose file has been deleted.
const SRC = "https://x.supabase.co/storage/v1/object/public/gallery/1760000000-group%20photo.jpg";

describe("removing a published photo", () => {
  it("finds the storage path only for our own uploads", () => {
    expect(storagePathFromUrl(SRC, "gallery")).toBe("1760000000-group photo.jpg");
    expect(storagePathFromUrl("/assets/sample.jpg", "gallery")).toBeNull();
  });

  it("publishes the list without the photo first, then deletes the file", async () => {
    const order: string[] = [];
    const result = await removePublishedPhoto({
      src: SRC,
      bucket: "gallery",
      publish: async () => {
        order.push("publish");
        return true;
      },
      deleteFile: async (p) => {
        order.push(`delete ${p}`);
        return { error: null };
      },
    });
    expect(result).toBe("removed");
    expect(order).toEqual(["publish", "delete 1760000000-group photo.jpg"]);
  });

  it("if publishing fails, the file is kept so the live website still shows it", async () => {
    const deleteFile = vi.fn(async () => ({ error: null }));
    const result = await removePublishedPhoto({
      src: SRC,
      bucket: "gallery",
      publish: async () => false,
      deleteFile,
    });
    expect(result).toBe("not_published");
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it("if the file can't be deleted after publishing, nothing visible breaks", async () => {
    const result = await removePublishedPhoto({
      src: SRC,
      bucket: "gallery",
      publish: async () => true,
      deleteFile: async () => ({ error: { message: "x" } }),
    });
    expect(result).toBe("removed_file_kept");
  });

  it("built-in sample photos are only taken off the list", async () => {
    const deleteFile = vi.fn(async () => ({ error: null }));
    expect(
      await removePublishedPhoto({
        src: "/assets/sample.jpg",
        bucket: "gallery",
        publish: async () => true,
        deleteFile,
      }),
    ).toBe("removed");
    expect(deleteFile).not.toHaveBeenCalled();
  });
});
