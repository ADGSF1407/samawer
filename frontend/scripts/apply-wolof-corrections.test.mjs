import { describe, expect, it } from "vitest";
import { applyCorrections, parseReviewTable } from "./apply-wolof-corrections.mjs";

const REVIEW_MD = `# Review

| Key | French | Wolof | Status |
| :--- | :--- | :--- | :--- |
| nav.share | Partage | Séddoo | ok |
| nav.audit | Journal | Xaaj | fix |
| records.title | Mon dossier | Sama dossier | |
`;

const I18N_SRC = `const dictionary: Record<Lang, Record<string, string>> = {
  fr: {
    "nav.audit": "Journal",
    "nav.share": "Partage",
  },
  wo: {
    "nav.audit": "Xam-xam",
    "nav.share": "Séddoo",
  },
};
`;

describe("parseReviewTable", () => {
  it("extracts key, wolof and status, skipping header and separator", () => {
    expect(parseReviewTable(REVIEW_MD)).toEqual([
      { key: "nav.share", wolof: "Séddoo", status: "ok" },
      { key: "nav.audit", wolof: "Xaaj", status: "fix" },
      { key: "records.title", wolof: "Sama dossier", status: "" },
    ]);
  });
});

describe("applyCorrections", () => {
  it("replaces values only for entries marked fix", () => {
    const { source, changed, unknown } = applyCorrections(
      I18N_SRC,
      parseReviewTable(REVIEW_MD),
    );

    expect(changed).toEqual([
      { key: "nav.audit", from: "Xam-xam", to: "Xaaj" },
    ]);
    expect(unknown).toEqual([]);
    expect(source).toContain('"nav.audit": "Xaaj",');
    expect(source).toContain('"nav.share": "Séddoo",');
    expect(source).toContain('"nav.audit": "Journal",');
  });

  it("applies every differing value with mode all", () => {
    const { changed } = applyCorrections(I18N_SRC, parseReviewTable(REVIEW_MD), {
      only: "all",
    });
    expect(changed.map((c) => c.key)).toEqual(["nav.audit"]);
  });

  it("reports unknown keys without touching the source", () => {
    const { source, changed, unknown } = applyCorrections(
      I18N_SRC,
      [{ key: "missing.key", wolof: "X", status: "fix" }],
    );
    expect(changed).toEqual([]);
    expect(unknown).toEqual(["missing.key"]);
    expect(source).toBe(I18N_SRC);
  });

  it("returns the source untouched when nothing is marked fix", () => {
    const { source, changed } = applyCorrections(
      I18N_SRC,
      parseReviewTable(REVIEW_MD).filter((e) => e.status !== "fix"),
    );
    expect(changed).toEqual([]);
    expect(source).toBe(I18N_SRC);
  });
});
