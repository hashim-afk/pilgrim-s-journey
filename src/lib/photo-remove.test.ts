import { describe, expect, it, vi } from "vitest";
import { fakeSupabase } from "@/test/fake-supabase";
import {
  HISTORY_WINDOW,
  checkRestorable,
  loadPhotoReferences,
  publicFileExists,
  referencedPaths,
  removePublishedPhoto,
  storagePathFromUrl,
} from "./photo-remove";

// Audit 2026-10-12, P1-1 + follow-up: the website and every restorable version must never point at a deleted file.
const url = (name: string) => `https://x.supabase.co/storage/v1/object/public/gallery/${name}`;
const SRC = url("1760000000-group%20photo.jpg");
const PATH = "1760000000-group photo.jpg";
const noRefs = async () => [] as unknown[];

describe("which files are still in use", () => {
  it("finds the storage path only for our own uploads", () => {
    expect(storagePathFromUrl(SRC, "gallery")).toBe(PATH);
    expect(storagePathFromUrl("/assets/sample.jpg", "gallery")).toBeNull();
  });

  it("collects files from live lists and saved versions, ignoring anything malformed", () => {
    const refs = referencedPaths(
      [
        [{ src: url("a.jpg") }, { src: "/assets/x.jpg" }],
        [{ src: url("posters/b.jpg") }],
        null,
        "x",
        [{ nope: 1 }],
      ],
      "gallery",
    );
    expect([...refs].sort()).toEqual(["a.jpg", "posters/b.jpg"]);
  });

  it("reads the live gallery and posters plus the restorable versions of each", async () => {
    const fake = fakeSupabase((c) => ({
      data:
        c.table === "site_content"
          ? [{ value: [{ src: url(`${String(c.filters[0]![1])}-live.jpg`) }] }]
          : [{ value: [{ src: url(`${String(c.filters[0]![1])}-old.jpg`) }] }],
    }));
    const lists = await loadPhotoReferences(fake.client as never);
    expect([...referencedPaths(lists!, "gallery")].sort()).toEqual([
      "gallery-live.jpg",
      "gallery-old.jpg",
      "posters-live.jpg",
      "posters-old.jpg",
    ]);
    expect(HISTORY_WINDOW).toBe(30);
  });

  it("if the versions can't be read, says so (null) so nothing gets deleted", async () => {
    const fake = fakeSupabase((c) =>
      c.table === "site_content_history" ? { error: { message: "offline" } } : { data: [] },
    );
    expect(await loadPhotoReferences(fake.client as never)).toBeNull();
  });
});

