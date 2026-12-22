import { expect, test, type Page } from "@playwright/test";

const images = "https://deckofcardsapi.com/static/img/*.png";

/** Keep browser tests deterministic and independent of the external image service. */
test.beforeEach(async ({ context }) => {
  await context.route(images, (route) => route.abort());
});

/** Configure the actual local session using the host's capacity control. */
async function local(page: Page, size: number) {
  await page.getByRole("button", { name: "Gioca contro CPU" }).click();
  if (size !== 10) {
    const capacity = page.getByRole("slider", { name: /Giocatori massimi/ });
    await capacity.press("Home");
    for (let i = 2; i < size; i++) await capacity.press("ArrowRight");
    await page.getByRole("button", { name: `Applica ${size} posti` }).click();
  }
  await expect(page.getByRole("status")).toHaveText(`${size} / ${size}`);
  await page.getByRole("button", { name: "Caller" }).click();
}

/** Exercise the public room code rather than manufacturing seat data. */
async function join(page: Page, size: number) {
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Codice stanza" })
    .fill(`HOLDEM-${size}`);
  await page.getByRole("button", { name: "Entra con Codice" }).click();
}

test("keyboard menu, settings, Italian selection and draw work offline", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const settings = page.getByRole("button", { name: "Impostazioni" });
  await settings.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("switch", { name: /4 colori/ }).check();
  await page.getByRole("button", { name: "Verde" }).click();
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();
  await page.getByRole("button", { name: "Poker all'italiana" }).press("Enter");
  await page.getByRole("button", { name: /Come si gioca/ }).click();
  await expect(page.getByRole("dialog")).toContainText("3. Colore");
  await page.keyboard.press("Escape");
  await local(page, 2);
  await page.getByRole("button", { name: "Inizia Partita" }).click();
  await expect(page.locator(".hand .four")).toHaveCount(5);
  await expect(page.getByTestId("hand-rank")).toBeVisible();
  await page.getByRole("button", { name: "Check" }).click();
  const first = page.locator(".hand button").first();
  await first.press("Space");
  await expect(first).toHaveAttribute("aria-pressed", "true");
  const before = await first.getAttribute("aria-label");
  await expect(first).toHaveCSS("transition-duration", "0s");
  await page.getByRole("button", { name: "Cambia 1 carta" }).click();
  await expect(page.getByRole("status")).toContainText("Puntata finale");
  await expect(page.getByTestId("hand-rank")).toBeVisible();
  await expect(page.locator(".hand .playing-card").first()).not.toHaveAttribute(
    "aria-label",
    before!.slice(7),
  );
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Torna alla Lobby" }).click();
  await page.getByRole("button", { name: "Lascia Stanza" }).click();
  await expect(
    page.getByRole("heading", { name: "Scegli il tuo tavolo" }),
  ).toBeVisible();
});

test("all 52 codes preload and rate limiting leaves visible SVGs from flop to river", async ({
  page,
}) => {
  const urls = new Set<string>();
  await page.route(images, (route) => {
    urls.add(route.request().url().split("/").pop()!);
    return route.fulfill({ status: 429 });
  });
  await page.goto("/");
  await expect.poll(() => urls.size).toBe(52);
  for (const rank of "234567890JQKA")
    for (const suit of "CDHS")
      expect(urls.has(`${rank}${suit}.png`)).toBe(true);
  await local(page, 2);
  await page.getByRole("button", { name: "25 / 50" }).click();
  await page.getByRole("button", { name: "60s" }).click();
  await page.getByRole("button", { name: "Inizia Partita" }).click();
  await expect(page.getByRole("timer")).toHaveText(/(59|60)s/);
  await expect(page.locator(".hand svg")).toHaveCount(2);
  await expect(page.getByTestId("hand-rank")).toContainText(
    /Coppia|Carta alta/,
  );
  await expect(page.locator(".hand img")).toHaveCount(0);
  await expect(page.locator(".back img")).toHaveCount(0);
  await page.getByRole("button", { name: "Call 25" }).click();
  for (const count of [3, 4, 5]) {
    await expect(page.locator(".board .playing-card svg")).toHaveCount(count);
    await expect(page.getByTestId("hand-rank")).toBeVisible();
    await expect(page.locator(".board .playing-card").first()).toBeVisible();
    await page.getByRole("button", { name: "Check" }).click();
  }
  await expect(page.getByText(/Piatto 1:/)).toBeVisible({ timeout: 8000 });
  await expect(page.getByText("Prossima mano tra")).toBeVisible();
  await expect(page.getByText("Pre-flop", { exact: true })).toBeVisible({
    timeout: 6000,
  });
});

