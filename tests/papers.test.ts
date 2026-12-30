import { expect, it } from "vitest";
import { calibreArguments, downloadPdf, exportPapers, type PaperDependencies, type PaperJob } from "../src/papers";
import { fakeHttp, reply } from "./helpers";

const pdf = () => reply("%PDF-1.7 content", "application/pdf");
const job = (url = "https://arxiv.org/abs/1706.03762v7"): PaperJob => ({ url, title: "A: Title", author: "Kim; Lee" });

function setup(overrides: Partial<PaperDependencies> = {}) {
  const http = fakeHttp({ "https://arxiv.org/pdf/1706.03762": pdf() });
  const saved: string[] = [];
  const inCalibre: string[] = [];
  const removed: PaperJob[] = [];
  const deps: PaperDependencies = {
    get: http.get,
    findBaseFolder: async () => "/papers",
    savePdf: async (_, name) => (saved.push(name), `/papers/${name}`),
    pdfExists: async () => true,
    addToCalibre: async (_, path) => void inCalibre.push(path),
    update: async () => {},
    remove: async (done) => void removed.push(done),
    ...overrides,
  };
  return { deps, saved, inCalibre, removed, calls: http.calls };
}

it("saves the PDF, adds it to Calibre and forgets the job", async () => {
  const { deps, saved, inCalibre, removed } = setup();
  expect(await exportPapers([job()], deps)).toEqual({
    saved: 1, addedToCalibre: 1, waiting: 0, unavailable: 0, errors: [],
  });
  expect(saved).toEqual(["A Title.pdf"]);
  expect(inCalibre).toEqual(["/papers/A Title.pdf"]);
  expect(removed).toHaveLength(1);
});

it("only saves the PDF when Calibre is off", async () => {
  const { deps, removed } = setup({ addToCalibre: null });
  expect(await exportPapers([job()], deps)).toMatchObject({ saved: 1, addedToCalibre: 0 });
  expect(removed).toHaveLength(1);
});

it("keeps waiting while Calibre is open, without downloading again", async () => {
  const { deps, calls, removed } = setup({
    addToCalibre: async () => {
      throw new Error("Calibre is open");
    },
  });
  const paper = job();
  for (let run = 0; run < 5; run++) {
    expect(await exportPapers([paper], deps)).toMatchObject({ waiting: 1, errors: ["Calibre is open"] });
  }
  expect(calls).toHaveLength(1);
  expect(removed).toEqual([]);
  deps.addToCalibre = async () => {};
  expect(await exportPapers([paper], deps)).toMatchObject({ saved: 0, addedToCalibre: 1 });
});

it("downloads again when the saved PDF is gone", async () => {
  const { deps, saved } = setup({ pdfExists: async () => false });
  await exportPapers([{ ...job(), pdfPath: "/papers/old.pdf" }], deps);
  expect(saved).toHaveLength(1);
});

it("keeps a paper whose folder is missing, without downloading it", async () => {
  const { deps, removed, calls } = setup({
    findBaseFolder: async () => {
      throw new Error("no folder");
    },
  });
  expect(await exportPapers([job()], deps)).toMatchObject({ waiting: 1, errors: ["no folder"] });
  expect(removed).toEqual([]);
  expect(calls).toEqual([]);
});

it("gives up after three temporary failures, or at once when there is no PDF", async () => {
  const down = setup({ get: async () => reply("", "text/html", 503) });
  const paper = job();
  expect(await exportPapers([paper], down.deps)).toMatchObject({ waiting: 1, unavailable: 0 });
  expect(await exportPapers([paper], down.deps)).toMatchObject({ waiting: 1 });
  expect(await exportPapers([paper], down.deps)).toMatchObject({ waiting: 0, unavailable: 1 });
  expect(down.removed).toEqual([paper]);

  const paywall = setup({ get: async () => reply("<title>Sign in</title>") });
  expect(await exportPapers([job("https://doi.org/10.1/x")], paywall.deps)).toMatchObject({ unavailable: 1 });
});

it("finds the PDF named by a page and rejects a page posing as one", async () => {
  const { get } = fakeHttp({
    "https://lab.org/paper": reply('<meta name="citation_pdf_url" content="/files/x.pdf">'),
    "https://lab.org/files/x.pdf": pdf(),
    "https://lab.org/fake.pdf": reply("<title>Sign in</title>", "application/pdf"),
  });
  expect(new TextDecoder().decode(await downloadPdf(get, "https://lab.org/paper"))).toContain("%PDF-");
  await expect(downloadPdf(get, "https://lab.org/fake.pdf")).rejects.toThrow(/No PDF/);
});

it("resolves a relative PDF link from the page a redirect ended at", async () => {
  const landing = (head: string) => reply(`${head}<meta name="citation_pdf_url" content="/files/x.pdf">`);
  const pages = {
    "https://doi.org/10.1/base": landing('<base href="https://lab.org/a/">'),
    "https://doi.org/10.1/canonical": landing('<link rel="canonical" href="https://lab.org/a">'),
    "https://doi.org/10.1/abstract": landing('<meta name="citation_abstract_html_url" content="https://lab.org/a">'),
    "https://doi.org/10.1/og": landing('<meta property="og:url" content="https://lab.org/a">'),
  };
  const { get } = fakeHttp({ ...pages, "https://lab.org/files/x.pdf": pdf() });
  for (const url of Object.keys(pages)) {
    expect(new TextDecoder().decode(await downloadPdf(get, url))).toContain("%PDF-");
  }
});

it("passes the metadata to Calibre in its own format", () => {
  expect(calibreArguments({ ...job(), author: "Kim; Lee; et al." }, "/p/a.pdf")).toEqual([
    "add", "--automerge=ignore", "--title=A: Title", "--authors=Kim & Lee",
    "--identifier=arxiv:1706.03762", "--tags=paper", "/p/a.pdf",
  ]);
  expect(calibreArguments({ url: "https://x.org/a.pdf", title: "-T", author: "" }, "/p/a.pdf")).toEqual([
    "add", "--automerge=ignore", "--title=-T", "--tags=paper", "/p/a.pdf",
  ]);
});