describe("deleting a published picture", () => {
  it("publishes the list without it first, then deletes the file when nothing else uses it", async () => {
    const order: string[] = [];
    const result = await removePublishedPhoto({
      src: SRC,
      bucket: "gallery",
      publish: async () => {
        order.push("publish");
        return true;
      },
      loadReferences: async () => {
        order.push("check");
        return [[{ src: url("other.jpg") }]];
      },
      deleteFile: async (p) => {
        order.push(`delete ${p}`);
        return { data: [{ name: p }], error: null };
      },
    });
    expect(result).toBe("removed");
    expect(order).toEqual(["publish", "check", `delete ${PATH}`]);
  });

  it("keeps the file while a restorable version still shows it", async () => {
    const deleteFile = vi.fn(async () => ({ error: null }));
    const result = await removePublishedPhoto({
      src: SRC,
      bucket: "gallery",
      publish: async () => true,
      loadReferences: async () => [[{ src: SRC }]],
      deleteFile,
    });
    expect(result).toBe("kept_for_history");
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it("keeps the file if it can't check the versions", async () => {
    const deleteFile = vi.fn(async () => ({ error: null }));
    expect(
      await removePublishedPhoto({
        src: SRC,
        bucket: "gallery",
        publish: async () => true,
        loadReferences: async () => null,
        deleteFile,
      }),
    ).toBe("kept_for_history");
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it("failed save: the file is kept so the live website still shows it", async () => {
    const deleteFile = vi.fn(async () => ({ error: null }));
    const loadReferences = vi.fn(noRefs);
    expect(
      await removePublishedPhoto({
        src: SRC,
        bucket: "gallery",
        publish: async () => false,
        loadReferences,
        deleteFile,
      }),
    ).toBe("not_published");
    expect(deleteFile).not.toHaveBeenCalled();
    expect(loadReferences).not.toHaveBeenCalled();
  });

  it("failed file delete after publishing: nothing visible breaks", async () => {
    expect(
      await removePublishedPhoto({
        src: SRC,
        bucket: "gallery",
        publish: async () => true,
        loadReferences: noRefs,
        deleteFile: async () => ({ error: { message: "x" } }),
      }),
    ).toBe("removed_file_kept");
  });

  it("built-in sample pictures are only taken off the list", async () => {
    const deleteFile = vi.fn(async () => ({ error: null }));
    expect(
      await removePublishedPhoto({
        src: "/assets/sample.jpg",
        bucket: "gallery",
        publish: async () => true,
        loadReferences: noRefs,
        deleteFile,
      }),
    ).toBe("removed");
    expect(deleteFile).not.toHaveBeenCalled();
  });
  // Storage can answer "OK" and remove nothing (e.g. without permission to see the file). Only a reply that names
  // the file counts as proof it was deleted.
  it.each<[string, unknown]>([
    ["an empty reply", []],
    ["no reply at all", null],
    ["a reply naming other files", [{ name: "other.jpg" }]],
    ["a malformed reply", [{ nope: PATH }, 3, null]],
  ])("an OK answer with %s is not proof: deletion not confirmed", async (_label, data) => {
    expect(
      await removePublishedPhoto({
        src: SRC,
        bucket: "gallery",
        publish: async () => true,
        loadReferences: noRefs,
        deleteFile: async () => ({ data, error: null }),
      }),
    ).toBe("file_not_confirmed");
  });

  it("a reply naming the file confirms the deletion, even among others", async () => {
    expect(
      await removePublishedPhoto({
        src: SRC,
        bucket: "gallery",
        publish: async () => true,
        loadReferences: noRefs,
        deleteFile: async () => ({ data: [{ name: "x.jpg" }, { name: PATH }], error: null }),
      }),
    ).toBe("removed");
  });

  it("an error with a reply that names the file still counts as not removed", async () => {
    expect(
      await removePublishedPhoto({
        src: SRC,
        bucket: "gallery",
        publish: async () => true,
        loadReferences: noRefs,
        deleteFile: async () => ({ data: [{ name: PATH }], error: { message: "x" } }),
      }),
    ).toBe("removed_file_kept");
  });
});

describe("restoring an older version", () => {
  it("leaves out pictures whose file is gone and keeps the rest in order", async () => {
    const items = [{ src: url("a.jpg") }, { src: url("gone.jpg") }, { src: url("c.jpg") }];
    const { kept, missing } = await checkRestorable(items, async (src) => !src.includes("gone"));
    expect(kept.map((i) => i.src)).toEqual([url("a.jpg"), url("c.jpg")]);
    expect(missing).toHaveLength(1);
  });

  it("keeps pictures it couldn't check (network trouble) rather than dropping real ones", async () => {
    const { kept, missing } = await checkRestorable([{ src: url("a.jpg") }], async () => null);
    expect(kept).toHaveLength(1);
    expect(missing).toHaveLength(0);
  });

  it("asks storage whether a file is there", async () => {
    const answer = (status: number) =>
      (async () => new Response(null, { status })) as unknown as typeof fetch;
    expect(await publicFileExists(SRC, answer(200))).toBe(true);
    expect(await publicFileExists(SRC, answer(404))).toBe(false);
    expect(await publicFileExists(SRC, answer(400))).toBe(false);
    expect(await publicFileExists(SRC, answer(503))).toBeNull();
    expect(
      await publicFileExists(SRC, (async () => {
        throw new TypeError("Failed to fetch");
      }) as unknown as typeof fetch),
    ).toBeNull();
  });
});
