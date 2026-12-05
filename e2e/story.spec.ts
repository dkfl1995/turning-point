import { expect, test } from "@playwright/test";

test("plays a full story, resumes it, and shares it", async ({ page, browser }) => {
  await page.goto("/");
  await page.getByLabel("Business leader").fill("tim cook");
  await page.getByRole("button", { name: /Rewind time/ }).click();

  // 1-2. Leader -> AI suggests turning points
  await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tim Cook");
  const storyUrl = page.url();
  const id = storyUrl.split("/").pop()!;

  // Coming back to the home page by a link (the page was kept alive in
  // <Activity>) shows a usable form, not the previous request's spinner.
  // (Hidden pages stay in the DOM, so wait for the URL and visibility first.)
  await page.getByRole("link", { name: "Turning Point" }).first().click();
  await expect(page).toHaveURL("/");
  const leaderInput = page.getByRole("textbox", { name: "Business leader" });
  await expect(leaderInput).toBeVisible();
  await expect(leaderInput).toBeEnabled();
  await expect(leaderInput).toHaveValue("");
  await page.goBack();
  await expect(page).toHaveURL(storyUrl);

  // 3. Choose a moment -> scenario
  await page.getByRole("button", { name: /The hostile bid/ }).click();
  await expect(page.getByText("What do you do in round 1?")).toBeVisible();

  // 4-5. Decide -> AI continues the story
  const decision = page.getByLabel(/What do you do\?/);
  await decision.fill("Invest everything in the new product line");
  await page.getByRole("button", { name: "Make the call" }).click();
  await expect(page.getByText("Tim Cook Goes All In")).toBeVisible();
  await expect(page.getByText("What do you do in round 2?")).toBeVisible();

  // 6. Save & resume: reload mid-story keeps progress
  await page.reload();
  await expect(page.getByText("Invest everything in the new product line", { exact: true })).toBeVisible();
  await expect(page.getByText("Round 2 of 3")).toBeVisible();

  await decision.fill("Hold steady and protect cash");
  await page.getByRole("button", { name: "Make the call" }).click();
  await expect(page.getByText("What do you do in round 3?")).toBeVisible();

  await decision.fill("Expand into Asia");
  await page.getByRole("button", { name: "Make the final call" }).click();
  await expect(page.getByText("Reality check", { exact: true })).toBeVisible();
  await expect(page.getByText("64%")).toBeVisible();
  await expect(page.getByText("The Bold Experimenter")).toBeVisible();

  // Resume list on the home page
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Tim Cook.*The hostile bid.*Finished/s })).toBeVisible();

  // Sharing: invisible to strangers until shared, then read-only
  const stranger = await browser.newContext();
  const strangerPage = await stranger.newPage();
  await strangerPage.goto(`/s/${id}`);
  await expect(strangerPage.getByText("Lost in time.")).toBeVisible();
  await strangerPage.goto(`/play/${id}`);
  await expect(strangerPage.getByText("Lost in time.")).toBeVisible();

  await page.goto(storyUrl);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Share this story" }).click();
  await expect(page.getByRole("button", { name: /Link copied/ })).toBeVisible();

  await strangerPage.goto(`/s/${id}`);
  await expect(strangerPage.getByText("A shared story")).toBeVisible();
  await expect(strangerPage.getByText(/written by AI from their decisions/)).toBeVisible();
  await expect(strangerPage.getByText("Expand into Asia", { exact: true })).toBeVisible();
  await expect(strangerPage.getByLabel(/What do you do\?/)).toHaveCount(0);

  // Owner can revoke the link
  await page.getByRole("button", { name: "Stop sharing" }).click();
  await expect(page.getByRole("button", { name: "Share this story" })).toBeVisible();
  await strangerPage.goto(`/s/${id}`);
  await expect(strangerPage.getByText("Lost in time.")).toBeVisible();
  await stranger.close();

  // Play another moment: new story, same leader, straight to the moment picker
  await page.getByRole("button", { name: "Play another Tim Cook moment" }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/play/") && url.href !== storyUrl);
  await expect(page.getByRole("button", { name: /The hostile bid/ })).toBeVisible();

  // ...and delete it again
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete this story" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("textbox", { name: "Business leader" })).toBeEnabled();
});

test("explains when a name is not a known business leader", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Business leader").fill("Nobody Special");
  await page.getByRole("button", { name: /Rewind time/ }).click();
  // Next.js also renders a role="alert" route announcer, so match on our text.
  await expect(page.getByRole("alert").filter({ hasText: "couldn't find" })).toBeVisible();
  await expect(page).toHaveURL("/");
});

test("API rejects bad input with a clean error envelope", async ({ request }) => {
  const res = await request.post("/api/sessions", { data: { leaderName: "<script>" } });
  expect(res.status()).toBe(400);
  expect(await res.json()).toEqual({ error: { code: "VALIDATION", message: expect.any(String) } });

  const notJson = await request.post("/api/sessions", { headers: { "content-type": "text/plain" }, data: "x" });
  expect(notJson.status()).toBe(400);

  // A CORS-safelisted type that merely *contains* application/json is still not JSON.
  const sneaky = await request.post("/api/sessions", {
    headers: { "content-type": "text/plain; x=application/json" },
    data: JSON.stringify({ leaderName: "Tim Cook" }),
  });
  expect(sneaky.status()).toBe(400);

  const crossSite = await request.post("/api/sessions", {
    headers: { "sec-fetch-site": "cross-site" },
    data: { leaderName: "Tim Cook" },
  });
  expect(crossSite.status()).toBe(403);

  const missing = await request.get("/api/sessions/00000000-0000-4000-8000-000000000000");
  expect(missing.status()).toBe(404);
});

test("sends security headers, and keeps shared stories out of search results", async ({ request }) => {
  const home = await request.get("/");
  const csp = home.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).not.toContain("unsafe-eval"); // production build
  expect(home.headers()["x-frame-options"]).toBe("DENY");
  expect(home.headers()["x-content-type-options"]).toBe("nosniff");
  expect(home.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(home.headers()["x-robots-tag"]).toBeUndefined();

  const shared = await request.get("/s/00000000-0000-4000-8000-000000000000");
  expect(shared.headers()["x-robots-tag"]).toBe("noindex, nofollow");
});
