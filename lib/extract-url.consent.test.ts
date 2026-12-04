import { afterEach, describe, expect, it, vi } from "vitest";

const render = vi.hoisted(() => vi.fn());
vi.mock("./playwright-page", async (original) => ({
  ...(await original<typeof import("./playwright-page")>()),
  renderJobPageWithPlaywright: render,
}));
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "93.184.216.34" }], Resolver: class {} }));

import { CONSENT_PAGE_ERROR, fetchJobPage } from "./extract-url";
import { isConsentBoilerplate } from "./playwright-page";
import { isInvalidJobFetchError } from "./refresh-jobs";

// What a Workday posting really returned in production.
const NOTICE = `Skip to main content

We use cookies on this site to make our recruiting site work. What cookies also allow us to do for you:

We won’t set cookies unless you enable them or they are essential for the site to work. Click “Accept Cookies” to accept all cookies and go directly to the site. For details, please review our Recruitment Site Cookie Notice and our Recruiting Privacy Statement.

Decline
Accept Cookies
Loading`;

afterEach(() => vi.unstubAllGlobals());

describe("cookie-only pages", () => {
  it("fails the import instead of saving the notice", async () => {
    vi.stubGlobal("fetch", async () => new Response("<html><body></body></html>"));
    render.mockResolvedValue({ title: "Engineer", company: "", text: NOTICE });
    await expect(fetchJobPage("https://jobs.example.com/1")).rejects.toThrow(CONSENT_PAGE_ERROR);
  });

  it("reports the notice when the plain request was blocked too", async () => {
    vi.stubGlobal("fetch", async () => new Response("blocked", { status: 429 }));
    render.mockResolvedValue({ title: "Engineer", company: "", text: NOTICE });
    await expect(fetchJobPage("https://jobs.example.com/1")).rejects.toThrow(CONSENT_PAGE_ERROR);
  });

  it("does not make a refresh delete the saved job", () => {
    expect(isInvalidJobFetchError(new Error(CONSENT_PAGE_ERROR))).toBe(false);
  });

  it("keeps real postings that mention cookies", () => {
    expect(isConsentBoilerplate(NOTICE)).toBe(true);
    expect(isConsentBoilerplate(`Responsibilities: build consent tools. ${NOTICE}`)).toBe(false);
  });
});