/** Folding sits out one hand, not the entire match. */
test("ten-seat CPU play continues after folding", async ({ page }) => {
  test.setTimeout(40000);
  await page.goto("/");
  await local(page, 10);
  await page.getByRole("button", { name: "Inizia Partita" }).click();
  await page.getByRole("button", { name: "Fold", exact: true }).click();
  await expect(page.getByText(/Piatto 1:.*CPU/)).toBeVisible({
    timeout: 25000,
  });
  await expect(page.getByText("Prossima mano tra")).toBeVisible();
  await expect(page.locator(".hand .playing-card")).toHaveCount(2, {
    timeout: 6000,
  });
});

test("decoded images render without changing geometry when the browser reports an error", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, "getRandomValues", {
      value: (words: Uint32Array) => words.fill(0),
    });
  });
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDRqnAAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.route(images, (route) =>
    route.fulfill({ contentType: "image/png", body: pixel }),
  );
  await page.goto("/");
  await local(page, 2);
  await page.getByRole("button", { name: "Inizia Partita" }).click();
  const card = page.locator(".hand .playing-card").first();
  const box = await card.boundingBox();
  await expect(card.locator("img")).toHaveAttribute(
    "src",
    /^https:\/\/deckofcardsapi\.com\/static\/img\/[2-90JQKA][CDHS]\.png$/,
  );
  await card.locator("img").dispatchEvent("error");
  await expect(card.locator("img")).toHaveCount(0);
  await expect(card.locator("svg")).toBeVisible();
  expect(await card.boundingBox()).toEqual(box);
  await page.getByRole("button", { name: "All-In", exact: true }).click();
  await page.getByRole("button", { name: /Vai All-In/ }).click();
  await page.getByRole("button", { name: "Conferma All-In" }).click();
  await expect(page.getByRole("heading", { name: "Hai vinto!" })).toBeVisible({
    timeout: 8000,
  });
  await expect(page.getByText("Giocatore 1 (Tu)")).toBeVisible();
  await expect(page.getByText("2.000 fiche")).toBeVisible();
  await expect(page.getByText(/Piatto 1:/)).toBeVisible({ timeout: 8000 });
  await page.getByRole("button", { name: "Torna al menu" }).click();
  await expect(
    page.getByRole("heading", { name: "Scegli il tuo tavolo" }),
  ).toBeVisible();
});

/** Exercise both decisions after losing an all-in, without changing production deals. */
for (const decision of ["Rebuy", "Ritirati"]) {
  test(`CPU bust waits for ${decision}`, async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(crypto, "getRandomValues", {
        value: (words: Uint32Array) => words.fill(5),
      });
    });
    await page.goto("/");
    await local(page, 2);
    await page.getByRole("button", { name: "Inizia Partita" }).click();
    await page.getByRole("button", { name: "All-In", exact: true }).click();
    await page.getByRole("button", { name: /Vai All-In/ }).click();
    await page.getByRole("button", { name: "Conferma All-In" }).click();
    await expect(page.getByText("Hai esaurito le fiche.")).toBeVisible({
      timeout: 8000,
    });
    await page.getByRole("button", { name: decision }).click();
    if (decision === "Rebuy") {
      await expect(page.locator(".hand .playing-card")).toHaveCount(2, {
        timeout: 6000,
      });
    } else {
      await expect(
        page.getByRole("heading", { name: "CPU 2 ha vinto!" }),
      ).toBeVisible();
    }
  });
}

