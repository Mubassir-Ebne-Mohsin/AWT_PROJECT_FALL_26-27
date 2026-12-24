import { DataSource } from "typeorm";
import { DesignsService } from "@/modules/designs/designs.service";
import { DesignLibraryService } from "@/modules/designs/design-library.service";

const OWNER = "30000000-0000-4000-8000-000000000003";

describe("P2-001 pagination bounds and owner isolation", () => {
  it("rejects out-of-range page and pageSize values before querying the database", async () => {
    const findAndCount = jest.fn();
    const designs = new DesignsService({
      getRepository: () => ({ findAndCount, findOne: jest.fn() }),
    } as unknown as DataSource);
    const query = jest.fn();
    const library = new DesignLibraryService({ query } as unknown as DataSource, designs);

    for (const bad of [
      { page: "1001" },
      { page: String(Number.MAX_SAFE_INTEGER) },
      { page: "0" },
      { page: "-1" },
      { pageSize: "51" },
    ]) {
      await expect(designs.list(OWNER, bad)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
      await expect(library.list(OWNER, bad)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    }
    expect(findAndCount).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it("preserves valid pagination, response shape, and owner scoping up to page 1000", async () => {
    const findAndCount = jest.fn(async () => [[], 0]);
    const designs = new DesignsService({
      getRepository: () => ({ findAndCount, findOne: jest.fn() }),
    } as unknown as DataSource);
    const first = await designs.list(OWNER, { page: "1", pageSize: "20" });
    expect(first.meta).toEqual({ page: 1, pageSize: 20, total: 0 });
    expect(first.data).toEqual([]);
    expect(findAndCount).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ ownerId: OWNER }),
        skip: 0,
        take: 20,
      }),
    );

    await designs.list(OWNER, { page: "1000", pageSize: "20" });
    expect(findAndCount).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ ownerId: OWNER }),
        skip: 19980,
        take: 20,
      }),
    );

    const query = jest.fn().mockResolvedValueOnce([{ n: 0 }]).mockResolvedValueOnce([]);
    const library = new DesignLibraryService({ query } as unknown as DataSource, designs);
    const libPage = await library.list(OWNER, { page: "1000", pageSize: "20" });
    expect(libPage.meta).toEqual({ page: 1000, pageSize: 20, total: 0 });
    expect(libPage.data).toEqual([]);
    expect(query.mock.calls[1][0]).toContain("d.owner_id = $1");
    expect(query.mock.calls[1][1]).toEqual([OWNER, 20, 19980]);
  });
});