test("all capacities keep the seat pods, hand and board separate on resize", async ({
  page,
}) => {
  test.setTimeout(60000);
  for (const { size, italian } of [
    ...Array.from({ length: 9 }, (_, i) => ({ size: i + 2, italian: false })),
    { size: 10, italian: true },
  ]) {
    await page.goto("/");
    if (italian)
      await page.getByRole("button", { name: "Poker all'italiana" }).click();
    await local(page, size);
    await page.getByRole("button", { name: "Inizia Partita" }).click();
    await expect(
      page.getByRole("list", { name: "Posti al tavolo" }).getByRole("listitem"),
    ).toHaveCount(size);
    for (const width of [320, 412, 540, 608, 800, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const result = await page.evaluate(async () => {
        const elements = [
          ...document.querySelectorAll(
            ".pod-body, .pod-cards, .board, .pack, .hand, .pot",
          ),
        ];
        const boxes = elements.map((e) => e.getBoundingClientRect());
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        return (
          boxes.every((a, i) => {
            const after = elements[i]!.getBoundingClientRect();
            return (
              a.x === after.x &&
              a.y === after.y &&
              a.left >= 0 &&
              a.right <= innerWidth &&
              boxes
                .slice(i + 1)
                .every(
                  (b) =>
                    a.right <= b.left ||
                    b.right <= a.left ||
                    a.bottom <= b.top ||
                    b.bottom <= a.top,
                )
            );
          }) && document.documentElement.scrollWidth <= innerWidth
        );
      });
      expect(
        result,
        `${italian ? "Italian" : "Hold’em"} ${size} seats at ${width}px`,
      ).toBe(true);
    }
  }
});

test("two guests share a table and can leave their own seat", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await join(page, 2);
  await expect(page.getByRole("status")).toHaveText("1 / 2");
  await join(other, 2);
  await expect(page.getByRole("status")).toHaveText("2 / 2");
  await expect(page.getByRole("listitem").first()).toContainText("Tu");
  await expect(other.getByRole("listitem").last()).toContainText("Tu");
  await other.getByRole("button", { name: "Lascia posto" }).click();
  await expect(page.getByRole("status")).toHaveText("1 / 2");
  await page.getByRole("button", { name: "Lascia posto" }).click();
});

test("multiplayer resumes after a lost deal receipt without dealing twice", async ({
  page,
  context,
}) => {
  let interrupted = false;
  let connections = 0;
  await page.routeWebSocket("**/ws", (socket) => {
    connections++;
    const backend = socket.connectToServer();
    const first = connections === 1;
    backend.onMessage(async (data) => {
      if (first && interrupted) return;
      if (first && JSON.parse(data.toString()).type === "receipt") {
        interrupted = true;
        await backend.close();
        await socket.close();
      } else socket.send(data);
    });
  });
  const other = await context.newPage();
  await join(page, 3);
  await expect(page.getByRole("status")).toHaveText("1 / 3");
  await join(other, 3);
  await expect(page.getByRole("status")).toHaveText("2 / 3");
  await page.getByRole("button", { name: "Inizia Partita" }).click();
  await expect(page.getByRole("button", { name: "Call 5" })).toBeVisible();
  expect(connections).toBe(2);
  await page.getByRole("button", { name: "Call 5" }).click();
  await expect(other.getByRole("button", { name: "Check" })).toBeVisible();
  await expect(other.getByRole("status")).toContainText("Piatto: 20");
  for (const guest of [page, other]) {
    await guest.getByRole("button", { name: "Menu" }).click();
    await guest.getByRole("button", { name: "Torna alla Lobby" }).click();
    await guest.getByRole("button", { name: "Lascia Stanza" }).click();
  }
});
